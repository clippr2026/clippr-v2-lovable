-- Finanzas por sucursal: cada sucursal tiene sus propios saldos, retiros y gastos fijos.
-- p_branch = null en las funciones de lectura suma todo el negocio. Los datos que ya existían quedan en la primera sucursal del negocio.
begin;

alter table public.finance_movements add column if not exists branch_id uuid references public.branches(id);
alter table public.fixed_expense_defs add column if not exists branch_id uuid references public.branches(id);
alter table public.fixed_expense_payments add column if not exists branch_id uuid references public.branches(id);

-- Datos existentes → primera sucursal del negocio (el libro es inalterable: se baja el candado solo para este relleno).
alter table public.finance_movements disable trigger trg_finance_movements_inalterable;
update public.finance_movements m set branch_id = (select b.id from public.branches b where b.business_id = m.business_id order by b.created_at limit 1) where m.branch_id is null;
alter table public.finance_movements enable trigger trg_finance_movements_inalterable;
update public.fixed_expense_defs x set branch_id = (select b.id from public.branches b where b.business_id = x.business_id order by b.created_at limit 1) where x.branch_id is null;
update public.fixed_expense_payments x set branch_id = (select b.id from public.branches b where b.business_id = x.business_id order by b.created_at limit 1) where x.branch_id is null;

create index if not exists finance_movements_branch_idx on public.finance_movements (business_id, branch_id);
create index if not exists fixed_expense_defs_branch_idx on public.fixed_expense_defs (business_id, branch_id);

-- Valida la sucursal: si el negocio tiene varias, en una escritura hay que elegir una.
create or replace function public.finanzas_check_branch(p_business uuid, p_branch uuid, p_obligatoria boolean)
returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if p_branch is not null then
    if not exists (select 1 from public.branches b where b.id = p_branch and b.business_id = p_business) then
      raise exception 'La sucursal no pertenece a este negocio.';
    end if;
  elsif p_obligatoria and (select count(*) from public.branches b where b.business_id = p_business) > 1 then
    raise exception 'Elegí una sucursal para registrar este movimiento.';
  end if;
end;
$$;
revoke all on function public.finanzas_check_branch(uuid, uuid, boolean) from public, anon;
grant execute on function public.finanzas_check_branch(uuid, uuid, boolean) to authenticated;

drop function if exists public.finanzas_resumen_v1(uuid);
drop function if exists public.finanzas_movimientos_v1(uuid);
drop function if exists public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text);
drop function if exists public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text);


CREATE OR REPLACE FUNCTION public.finanzas_resumen_v1(p_business uuid, p_branch uuid DEFAULT NULL)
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
         and (p_branch is null or exists (select 1 from public.employees pe where pe.id = sp.professional_id and pe.branch_id = p_branch))
         and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
      union all
      select pa.amount, pa.payment_method from public.professional_advances pa
       where pa.business_id = p_business and pa.funds_source = 'externo'
         and (p_branch is null or exists (select 1 from public.employees pe where pe.id = pa.professional_id and pe.branch_id = p_branch))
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
$function$
;

CREATE OR REPLACE FUNCTION public.finanzas_movimientos_v1(p_business uuid, p_branch uuid DEFAULT NULL)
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
       and (p_branch is null or exists (select 1 from public.employees pe where pe.id = sp.professional_id and pe.branch_id = p_branch))
       and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
    union all
    select jsonb_build_object('id', pa.id, 'tipo', 'adelanto', 'at', pa.advanced_at, 'concepto', 'Adelanto a profesional',
             'amount', pa.amount, 'cuenta', case when lower(coalesce(pa.payment_method, '')) in ('efectivo', 'cash') then 'efectivo' else 'banco' end,
             'usuario', pa.registered_by_name)
      from public.professional_advances pa
     where pa.business_id = p_business and pa.funds_source = 'externo'
       and (p_branch is null or exists (select 1 from public.employees pe where pe.id = pa.professional_id and pe.branch_id = p_branch))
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
$function$
;

CREATE OR REPLACE FUNCTION public.finanzas_registrar_movimiento_v1(p_business uuid, p_kind text, p_account text, p_to_account text, p_amount numeric, p_note text DEFAULT NULL::text, p_user_name text DEFAULT NULL::text, p_branch uuid DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_group uuid := gen_random_uuid();
  v_id uuid;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  perform public.finanzas_check_branch(p_business, p_branch, true);
  if p_amount is null or p_amount = 0 then
    raise exception 'El importe no puede ser cero.';
  end if;
  if p_account not in ('efectivo', 'banco') then
    raise exception 'Elegí efectivo o fondos bancarios.';
  end if;

  if p_kind = 'traspaso' then
    if p_amount < 0 or p_to_account not in ('efectivo', 'banco') or p_to_account = p_account then
      raise exception 'El traspaso necesita un importe positivo y dos cuentas distintas.';
    end if;
    insert into public.finance_movements (business_id, branch_id, kind, account, delta, group_id, note, created_by, created_by_name)
    values (p_business, p_branch, 'traspaso', p_account, -p_amount, v_group, p_note, auth.uid(), p_user_name);
    insert into public.finance_movements (business_id, branch_id, kind, account, delta, group_id, note, created_by, created_by_name)
    values (p_business, p_branch, 'traspaso', p_to_account, p_amount, v_group, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  elsif p_kind in ('saldo_inicial', 'aporte') then
    if p_amount < 0 then raise exception 'El importe debe ser positivo.'; end if;
    insert into public.finance_movements (business_id, branch_id, kind, account, delta, partner_id, note, created_by, created_by_name)
    values (p_business, p_branch, p_kind, p_account, p_amount, case when p_kind = 'aporte' then auth.uid() end, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  elsif p_kind = 'ajuste' then
    -- El ajuste puede ser positivo o negativo (por ejemplo, para igualar el saldo real del banco).
    insert into public.finance_movements (business_id, branch_id, kind, account, delta, note, created_by, created_by_name)
    values (p_business, p_branch, 'ajuste', p_account, p_amount, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  else
    raise exception 'Tipo de movimiento no válido.';
  end if;
  return v_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.finanzas_retirar_v1(p_business uuid, p_partner uuid, p_amount numeric, p_method text, p_origin text, p_note text DEFAULT NULL::text, p_user_name text DEFAULT NULL::text, p_branch uuid DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_caller_role text;
  v_limit numeric;
  v_month_total numeric;
  v_cash_id uuid;
  v_id uuid;
  v_month_start timestamptz;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  perform public.finanzas_check_branch(p_business, p_branch, true);
  if p_amount is null or p_amount <= 0 then
    raise exception 'El importe del retiro debe ser mayor a cero.';
  end if;
  if p_method not in ('efectivo', 'transferencia') then
    raise exception 'Elegí efectivo o transferencia.';
  end if;
  if p_origin not in ('caja', 'fondos') then
    raise exception 'Elegí si sale de la caja del día o de los fondos del negocio.';
  end if;

  select ps.role into v_role from public.finanzas_socios_v1(p_business) ps where ps.user_id = p_partner;
  if v_role is null then
    raise exception 'El retiro debe ser de un propietario o socio del negocio.';
  end if;
  v_caller_role := public.finanzas_rol(p_business);
  -- Un socio solo registra sus propios retiros; el propietario puede registrar los de cualquiera.
  if v_caller_role <> 'owner' and p_partner <> auth.uid() then
    raise exception 'Solo el propietario puede registrar el retiro de otra persona.';
  end if;

  select monthly_limit into v_limit from public.finance_partners where business_id = p_business and user_id = p_partner;
  if v_limit is not null and v_caller_role <> 'owner' then
    v_month_start := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires';
    select coalesce(-sum(delta), 0) into v_month_total from public.finance_movements
     where business_id = p_business and kind = 'retiro_personal' and partner_id = p_partner and created_at >= v_month_start;
    if v_month_total + p_amount > v_limit then
      raise exception 'El retiro supera el límite mensual configurado. Pedile al propietario que lo registre.';
    end if;
  end if;

  if p_origin = 'caja' then
    insert into public.cash_movements (business_id, branch_id, type, amount, method, note, created_by, usuario_id)
    values (p_business, p_branch, 'retiro', p_amount, case when p_method = 'efectivo' then 'efectivo' else 'cuenta' end,
            'Retiro', p_user_name, auth.uid())
    returning id into v_cash_id;
  end if;

  insert into public.finance_movements (business_id, branch_id, kind, account, delta, origin, payment_method, partner_id, cash_movement_id, note, created_by, created_by_name)
  values (p_business, p_branch, 'retiro_personal', case when p_method = 'efectivo' then 'efectivo' else 'banco' end, -p_amount, p_origin, p_method,
          p_partner, v_cash_id, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), p_user_name)
  returning id into v_id;
  return v_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.finanzas_pagar_gasto_fijo_v1(p_def uuid, p_amount numeric, p_method text, p_origin text, p_note text DEFAULT NULL::text, p_user_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d public.fixed_expense_defs%rowtype;
  v_tz text;
  v_expense uuid;
  v_pay uuid;
begin
  select * into d from public.fixed_expense_defs where id = p_def for update;
  if not found then raise exception 'El gasto fijo no existe.'; end if;
  if not public.finanzas_can_access(d.business_id) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'El importe debe ser mayor a cero.'; end if;
  if p_method not in ('efectivo', 'transferencia') then raise exception 'Elegí efectivo o transferencia.'; end if;
  if p_origin not in ('caja', 'fondos') then raise exception 'Elegí si sale de la caja del día o de los fondos del negocio.'; end if;

  select coalesce(b.timezone, 'America/Argentina/Buenos_Aires') into v_tz from public.businesses b where b.id = d.business_id;

  insert into public.expenses (business_id, branch_id, name, amount, type, payment_method, funds_source, date, note, user_name, created_by)
  values (d.business_id, d.branch_id, 'Gasto del negocio', p_amount, 'fijo', p_method, case when p_origin = 'caja' then 'caja' else 'otros' end,
          (now() at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires'))::date, null, p_user_name, p_user_name)
  returning id into v_expense;

  insert into public.fixed_expense_payments (business_id, branch_id, def_id, name, amount, due_date, payment_method, origin, expense_id, note, paid_by)
  values (d.business_id, d.branch_id, d.id, d.name, p_amount, d.next_due, p_method, p_origin, v_expense, nullif(btrim(coalesce(p_note, '')), ''), p_user_name)
  returning id into v_pay;

  update public.fixed_expense_defs set next_due = case d.frequency
      when 'semanal' then d.next_due + 7
      when 'quincenal' then d.next_due + 15
      when 'mensual' then (d.next_due + interval '1 month')::date
      when 'bimestral' then (d.next_due + interval '2 month')::date
      when 'trimestral' then (d.next_due + interval '3 month')::date
      when 'semestral' then (d.next_due + interval '6 month')::date
      else (d.next_due + interval '1 year')::date end
   where id = d.id;
  return v_pay;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.finanzas_anular_movimiento_v1(p_id uuid, p_reason text DEFAULT NULL::text, p_user_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m public.finance_movements%rowtype;
  v_new uuid;
begin
  select * into m from public.finance_movements where id = p_id;
  if not found then raise exception 'El movimiento no existe.'; end if;
  if not public.finanzas_can_access(m.business_id) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if m.reverses_id is not null then raise exception 'Una anulación no se puede anular.'; end if;
  if exists (select 1 from public.finance_movements where reverses_id = m.id) then
    raise exception 'Ese movimiento ya fue anulado.';
  end if;
  if m.cash_movement_id is not null then
    insert into public.cash_movements (business_id, branch_id, type, amount, method, note, created_by, usuario_id)
    select cm.business_id, cm.branch_id, case when cm.type = 'retiro' then 'ingreso' else 'retiro' end, cm.amount, cm.method, 'Anulación de movimiento', p_user_name, auth.uid()
      from public.cash_movements cm where cm.id = m.cash_movement_id;
  end if;
  insert into public.finance_movements (business_id, branch_id, kind, account, delta, origin, payment_method, partner_id, group_id, reverses_id, note, created_by, created_by_name)
  values (m.business_id, m.branch_id, m.kind, m.account, -m.delta, m.origin, m.payment_method, m.partner_id, m.group_id, m.id,
          'Anulación' || coalesce(': ' || nullif(btrim(p_reason), ''), ''), auth.uid(), p_user_name)
  returning id into v_new;
  if m.kind = 'traspaso' and m.group_id is not null then
    insert into public.finance_movements (business_id, branch_id, kind, account, delta, group_id, reverses_id, note, created_by, created_by_name)
    select o.business_id, o.branch_id, o.kind, o.account, -o.delta, o.group_id, o.id, 'Anulación', auth.uid(), p_user_name
      from public.finance_movements o
     where o.group_id = m.group_id and o.id <> m.id and o.reverses_id is null
       and not exists (select 1 from public.finance_movements r where r.reverses_id = o.id);
  end if;
  return v_new;
end;
$function$
;


revoke all on function public.finanzas_resumen_v1(uuid, uuid) from public, anon;
grant execute on function public.finanzas_resumen_v1(uuid, uuid) to authenticated;
revoke all on function public.finanzas_movimientos_v1(uuid, uuid) from public, anon;
grant execute on function public.finanzas_movimientos_v1(uuid, uuid) to authenticated;
revoke all on function public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text, uuid) from public, anon;
grant execute on function public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text, uuid) to authenticated;
revoke all on function public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text, uuid) from public, anon;
grant execute on function public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text, uuid) to authenticated;

commit;
