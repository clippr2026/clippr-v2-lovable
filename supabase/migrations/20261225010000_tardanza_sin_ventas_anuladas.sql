-- Penalización por tardanza: las ventas anuladas no cuentan (ni en el descuento ni en la comisión que le pone tope).
-- Vale para todos los negocios y sucursales. No modifica tardanzas ya confirmadas.

CREATE OR REPLACE FUNCTION public._lateness_record_penalty(p_record_id uuid, p_points numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_prof uuid;
  v_amount numeric;
  v_amount_services numeric;
  v_items jsonb;
  v_sched jsonb;
  v_general numeric;
  v_svc numeric;
  v_line jsonb;
  v_cfg jsonb;
  v_rate numeric;
  v_line_rate numeric;
  v_lines int := 0;
begin
  if coalesce(p_points, 0) <= 0 then
    return 0;
  end if;

  select cr.professional_id, cr.amount, cr.amount_services, p.items, public._config_de_sucursal(cr.business_id, coalesce(p.branch_id, e.branch_id)), e.commission_pct
    into v_prof, v_amount, v_amount_services, v_items, v_sched, v_general
  from public.commission_records cr
  left join public.payments p on p.id = cr.sale_id
  left join public.employees e on e.id = cr.professional_id
  where cr.id = p_record_id
    and cr.status is distinct from 'voided' and p.status is distinct from 'anulado'; -- venta anulada: sin penalización

  v_svc := public.lateness_service_commission(v_amount, v_amount_services, v_items);
  if v_svc <= 0 then
    return 0;
  end if;

  -- Tasa de cada línea de SERVICIO de la venta (mismo criterio que el cobro).
  for v_line in
    select it from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) it
    where not coalesce((it ->> 'is_catalog')::boolean, false)
  loop
    v_lines := v_lines + 1;
    -- Mismo orden que el cobro (resolveServiceCommission): la del profesional, si no la del servicio ("*"),
    -- y recién después la general de la ficha.
    v_cfg := v_sched -> '_employeeCommissions' -> v_prof::text -> (v_line ->> 'id');
    if v_cfg is null then
      v_cfg := v_sched -> '_employeeCommissions' -> '*' -> (v_line ->> 'id');
      if v_cfg is not null and coalesce(v_cfg ->> 'value', '') = '' and coalesce(v_cfg ->> 'mode', '') <> 'fixed' then
        v_cfg := null; -- entrada guardada solo por el importe no comisionable
      end if;
    end if;
    if v_cfg is not null and coalesce((v_cfg ->> 'noCommission')::boolean, false) then
      return 0; -- no genera comisión en este servicio
    end if;
    if v_cfg is not null and coalesce((v_cfg ->> 'enabled')::boolean, true) then
      if v_cfg ->> 'mode' = 'fixed' then
        return 0; -- importe fijo: sin penalización
      end if;
      v_line_rate := nullif(v_cfg ->> 'value', '')::numeric;
    else
      v_line_rate := v_general; -- sin configuración propia: tasa general
    end if;
    if v_line_rate is null or v_line_rate <= 0 then
      return 0;
    end if;
    if v_rate is not null and v_rate <> v_line_rate then
      return 0; -- varios servicios con tasas distintas: no hay una tasa única
    end if;
    v_rate := v_line_rate;
  end loop;

  if v_lines = 0 or v_rate is null then
    return 0;
  end if;

  return public.lateness_points_penalty(v_svc, v_rate, p_points);
end;
$function$;

CREATE OR REPLACE FUNCTION public._attendance_discount_for_rule(p_employee_id uuid, p_date date, p_rule_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_type text;
  v_value numeric;
  v_services numeric;
  v_discount numeric;
begin
  if p_rule_id is null then
    return 0;
  end if;

  select lr.discount_type, lr.discount_value into v_type, v_value
  from public.lateness_rules lr
  where lr.id = p_rule_id;
  if v_type is null then
    return 0;
  end if;

  -- Comisión de SERVICIOS del día (sin catálogo): el tope del descuento.
  select coalesce(sum(public.lateness_service_commission(cr.amount, cr.amount_services, p.items)), 0)
    into v_services
  from public.commission_records cr
  left join public.payments p on p.id = cr.sale_id
  where cr.professional_id = p_employee_id and cr.sale_date = p_date
    and cr.status is distinct from 'voided' and p.status is distinct from 'anulado';

  if v_type = 'fixed' then
    v_discount := round(v_value);
  else
    select coalesce(sum(public._lateness_record_penalty(cr.id, v_value)), 0)
      into v_discount
    from public.commission_records cr
    where cr.professional_id = p_employee_id and cr.sale_date = p_date;
    v_discount := round(v_discount);
  end if;

  return greatest(0, least(v_discount, v_services));
end;
$function$;

CREATE OR REPLACE FUNCTION public._compute_attendance(p_business_id uuid, p_employee_id uuid, p_branch_id uuid, p_date date, p_corrected_clock_in_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(work_session_id uuid, expected_start_at timestamp with time zone, effective_clock_in_at timestamp with time zone, late_minutes integer, status text, rule_id uuid, commission_services_available numeric, discount_amount_requested numeric)
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_session_id uuid;
  v_session_clock_in timestamptz;
  v_expected timestamptz;
  v_actual timestamptz;
  v_late integer;
  v_rule_id uuid;
  v_services numeric;
  v_discount numeric;
begin
  select ws.id, ws.clock_in_at into v_session_id, v_session_clock_in
  from public.work_sessions ws
  where ws.employee_id = p_employee_id
    and (ws.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date = p_date
  order by ws.clock_in_at desc
  limit 1;

  select s.expected_start_at into v_expected
  from public.get_scheduled_professionals_for_date(p_business_id, p_branch_id, p_date) s
  where s.employee_id = p_employee_id;

  v_actual := coalesce(p_corrected_clock_in_at, v_session_clock_in);

  -- Minutos TRUNCADOS: 11:00:59 -> 0 (a tiempo), 11:01:00 -> 1, 11:14:59 -> 14,
  -- 11:15:00 -> 15. Antes se redondeaban al minuto más cercano, así que
  -- 11:14:40 caía en el tramo de 11:15.
  v_late := case
    when v_expected is null or v_actual is null then 0
    else greatest(0, floor(extract(epoch from (v_actual - v_expected)) / 60)::int)
  end;

  select lr.id into v_rule_id
  from public.lateness_rules lr
  where lr.branch_id = p_branch_id and lr.min_minutes <= v_late and v_late > 0
  order by lr.min_minutes desc
  limit 1;

  select coalesce(sum(public.lateness_service_commission(cr.amount, cr.amount_services, p.items)), 0)
    into v_services
  from public.commission_records cr
  left join public.payments p on p.id = cr.sale_id
  where cr.professional_id = p_employee_id and cr.sale_date = p_date
    and cr.status is distinct from 'voided' and p.status is distinct from 'anulado';

  v_discount := public._attendance_discount_for_rule(p_employee_id, p_date, v_rule_id);

  return query select
    v_session_id, v_expected, v_actual, v_late,
    case when v_actual is null then null when v_late > 0 then 'tarde' else 'a_tiempo' end,
    v_rule_id, v_services, v_discount;
end;
$function$;
