-- Adelantos y pagos de liquidación por sucursal.
-- Hasta ahora no guardaban la sucursal: la caja de cada sucursal los restaba todos, y Finanzas no los contaba en ninguna
-- (los profesionales no tienen sucursal en su ficha). Se agrega branch_id, se completa en lo ya guardado con la sucursal
-- donde cobra cada profesional, y las funciones de Finanzas filtran por esa columna.

alter table public.professional_advances add column if not exists branch_id uuid references public.branches(id);
alter table public.settlement_payments add column if not exists branch_id uuid references public.branches(id);
create index if not exists idx_professional_advances_branch on public.professional_advances (business_id, branch_id);
create index if not exists idx_settlement_payments_branch on public.settlement_payments (business_id, branch_id);

-- Sucursal habitual de un profesional: donde registró su último cobro; si no cobró, la primera sucursal del negocio.
create or replace function public._rama_de_profesional(p_business uuid, p_professional uuid)
 returns uuid language sql stable security definer set search_path to 'public'
as $$
  select coalesce(
    (select p.branch_id from public.payments p where p.employee_id = p_professional and p.branch_id is not null order by p.created_at desc limit 1),
    (select b.id from public.branches b where b.business_id = p_business order by b.created_at limit 1)
  )
$$;
revoke all on function public._rama_de_profesional(uuid, uuid) from public, anon, authenticated;

-- Quien registre sin indicar sucursal (app anterior) queda en la habitual del profesional.
create or replace function public._completar_rama_pago()
 returns trigger language plpgsql security definer set search_path to 'public'
as $$
begin
  if new.branch_id is null then
    new.branch_id := public._rama_de_profesional(new.business_id, new.professional_id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_completar_rama_adelanto on public.professional_advances;
create trigger trg_completar_rama_adelanto before insert on public.professional_advances for each row execute function public._completar_rama_pago();
drop trigger if exists trg_completar_rama_liquidacion on public.settlement_payments;
create trigger trg_completar_rama_liquidacion before insert on public.settlement_payments for each row execute function public._completar_rama_pago();

-- Lo ya registrado.
update public.professional_advances set branch_id = public._rama_de_profesional(business_id, professional_id) where branch_id is null;
update public.settlement_payments set branch_id = public._rama_de_profesional(business_id, professional_id) where branch_id is null;

drop function if exists public.register_professional_advance(uuid, uuid, numeric, text, text, timestamptz, uuid, text, text);
drop function if exists public.register_settlement_run_payment_batch(uuid, jsonb, text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.register_professional_advance(p_business_id uuid, p_professional_id uuid, p_amount numeric, p_payment_method text, p_note text, p_advanced_at timestamp with time zone, p_registered_by uuid, p_registered_by_name text, p_funds_source text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS professional_advances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_caller_business uuid;
  v_advance public.professional_advances;
  v_movement public.business_movements;
  v_method text := nullif(trim(coalesce(p_payment_method, '')), '');
  v_source text := nullif(trim(coalesce(p_funds_source, '')), '');
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto del adelanto debe ser mayor a cero';
  end if;

  if p_registered_by is distinct from auth.uid() then
    raise exception 'registered_by debe ser el usuario autenticado';
  end if;

  select p.role, p.business_id into v_role, v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenes permiso sobre este negocio';
  end if;

  if v_role = 'profesional' then
    raise exception 'Un profesional no puede registrarse adelantos a si mismo';
  end if;

  -- Origen: sin dato (app anterior) -> caja si hay medio de pago, externo si no
  -- hay medio (retiro de stock a cuenta de adelanto: no mueve plata).
  if v_source is null then
    v_source := case when v_method is null then 'externo' else 'caja' end;
  end if;
  if v_source not in ('caja', 'externo') then
    raise exception 'Origen del adelanto inválido: tiene que ser caja o externo';
  end if;
  if v_method is not null and lower(v_method) not in ('efectivo', 'transferencia', 'debito') then
    raise exception 'Medio de pago inválido: tiene que ser efectivo o transferencia';
  end if;
  if v_source = 'caja' and v_method is null then
    raise exception 'Elegí el medio de pago del adelanto (efectivo o transferencia)';
  end if;

  select * into v_movement from public.next_business_movement_number(
    p_business_id, 'adelanto', p_professional_id, p_amount, coalesce(p_advanced_at, now())
  );

  insert into public.professional_advances (
    business_id, professional_id, amount, payment_method, note,
    advanced_at, registered_by, registered_by_name,
    movement_number, movement_id, funds_source, branch_id
  ) values (
    p_business_id, p_professional_id, p_amount, v_method,
    nullif(trim(coalesce(p_note, '')), ''),
    coalesce(p_advanced_at, now()), p_registered_by, p_registered_by_name,
    v_movement.movement_number, v_movement.id, v_source, p_branch_id
  ) returning * into v_advance;

  return v_advance;
end;
$function$;

CREATE OR REPLACE FUNCTION public.register_settlement_run_payment_batch(p_settlement_run_id uuid, p_splits jsonb, p_note text, p_paid_by uuid, p_paid_by_name text, p_funds_source text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(movement_number integer, run settlement_runs)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_caller_business uuid;
  v_run public.settlement_runs;
  v_remaining_before numeric;
  v_remaining_after numeric;
  v_total_amount numeric := 0;
  v_split jsonb;
  v_split_amount numeric;
  v_split_method text;
  v_balance_before numeric;
  v_balance_after numeric;
  v_first boolean := true;
  v_movement public.business_movements;
  v_movement_type text;
  v_apply_remaining numeric;
  v_rec record;
  v_apply numeric;
  -- Sin origen (app anterior) -> 'externo': conserva el comportamiento de hoy
  -- (un pago de liquidación no toca la caja).
  v_source text := coalesce(nullif(trim(coalesce(p_funds_source, '')), ''), 'externo');
begin
  if v_source not in ('caja', 'externo') then
    raise exception 'Origen del pago inválido: %', v_source;
  end if;

  if p_splits is null or jsonb_array_length(p_splits) = 0 then
    raise exception 'Debe indicarse al menos un pago';
  end if;

  if p_paid_by is distinct from auth.uid() then
    raise exception 'paid_by debe ser el usuario autenticado';
  end if;

  select * into v_run from public.settlement_runs where id = p_settlement_run_id for update;
  if not found then
    raise exception 'Liquidacion no encontrada';
  end if;

  select p.role, p.business_id into v_role, v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from v_run.business_id then
    raise exception 'No tenes permiso sobre este negocio';
  end if;

  if v_role = 'profesional' then
    raise exception 'Un profesional no puede registrar sus propios pagos';
  end if;

  for v_split in select * from jsonb_array_elements(p_splits)
  loop
    v_split_amount := coalesce((v_split->>'amount')::numeric, 0);
    if v_split_amount <= 0 then
      raise exception 'Cada pago debe tener un importe mayor a cero';
    end if;
    if v_source = 'caja' and nullif(trim(coalesce(v_split->>'method', '')), '') is null then
      raise exception 'Un pago de la caja necesita medio de pago';
    end if;
    v_total_amount := v_total_amount + v_split_amount;
  end loop;

  v_remaining_before := v_run.total_to_settle - v_run.amount_paid;
  if v_total_amount > v_remaining_before then
    raise exception 'El monto a pagar (%) supera el saldo de esta liquidacion (%)', v_total_amount, v_remaining_before;
  end if;

  v_remaining_after := v_remaining_before - v_total_amount;
  v_movement_type := case when v_remaining_after <= 0 then 'pago_total' else 'pago_parcial' end;

  select * into v_movement from public.next_business_movement_number(
    v_run.business_id, v_movement_type, v_run.professional_id, v_total_amount, now()
  );

  v_balance_before := v_remaining_before;
  for v_split in select * from jsonb_array_elements(p_splits)
  loop
    v_split_amount := (v_split->>'amount')::numeric;
    v_split_method := v_split->>'method';
    v_balance_after := v_balance_before - v_split_amount;

    insert into public.settlement_payments (
      settlement_run_id, business_id, professional_id, amount, payment_method, note,
      balance_before, balance_after, paid_by, paid_by_name,
      movement_number, movement_id, funds_source, branch_id
    ) values (
      v_run.id, v_run.business_id, v_run.professional_id, v_split_amount, v_split_method,
      case when v_first then nullif(trim(coalesce(p_note, '')), '') else null end,
      v_balance_before, v_balance_after, p_paid_by, p_paid_by_name,
      v_movement.movement_number, v_movement.id, v_source, p_branch_id
    );

    v_balance_before := v_balance_after;
    v_first := false;
  end loop;

  update public.settlement_runs
    set amount_paid = amount_paid + v_total_amount,
        status = case when amount_paid + v_total_amount >= total_to_settle then 'pagada' else 'parcial' end
    where id = v_run.id
    returning * into v_run;

  v_apply_remaining := v_total_amount;
  for v_rec in
    select id, pending_amount
    from public.commission_records
    where settlement_run_id = v_run.id
      and status in ('pending', 'partially_paid')
    order by sale_date asc, created_at asc
    for update
  loop
    exit when v_apply_remaining <= 0;
    v_apply := least(v_apply_remaining, v_rec.pending_amount);
    continue when v_apply <= 0;

    update public.commission_records
      set paid_amount = paid_amount + v_apply,
          status = case when paid_amount + v_apply >= amount then 'paid' else 'partially_paid' end
      where id = v_rec.id;

    v_apply_remaining := v_apply_remaining - v_apply;
  end loop;

  return query select v_movement.movement_number, v_run;
end;
$function$;

CREATE OR REPLACE FUNCTION public.finanzas_resumen_v1(p_business uuid, p_branch uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s public.finance_settings%rowtype;
  v_cierre_ef numeric := 0;
  v_cierre_bk numeric := 0;
  v_cierres integer := 0;
  v_led_ef numeric := 0;
  v_led_bk numeric := 0;
  v_gasto_ef numeric := 0;
  v_gasto_bk numeric := 0;
  v_liq_ef numeric := 0;
  v_liq_bk numeric := 0;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  perform public.finanzas_check_branch(p_business, p_branch, false);
  select * into s from public.finance_settings where business_id = p_business;
  if not found then
    return jsonb_build_object('configured', false);
  end if;

  select coalesce(sum(coalesce(c.efectivo_contado, 0)), 0),
         coalesce(sum(coalesce(c.dinero_cuenta_real, c.dinero_cuenta_esperado, 0)), 0),
         count(*)
    into v_cierre_ef, v_cierre_bk, v_cierres
    from public.caja_cierres c
   where c.business_id = p_business and c.estado = 'cerrada' and c.fecha >= s.start_date
     and (p_branch is null or c.branch_id = p_branch);

  -- Libro: un retiro con origen 'caja' ya bajó la caja del día (por eso ya está en el efectivo contado): no se resta dos veces.
  select coalesce(sum(delta) filter (where account = 'efectivo'), 0),
         coalesce(sum(delta) filter (where account = 'banco'), 0)
    into v_led_ef, v_led_bk
    from public.finance_movements m
   where m.business_id = p_business and m.account in ('efectivo', 'banco')
     and (m.origin is null or m.origin = 'fondos')
     and (p_branch is null or m.branch_id = p_branch);

  select coalesce(sum(e.amount) filter (where lower(coalesce(e.payment_method, 'efectivo')) = 'efectivo'), 0),
         coalesce(sum(e.amount) filter (where lower(coalesce(e.payment_method, 'efectivo')) <> 'efectivo'), 0)
    into v_gasto_ef, v_gasto_bk
    from public.expenses e
   where e.business_id = p_business and e.funds_source = 'otros' and e.date >= s.start_date
     and (p_branch is null or e.branch_id = p_branch);

  -- Liquidaciones y adelantos a profesionales pagados con fondos del negocio (origen 'externo'): salen de los fondos acumulados.
  -- Los pagados con la caja del día ya están descontados en el cierre.
  select coalesce(sum(x.amount) filter (where lower(coalesce(x.payment_method, '')) in ('efectivo', 'cash')), 0),
         coalesce(sum(x.amount) filter (where lower(coalesce(x.payment_method, '')) not in ('efectivo', 'cash')), 0)
    into v_liq_ef, v_liq_bk
    from (
      select sp.amount, sp.payment_method from public.settlement_payments sp
       where sp.business_id = p_business and sp.funds_source = 'externo'
         and (p_branch is null or sp.branch_id = p_branch)
         and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
      union all
      select pa.amount, pa.payment_method from public.professional_advances pa
       where pa.business_id = p_business and pa.funds_source = 'externo'
         and (p_branch is null or pa.branch_id = p_branch)
         and (pa.advanced_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
    ) x;

  return jsonb_build_object(
    'configured', true,
    'start_date', s.start_date,
    'reserve_target_months', s.reserve_target_months,
    'reserve_amount', s.reserve_amount,
    'cierres_count', v_cierres,
    'efectivo_base', v_cierre_ef + v_led_ef - v_gasto_ef - v_liq_ef,
    'banco_base', v_cierre_bk + v_led_bk - v_gasto_bk - v_liq_bk
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finanzas_movimientos_v1(p_business uuid, p_branch uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s public.finance_settings%rowtype;
  v_jornadas jsonb;
  v_salidas jsonb;
  v_libro jsonb;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  select * into s from public.finance_settings where business_id = p_business;
  if not found then return jsonb_build_object('configured', false); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'fecha', c.fecha, 'at', c.created_at, 'hora_cierre', c.hora_cierre,
           'efectivo', coalesce(c.efectivo_contado, 0),
           'banco', coalesce(c.dinero_cuenta_real, c.dinero_cuenta_esperado, 0),
           'total_cobrado', c.total_cobrado, 'total_gastos', c.total_gastos) order by c.fecha), '[]'::jsonb)
    into v_jornadas
    from public.caja_cierres c
   where c.business_id = p_business and c.estado = 'cerrada' and c.fecha >= s.start_date
     and (p_branch is null or c.branch_id = p_branch);

  select coalesce(jsonb_agg(x order by (x->>'at')), '[]'::jsonb) into v_salidas from (
    select jsonb_build_object('id', e.id, 'tipo', 'gasto', 'at', e.created_at,
             'concepto', coalesce(fp.name, e.name), 'fijo', fp.id is not null, 'amount', e.amount,
             'cuenta', case when lower(coalesce(e.payment_method, 'efectivo')) = 'efectivo' then 'efectivo' else 'banco' end,
             'usuario', e.user_name) as x
      from public.expenses e
      left join public.fixed_expense_payments fp on fp.expense_id = e.id
     where e.business_id = p_business and e.funds_source = 'otros' and e.date >= s.start_date
       and (p_branch is null or e.branch_id = p_branch)
    union all
    select jsonb_build_object('id', sp.id, 'tipo', 'liquidacion', 'at', sp.paid_at, 'concepto', 'Liquidación de profesional',
             'amount', sp.amount, 'cuenta', case when lower(coalesce(sp.payment_method, '')) in ('efectivo', 'cash') then 'efectivo' else 'banco' end,
             'usuario', sp.paid_by_name)
      from public.settlement_payments sp
     where sp.business_id = p_business and sp.funds_source = 'externo'
       and (p_branch is null or sp.branch_id = p_branch)
       and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
    union all
    select jsonb_build_object('id', pa.id, 'tipo', 'adelanto', 'at', pa.advanced_at, 'concepto', 'Adelanto a profesional',
             'amount', pa.amount, 'cuenta', case when lower(coalesce(pa.payment_method, '')) in ('efectivo', 'cash') then 'efectivo' else 'banco' end,
             'usuario', pa.registered_by_name)
      from public.professional_advances pa
     where pa.business_id = p_business and pa.funds_source = 'externo'
       and (p_branch is null or pa.branch_id = p_branch)
       and (pa.advanced_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'kind', m.kind, 'account', m.account, 'delta', m.delta, 'origin', m.origin,
           'payment_method', m.payment_method, 'partner_id', m.partner_id, 'group_id', m.group_id,
           'reverses_id', m.reverses_id, 'note', m.note, 'at', m.created_at, 'usuario', m.created_by_name)
         order by m.created_at), '[]'::jsonb)
    into v_libro
    from public.finance_movements m where m.business_id = p_business and (p_branch is null or m.branch_id = p_branch);

  return jsonb_build_object('configured', true, 'start_date', s.start_date, 'jornadas', v_jornadas, 'salidas', v_salidas, 'libro', v_libro);
end;
$function$;

revoke all on function public.register_professional_advance(uuid, uuid, numeric, text, text, timestamptz, uuid, text, text, uuid) from public, anon;
grant execute on function public.register_professional_advance(uuid, uuid, numeric, text, text, timestamptz, uuid, text, text, uuid) to authenticated;
revoke all on function public.register_settlement_run_payment_batch(uuid, jsonb, text, uuid, text, text, uuid) from public, anon;
grant execute on function public.register_settlement_run_payment_batch(uuid, jsonb, text, uuid, text, text, uuid) to authenticated;
