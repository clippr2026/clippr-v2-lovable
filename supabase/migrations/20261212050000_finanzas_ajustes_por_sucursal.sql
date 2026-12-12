-- Finanzas por sucursal: cada sucursal tiene su propia fecha de inicio, objetivo y monto de reserva.
-- La fila existente pasa a la sucursal principal; a las secundarias se les copia la configuración (reserva en 0).
-- No modifica movimientos ni saldos.

alter table public.finance_settings add column if not exists branch_id uuid references public.branches(id) on delete cascade;
update public.finance_settings f set branch_id = public._sucursal_principal(f.business_id) where f.branch_id is null;
alter table public.finance_settings drop constraint if exists finance_settings_pkey;
insert into public.finance_settings (business_id, branch_id, start_date, reserve_target_months, reserve_amount)
  select f.business_id, b.id, f.start_date, f.reserve_target_months, 0
    from public.finance_settings f join public.branches b on b.business_id = f.business_id and not coalesce(b.is_principal, false)
   where f.branch_id = public._sucursal_principal(f.business_id)
  on conflict do nothing;
alter table public.finance_settings alter column branch_id set not null;
alter table public.finance_settings add constraint finance_settings_pkey primary key (business_id, branch_id);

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
  select * into s from public.finance_settings where business_id = p_business and branch_id = coalesce(p_branch, public._sucursal_principal(p_business));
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
  select * into s from public.finance_settings where business_id = p_business and branch_id = coalesce(p_branch, public._sucursal_principal(p_business));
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

CREATE OR REPLACE FUNCTION public.caja_movimiento_efectivo_v1(p_business uuid, p_branch uuid, p_tipo text, p_destino text, p_amount numeric, p_note text DEFAULT NULL::text, p_user_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cash uuid;
  v_rol text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.user_is_business_member(p_business) then
    raise exception 'No tenés acceso a la caja de este negocio.';
  end if;
  select role into v_rol from public.profiles where id = auth.uid();
  if v_rol = 'profesional' then
    raise exception 'Los profesionales no registran movimientos de efectivo.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El importe debe ser mayor a cero.';
  end if;
  if p_tipo not in ('aporte', 'retiro') then
    raise exception 'Tipo de movimiento no válido.';
  end if;
  if (p_tipo = 'aporte' and p_destino not in ('fondos', 'externo')) or (p_tipo = 'retiro' and p_destino not in ('fondos', 'personal')) then
    raise exception 'Origen o destino del dinero no válido.';
  end if;

  if p_destino = 'personal' then
    -- El retiro personal baja los fondos y queda en el historial del propietario o socio (también registra el retiro en Caja).
    return public.finanzas_retirar_v1(p_business, auth.uid(), p_amount, 'efectivo', 'caja', v_note, p_user_name);
  end if;
  if p_destino = 'externo' and not public.finanzas_can_access(p_business) then
    raise exception 'Solo propietarios y socios pueden registrar un aporte de capital.';
  end if;

  insert into public.cash_movements (business_id, branch_id, type, amount, method, note, created_by, usuario_id)
  values (p_business, p_branch, case when p_tipo = 'aporte' then 'ingreso' else 'retiro' end, p_amount, 'efectivo',
          coalesce(v_note, case when p_tipo = 'aporte' then 'Aporte de efectivo' else 'Retiro de efectivo' end), p_user_name, auth.uid())
  returning id into v_cash;

  -- Reflejo en Finanzas: solo si ya está configurada.
  if exists (select 1 from public.finance_settings where business_id = p_business and branch_id = coalesce(p_branch, public._sucursal_principal(p_business))) then
    if p_tipo = 'aporte' and p_destino = 'externo' then
      insert into public.finance_movements (business_id, branch_id, kind, account, delta, origin, payment_method, partner_id, cash_movement_id, note, created_by, created_by_name)
      values (p_business, coalesce(p_branch, public._sucursal_principal(p_business)), 'aporte', 'efectivo', p_amount, 'caja', 'efectivo', auth.uid(), v_cash, v_note, auth.uid(), p_user_name);
    elsif p_tipo = 'aporte' then
      insert into public.finance_movements (business_id, branch_id, kind, account, delta, origin, payment_method, cash_movement_id, note, created_by, created_by_name)
      values (p_business, coalesce(p_branch, public._sucursal_principal(p_business)), 'traspaso', 'efectivo', -p_amount, 'fondos', 'efectivo', v_cash, coalesce(v_note, 'Cambio para la caja'), auth.uid(), p_user_name);
    else
      insert into public.finance_movements (business_id, branch_id, kind, account, delta, origin, payment_method, cash_movement_id, note, created_by, created_by_name)
      values (p_business, coalesce(p_branch, public._sucursal_principal(p_business)), 'traspaso', 'efectivo', p_amount, 'fondos', 'efectivo', v_cash, coalesce(v_note, 'Retiro de la caja a fondos del negocio'), auth.uid(), p_user_name);
    end if;
  end if;
  return v_cash;
end;
$function$;

drop function if exists public.finanzas_separar_reserva_v1(uuid, numeric, text);
CREATE OR REPLACE FUNCTION public.finanzas_separar_reserva_v1(p_business uuid, p_new_amount numeric, p_user_name text DEFAULT NULL::text, p_branch uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old numeric;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if p_new_amount is null or p_new_amount < 0 then
    raise exception 'El importe de la reserva no puede ser negativo.';
  end if;
  select reserve_amount into v_old from public.finance_settings where business_id = p_business and branch_id = coalesce(p_branch, public._sucursal_principal(p_business)) for update;
  if not found then
    raise exception 'Primero configurá los saldos iniciales de Finanzas.';
  end if;
  if p_new_amount = v_old then return v_old; end if;
  update public.finance_settings set reserve_amount = p_new_amount, updated_at = now() where business_id = p_business and branch_id = coalesce(p_branch, public._sucursal_principal(p_business));
  insert into public.finance_movements (business_id, branch_id, kind, account, delta, created_by, created_by_name)
  values (p_business, coalesce(p_branch, public._sucursal_principal(p_business)), 'reserva', 'reserva', p_new_amount - v_old, auth.uid(), p_user_name);
  return p_new_amount;
end;
$function$;
