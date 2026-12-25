-- Comisión general de la ficha y penalización por tardanza.
-- 1) La penalización por tardanza toma la tasa de cada servicio con el mismo orden que el cobro: la propia del
--    profesional, si no la del servicio ("*"), y recién después la general de la ficha. Antes saltaba el "*" y
--    usaba la general (50%) aunque el servicio estuviera al 45%.
-- 2) La ficha ya no trae un 50% general cargado por defecto: la comisión sale de la configuración por servicio.
--    Vale para todos los negocios, sucursales y profesionales, actuales y futuros.

alter table public.employees alter column commission_pct drop default;
update public.employees set commission_pct = null where commission_pct is not null;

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
  where cr.id = p_record_id;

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
