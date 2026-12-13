-- Propinas, ventas restablecidas y correcciones de días cerrados (13/12/2026, aprobado por el dueño).
--
-- 1) Anular una venta cuya PROPINA ya se liquidó no descontaba nada (solo la comisión). Ahora la propina sigue la
--    misma compensación que la comisión: se descuenta en la próxima liquidación del profesional.
-- 2) Restablecer la venta: cancela el descuento pendiente o, si ya se aplicó, genera el crédito — para comisión y
--    propina. También acredita lo que quedó trabado si la venta se liquidó mientras estaba anulada.
-- 3) Corregir A LA BAJA una venta de un día ya cerrado fallaba siempre (importe o propina negativos). Ahora el
--    registro de corrección puede ser negativo (solo él: los cobros normales siguen sin admitirlo); el original y el
--    cierre histórico no se tocan. La comisión y la propina siguen la diferencia (sube: registro nuevo en la
--    corrección; baja: descuento en la próxima liquidación). Las correcciones sucesivas se calculan sobre el valor
--    ya corregido, sin duplicar.
--
-- Cálculo único (_compensacion_venta), para no duplicar descuentos ni créditos en anulaciones y restauraciones
-- sucesivas: por venta (original + sus correcciones) y por concepto (comisión / propina), lo que el profesional debe
-- terminar cobrando se compara con lo que ya cobró o va a cobrar (registros liquidados y pendientes, descuentos y
-- créditos ya aplicados), y se encola solo la diferencia. Los descuentos siguen la regla de siempre de la
-- liquidación (se aplican completos, solo si entran).
-- No modifica datos existentes: las filas actuales de la cola quedan como comisión (lo son).

alter table public.commission_adjustment_queue
  add column if not exists concepto text not null default 'comision',
  add column if not exists origen text;
alter table public.commission_adjustment_queue drop constraint if exists commission_adjustment_queue_concepto_check;
alter table public.commission_adjustment_queue add constraint commission_adjustment_queue_concepto_check
  check (concepto in ('comision', 'propina'));
alter table public.commission_adjustment_queue drop constraint if exists commission_adjustment_queue_origen_check;
alter table public.commission_adjustment_queue add constraint commission_adjustment_queue_origen_check
  check (origen is null or origen in ('anulacion', 'correccion'));
comment on column public.commission_adjustment_queue.concepto is 'comision o propina';
comment on column public.commission_adjustment_queue.origen is 'correccion = baja por corrección de venta de día cerrado; anulacion (o vacío) = anular/restablecer';

-- Solo los registros de corrección pueden ser negativos.
alter table public.payments drop constraint payments_collected_amount_range;
alter table public.payments add constraint payments_collected_amount_range check (
  (collected_amount >= 0 and collected_amount <= coalesce(total, amount, 0) + 0.01)
  or (adjustment_of_payment_id is not null
      and collected_amount between least(coalesce(total, amount, 0), 0) - 0.01 and greatest(coalesce(total, amount, 0), 0) + 0.01)
);
alter table public.payments drop constraint payments_tip_amount_check;
alter table public.payments add constraint payments_tip_amount_check check (tip_amount >= 0 or adjustment_of_payment_id is not null);

create or replace function public._compensacion_venta(p_business uuid, p_sale uuid, p_activa boolean, p_motivo text)
returns table(concepto text, kind text, monto numeric, cancelado numeric, queue_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  c text;
  v_prof uuid;
  v_base numeric; v_liq numeric; v_pend numeric; v_corr numeric; v_aplicado numeric; v_cancel numeric; v_x numeric;
  v_id uuid;
begin
  foreach c in array array['comision', 'propina'] loop
    -- Registros de la venta y de sus correcciones: total, ya liquidado y todavía por liquidar.
    if c = 'comision' then
      select coalesce(sum(r.amount), 0),
             coalesce(sum(r.amount) filter (where r.settlement_run_id is not null and r.status <> 'voided'), 0),
             coalesce(sum(r.amount) filter (where r.settlement_run_id is null and r.status <> 'voided'), 0),
             (array_agg(r.professional_id order by r.created_at))[1]
        into v_base, v_liq, v_pend, v_prof
        from public.commission_records r
       where r.business_id = p_business
         and (r.sale_id = p_sale or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_sale));
    else
      select coalesce(sum(r.amount), 0),
             coalesce(sum(r.amount) filter (where r.settlement_run_id is not null and r.status <> 'voided'), 0),
             coalesce(sum(r.amount) filter (where r.settlement_run_id is null and r.status <> 'voided'), 0),
             (array_agg(r.professional_id order by r.created_at))[1]
        into v_base, v_liq, v_pend, v_prof
        from public.tip_records r
       where r.business_id = p_business
         and (r.sale_id = p_sale or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_sale));
    end if;
    continue when v_prof is null;

    -- Bajas por corrección (se aplican o se aplicarán): ya forman parte de lo que le corresponde.
    select coalesce(sum(case when q.kind = 'deduccion' then q.commission_amount else -q.commission_amount end), 0)
      into v_corr
      from public.commission_adjustment_queue q
     where q.business_id = p_business and q.sale_id = p_sale and q.concepto = c and q.origen = 'correccion';

    -- Lo de anular/restablecer todavía sin aplicar se rehace (nunca se cobró ni se descontó).
    with d as (
      delete from public.commission_adjustment_queue q
       where q.business_id = p_business and q.sale_id = p_sale and q.concepto = c
         and coalesce(q.origen, 'anulacion') <> 'correccion' and q.applied_settlement_run_id is null
      returning case when q.kind = 'credito' then q.commission_amount else -q.commission_amount end s
    ) select coalesce(sum(s), 0) into v_cancel from d;

    select coalesce(sum(case when q.kind = 'credito' then q.commission_amount else -q.commission_amount end), 0)
      into v_aplicado
      from public.commission_adjustment_queue q
     where q.business_id = p_business and q.sale_id = p_sale and q.concepto = c
       and coalesce(q.origen, 'anulacion') <> 'correccion';

    -- Lo que falta (crédito) o sobra (descuento) para que lo cobrado quede igual a lo que le corresponde.
    v_x := (case when p_activa then v_base - v_liq - v_pend else v_corr - v_liq - v_pend end) - v_aplicado;
    v_id := null;
    if abs(v_x) > 0.004 then
      insert into public.commission_adjustment_queue (
        business_id, professional_id, sale_id, commission_amount, reason, kind, concepto, origen
      ) values (
        p_business, v_prof, p_sale, round(abs(v_x), 2),
        case
          when v_x < 0 and not p_activa then (case when c = 'propina' then 'Propina de venta anulada (ya liquidada)' else 'Venta anulada (ya liquidada)' end)
          when v_x > 0 and p_activa then (case when c = 'propina' then 'Propina de venta restablecida' else 'Venta restablecida' end)
          when v_x > 0 then 'Venta anulada (compensa una baja por corrección todavía pendiente' || case when c = 'propina' then ', propina)' else ')' end
          else 'Venta restablecida (ajuste' || case when c = 'propina' then ', propina)' else ')' end
        end || ' — ' || trim(coalesce(p_motivo, '')),
        case when v_x > 0 then 'credito' else 'deduccion' end, c, 'anulacion'
      ) returning id into v_id;
    end if;
    concepto := c;
    kind := case when v_x > 0.004 then 'credito' when v_x < -0.004 then 'deduccion' end;
    monto := round(abs(v_x), 2);
    cancelado := v_cancel;
    queue_id := v_id;
    return next;
  end loop;
end $$;
revoke all on function public._compensacion_venta(uuid, uuid, boolean, text) from public, anon, authenticated;

-- Texto del aviso a partir de lo que se encoló o canceló.
create or replace function public._nota_compensacion(p_res jsonb)
returns text
language sql
immutable
as $$
  select coalesce(string_agg(
    case
      when r->>'kind' = 'deduccion' then
        (case when r->>'concepto' = 'propina' then 'Propina' else 'Comisión' end)
        || ' ya liquidada — se registró un descuento de $' || to_char((r->>'monto')::numeric, 'FM999G999G999')
        || ' para la próxima liquidación del profesional.'
      when r->>'kind' = 'credito' then
        'Se registró un crédito a favor del profesional de $' || to_char((r->>'monto')::numeric, 'FM999G999G999')
        || ' (' || (case when r->>'concepto' = 'propina' then 'propina' else 'comisión' end) || ') para la próxima liquidación.'
      when (r->>'cancelado')::numeric < 0 then
        'Se canceló el descuento pendiente de $' || to_char(abs((r->>'cancelado')::numeric), 'FM999G999G999')
        || ' (' || (case when r->>'concepto' = 'propina' then 'propina' else 'comisión' end) || ').'
      when (r->>'cancelado')::numeric > 0 then
        'Se canceló el crédito pendiente de $' || to_char((r->>'cancelado')::numeric, 'FM999G999G999')
        || ' (' || (case when r->>'concepto' = 'propina' then 'propina' else 'comisión' end) || ').'
    end, ' '), '')
  from jsonb_array_elements(coalesce(p_res, '[]'::jsonb)) r
$$;

CREATE OR REPLACE FUNCTION public.void_payment_authorized(p_payment_id uuid, p_business_id uuid, p_password text, p_reason text, p_authorized_by_name text DEFAULT NULL::text, p_performed_by_name text DEFAULT NULL::text)
 RETURNS TABLE(new_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller_business uuid;
  v_caller_name text;
  v_payment public.payments;
  v_employee_name text;
  v_impact_note text;
  v_sale_date date;
  v_is_closed boolean;
  v_cash_method text;
  v_cash_amount numeric;
  v_log_id uuid;
  v_comp jsonb;
  v_tenia_liquidado boolean;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'El motivo es obligatorio';
  end if;
  if length(p_reason) > 50 then
    raise exception 'El motivo no puede superar los 50 caracteres';
  end if;
  if p_authorized_by_name is not null and length(trim(p_authorized_by_name)) > 20 then
    raise exception 'El nombre de quien autorizó no puede superar los 20 caracteres';
  end if;
  if p_performed_by_name is not null and length(trim(p_performed_by_name)) > 20 then
    raise exception 'El nombre de quien hizo el cambio no puede superar los 20 caracteres';
  end if;

  select p.business_id into v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  select coalesce(
    nullif(trim(p_performed_by_name), ''),
    nullif(trim(e.full_name), ''),
    nullif(trim(p.full_name), ''),
    'Usuario'
  ) into v_caller_name
  from public.profiles p
  left join public.employees e on e.id = p.employee_id
  where p.id = auth.uid();

  perform public._verify_caja_authorization_password(p_business_id, 'void', p_password);

  select * into v_payment
  from public.payments
  where id = p_payment_id and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Cobro no encontrado';
  end if;

  if v_payment.status in ('anulado', 'reembolsado') then
    raise exception 'Esta venta ya está anulada';
  end if;

  select e.full_name into v_employee_name
  from public.employees e where e.id = v_payment.employee_id;

  -- Importe vigente de la venta con sus correcciones (para el retiro de caja si el día ya cerró).
  select coalesce(sum(coalesce(p.total, p.amount, 0) + coalesce(p.tip_amount, 0)), 0) into v_cash_amount
    from public.payments p
   where p.business_id = p_business_id
     and (p.id = p_payment_id or p.adjustment_of_payment_id = p_payment_id)
     and p.status not in ('anulado', 'reembolsado');

  -- Se anula la venta y sus correcciones (el disparador libera comisiones y propinas no liquidadas).
  update public.payments
    set status = 'anulado'
    where business_id = p_business_id
      and (id = p_payment_id or adjustment_of_payment_id = p_payment_id)
      and status not in ('anulado', 'reembolsado');

  -- Sin ninguna venta vigente el turno deja de estar cobrado: vuelve a "confirmado" para poder
  -- cobrarlo de nuevo (el cobro exige turno pendiente/confirmado).
  if v_payment.appointment_id is not null then
    update public.appointments
      set status = coalesce(status_antes_cobro, 'confirmed')
      where id = v_payment.appointment_id
        and business_id = p_business_id
        and status = 'charged'
        and not exists (
          select 1 from public.payments pm
          where pm.appointment_id = v_payment.appointment_id
            and pm.status not in ('anulado', 'reembolsado')
        );
  end if;

  v_sale_date := (v_payment.created_at at time zone 'America/Argentina/Buenos_Aires')::date;

  select exists(
    select 1 from public.caja_cierres
    where business_id = p_business_id
      and branch_id is not distinct from v_payment.branch_id
      and fecha = v_sale_date
      and estado in ('cerrada', 'reabierta')
  ) into v_is_closed;

  if v_is_closed and v_cash_amount > 0 then
    v_cash_method := case
      when lower(trim(coalesce(v_payment.method, v_payment.payment_method, ''))) in ('', 'cash', 'efectivo') then 'efectivo'
      else 'cuenta'
    end;
    insert into public.cash_movements (
      business_id, branch_id, type, amount, method, note, created_by, sale_id
    ) values (
      p_business_id, v_payment.branch_id, 'retiro', v_cash_amount, v_cash_method,
      '[AJUSTE-ANULACION] Anulación de venta del ' || to_char(v_sale_date, 'DD/MM/YYYY') || ' (día ya cerrado) — ' || trim(p_reason),
      v_caller_name, p_payment_id
    );
  end if;

  -- Comisión y propina: lo ya liquidado se descuenta en la próxima liquidación (un solo cálculo, sin duplicar).
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_comp
    from public._compensacion_venta(p_business_id, p_payment_id, false, p_reason) c;

  select exists (
    select 1 from public.commission_records r
     where r.business_id = p_business_id and r.amount > 0
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id))
    union all
    select 1 from public.tip_records r
     where r.business_id = p_business_id and r.amount > 0
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id))
  ) into v_tenia_liquidado;

  v_impact_note := nullif(public._nota_compensacion(v_comp), '');
  if v_impact_note is null then
    v_impact_note := case when v_tenia_liquidado
      then 'Comisión y propina liberadas (la venta todavía no estaba liquidada).'
      else 'Venta sin comisión asociada.' end;
  end if;

  if v_is_closed and v_cash_amount > 0 then
    v_impact_note := v_impact_note || ' El día de esta venta ya estaba cerrado — el cierre guardado no se tocó; se registró un retiro de $'
      || to_char(v_cash_amount, 'FM999G999G999') || ' visible hoy en Movimientos de caja.';
  end if;

  insert into public.payment_authorization_log (
    business_id, payment_id, action_type, reason, performed_by, performed_by_name,
    authorized_by_name, impact_note, before_snapshot, after_snapshot
  ) values (
    p_business_id, p_payment_id, 'void', trim(p_reason), auth.uid(), v_caller_name,
    nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
    jsonb_build_object(
      'status', v_payment.status, 'total', coalesce(v_payment.total, v_payment.amount),
      'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
      'employee_id', v_payment.employee_id, 'employee_name', v_employee_name,
      'method', coalesce(v_payment.method, v_payment.payment_method)
    ),
    jsonb_build_object('status', 'anulado', 'day_was_closed', v_is_closed, 'compensacion', v_comp)
  ) returning id into v_log_id;

  update public.commission_adjustment_queue set authorization_log_id = v_log_id
   where id in (select (r->>'queue_id')::uuid from jsonb_array_elements(v_comp) r where r->>'queue_id' is not null);

  return query select 'anulado'::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.restore_payment_authorized(p_payment_id uuid, p_business_id uuid, p_password text, p_reason text, p_authorized_by_name text DEFAULT NULL::text, p_performed_by_name text DEFAULT NULL::text)
 RETURNS TABLE(new_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller_business uuid;
  v_caller_name text;
  v_payment public.payments;
  v_employee_name text;
  v_impact_note text;
  v_sale_date date;
  v_is_closed boolean;
  v_cash_method text;
  v_net_retirado numeric;
  v_log_id uuid;
  v_comp jsonb;
  v_tiene boolean;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'El motivo es obligatorio';
  end if;
  if length(p_reason) > 50 then
    raise exception 'El motivo no puede superar los 50 caracteres';
  end if;
  if p_authorized_by_name is not null and length(trim(p_authorized_by_name)) > 20 then
    raise exception 'El nombre de quien autorizó no puede superar los 20 caracteres';
  end if;
  if p_performed_by_name is not null and length(trim(p_performed_by_name)) > 20 then
    raise exception 'El nombre de quien hizo el cambio no puede superar los 20 caracteres';
  end if;

  select p.business_id into v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  select coalesce(
    nullif(trim(p_performed_by_name), ''),
    nullif(trim(e.full_name), ''),
    nullif(trim(p.full_name), ''),
    'Usuario'
  ) into v_caller_name
  from public.profiles p
  left join public.employees e on e.id = p.employee_id
  where p.id = auth.uid();

  perform public._verify_caja_authorization_password(p_business_id, 'void', p_password);

  select * into v_payment
  from public.payments
  where id = p_payment_id and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Cobro no encontrado';
  end if;

  if v_payment.status not in ('anulado', 'reembolsado') then
    raise exception 'Esta venta no está anulada';
  end if;

  select e.full_name into v_employee_name
  from public.employees e where e.id = v_payment.employee_id;

  -- Se restablecen la venta y sus correcciones.
  update public.payments
    set status = 'cobrado'
    where business_id = p_business_id
      and (id = p_payment_id or adjustment_of_payment_id = p_payment_id)
      and status in ('anulado', 'reembolsado');

  -- Deshace lo de anular: si el turno quedó libre vuelve a "cobrado". Si ya cambió (se cobró otra
  -- vez, se canceló), no se toca.
  if v_payment.appointment_id is not null then
    update public.appointments
      set status = 'charged'
      where id = v_payment.appointment_id
        and business_id = p_business_id
        and status in ('pending', 'confirmed');
  end if;

  -- Comisiones y propinas no liquidadas vuelven a pendiente (las liquidadas se resuelven con crédito, abajo).
  update public.commission_records
    set status = 'pending', paid_amount = 0
    where business_id = p_business_id and status = 'voided' and settlement_run_id is null
      and (sale_id = p_payment_id or sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id));
  update public.tip_records
    set status = 'pending', paid_amount = 0
    where business_id = p_business_id and status = 'voided' and settlement_run_id is null
      and (sale_id = p_payment_id or sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id));

  -- Descuento pendiente: se cancela. Ya aplicado (o comisión/propina trabada en una liquidación mientras la
  -- venta estaba anulada): crédito por la diferencia. Un solo cálculo, nunca un segundo crédito.
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_comp
    from public._compensacion_venta(p_business_id, p_payment_id, true, p_reason) c;

  -- Retiro de caja del día cerrado (ver void_payment_authorized): si queda
  -- un neto sin revertir ligado a esta venta por sale_id, se crea el
  -- ingreso contrario por exactamente ese neto. Nunca se borra ni modifica
  -- el movimiento anterior ni el cierre histórico.
  v_sale_date := (v_payment.created_at at time zone 'America/Argentina/Buenos_Aires')::date;

  select exists(
    select 1 from public.caja_cierres
    where business_id = p_business_id
      and branch_id is not distinct from v_payment.branch_id
      and fecha = v_sale_date
      and estado in ('cerrada', 'reabierta')
  ) into v_is_closed;

  select coalesce(sum(case when type = 'retiro' then amount else -amount end), 0)
    into v_net_retirado
    from public.cash_movements
    where sale_id = p_payment_id;

  if v_is_closed and v_net_retirado > 0 then
    v_cash_method := case
      when lower(trim(coalesce(v_payment.method, v_payment.payment_method, ''))) in ('', 'cash', 'efectivo') then 'efectivo'
      else 'cuenta'
    end;
    insert into public.cash_movements (
      business_id, branch_id, type, amount, method, note, created_by, sale_id
    ) values (
      p_business_id, v_payment.branch_id, 'ingreso', v_net_retirado, v_cash_method,
      '[AJUSTE-RESTABLECIMIENTO] Restablecimiento de venta del ' || to_char(v_sale_date, 'DD/MM/YYYY') || ' (día ya cerrado) — ' || trim(p_reason),
      v_caller_name, p_payment_id
    );
  end if;

  select exists (
    select 1 from public.commission_records r where r.business_id = p_business_id
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id))
    union all
    select 1 from public.tip_records r where r.business_id = p_business_id
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id))
  ) into v_tiene;

  v_impact_note := case when v_tiene
    then 'Venta restablecida — comisión/propina vuelven a corresponderle al profesional.'
    else 'Venta restablecida. Sin comisión/propina asociada.' end;
  if public._nota_compensacion(v_comp) <> '' then
    v_impact_note := v_impact_note || ' ' || public._nota_compensacion(v_comp);
  end if;

  if v_is_closed and v_net_retirado > 0 then
    v_impact_note := v_impact_note || ' El día de esta venta ya estaba cerrado — el cierre guardado no se tocó; se registró un ingreso de $'
      || to_char(v_net_retirado, 'FM999G999G999') || ' visible hoy en Movimientos de caja, revirtiendo el retiro de la anulación anterior.';
  end if;

  insert into public.payment_authorization_log (
    business_id, payment_id, action_type, reason, performed_by, performed_by_name,
    authorized_by_name, impact_note, before_snapshot, after_snapshot
  ) values (
    p_business_id, p_payment_id, 'restoration', trim(p_reason), auth.uid(), v_caller_name,
    nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
    jsonb_build_object(
      'status', v_payment.status, 'total', coalesce(v_payment.total, v_payment.amount),
      'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
      'employee_id', v_payment.employee_id, 'employee_name', v_employee_name,
      'method', coalesce(v_payment.method, v_payment.payment_method)
    ),
    jsonb_build_object('status', 'cobrado', 'compensacion', v_comp, 'day_was_closed', v_is_closed)
  ) returning id into v_log_id;

  update public.commission_adjustment_queue set authorization_log_id = v_log_id
   where id in (select (r->>'queue_id')::uuid from jsonb_array_elements(v_comp) r where r->>'queue_id' is not null);

  return query select 'cobrado'::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.correct_payment_authorized(p_payment_id uuid, p_business_id uuid, p_password text, p_reason text, p_new_total numeric DEFAULT NULL::numeric, p_new_discount numeric DEFAULT NULL::numeric, p_new_tip numeric DEFAULT NULL::numeric, p_new_method text DEFAULT NULL::text, p_new_commission_amount numeric DEFAULT NULL::numeric, p_authorized_by_name text DEFAULT NULL::text, p_performed_by_name text DEFAULT NULL::text)
 RETURNS TABLE(adjustment_payment_id uuid, was_closed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller_business uuid;
  v_caller_name text;
  v_payment public.payments;
  v_employee_name text;
  v_commission public.commission_records;
  v_tip public.tip_records;
  v_sale_date date;
  v_is_closed boolean;
  v_final_total numeric;
  v_final_discount numeric;
  v_final_tip numeric;
  v_final_method text;
  v_adjustment_id uuid;
  v_delta_total numeric;
  v_delta_tip numeric;
  v_delta_commission numeric;
  v_impact_note text;
  v_last_collection uuid;
  v_increment numeric;
  v_old_total numeric;
  v_new_fee numeric;
  v_delta_fee numeric;
  v_adj_total numeric := 0;
  v_adj_tip numeric := 0;
  v_adj_fee numeric := 0;
  v_eff_total numeric;
  v_eff_tip numeric;
  v_eff_fee numeric;
  v_eff_commission numeric;
  v_prof uuid;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'El motivo es obligatorio';
  end if;
  if length(p_reason) > 50 then
    raise exception 'El motivo no puede superar los 50 caracteres';
  end if;
  if p_authorized_by_name is not null and length(trim(p_authorized_by_name)) > 20 then
    raise exception 'El nombre de quien autorizó no puede superar los 20 caracteres';
  end if;
  if p_performed_by_name is not null and length(trim(p_performed_by_name)) > 20 then
    raise exception 'El nombre de quien hizo el cambio no puede superar los 20 caracteres';
  end if;

  select p.business_id into v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  select coalesce(
    nullif(trim(p_performed_by_name), ''),
    nullif(trim(e.full_name), ''),
    nullif(trim(p.full_name), ''),
    'Usuario'
  ) into v_caller_name
  from public.profiles p
  left join public.employees e on e.id = p.employee_id
  where p.id = auth.uid();

  perform public._verify_caja_authorization_password(p_business_id, 'correction', p_password);

  select * into v_payment
  from public.payments
  where id = p_payment_id and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Cobro no encontrado';
  end if;

  if v_payment.status in ('anulado', 'reembolsado') then
    raise exception 'Esta venta está anulada — no se puede corregir';
  end if;

  if v_payment.adjustment_of_payment_id is not null then
    raise exception 'Esto ya es un ajuste de otra venta — corregí la venta original';
  end if;

  select e.full_name into v_employee_name
  from public.employees e where e.id = v_payment.employee_id;

  -- Valores vigentes: la venta más sus correcciones anteriores (en un día abierto no hay correcciones, son los
  -- del original). Cada corrección se calcula sobre ellos, así dos correcciones seguidas no duplican nada.
  select coalesce(sum(coalesce(p.total, p.amount, 0)), 0), coalesce(sum(coalesce(p.tip_amount, 0)), 0),
         coalesce(sum(coalesce(p.fee_amount, 0)), 0)
    into v_adj_total, v_adj_tip, v_adj_fee
    from public.payments p
   where p.business_id = p_business_id and p.adjustment_of_payment_id = p_payment_id
     and p.status not in ('anulado', 'reembolsado');
  v_eff_total := coalesce(v_payment.total, v_payment.amount, 0) + v_adj_total;
  v_eff_tip := coalesce(v_payment.tip_amount, 0) + v_adj_tip;
  v_eff_fee := coalesce(v_payment.fee_amount, 0) + v_adj_fee;

  v_final_total := coalesce(p_new_total, v_eff_total);
  v_final_discount := coalesce(p_new_discount, v_payment.discount, 0);
  v_final_tip := coalesce(p_new_tip, v_eff_tip);
  v_final_method := coalesce(p_new_method, v_payment.method, v_payment.payment_method);

  if v_final_total < 0 then
    raise exception 'El monto no puede ser negativo';
  end if;
  if v_final_tip < 0 then
    raise exception 'La propina no puede ser negativa';
  end if;

  -- Comisión del medio de pago (costo financiero): sigue a la corrección. Si el medio ya no
  -- es débito/crédito/QR (ni pago múltiple) es 0; si no, se escala con el importe nuevo.
  v_old_total := v_eff_total;
  v_new_fee := case
    when v_eff_fee = 0 then 0
    when v_final_method in ('cash', 'transfer') then 0
    when v_old_total > 0 then round(v_eff_fee * v_final_total / v_old_total, 2)
    else 0
  end;
  v_new_fee := least(greatest(v_new_fee, 0), greatest(v_final_total, 0));
  v_delta_fee := v_new_fee - v_eff_fee;

  v_sale_date := (v_payment.created_at at time zone 'America/Argentina/Buenos_Aires')::date;

  select exists(
    select 1 from public.caja_cierres
    where business_id = p_business_id
      and branch_id is not distinct from v_payment.branch_id
      and fecha = v_sale_date
      and estado in ('cerrada', 'reabierta')
  ) into v_is_closed;

  select * into v_commission from public.commission_records where sale_id = p_payment_id;
  select * into v_tip from public.tip_records where sale_id = p_payment_id;

  if not v_is_closed then
    if v_commission.id is not null and v_commission.settlement_run_id is not null then
      raise exception 'Esta venta ya fue liquidada — no se puede corregir directamente. Anulá la venta y cargá una nueva si hace falta.';
    end if;
    if v_tip.id is not null and v_tip.settlement_run_id is not null then
      raise exception 'La propina de esta venta ya fue liquidada — no se puede corregir directamente.';
    end if;

    -- collected_amount acompaña al total: un cobro 'cobrado' se cobró completo,
    -- así que queda igual al nuevo total (antes se dejaba el viejo y, al BAJAR
    -- el monto, violaba payments_collected_amount_range). Un pago pendiente o
    -- parcial nunca puede tener cobrado más que el nuevo total.
    update public.payments
      set total = v_final_total,
          amount = v_final_total,
          discount = v_final_discount,
          tip_amount = v_final_tip,
          method = v_final_method,
          payment_method = v_final_method,
          fee_amount = v_new_fee,
          net_amount = case
            when v_payment.net_amount is null and v_new_fee = 0 then null
            else v_final_total - v_new_fee
          end,
          fee_pct = case when v_new_fee = 0 then null else v_payment.fee_pct end,
          collected_amount = case
            when status = 'cobrado' then v_final_total
            else least(coalesce(collected_amount, 0), v_final_total)
          end
      where id = p_payment_id;

    if p_new_commission_amount is not null then
      if p_new_commission_amount < 0 then
        raise exception 'La comisión no puede ser negativa';
      end if;
      if v_commission.id is not null then
        -- amount_services/amount_products acompañan al nuevo importe (se
        -- reparten en la misma proporción que tenían): el check
        -- commission_records_split_matches_amount exige que sumen el total.
        update public.commission_records
          set amount = p_new_commission_amount,
              paid_amount = least(paid_amount, p_new_commission_amount),
              amount_services = case
                when amount_services is null or amount_products is null then amount_services
                when amount > 0 then round(p_new_commission_amount * amount_services / amount, 2)
                else p_new_commission_amount
              end,
              amount_products = case
                when amount_services is null or amount_products is null then amount_products
                when amount > 0 then p_new_commission_amount - round(p_new_commission_amount * amount_services / amount, 2)
                else 0
              end
          where id = v_commission.id;
      elsif p_new_commission_amount > 0 and v_payment.employee_id is not null then
        insert into public.commission_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, p_new_commission_amount,
          v_sale_date, v_payment.created_at
        );
      end if;
    end if;

    if p_new_tip is not null then
      if v_tip.id is not null then
        update public.tip_records
          set amount = v_final_tip,
              paid_amount = least(paid_amount, v_final_tip)
          where id = v_tip.id;
      elsif v_final_tip > 0 and v_payment.employee_id is not null then
        insert into public.tip_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, v_final_tip,
          v_sale_date, v_payment.created_at
        );
      end if;
    end if;

    -- Venta pendiente/parcial cuyo cobrado ya alcanza el nuevo total: queda cobrada y se
    -- habilita el resto de la comisión y la propina (mismo criterio que collect_pending_payment).
    if v_payment.status in ('pendiente', 'parcial')
       and v_final_total > 0
       and least(coalesce(v_payment.collected_amount, 0), v_final_total) >= v_final_total - 0.004 then
      update public.payments
        set status = 'cobrado',
            collected_amount = v_final_total
        where id = p_payment_id;

      select id into v_last_collection
        from public.payment_collections
        where payment_id = p_payment_id
        order by collected_at desc
        limit 1;

      select * into v_commission from public.commission_records where sale_id = p_payment_id;
      if v_commission.id is not null then
        v_increment := v_commission.amount - v_commission.paid_amount;
        if v_increment > 0.004 then
          if v_last_collection is not null then
            insert into public.commission_collection_events (
              business_id, commission_record_id, payment_collection_id, amount, collected_at
            ) values (p_business_id, v_commission.id, v_last_collection, v_increment, now());
          end if;
          update public.commission_records
            set paid_amount = v_commission.amount,
                status = 'paid'
            where id = v_commission.id;
        end if;
      end if;

      select * into v_tip from public.tip_records where sale_id = p_payment_id;
      if v_tip.id is not null then
        v_increment := v_tip.amount - v_tip.paid_amount;
        if v_increment > 0.004 then
          if v_last_collection is not null then
            insert into public.tip_collection_events (
              business_id, tip_record_id, payment_collection_id, amount, collected_at
            ) values (p_business_id, v_tip.id, v_last_collection, v_increment, now());
          end if;
          update public.tip_records
            set paid_amount = v_tip.amount,
                status = 'paid'
            where id = v_tip.id;
        end if;
      end if;
    end if;

    v_impact_note := 'Venta todavía abierta — se actualizó directo (monto/comisión/propina ya reflejados en caja).';

    insert into public.payment_authorization_log (
      business_id, payment_id, action_type, reason, performed_by, performed_by_name,
      authorized_by_name, impact_note, before_snapshot, after_snapshot
    ) values (
      p_business_id, p_payment_id, 'correction', trim(p_reason), auth.uid(), v_caller_name,
      nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
      jsonb_build_object(
        'total', coalesce(v_payment.total, v_payment.amount), 'discount', v_payment.discount,
        'tip_amount', v_payment.tip_amount, 'method', coalesce(v_payment.method, v_payment.payment_method),
        'commission_amount', v_commission.amount,
        'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
        'employee_id', v_payment.employee_id, 'employee_name', v_employee_name
      ),
      jsonb_build_object(
        'total', v_final_total, 'discount', v_final_discount, 'tip_amount', v_final_tip,
        'method', v_final_method, 'commission_amount', p_new_commission_amount
      )
    );

    return query select null::uuid, false;
  else
    v_delta_total := v_final_total - v_eff_total;
    v_delta_tip := v_final_tip - v_eff_tip;

    -- Comisión vigente: la de la venta y sus correcciones, menos las bajas por corrección.
    select coalesce(sum(r.amount), 0) into v_eff_commission
      from public.commission_records r
     where r.business_id = p_business_id
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id));
    v_eff_commission := v_eff_commission - coalesce((
      select sum(case when q.kind = 'deduccion' then q.commission_amount else -q.commission_amount end)
        from public.commission_adjustment_queue q
       where q.business_id = p_business_id and q.sale_id = p_payment_id and q.concepto = 'comision' and q.origen = 'correccion'), 0);
    v_delta_commission := case
      when p_new_commission_amount is null then null
      else p_new_commission_amount - v_eff_commission
    end;
    if p_new_commission_amount is not null and p_new_commission_amount < 0 then
      raise exception 'La comisión no puede ser negativa';
    end if;

    -- Nada cambia respecto de lo vigente: no se registra un ajuste vacío (corregir dos veces igual no duplica).
    if abs(v_delta_total) <= 0.004 and abs(v_delta_tip) <= 0.004 and abs(v_delta_fee) <= 0.004
       and (v_delta_commission is null or abs(v_delta_commission) <= 0.004)
       and v_final_method is not distinct from coalesce(v_payment.method, v_payment.payment_method) then
      raise exception 'No hay diferencias para corregir: la venta ya tiene esos valores';
    end if;

    -- Registro de corrección con la diferencia (puede ser negativa); el original y el cierre no se tocan.
    insert into public.payments (
      business_id, branch_id, employee_id, client_id, client_name, service_name,
      amount, total, tip_amount, method, payment_method, charge_type, status,
      collected_amount, charged_at, created_at, charged_by, observations,
      adjustment_of_payment_id, fee_amount
    ) values (
      p_business_id, v_payment.branch_id, v_payment.employee_id, v_payment.client_id, v_payment.client_name,
      'Ajuste — ' || coalesce(v_payment.service_name, 'venta'),
      v_delta_total, v_delta_total, v_delta_tip, v_final_method, v_final_method,
      coalesce(v_payment.charge_type, 'caja'), 'cobrado',
      v_delta_total, now(), now(), auth.uid(),
      '[AJUSTE] Corrección de venta del ' || to_char(v_sale_date, 'DD/MM/YYYY') || ' — ' || trim(p_reason),
      p_payment_id, v_delta_fee
    ) returning id into v_adjustment_id;

    -- Comisión: sube → registro nuevo en la corrección; baja → descuento en la próxima liquidación.
    if v_delta_commission is not null and abs(v_delta_commission) > 0.004 and v_payment.employee_id is not null then
      if v_delta_commission > 0 then
        insert into public.commission_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, v_adjustment_id, v_delta_commission, now()::date, now()
        );
      else
        insert into public.commission_adjustment_queue (
          business_id, professional_id, sale_id, commission_amount, reason, kind, concepto, origen
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, abs(v_delta_commission),
          'Corrección de venta de día cerrado (baja la comisión) — ' || trim(p_reason), 'deduccion', 'comision', 'correccion'
        );
      end if;
    end if;

    -- Propina: igual que la comisión (antes, una propina que subía no le llegaba al profesional).
    select coalesce((select t.professional_id from public.tip_records t where t.sale_id = p_payment_id limit 1), v_payment.employee_id)
      into v_prof;
    if abs(v_delta_tip) > 0.004 and v_prof is not null then
      if v_delta_tip > 0 then
        insert into public.tip_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_prof, v_adjustment_id, v_delta_tip, now()::date, now()
        );
      else
        insert into public.commission_adjustment_queue (
          business_id, professional_id, sale_id, commission_amount, reason, kind, concepto, origen
        ) values (
          p_business_id, v_prof, p_payment_id, abs(v_delta_tip),
          'Corrección de venta de día cerrado (baja la propina) — ' || trim(p_reason), 'deduccion', 'propina', 'correccion'
        );
      end if;
    end if;

    v_impact_note := 'Día ya cerrado — no se tocó el cierre original. Se registró un ajuste de '
      || case when v_delta_total < 0 then '-$' else '$' end || to_char(abs(v_delta_total), 'FM999G999G999')
      || case when abs(v_delta_tip) > 0.004
           then ' (propina ' || case when v_delta_tip < 0 then '-$' else '+$' end || to_char(abs(v_delta_tip), 'FM999G999G999') || ')'
           else '' end
      || ' visible hoy en Movimientos de caja.'
      || case when v_delta_commission is not null and v_delta_commission < -0.004
           then ' La baja de comisión ($' || to_char(abs(v_delta_commission), 'FM999G999G999') || ') queda pendiente de aplicar en la próxima liquidación.'
           else '' end
      || case when v_delta_tip < -0.004
           then ' La baja de propina ($' || to_char(abs(v_delta_tip), 'FM999G999G999') || ') queda pendiente de aplicar en la próxima liquidación.'
           else '' end;

    insert into public.payment_authorization_log (
      business_id, payment_id, action_type, reason, performed_by, performed_by_name,
      authorized_by_name, impact_note, before_snapshot, after_snapshot, adjustment_payment_id
    ) values (
      p_business_id, p_payment_id, 'correction', trim(p_reason), auth.uid(), v_caller_name,
      nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
      jsonb_build_object(
        'total', coalesce(v_payment.total, v_payment.amount), 'tip_amount', v_payment.tip_amount,
        'method', coalesce(v_payment.method, v_payment.payment_method), 'commission_amount', v_commission.amount,
        'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
        'employee_id', v_payment.employee_id, 'employee_name', v_employee_name
      ),
      jsonb_build_object(
        'delta_total', v_delta_total, 'delta_tip', v_delta_tip, 'delta_commission', v_delta_commission,
        'new_method', v_final_method
      ),
      v_adjustment_id
    );

    return query select v_adjustment_id, true;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_settlement_run(p_business_id uuid, p_professional_id uuid, p_adjustment_items jsonb, p_deduction_items jsonb, p_prepared_by uuid, p_prepared_by_name text, p_cutoff_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS settlement_runs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_caller_business uuid;
  v_previous_run public.settlement_runs;
  v_cutoff_at timestamptz := coalesce(p_cutoff_at, now());
  v_cutoff_date date := (coalesce(p_cutoff_at, now()) at time zone 'America/Argentina/Buenos_Aires')::date;
  v_period_start date;
  v_period_start_at timestamptz;
  v_previous_balance numeric := 0;
  v_previous_advance_debt numeric := 0;
  v_carried numeric := 0;
  v_status text := 'pendiente';
  v_new_commissions numeric := 0;
  v_new_commissions_services numeric := 0;
  v_new_commissions_products numeric := 0;
  v_recovered_commissions numeric := 0;
  v_new_tips numeric := 0;
  v_recovered_tips numeric := 0;
  v_service_count int := 0;
  v_total_sold numeric := 0;
  v_adjustment_items jsonb := coalesce(p_adjustment_items, '[]'::jsonb);
  v_deduction_items jsonb := coalesce(p_deduction_items, '[]'::jsonb);
  v_adjustments numeric := 0;
  v_deductions numeric := 0;
  v_advances numeric := 0;
  v_item jsonb;
  v_item_amount numeric;
  v_total numeric;
  v_run_number int;
  v_run public.settlement_runs;
  v_professional_name text;
  v_adjustment_movement public.business_movements;
  v_deduction_movement public.business_movements;
  v_queue_row public.commission_adjustment_queue;
  v_queue_deduction numeric := 0;
  v_queue_credito numeric := 0;
  v_available_for_deduction numeric;
  v_applied_queue_ids uuid[] := array[]::uuid[];
  v_dep record;
  v_applied_deposit_ids uuid[] := array[]::uuid[];
  v_branch_id uuid;
  v_pending_cierres text;
  v_presentismo_adjustment numeric := 0;
  v_presentismo_items jsonb := '[]'::jsonb;
begin
  if p_prepared_by is distinct from auth.uid() then
    raise exception 'prepared_by debe ser el usuario autenticado';
  end if;

  if v_cutoff_at > now() then
    raise exception 'La fecha de corte no puede ser futura';
  end if;

  select p.role, p.business_id into v_role, v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  if v_role = 'profesional' then
    raise exception 'Un profesional no puede preparar sus propias liquidaciones';
  end if;

  select e.full_name, e.branch_id into v_professional_name, v_branch_id
  from public.employees e where e.id = p_professional_id;

  for v_item in select * from jsonb_array_elements(v_adjustment_items)
  loop
    v_item_amount := coalesce((v_item->>'amount')::numeric, 0);
    if v_item_amount < 0 then
      raise exception 'El importe de un ajuste no puede ser negativo';
    end if;
    if v_item_amount > 0 and coalesce(trim(v_item->>'reason'), '') = '' then
      raise exception 'Cada ajuste con importe mayor a $0 necesita un motivo';
    end if;
    v_adjustments := v_adjustments + v_item_amount;
  end loop;

  for v_item in select * from jsonb_array_elements(v_deduction_items)
  loop
    v_item_amount := coalesce((v_item->>'amount')::numeric, 0);
    if v_item_amount < 0 then
      raise exception 'El importe de una deducción no puede ser negativo';
    end if;
    if v_item_amount > 0 and coalesce(trim(v_item->>'reason'), '') = '' then
      raise exception 'Cada deducción con importe mayor a $0 necesita un motivo';
    end if;
    v_deductions := v_deductions + v_item_amount;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text, 0));

  select * into v_previous_run
  from public.settlement_runs
  where business_id = p_business_id and professional_id = p_professional_id
  order by cutoff_date desc, created_at desc
  limit 1;

  if found then
    if v_cutoff_at <= v_previous_run.prepared_at then
      raise exception 'La fecha de corte no puede ser anterior al inicio del período actual';
    end if;
    v_previous_balance := greatest(v_previous_run.total_to_settle - v_previous_run.amount_paid, 0);
    -- Saldo de adelantos que la liquidación anterior dejó para descontar en esta.
    v_previous_advance_debt := coalesce(v_previous_run.advance_balance_carried, 0);
    v_period_start_at := v_previous_run.prepared_at;
    v_period_start := v_period_start_at::date;
  end if;

  -- Bloqueo: ninguna liquidación DEFINITIVA puede prepararse si existe
  -- alguna caja pendiente de cierre dentro del período que esta liquidación
  -- va a cubrir (desde el fin del período anterior de ESTE profesional, o
  -- "siempre" si es su primera liquidación, hasta la fecha de corte
  -- elegida). Mismo criterio de "pendiente" que usa la UI para el aviso
  -- ("Fechas pendientes: ..."), get_pending_cierres_in_period — nunca un
  -- criterio inventado acá. Días sin actividad real (no correspondía abrir
  -- caja) y días ya cerrados (sin importar si después se reabrieron y se
  -- volvieron a cerrar) nunca entran en esta lista. Si una caja se reabre
  -- ANTES de la próxima liquidación que la incluya, vuelve a bloquear
  -- (get_pending_cierres_in_period usa is_caja_closed_now, que sí detecta
  -- una reapertura sin volver a cerrar). No aplica a adelantos
  -- (register_professional_advance no pasa por acá).
  select string_agg(to_char(fecha, 'DD/MM/YYYY'), ', ' order by fecha)
    into v_pending_cierres
  from public.get_pending_cierres_in_period(
    p_business_id, v_branch_id,
    coalesce(v_period_start_at::date, public.first_unsettled_date(p_business_id, p_professional_id), '2000-01-01'::date),
    v_cutoff_date
  );
  if v_pending_cierres is not null then
    raise exception 'No se puede realizar la liquidación: existen cajas pendientes de cierre dentro del período seleccionado (%).', v_pending_cierres;
  end if;

  -- Comisiones NORMALES — ventana por pm.created_at (fecha de la venta),
  -- excluyendo CUALQUIER venta pendiente/parcial (sin importar si ya tiene
  -- algún cobro registrado o no) Y cualquier venta que haya pasado alguna
  -- vez por el flujo de pendientes (not exists payment_collections — una
  -- vez cobrada del todo por ese camino, su comisión siempre sale de
  -- commission_collection_events, nunca reingresa acá).
  select coalesce(count(*), 0),
         coalesce(sum(coalesce(cr.amount_services, cr.amount)), 0),
         coalesce(sum(coalesce(cr.amount_products, 0)), 0)
    into v_service_count, v_new_commissions_services, v_new_commissions_products
  from public.commission_records cr
  join public.payments pm on pm.id = cr.sale_id
  where cr.business_id = p_business_id
    and cr.professional_id = p_professional_id
    and cr.settlement_run_id is null
    and (v_period_start_at is null or pm.created_at > v_period_start_at)
    and pm.created_at <= v_cutoff_at
    and cr.pending_amount > 0
    and pm.status not in ('pendiente', 'parcial')
    and not exists (
      select 1 from public.payment_collections pc where pc.payment_id = cr.sale_id
    );
  v_new_commissions := v_new_commissions_services + v_new_commissions_products;

  -- Comisiones RECUPERADAS — sin cambios respecto de 20261023050000.
  select coalesce(sum(cce.amount), 0)
    into v_recovered_commissions
  from public.commission_collection_events cce
  join public.commission_records cr on cr.id = cce.commission_record_id
  where cr.business_id = p_business_id
    and cr.professional_id = p_professional_id
    and cce.settlement_run_id is null
    and (v_period_start_at is null or cce.collected_at > v_period_start_at)
    and cce.collected_at <= v_cutoff_at;

  -- Propinas NORMALES — misma exclusión que comisiones normales.
  select coalesce(sum(tr.pending_amount), 0)
    into v_new_tips
  from public.tip_records tr
  join public.payments pm on pm.id = tr.sale_id
  where tr.business_id = p_business_id
    and tr.professional_id = p_professional_id
    and tr.settlement_run_id is null
    and (v_period_start_at is null or pm.created_at > v_period_start_at)
    and pm.created_at <= v_cutoff_at
    and tr.pending_amount > 0
    and pm.status not in ('pendiente', 'parcial')
    and not exists (
      select 1 from public.payment_collections pc where pc.payment_id = tr.sale_id
    );

  -- Propinas RECUPERADAS — sin cambios.
  select coalesce(sum(tce.amount), 0)
    into v_recovered_tips
  from public.tip_collection_events tce
  join public.tip_records tr on tr.id = tce.tip_record_id
  where tr.business_id = p_business_id
    and tr.professional_id = p_professional_id
    and tce.settlement_run_id is null
    and (v_period_start_at is null or tce.collected_at > v_period_start_at)
    and tce.collected_at <= v_cutoff_at;

  select coalesce(sum(coalesce(pm.total, pm.amount, 0)), 0)
    into v_total_sold
  from public.commission_records cr
  join public.payments pm on pm.id = cr.sale_id
  where cr.business_id = p_business_id
    and cr.professional_id = p_professional_id
    and cr.settlement_run_id is null
    and (v_period_start_at is null or pm.created_at > v_period_start_at)
    and pm.created_at <= v_cutoff_at;

  -- Correcciones de días cerrados sin comisión propia (por ejemplo, una baja): su diferencia también es venta del
  -- período (las que tienen comisión ya entraron arriba).
  v_total_sold := v_total_sold + coalesce((
    select sum(coalesce(pm.total, pm.amount, 0))
      from public.payments pm
     where pm.business_id = p_business_id
       and pm.employee_id = p_professional_id
       and pm.adjustment_of_payment_id is not null
       and pm.status not in ('anulado', 'reembolsado')
       and not exists (select 1 from public.commission_records cr where cr.sale_id = pm.id)
       and (v_period_start_at is null or pm.created_at > v_period_start_at)
       and pm.created_at <= v_cutoff_at), 0);

  -- "Liquidar hasta" decide por coalesce(display_date, advanced_at) — ver
  -- 20261028170000_professional_advances_display_date.sql. Sin
  -- display_date (NULL, el caso de siempre), es exactamente advanced_at.
  select coalesce(sum(amount), 0) into v_advances
  from public.professional_advances
  where business_id = p_business_id
    and professional_id = p_professional_id
    and settlement_run_id is null
    and coalesce(display_date, advanced_at) <= v_cutoff_at;

  -- "Venta anulada" — créditos pendientes (venta restablecida cuya
  -- deducción ya estaba compensada): siempre se aplican completos, en
  -- orden — sumar plata a favor del profesional nunca puede dejar el
  -- total en negativo, así que no hace falta ningún tope acá.
  for v_queue_row in
    select * from public.commission_adjustment_queue
    where business_id = p_business_id
      and professional_id = p_professional_id
      and applied_settlement_run_id is null
      and created_at <= v_cutoff_at
      and kind = 'credito'
    order by created_at asc
  loop
    v_queue_credito := v_queue_credito + v_queue_row.commission_amount;
    v_adjustment_items := v_adjustment_items || jsonb_build_object(
      'amount', v_queue_row.commission_amount,
      'reason', v_queue_row.reason,
      'sale_id', v_queue_row.sale_id,
      'commission_adjustment_queue_id', v_queue_row.id
    );
    v_applied_queue_ids := v_applied_queue_ids || v_queue_row.id;
  end loop;
  v_adjustments := v_adjustments + v_queue_credito;

  -- Señas retenidas por inasistencia: la parte del profesional entra a su liquidación como un
  -- adicional que dice "Seña retenida – cliente – servicio" (antes se pagaba aparte, con un retiro
  -- de caja). Solo las ya decididas y todavía sin pagar ni liquidar.
  for v_dep in
    select d.id, d.retained_prof_amount, ap.client_name, ap.service_name
    from public.appointment_deposits d
    join public.appointments ap on ap.id = d.appointment_id
    where d.business_id = p_business_id
      and ap.employee_id = p_professional_id
      and d.status = 'retained'
      and coalesce(d.retained_prof_amount, 0) > 0
      and d.prof_share_paid_at is null
      and d.prof_share_settlement_run_id is null
      and coalesce(d.decided_at, now()) <= v_cutoff_at
    order by d.decided_at asc
  loop
    v_adjustment_items := v_adjustment_items || jsonb_build_object(
      'amount', v_dep.retained_prof_amount,
      'reason', 'Seña retenida – ' || coalesce(nullif(trim(v_dep.client_name), ''), 'cliente')
                || coalesce(' – ' || nullif(trim(v_dep.service_name), ''), ''),
      'deposit_id', v_dep.id
    );
    v_adjustments := v_adjustments + v_dep.retained_prof_amount;
    v_applied_deposit_ids := v_applied_deposit_ids || v_dep.id;
  end loop;

  -- Presentismo pendiente de absorber (ver migración 20261029080000):
  -- neto de attendance_confirmations.discount_amount_applied dentro del
  -- mismo período que las comisiones (ventana por ac.date, igual criterio
  -- que pm.created_at arriba), sin settlement_run_id todavía. Positivo =
  -- descuento neto (resta); negativo = ajuste a favor neto (suma, ya que
  -- se RESTA v_presentismo_adjustment más abajo). Solo entran filas con
  -- impacto real (<> 0) al total/detalle — las "a tiempo, $0" no suman ni
  -- restan nada, pero igual se marcan como absorbidas más abajo para que
  -- no queden flotando en Movimientos para siempre.
  select coalesce(sum(ac.discount_amount_applied), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'date', ac.date, 'status', ac.status, 'late_minutes', ac.late_minutes,
           'discount_amount_applied', ac.discount_amount_applied,
           'penalty_overridden', ac.penalty_overridden
         ) order by ac.date), '[]'::jsonb)
    into v_presentismo_adjustment, v_presentismo_items
  from public.attendance_confirmations ac
  where ac.business_id = p_business_id
    and ac.employee_id = p_professional_id
    and ac.settlement_run_id is null
    and (v_period_start is null or ac.date > v_period_start)
    and ac.date <= v_cutoff_date
    and ac.discount_amount_applied <> 0;

  -- "Venta anulada" — deducciones pendientes (comisión ya pagada de una
  -- venta que se anuló después): se aplican en orden cronológico, cada una
  -- COMPLETA, solo mientras entre en lo disponible hasta ese momento
  -- (previousBalance + comisiones/propinas nuevas y recuperadas + ajustes
  -- — incluido el crédito de arriba — menos deducciones manuales,
  -- adelantos y presentismo). La primera que no entra, y todas las que
  -- vengan después en orden, quedan pendientes tal cual estaban — nunca se
  -- aplica una deducción a medias, nunca se genera un total negativo por
  -- esto (caso real: Franco, $9.000 pendientes sin comisión nueva que los
  -- cubra — antes esto hacía fallar la función entera con una excepción).
  v_available_for_deduction := v_previous_balance + v_new_commissions + v_recovered_commissions
    + v_new_tips + v_recovered_tips + v_adjustments - v_deductions - v_advances - v_presentismo_adjustment
    - v_previous_advance_debt;

  for v_queue_row in
    select * from public.commission_adjustment_queue
    where business_id = p_business_id
      and professional_id = p_professional_id
      and applied_settlement_run_id is null
      and created_at <= v_cutoff_at
      and kind = 'deduccion'
    order by created_at asc
  loop
    exit when v_queue_row.commission_amount > v_available_for_deduction;
    v_queue_deduction := v_queue_deduction + v_queue_row.commission_amount;
    v_available_for_deduction := v_available_for_deduction - v_queue_row.commission_amount;
    v_deduction_items := v_deduction_items || jsonb_build_object(
      'amount', v_queue_row.commission_amount,
      'reason', v_queue_row.reason,
      'sale_id', v_queue_row.sale_id,
      'commission_adjustment_queue_id', v_queue_row.id
    );
    v_applied_queue_ids := v_applied_queue_ids || v_queue_row.id;
  end loop;
  v_deductions := v_deductions + v_queue_deduction;

  v_total := v_previous_balance + v_new_commissions + v_recovered_commissions
             + v_new_tips + v_recovered_tips + v_adjustments - v_deductions - v_advances - v_presentismo_adjustment
             - v_previous_advance_debt;
  -- Los adelantos (y el saldo anterior) superan lo generado: no se paga nada, la liquidación se
  -- cierra con $0 y el sobrante se traslada para descontarlo en la próxima. Sin movimiento de caja.
  if v_total < 0 then
    v_carried := -v_total;
    v_total := 0;
    v_status := 'pagada';
  end if;

  select greatest(coalesce(max(run_number), 0) + 1, 100) into v_run_number
  from public.settlement_runs
  where business_id = p_business_id;

  insert into public.settlement_runs (
    business_id, professional_id, professional_name, run_number, cutoff_date, prepared_at,
    period_start, period_start_at,
    previous_settlement_run_id,
    previous_balance, new_commissions, new_commissions_services, new_commissions_products,
    recovered_commissions, new_tips, recovered_tips,
    adjustments, deductions, adjustment_items, deduction_items, advances,
    presentismo_adjustment, presentismo_items,
    total_to_settle, advance_balance_carried,
    service_count, total_sold, status, prepared_by, prepared_by_name
  ) values (
    p_business_id, p_professional_id, v_professional_name, v_run_number, v_cutoff_date, v_cutoff_at,
    v_period_start, v_period_start_at,
    v_previous_run.id,
    v_previous_balance, v_new_commissions, v_new_commissions_services, v_new_commissions_products,
    v_recovered_commissions, v_new_tips, v_recovered_tips,
    v_adjustments, v_deductions, v_adjustment_items, v_deduction_items, v_advances,
    v_presentismo_adjustment, v_presentismo_items,
    v_total, v_carried,
    v_service_count, v_total_sold, v_status, p_prepared_by, p_prepared_by_name
  ) returning * into v_run;

  if v_adjustments > 0 then
    select * into v_adjustment_movement from public.next_business_movement_number(
      p_business_id, 'ajuste', p_professional_id, v_adjustments, v_cutoff_at
    );
    v_run.adjustment_movement_number := v_adjustment_movement.movement_number;
    v_run.adjustment_movement_id := v_adjustment_movement.id;
  end if;

  if v_deductions > 0 then
    select * into v_deduction_movement from public.next_business_movement_number(
      p_business_id, 'deduccion', p_professional_id, v_deductions, v_cutoff_at
    );
    v_run.deduction_movement_number := v_deduction_movement.movement_number;
    v_run.deduction_movement_id := v_deduction_movement.id;
  end if;

  if v_adjustments > 0 or v_deductions > 0 then
    update public.settlement_runs
      set adjustment_movement_number = v_run.adjustment_movement_number,
          adjustment_movement_id = v_run.adjustment_movement_id,
          deduction_movement_number = v_run.deduction_movement_number,
          deduction_movement_id = v_run.deduction_movement_id
      where id = v_run.id;
  end if;

  -- Bloquea cada comisión NORMAL — misma exclusión que el sweep de arriba.
  update public.commission_records cr
    set settlement_run_id = v_run.id,
        snapshot_client_name = pm.client_name,
        snapshot_service_name = pm.service_name,
        snapshot_sale_total = coalesce(pm.total, pm.amount),
        snapshot_payment_method = coalesce(pm.method, pm.payment_method)
    from public.payments pm
    where pm.id = cr.sale_id
      and cr.business_id = p_business_id
      and cr.professional_id = p_professional_id
      and cr.settlement_run_id is null
      and (v_period_start_at is null or pm.created_at > v_period_start_at)
      and pm.created_at <= v_cutoff_at
      and pm.status not in ('pendiente', 'parcial')
      and not exists (
        select 1 from public.payment_collections pc where pc.payment_id = cr.sale_id
      );

  -- Mismo bloqueo para las propinas normales.
  update public.tip_records tr
    set settlement_run_id = v_run.id
    from public.payments pm
    where pm.id = tr.sale_id
      and tr.business_id = p_business_id
      and tr.professional_id = p_professional_id
      and tr.settlement_run_id is null
      and (v_period_start_at is null or pm.created_at > v_period_start_at)
      and pm.created_at <= v_cutoff_at
      and pm.status not in ('pendiente', 'parcial')
      and not exists (
        select 1 from public.payment_collections pc where pc.payment_id = tr.sale_id
      );

  update public.commission_collection_events cce
    set settlement_run_id = v_run.id
    from public.commission_records cr
    where cr.id = cce.commission_record_id
      and cr.business_id = p_business_id
      and cr.professional_id = p_professional_id
      and cce.settlement_run_id is null
      and (v_period_start_at is null or cce.collected_at > v_period_start_at)
      and cce.collected_at <= v_cutoff_at;

  update public.tip_collection_events tce
    set settlement_run_id = v_run.id
    from public.tip_records tr
    where tr.id = tce.tip_record_id
      and tr.business_id = p_business_id
      and tr.professional_id = p_professional_id
      and tce.settlement_run_id is null
      and (v_period_start_at is null or tce.collected_at > v_period_start_at)
      and tce.collected_at <= v_cutoff_at;

  -- Bloquea cada adelanto absorbido en ESTA liquidación — mismo criterio
  -- de corte que el SELECT de arriba (coalesce(display_date, advanced_at)),
  -- nunca "todo lo pendiente": un adelanto con fecha (real o de
  -- visualización) posterior al corte elegido queda sin tocar, disponible
  -- para la próxima liquidación.
  update public.professional_advances
    set settlement_run_id = v_run.id
    where business_id = p_business_id
      and professional_id = p_professional_id
      and settlement_run_id is null
      and coalesce(display_date, advanced_at) <= v_cutoff_at;

  -- Bloquea TODAS las confirmaciones de presentismo del período absorbido
  -- (mismo rango exacto que la suma de arriba) — incluidas las de $0
  -- ("a tiempo", sin impacto económico), para que no queden flotando en
  -- Movimientos para siempre una vez que ya se liquidó ese período. El
  -- fichaje original (work_sessions) y el historial de auditoría
  -- (attendance_adjustments) nunca se tocan acá — solo se marca QUÉ
  -- liquidación absorbió esta confirmación, el dato en sí queda igual.
  update public.attendance_confirmations ac
    set settlement_run_id = v_run.id
    where ac.business_id = p_business_id
      and ac.employee_id = p_professional_id
      and ac.settlement_run_id is null
      and (v_period_start is null or ac.date > v_period_start)
      and ac.date <= v_cutoff_date;

  -- "Venta anulada" (deducción o crédito): recién ACA, con el run ya
  -- creado y su monto ya adentro de total_to_settle, pasa de "pendiente"
  -- a "compensado" — pero SOLO las filas que de verdad se aplicaron
  -- (v_applied_queue_ids), nunca "todo lo pendiente" — lo que no entró
  -- por falta de margen sigue, de verdad, pendiente para la próxima vez.
  if array_length(v_applied_queue_ids, 1) > 0 then
    update public.commission_adjustment_queue
      set applied_settlement_run_id = v_run.id
      where id = any(v_applied_queue_ids);
  end if;

  -- Las señas retenidas absorbidas quedan atadas a esta liquidación (no se pagan dos veces).
  if array_length(v_applied_deposit_ids, 1) > 0 then
    update public.appointment_deposits
      set prof_share_settlement_run_id = v_run.id
      where id = any(v_applied_deposit_ids);
  end if;

  insert into public.settlement_run_sales (
    business_id, settlement_run_id, professional_id, sale_id, occurred_at,
    client_name, service_name, total, method,
    discount, original_amount, promotion_id, promotion_name, tip_amount,
    commission_amount, observations
  )
  select
    p_business_id, v_run.id, p_professional_id, pm.id, pm.created_at,
    pm.client_name, pm.service_name, coalesce(pm.total, pm.amount, 0), coalesce(pm.method, pm.payment_method),
    pm.discount, pm.original_amount, pm.promotion_id, pm.promotion_name, pm.tip_amount,
    coalesce(cr.amount, 0), pm.observations
  from public.payments pm
  left join public.commission_records cr on cr.sale_id = pm.id
  where pm.business_id = p_business_id
    and pm.employee_id = p_professional_id
    and (v_period_start_at is null or pm.created_at > v_period_start_at)
    and pm.created_at <= v_cutoff_at;

  return v_run;
end;
$function$;


-- ============================================================================
-- Clientes: una corrección de un cobro de día cerrado (registro de ajuste) suma su importe al gasto del
-- cliente, pero no cuenta como otra visita ni corre la fecha de la última visita (lista, grupos y conteos).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.clippr_clients_list_fast(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
   with pay as (
     select
       lower(btrim(client_name)) as name_key,
       coalesce(total, amount, 0)::numeric as amount,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day,
       -- Corrección de un cobro de día cerrado: suma su importe, pero no es otra visita.
       adjustment_of_payment_id is not null as es_ajuste
     from public.payments
     where business_id = p_business_id
       and (select public._clientes_acceso(p_business_id)) is not null
       and (p_branch_id is null or branch_id = p_branch_id)
       -- Historial que puede ver cada rol: socio/encargado/recepción solo de sus sucursales; profesional, sus atenciones.
       and (branch_id in (select unnest(public._clientes_mis_sucursales(p_business_id)))
            or employee_id in (select unnest(public._clientes_mis_profesionales(p_business_id)))
               and (select public._clientes_acceso(p_business_id)) = 'propios')
       and coalesce(status, '') not in ('anulado', 'reembolsado')
       and client_name is not null
       and btrim(client_name) <> ''
   ),
   per_client_pay as (
     select name_key,
            count(*) filter (where not es_ajuste)::bigint as visits,
            sum(amount)::numeric as spent,
            max(created_at) filter (where not es_ajuste) as last_visit
     from pay
     group by name_key
   ),
   days_distinct as (
     select distinct name_key, visit_day from pay where not es_ajuste
   ),
   gaps as (
     select name_key,
            row_number() over (partition by name_key order by visit_day) as rn,
            count(*) over (partition by name_key) as total_days,
            (visit_day - lag(visit_day) over (partition by name_key order by visit_day)) as gap_prev
     from days_distinct
   ),
   chains as (
     select name_key, rn, total_days,
            (gap_prev <= 15
             and lag(gap_prev) over (partition by name_key order by rn) <= 15
             and lag(gap_prev, 2) over (partition by name_key order by rn) <= 15) as chain4_end
     from gaps
   ),
   vip_calc as (
     select name_key,
            bool_or(coalesce(chain4_end, false)) as any4,
            bool_or(coalesce(chain4_end, false) and rn = total_days) as last4
     from chains
     group by name_key
   ),
   clients_filtered as (
     select id, full_name,
            case when (select public._clientes_acceso(p_business_id)) = 'propios' then null else phone end as phone,
            case when (select public._clientes_acceso(p_business_id)) = 'propios' then null else email end as email,
            created_at, business_id,
            lower(btrim(full_name)) as name_key
     from public.clients
     where business_id = p_business_id
       and public._cliente_en_sucursal(id, branch_id, p_branch_id)
       and id in (select public._clientes_ids(p_business_id, true))
       and (
         coalesce(p_search, '') = ''
         or full_name ilike '%' || p_search || '%'
         -- El profesional no puede buscar por teléfono ni correo (no los ve).
         or ((select public._clientes_acceso(p_business_id)) <> 'propios' and (
              phone     ilike '%' || p_search || '%'
           or email     ilike '%' || p_search || '%'))
       )
   ),
   appt_match as (
     -- Turnos del cliente: por client_id, o (si el turno no tiene client_id) por nombre.
     -- Se separan en dos uniones para que cada una use un join por igualdad (antes un OR obligaba a
     -- comparar cada cliente contra cada turno).
     select cf.id as client_id, a.starts_at, a.status
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and a.client_id = cf.id
      and (p_branch_id is null or a.branch_id = p_branch_id)
     union all
     select cf.id as client_id, a.starts_at, a.status
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and a.client_id is null
      and lower(btrim(a.client_name)) = cf.name_key
      and (p_branch_id is null or a.branch_id = p_branch_id)
   ),
   appt_flags as (
     select
       m.client_id,
       bool_or(m.starts_at >= now() and m.status in ('pending', 'confirmed')) as has_upcoming_active,
       max(case when m.status = 'no_show' then m.starts_at end) as last_no_show_at
     from appt_match m
     group by m.client_id
   ),
   joined as (
     select
       cf.id, cf.full_name, cf.phone, cf.email, cf.created_at,
       coalesce(pc.visits, 0)::bigint as visits,
       coalesce(pc.spent, 0)::numeric as spent,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(vc.any4, false) as any4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from clients_filtered cf
     left join per_client_pay pc on pc.name_key = cf.name_key
     left join vip_calc vc on vc.name_key = cf.name_key
     left join appt_flags af on af.client_id = cf.id
   ),
   computed as (
     select j.*,
       (case when j.last_visit is null then null
             else floor(extract(epoch from (now() - j.last_visit)) / 86400)::int end) as last_visit_days,
       (case when j.last_no_show_at is null then null
             else floor(extract(epoch from (now() - j.last_no_show_at)) / 86400)::int end) as days_since_no_show,
       (case when j.last4 then 'vip'
             when j.any4  then 'ex_vip'
             else null end) as vip_tag
     from joined j
   ),
   with_status as (
     select c.*,
       (case
         when c.visits = 0 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.days_since_no_show is null then 'nuevo'
             when c.days_since_no_show <= 45 then 'nuevo'
             when c.days_since_no_show < 60 then 'inactivo'
             else 'perdido'
           end
         when c.visits = 1 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.last_visit_days <= 45 then 'nuevo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
         else
           case
             when c.vip_tag = 'vip' then 'vip'
             when c.has_upcoming_active then 'activo'
             when c.last_visit_days <= 45 then 'activo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
       end) as status
     from computed c
   ),
   final as (
     select ws.*
     from with_status ws
     where p_status is null
        or ws.status = p_status
   )
   select
     id, full_name, phone, email, created_at, visits, spent, last_visit,
     last_visit_days, status, vip_tag,
     count(*) over () as total_count
   from final
   order by
     case when p_sort = 'gasto'     then spent end desc nulls last,
     case when p_sort = 'recientes' then created_at end desc nulls last,
     case when p_sort = 'nombre'    then lower(full_name) end asc nulls last,
     lower(full_name) asc
   limit greatest(p_limit, 0)
   offset greatest(p_offset, 0);
 $function$;

CREATE OR REPLACE FUNCTION public.clippr_clients_list_rls(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE sql
 STABLE
AS $function$
   with pay as (
     select
       lower(btrim(client_name)) as name_key,
       coalesce(total, amount, 0)::numeric as amount,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day,
       -- Corrección de un cobro de día cerrado: suma su importe, pero no es otra visita.
       adjustment_of_payment_id is not null as es_ajuste
     from public.payments
     where business_id = p_business_id
       and (p_branch_id is null or branch_id = p_branch_id)
       and coalesce(status, '') not in ('anulado', 'reembolsado')
       and client_name is not null
       and btrim(client_name) <> ''
   ),
   per_client_pay as (
     select name_key,
            count(*) filter (where not es_ajuste)::bigint as visits,
            sum(amount)::numeric as spent,
            max(created_at) filter (where not es_ajuste) as last_visit
     from pay
     group by name_key
   ),
   days_distinct as (
     select distinct name_key, visit_day from pay where not es_ajuste
   ),
   gaps as (
     select name_key,
            row_number() over (partition by name_key order by visit_day) as rn,
            count(*) over (partition by name_key) as total_days,
            (visit_day - lag(visit_day) over (partition by name_key order by visit_day)) as gap_prev
     from days_distinct
   ),
   chains as (
     select name_key, rn, total_days,
            (gap_prev <= 15
             and lag(gap_prev) over (partition by name_key order by rn) <= 15
             and lag(gap_prev, 2) over (partition by name_key order by rn) <= 15) as chain4_end
     from gaps
   ),
   vip_calc as (
     select name_key,
            bool_or(coalesce(chain4_end, false)) as any4,
            bool_or(coalesce(chain4_end, false) and rn = total_days) as last4
     from chains
     group by name_key
   ),
   clients_filtered as (
     select id, full_name, phone, email, created_at, business_id,
            lower(btrim(full_name)) as name_key
     from public.clients
     where business_id = p_business_id
       and public._cliente_en_sucursal(id, branch_id, p_branch_id)
       and (
         coalesce(p_search, '') = ''
         or full_name ilike '%' || p_search || '%'
         or phone     ilike '%' || p_search || '%'
         or email     ilike '%' || p_search || '%'
       )
   ),
   appt_flags as (
     select
       cf.id as client_id,
       bool_or(a.starts_at >= now() and a.status in ('pending', 'confirmed')) as has_upcoming_active,
       max(case when a.status = 'no_show' then a.starts_at end) as last_no_show_at
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and (
           a.client_id = cf.id
           or (a.client_id is null and lower(btrim(a.client_name)) = cf.name_key)
          )
      and (p_branch_id is null or a.branch_id = p_branch_id)
     group by cf.id
   ),
   joined as (
     select
       cf.id, cf.full_name, cf.phone, cf.email, cf.created_at,
       coalesce(pc.visits, 0)::bigint as visits,
       coalesce(pc.spent, 0)::numeric as spent,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(vc.any4, false) as any4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from clients_filtered cf
     left join per_client_pay pc on pc.name_key = cf.name_key
     left join vip_calc vc on vc.name_key = cf.name_key
     left join appt_flags af on af.client_id = cf.id
   ),
   computed as (
     select j.*,
       (case when j.last_visit is null then null
             else floor(extract(epoch from (now() - j.last_visit)) / 86400)::int end) as last_visit_days,
       (case when j.last_no_show_at is null then null
             else floor(extract(epoch from (now() - j.last_no_show_at)) / 86400)::int end) as days_since_no_show,
       (case when j.last4 then 'vip'
             when j.any4  then 'ex_vip'
             else null end) as vip_tag
     from joined j
   ),
   with_status as (
     select c.*,
       (case
         when c.visits = 0 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.days_since_no_show is null then 'nuevo'
             when c.days_since_no_show <= 45 then 'nuevo'
             when c.days_since_no_show < 60 then 'inactivo'
             else 'perdido'
           end
         when c.visits = 1 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.last_visit_days <= 45 then 'nuevo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
         else
           case
             when c.vip_tag = 'vip' then 'vip'
             when c.has_upcoming_active then 'activo'
             when c.last_visit_days <= 45 then 'activo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
       end) as status
     from computed c
   ),
   final as (
     select ws.*
     from with_status ws
     where p_status is null
        or ws.status = p_status
   )
   select
     id, full_name, phone, email, created_at, visits, spent, last_visit,
     last_visit_days, status, vip_tag,
     count(*) over () as total_count
   from final
   order by
     case when p_sort = 'gasto'     then spent end desc nulls last,
     case when p_sort = 'recientes' then created_at end desc nulls last,
     case when p_sort = 'nombre'    then lower(full_name) end asc nulls last,
     lower(full_name) asc
   limit greatest(p_limit, 0)
   offset greatest(p_offset, 0);
 $function$;

CREATE OR REPLACE FUNCTION public.clippr_clients_segment_counts(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(status text, count bigint)
 LANGUAGE sql
 STABLE
AS $function$
   -- Las fichas visibles se calculan UNA vez (materialized) y los turnos se cruzan por ficha o por nombre en dos
   -- uniones separadas (nunca un OR en el cruce, que obligaba a comparar cada cliente con cada turno).
   with cl as materialized (select * from public._clientes_basicos(p_business_id)),
   pay as (
     select
       lower(btrim(client_name)) as name_key,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day,
       -- Corrección de un cobro de día cerrado: suma su importe, pero no es otra visita.
       adjustment_of_payment_id is not null as es_ajuste
     from public.payments
     where business_id = p_business_id
       and (p_branch_id is null or branch_id = p_branch_id)
       and coalesce(status, '') not in ('anulado', 'reembolsado')
       and client_name is not null
       and btrim(client_name) <> ''
   ),
   per_client_pay as (
     select name_key,
            count(*) filter (where not es_ajuste)::bigint as visits,
            max(created_at) filter (where not es_ajuste) as last_visit
     from pay
     group by name_key
   ),
   days_distinct as (
     select distinct name_key, visit_day from pay where not es_ajuste
   ),
   gaps as (
     select name_key,
            row_number() over (partition by name_key order by visit_day) as rn,
            count(*) over (partition by name_key) as total_days,
            (visit_day - lag(visit_day) over (partition by name_key order by visit_day)) as gap_prev
     from days_distinct
   ),
   chains as (
     select name_key, rn, total_days,
            (gap_prev <= 15
             and lag(gap_prev) over (partition by name_key order by rn) <= 15
             and lag(gap_prev, 2) over (partition by name_key order by rn) <= 15) as chain4_end
     from gaps
   ),
   vip_calc as (
     select name_key,
            bool_or(coalesce(chain4_end, false) and rn = total_days) as last4
     from chains
     group by name_key
   ),
   appt_flags as (
     select x.client_id,
            bool_or(x.starts_at >= now() and x.status in ('pending', 'confirmed')) as has_upcoming_active,
            max(case when x.status = 'no_show' then x.starts_at end) as last_no_show_at
     from (
       select c.id as client_id, a.starts_at, a.status
       from cl c join public.appointments a on a.business_id = p_business_id and a.client_id = c.id
       where (p_branch_id is null or a.branch_id = p_branch_id)
       union all
       select c.id, a.starts_at, a.status
       from cl c join public.appointments a
         on a.business_id = p_business_id and a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))
       where (p_branch_id is null or a.branch_id = p_branch_id)
     ) x
     group by x.client_id
   ),
   joined as (
     select
       c.id,
       coalesce(pc.visits, 0)::bigint as visits,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from cl c
     left join per_client_pay pc on pc.name_key = lower(btrim(c.full_name))
     left join vip_calc vc on vc.name_key = lower(btrim(c.full_name))
     left join appt_flags af on af.client_id = c.id
     where c.business_id = p_business_id
       and public._cliente_en_sucursal(c.id, c.branch_id, p_branch_id)
   ),
   computed as (
     select j.*,
       (case when j.last_visit is null then null
             else floor(extract(epoch from (now() - j.last_visit)) / 86400)::int end) as last_visit_days,
       (case when j.last_no_show_at is null then null
             else floor(extract(epoch from (now() - j.last_no_show_at)) / 86400)::int end) as days_since_no_show
     from joined j
   ),
   with_status as (
     select
       (case
         when c.visits = 0 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.days_since_no_show is null then 'nuevo'
             when c.days_since_no_show <= 45 then 'nuevo'
             when c.days_since_no_show < 60 then 'inactivo'
             else 'perdido'
           end
         when c.visits = 1 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.last_visit_days <= 45 then 'nuevo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
         else
           case
             when c.last4 then 'vip'
             when c.has_upcoming_active then 'activo'
             when c.last_visit_days <= 45 then 'activo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
       end) as status
     from computed c
   )
   select status, count(*)::bigint
   from with_status
   group by status;
 $function$;

CREATE OR REPLACE FUNCTION public.clippr_clientes_grupos_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(client_id uuid, grupo text, cada_dias numeric, ultima_visita date, dias_visitas integer, gasto numeric)
 LANGUAGE sql
 STABLE
AS $function$
  -- Fichas visibles calculadas una sola vez; turnos por venir cruzados por ficha o por nombre sin OR.
  with cl as materialized (select * from public._clientes_basicos(p_business_id)),
  tz as (
    select coalesce((select timezone from public.businesses where id = p_business_id), 'America/Argentina/Buenos_Aires') as z
  ),
  hoy as (select (now() at time zone (select z from tz))::date as d),
  pagos as (
    select p.id,
           coalesce(p.client_id, a.client_id) as cid,
           nullif(lower(btrim(p.client_name)), '') as k,
           -- la atención es el día del turno; sin turno, el de la venta
           least(coalesce((a.starts_at at time zone (select z from tz))::date, (p.created_at at time zone (select z from tz))::date),
                 (select d from hoy)) as d,
           coalesce(p.total, p.amount, 0)::numeric as monto,
           -- una corrección de un cobro de día cerrado suma su importe, pero no es otra visita
           (f.solo_producto or p.adjustment_of_payment_id is not null) as solo_producto
    from public.payments p
    left join public.appointments a on a.id = p.appointment_id
    cross join lateral (
      select coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false) as solo_producto
    ) f
    where p.business_id = p_business_id
      and (p_branch_id is null or p.branch_id = p_branch_id)
      and coalesce(p.status, '') not in ('anulado', 'reembolsado')
  ),
  -- dueño de cada pago: su cliente (directo o por el turno); sin cliente, todas las fichas con ese nombre
  dueno as (
    select pg.cid as client_id, pg.d, pg.monto, pg.solo_producto from pagos pg where pg.cid is not null
    union all
    select c.id, pg.d, pg.monto, pg.solo_producto
    from pagos pg
    join cl c on c.business_id = p_business_id and lower(btrim(c.full_name)) = pg.k
    where pg.cid is null and pg.k is not null
  ),
  -- atendidos sin ningún cobro vinculado (servicios sin cargo)
  sin_cobro as (
    select coalesce(a.client_id, c.id) as client_id,
           least((a.starts_at at time zone (select z from tz))::date, (select d from hoy)) as d
    from public.appointments a
    left join cl c
      on a.client_id is null and c.business_id = a.business_id and lower(btrim(c.full_name)) = lower(btrim(a.client_name))
    where a.business_id = p_business_id
      and (p_branch_id is null or a.branch_id = p_branch_id)
      and a.status = 'charged'
      and not exists (select 1 from public.payments p where p.appointment_id = a.id)
  ),
  dias as (
    -- solo cuentan los días con un servicio; la compra de solo producto no es una visita
    select o.client_id, o.d from dueno o group by o.client_id, o.d having bool_or(not o.solo_producto)
    union
    select s.client_id, s.d from sin_cobro s where s.client_id is not null
  ),
  g as (
    select client_id, d,
           d - lag(d) over (partition by client_id order by d) as gap,
           row_number() over (partition by client_id order by d desc) as rn_desc
    from dias
  ),
  r as (
    select client_id, count(*)::int as n, max(d) as ultima, min(d) as primera,
           -- los dos últimos intervalos = las últimas 3 visitas
           avg(gap) filter (where rn_desc <= 2 and gap is not null) as frecuencia
    from g group by client_id
  ),
  gastos as (select o.client_id, sum(o.monto) as gasto from dueno o group by o.client_id),
  por_venir as (
    select c.id as client_id
    from cl c join public.appointments a on a.business_id = p_business_id and a.client_id = c.id
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
    union
    select c.id
    from cl c join public.appointments a
      on a.business_id = p_business_id and a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
  ),
  turno as (
    select c.id as client_id, exists (select 1 from por_venir v where v.client_id = c.id) as por_venir
    from cl c
  )
  select c.id,
         case
           when coalesce(r.n, 0) = 0 then case when t.por_venir then 'nuevo' else 'sin_visitas' end
           when r.n = 1 then case when (select d from hoy) - r.primera < 21 then 'nuevo'
                                   when not t.por_venir and (select d from hoy) - r.primera >= 45 then 'perdido'
                                   else 'una_visita' end
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(2 * r.frecuencia) then 'perdido'
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(1.5 * r.frecuencia) then 'en_riesgo'
           when round(r.frecuencia) <= 10 then 'semanal'
           when round(r.frecuencia) <= 17 then 'quincenal'
           when round(r.frecuencia) <= 24 then 'tres_semanas'
           when round(r.frecuencia) <= 30 then 'mensual'
           else 'dos_meses'
         end,
         round(r.frecuencia, 1),
         r.ultima,
         coalesce(r.n, 0),
         coalesce(gs.gasto, 0)
  from cl c
  join turno t on t.client_id = c.id
  left join r on r.client_id = c.id
  left join gastos gs on gs.client_id = c.id
  where c.business_id = p_business_id
    and not c.es_generico
    and public._cliente_en_sucursal(c.id, c.branch_id, p_branch_id);
$function$;

-- Reversión: volver a crear void_payment_authorized, restore_payment_authorized, correct_payment_authorized y
-- prepare_settlement_run con su definición anterior (respaldo previo), restaurar los dos checks de payments
-- (tip_amount >= 0; collected_amount entre 0 y total + 0,01), borrar _compensacion_venta y _nota_compensacion,
-- y volver a crear clippr_clients_list_fast, clippr_clients_list_rls, clippr_clients_segment_counts y
-- clippr_clientes_grupos_v1 con su definición anterior.
-- Las columnas concepto/origen pueden quedar (no molestan).
