-- Finanzas: dinero del negocio, reserva, gastos fijos y retiros personales de propietarios y socios.
--
-- Agrega tablas y funciones NUEVAS. No modifica ninguna fila ni columna existente de pagos, gastos, cierres,
-- liquidaciones ni movimientos de caja. Todo acceso queda limitado a propietario (owner) y socio del negocio, en la
-- base de datos (RLS y funciones), no solo en pantalla.
--
--   finance_settings         fecha de inicio, objetivo de reserva (meses) y dinero reservado
--   finance_movements        libro inalterable: saldo inicial, ajustes, aportes, traspasos, retiros personales, reserva
--   finance_partners         participación %, límite mensual de retiro y aviso por socio
--   finance_pins             PIN opcional por usuario (guardado con hash, con bloqueo por intentos)
--   fixed_expense_defs       gastos fijos recurrentes (nombre, importe, frecuencia, vencimiento)
--   fixed_expense_payments   historial de pagos de gastos fijos (vinculado al gasto normal de `expenses`)
--
-- Funciones: finanzas_movimientos_v1, finanzas_detalle_jornada_v1, finanzas_anular_movimiento_v1, finanzas_resumen_v1, finanzas_registrar_movimiento_v1, finanzas_separar_reserva_v1, finanzas_retirar_v1,
-- finanzas_pagar_gasto_fijo_v1, finanzas_socios_v1, finanzas_set_pin_v1, finanzas_check_pin_v1.
--
-- Cómo revertirlo (no toca datos existentes):
--   drop function public.finanzas_detalle_jornada_v1(uuid, date), public.finanzas_movimientos_v1(uuid), public.finanzas_anular_movimiento_v1(uuid, text, text),
--     public.finanzas_check_pin_v1(uuid, text), public.finanzas_set_pin_v1(uuid, text, text),
--     public.finanzas_socios_v1(uuid), public.finanzas_pagar_gasto_fijo_v1(uuid, numeric, text, text, text, text),
--     public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text),
--     public.finanzas_separar_reserva_v1(uuid, numeric, text), public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text),
--     public.finanzas_resumen_v1(uuid), public.finanzas_can_access(uuid), public.finanzas_rol(uuid);
--   drop table public.fixed_expense_payments, public.fixed_expense_defs, public.finance_pins, public.finance_partners,
--     public.finance_movements, public.finance_settings;
-- Los gastos y movimientos de caja que se hayan generado al usar Finanzas son filas normales de `expenses` y `cash_movements`.

-- ── Acceso: solo propietario y socio del negocio ───────────────────────────
-- El propietario es businesses.owner_id (o su correo); el socio es un miembro vigente del equipo con rol 'socio'.
create or replace function public.finanzas_rol(p_business uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (
      select 1 from public.businesses b
      where b.id = p_business
        and (b.owner_id = auth.uid()
             or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email())))
    ) then 'owner'
    when exists (
      select 1 from public.team_members tm
      where tm.business_id = p_business and tm.role = 'socio'
        and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked', 'invited')
        and (tm.auth_user_id = auth.uid()
             or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
    ) then 'socio'
    else null end;
$$;
revoke all on function public.finanzas_rol(uuid) from public, anon;
grant execute on function public.finanzas_rol(uuid) to authenticated;

create or replace function public.finanzas_can_access(p_business uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.finanzas_rol(p_business) is not null;
$$;
revoke all on function public.finanzas_can_access(uuid) from public, anon;
grant execute on function public.finanzas_can_access(uuid) to authenticated;

-- ── Tablas ─────────────────────────────────────────────────────────────────
create table if not exists public.finance_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  start_date date not null,
  reserve_target_months integer not null default 6 check (reserve_target_months between 3 and 12),
  reserve_amount numeric not null default 0 check (reserve_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('saldo_inicial', 'ajuste', 'aporte', 'traspaso', 'retiro_personal', 'reserva')),
  account text not null check (account in ('efectivo', 'banco', 'reserva')),
  -- Efecto firmado sobre la cuenta (suma o resta). La reserva no cambia los fondos: solo los aparta.
  delta numeric not null check (delta <> 0),
  -- Retiro personal: 'caja' (sale de la caja del día, ya descontada por el movimiento de caja) o 'fondos' (fondos acumulados).
  origin text check (origin is null or origin in ('caja', 'fondos')),
  payment_method text check (payment_method is null or payment_method in ('efectivo', 'transferencia')),
  partner_id uuid,
  group_id uuid,
  cash_movement_id uuid,
  -- Anulación: este movimiento revierte a otro (el original no se toca; queda constancia de ambos).
  reverses_id uuid references public.finance_movements(id),
  note text check (note is null or length(note) <= 500),
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists finance_movements_business_idx on public.finance_movements (business_id, created_at desc);
create unique index if not exists finance_movements_una_anulacion_uidx on public.finance_movements (reverses_id) where reverses_id is not null;
create index if not exists finance_movements_partner_idx on public.finance_movements (business_id, partner_id, created_at desc);

create table if not exists public.finance_partners (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  share_pct numeric not null default 0 check (share_pct between 0 and 100),
  monthly_limit numeric check (monthly_limit is null or monthly_limit > 0),
  notify_withdrawals boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table if not exists public.finance_pins (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  pin_hash text not null,
  failed integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table if not exists public.fixed_expense_defs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  amount numeric not null check (amount > 0),
  frequency text not null default 'mensual' check (frequency in ('semanal', 'quincenal', 'mensual', 'bimestral', 'trimestral', 'semestral', 'anual')),
  next_due date not null,
  note text check (note is null or length(note) <= 500),
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists fixed_expense_defs_business_idx on public.fixed_expense_defs (business_id, active, next_due);

create table if not exists public.fixed_expense_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  def_id uuid references public.fixed_expense_defs(id) on delete set null,
  name text not null,
  amount numeric not null check (amount > 0),
  due_date date,
  payment_method text not null check (payment_method in ('efectivo', 'transferencia')),
  origin text not null check (origin in ('caja', 'fondos')),
  expense_id uuid references public.expenses(id) on delete set null,
  note text,
  paid_by text,
  paid_at timestamptz not null default now()
);
create index if not exists fixed_expense_payments_business_idx on public.fixed_expense_payments (business_id, paid_at desc);

-- ── RLS ────────────────────────────────────────────────────────────────────
alter table public.finance_settings enable row level security;
alter table public.finance_movements enable row level security;
alter table public.finance_partners enable row level security;
alter table public.finance_pins enable row level security;
alter table public.fixed_expense_defs enable row level security;
alter table public.fixed_expense_payments enable row level security;

drop policy if exists finance_settings_access on public.finance_settings;
create policy finance_settings_access on public.finance_settings for all to authenticated
  using (public.finanzas_can_access(business_id)) with check (public.finanzas_can_access(business_id));

-- El libro solo se lee: se escribe mediante funciones y no se edita ni se borra (se corrige con un movimiento inverso).
drop policy if exists finance_movements_select on public.finance_movements;
create policy finance_movements_select on public.finance_movements for select to authenticated
  using (public.finanzas_can_access(business_id));

drop policy if exists finance_partners_access on public.finance_partners;
create policy finance_partners_access on public.finance_partners for all to authenticated
  using (public.finanzas_can_access(business_id)) with check (public.finanzas_can_access(business_id));

-- finance_pins: sin policies (nadie la lee directo); solo las funciones.

drop policy if exists fixed_expense_defs_access on public.fixed_expense_defs;
create policy fixed_expense_defs_access on public.fixed_expense_defs for all to authenticated
  using (public.finanzas_can_access(business_id)) with check (public.finanzas_can_access(business_id));

drop policy if exists fixed_expense_payments_select on public.fixed_expense_payments;
create policy fixed_expense_payments_select on public.fixed_expense_payments for select to authenticated
  using (public.finanzas_can_access(business_id));

revoke all on public.finance_settings, public.finance_movements, public.finance_partners, public.finance_pins,
  public.fixed_expense_defs, public.fixed_expense_payments from anon, public;
grant select, insert, update on public.finance_settings to authenticated;
grant select on public.finance_movements to authenticated;
grant select, insert, update, delete on public.finance_partners to authenticated;
grant select, insert, update, delete on public.fixed_expense_defs to authenticated;
grant select on public.fixed_expense_payments to authenticated;

-- El libro es inalterable.
create or replace function public.finance_movements_inalterable()
returns trigger language plpgsql as $$
begin
  raise exception 'Los movimientos de Finanzas no se editan ni se borran: corregilos con un movimiento inverso.';
end;
$$;
drop trigger if exists trg_finance_movements_inalterable on public.finance_movements;
create trigger trg_finance_movements_inalterable before update or delete on public.finance_movements
  for each row execute function public.finance_movements_inalterable();

-- ── Resumen: sumas que salen de datos que el celular no debería bajar completos ─────────────────────────────
-- Fondos acumulados = saldos iniciales + cierres de caja desde la fecha de inicio + (caja abierta, se suma en la app)
--                     + movimientos del libro que no pasan por la caja − gastos pagados con fondos del negocio.
create or replace function public.finanzas_resumen_v1(p_business uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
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
  select * into s from public.finance_settings where business_id = p_business;
  if not found then
    return jsonb_build_object('configured', false);
  end if;

  select coalesce(sum(coalesce(c.efectivo_contado, 0)), 0),
         coalesce(sum(coalesce(c.dinero_cuenta_real, c.dinero_cuenta_esperado, 0)), 0),
         count(*)
    into v_cierre_ef, v_cierre_bk, v_cierres
    from public.caja_cierres c
   where c.business_id = p_business and c.estado = 'cerrada' and c.fecha >= s.start_date;

  -- Libro: un retiro con origen 'caja' ya bajó la caja del día (por eso ya está en el efectivo contado): no se resta dos veces.
  select coalesce(sum(delta) filter (where account = 'efectivo'), 0),
         coalesce(sum(delta) filter (where account = 'banco'), 0)
    into v_led_ef, v_led_bk
    from public.finance_movements m
   where m.business_id = p_business and m.account in ('efectivo', 'banco')
     and (m.origin is null or m.origin = 'fondos');

  select coalesce(sum(e.amount) filter (where lower(coalesce(e.payment_method, 'efectivo')) = 'efectivo'), 0),
         coalesce(sum(e.amount) filter (where lower(coalesce(e.payment_method, 'efectivo')) <> 'efectivo'), 0)
    into v_gasto_ef, v_gasto_bk
    from public.expenses e
   where e.business_id = p_business and e.funds_source = 'otros' and e.date >= s.start_date;

  -- Liquidaciones y adelantos a profesionales pagados con fondos del negocio (origen 'externo'): salen de los fondos acumulados.
  -- Los pagados con la caja del día ya están descontados en el cierre.
  select coalesce(sum(x.amount) filter (where lower(coalesce(x.payment_method, '')) in ('efectivo', 'cash')), 0),
         coalesce(sum(x.amount) filter (where lower(coalesce(x.payment_method, '')) not in ('efectivo', 'cash')), 0)
    into v_liq_ef, v_liq_bk
    from (
      select sp.amount, sp.payment_method from public.settlement_payments sp
       where sp.business_id = p_business and sp.funds_source = 'externo'
         and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
      union all
      select pa.amount, pa.payment_method from public.professional_advances pa
       where pa.business_id = p_business and pa.funds_source = 'externo'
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
$$;
revoke all on function public.finanzas_resumen_v1(uuid) from public, anon;
grant execute on function public.finanzas_resumen_v1(uuid) to authenticated;

-- ── Saldo inicial, ajustes, aportes y traspasos entre efectivo y banco ─────────────────────────────────────
create or replace function public.finanzas_registrar_movimiento_v1(
  p_business uuid,
  p_kind text,
  p_account text,
  p_to_account text,
  p_amount numeric,
  p_note text default null,
  p_user_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group uuid := gen_random_uuid();
  v_id uuid;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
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
    insert into public.finance_movements (business_id, kind, account, delta, group_id, note, created_by, created_by_name)
    values (p_business, 'traspaso', p_account, -p_amount, v_group, p_note, auth.uid(), p_user_name);
    insert into public.finance_movements (business_id, kind, account, delta, group_id, note, created_by, created_by_name)
    values (p_business, 'traspaso', p_to_account, p_amount, v_group, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  elsif p_kind in ('saldo_inicial', 'aporte') then
    if p_amount < 0 then raise exception 'El importe debe ser positivo.'; end if;
    insert into public.finance_movements (business_id, kind, account, delta, partner_id, note, created_by, created_by_name)
    values (p_business, p_kind, p_account, p_amount, case when p_kind = 'aporte' then auth.uid() end, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  elsif p_kind = 'ajuste' then
    -- El ajuste puede ser positivo o negativo (por ejemplo, para igualar el saldo real del banco).
    insert into public.finance_movements (business_id, kind, account, delta, note, created_by, created_by_name)
    values (p_business, 'ajuste', p_account, p_amount, p_note, auth.uid(), p_user_name)
    returning id into v_id;
  else
    raise exception 'Tipo de movimiento no válido.';
  end if;
  return v_id;
end;
$$;
revoke all on function public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text) from public, anon;
grant execute on function public.finanzas_registrar_movimiento_v1(uuid, text, text, text, numeric, text, text) to authenticated;

-- ── Reserva separada (no cambia los fondos: solo los aparta del retiro recomendado) ────────────────────────
create or replace function public.finanzas_separar_reserva_v1(p_business uuid, p_new_amount numeric, p_user_name text default null)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old numeric;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  if p_new_amount is null or p_new_amount < 0 then
    raise exception 'El importe de la reserva no puede ser negativo.';
  end if;
  select reserve_amount into v_old from public.finance_settings where business_id = p_business for update;
  if not found then
    raise exception 'Primero configurá los saldos iniciales de Finanzas.';
  end if;
  if p_new_amount = v_old then return v_old; end if;
  update public.finance_settings set reserve_amount = p_new_amount, updated_at = now() where business_id = p_business;
  insert into public.finance_movements (business_id, kind, account, delta, created_by, created_by_name)
  values (p_business, 'reserva', 'reserva', p_new_amount - v_old, auth.uid(), p_user_name);
  return p_new_amount;
end;
$$;
revoke all on function public.finanzas_separar_reserva_v1(uuid, numeric, text) from public, anon;
grant execute on function public.finanzas_separar_reserva_v1(uuid, numeric, text) to authenticated;

-- ── Socios y propietarios (nombre y foto; el resto de los perfiles no son legibles entre sí) ──────────────
create or replace function public.finanzas_socios_v1(p_business uuid)
returns table (user_id uuid, full_name text, avatar_url text, role text, share_pct numeric, monthly_limit numeric, notify_withdrawals boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  return query
    select u.uid, coalesce(nullif(p.full_name, ''), u.fallback_name, ''), p.avatar_url, u.rol,
           coalesce(fp.share_pct, 0), fp.monthly_limit, coalesce(fp.notify_withdrawals, true)
      from (
        select b.owner_id as uid, 'owner'::text as rol, null::text as fallback_name, 0 as ord
          from public.businesses b where b.id = p_business and b.owner_id is not null
        union all
        select tm.auth_user_id, 'socio', tm.full_name, 1
          from public.team_members tm
         where tm.business_id = p_business and tm.role = 'socio' and tm.auth_user_id is not null
           and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked', 'invited')
      ) u
      left join public.profiles p on p.id = u.uid
      left join public.finance_partners fp on fp.business_id = p_business and fp.user_id = u.uid
     order by u.ord, 2;
end;
$$;
revoke all on function public.finanzas_socios_v1(uuid) from public, anon;
grant execute on function public.finanzas_socios_v1(uuid) to authenticated;

-- ── Retiro personal ─────────────────────────────────────────────────────────────────────────────────────
-- No es un gasto: no escribe en `expenses`. Con origen 'caja' registra el retiro en Caja (sin concepto) para que el efectivo
-- esperado no quede desfasado; con origen 'fondos' solo baja los fondos acumulados.
create or replace function public.finanzas_retirar_v1(
  p_business uuid,
  p_partner uuid,
  p_amount numeric,
  p_method text,
  p_origin text,
  p_note text default null,
  p_user_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
    insert into public.cash_movements (business_id, type, amount, method, note, created_by, usuario_id)
    values (p_business, 'retiro', p_amount, case when p_method = 'efectivo' then 'efectivo' else 'cuenta' end,
            'Retiro', p_user_name, auth.uid())
    returning id into v_cash_id;
  end if;

  insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, partner_id, cash_movement_id, note, created_by, created_by_name)
  values (p_business, 'retiro_personal', case when p_method = 'efectivo' then 'efectivo' else 'banco' end, -p_amount, p_origin, p_method,
          p_partner, v_cash_id, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), p_user_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text) from public, anon;
grant execute on function public.finanzas_retirar_v1(uuid, uuid, numeric, text, text, text, text) to authenticated;

-- ── Pago de un gasto fijo ──────────────────────────────────────────────────────────────────────────────
-- Crea el gasto normal en `expenses` con el nombre genérico "Gasto del negocio" (así Caja no muestra el concepto a
-- recepción ni profesionales) y deja el concepto real solo en fixed_expense_payments. El gasto cuenta una sola vez en los reportes.
create or replace function public.finanzas_pagar_gasto_fijo_v1(
  p_def uuid,
  p_amount numeric,
  p_method text,
  p_origin text,
  p_note text default null,
  p_user_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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

  insert into public.expenses (business_id, name, amount, type, payment_method, funds_source, date, note, user_name, created_by)
  values (d.business_id, 'Gasto del negocio', p_amount, 'fijo', p_method, case when p_origin = 'caja' then 'caja' else 'otros' end,
          (now() at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires'))::date, null, p_user_name, p_user_name)
  returning id into v_expense;

  insert into public.fixed_expense_payments (business_id, def_id, name, amount, due_date, payment_method, origin, expense_id, note, paid_by)
  values (d.business_id, d.id, d.name, p_amount, d.next_due, p_method, p_origin, v_expense, nullif(btrim(coalesce(p_note, '')), ''), p_user_name)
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
$$;
revoke all on function public.finanzas_pagar_gasto_fijo_v1(uuid, numeric, text, text, text, text) from public, anon;
grant execute on function public.finanzas_pagar_gasto_fijo_v1(uuid, numeric, text, text, text, text) to authenticated;

-- ── Anular un movimiento del libro: se agrega el movimiento inverso, el original queda ──────────────────────
create or replace function public.finanzas_anular_movimiento_v1(p_id uuid, p_reason text default null, p_user_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
    -- Retiro personal desde la caja del día: también se revierte el movimiento de Caja, con un ingreso del mismo importe.
    insert into public.cash_movements (business_id, type, amount, method, note, created_by, usuario_id)
    select cm.business_id, 'ingreso', cm.amount, cm.method, 'Anulación de retiro', p_user_name, auth.uid()
      from public.cash_movements cm where cm.id = m.cash_movement_id;
  end if;
  insert into public.finance_movements (business_id, kind, account, delta, origin, payment_method, partner_id, group_id, reverses_id, note, created_by, created_by_name)
  values (m.business_id, m.kind, m.account, -m.delta, m.origin, m.payment_method, m.partner_id, m.group_id, m.id,
          'Anulación' || coalesce(': ' || nullif(btrim(p_reason), ''), ''), auth.uid(), p_user_name)
  returning id into v_new;
  -- Un traspaso son dos filas: se anulan las dos juntas.
  if m.kind = 'traspaso' and m.group_id is not null then
    insert into public.finance_movements (business_id, kind, account, delta, group_id, reverses_id, note, created_by, created_by_name)
    select o.business_id, o.kind, o.account, -o.delta, o.group_id, o.id, 'Anulación', auth.uid(), p_user_name
      from public.finance_movements o
     where o.group_id = m.group_id and o.id <> m.id and o.reverses_id is null
       and not exists (select 1 from public.finance_movements r where r.reverses_id = o.id);
  end if;
  return v_new;
end;
$$;
revoke all on function public.finanzas_anular_movimiento_v1(uuid, text, text) from public, anon;
grant execute on function public.finanzas_anular_movimiento_v1(uuid, text, text) to authenticated;

-- ── Movimientos: todo lo que mueve el dinero del negocio, en un solo listado ───────────────────────────────
-- Jornadas cerradas (ingreso neto = efectivo contado + dinero en cuenta), salidas pagadas con fondos del negocio
-- (gastos, liquidaciones y adelantos) y el libro. La app los ordena y calcula saldo anterior / nuevo saldo.
create or replace function public.finanzas_movimientos_v1(p_business uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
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
   where c.business_id = p_business and c.estado = 'cerrada' and c.fecha >= s.start_date;

  select coalesce(jsonb_agg(x order by (x->>'at')), '[]'::jsonb) into v_salidas from (
    select jsonb_build_object('id', e.id, 'tipo', 'gasto', 'at', e.created_at,
             'concepto', coalesce(fp.name, e.name), 'fijo', fp.id is not null, 'amount', e.amount,
             'cuenta', case when lower(coalesce(e.payment_method, 'efectivo')) = 'efectivo' then 'efectivo' else 'banco' end,
             'usuario', e.user_name) as x
      from public.expenses e
      left join public.fixed_expense_payments fp on fp.expense_id = e.id
     where e.business_id = p_business and e.funds_source = 'otros' and e.date >= s.start_date
    union all
    select jsonb_build_object('id', sp.id, 'tipo', 'liquidacion', 'at', sp.paid_at, 'concepto', 'Liquidación de profesional',
             'amount', sp.amount, 'cuenta', case when lower(coalesce(sp.payment_method, '')) in ('efectivo', 'cash') then 'efectivo' else 'banco' end,
             'usuario', sp.paid_by_name)
      from public.settlement_payments sp
     where sp.business_id = p_business and sp.funds_source = 'externo'
       and (sp.paid_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
    union all
    select jsonb_build_object('id', pa.id, 'tipo', 'adelanto', 'at', pa.advanced_at, 'concepto', 'Adelanto a profesional',
             'amount', pa.amount, 'cuenta', case when lower(coalesce(pa.payment_method, '')) in ('efectivo', 'cash') then 'efectivo' else 'banco' end,
             'usuario', pa.registered_by_name)
      from public.professional_advances pa
     where pa.business_id = p_business and pa.funds_source = 'externo'
       and (pa.advanced_at at time zone 'America/Argentina/Buenos_Aires')::date >= s.start_date
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'kind', m.kind, 'account', m.account, 'delta', m.delta, 'origin', m.origin,
           'payment_method', m.payment_method, 'partner_id', m.partner_id, 'group_id', m.group_id,
           'reverses_id', m.reverses_id, 'note', m.note, 'at', m.created_at, 'usuario', m.created_by_name)
         order by m.created_at), '[]'::jsonb)
    into v_libro
    from public.finance_movements m where m.business_id = p_business;

  return jsonb_build_object('configured', true, 'start_date', s.start_date, 'jornadas', v_jornadas, 'salidas', v_salidas, 'libro', v_libro);
end;
$$;
revoke all on function public.finanzas_movimientos_v1(uuid) from public, anon;
grant execute on function public.finanzas_movimientos_v1(uuid) to authenticated;

-- Detalle de una jornada (ingresos por medio, gastos y cobros) para abrirla desde Movimientos.
create or replace function public.finanzas_detalle_jornada_v1(p_business uuid, p_fecha date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.caja_cierres%rowtype;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  select * into c from public.caja_cierres where business_id = p_business and fecha = p_fecha and estado = 'cerrada'
   order by created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('fecha', c.fecha, 'total_cobrado', c.total_cobrado, 'total_gastos', c.total_gastos,
    'efectivo', coalesce(c.efectivo_contado, 0), 'banco', coalesce(c.dinero_cuenta_real, c.dinero_cuenta_esperado, 0),
    'metodos', c.detalle_metodos_pago, 'gastos', c.gastos_snapshot, 'cobros', c.cobros_snapshot);
end;
$$;
revoke all on function public.finanzas_detalle_jornada_v1(uuid, date) from public, anon;
grant execute on function public.finanzas_detalle_jornada_v1(uuid, date) to authenticated;

-- ── PIN opcional (computadoras compartidas) ─────────────────────────────────────────────────────────────
create or replace function public.finanzas_set_pin_v1(p_business uuid, p_pin text, p_current text default null)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  cur text;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  select pin_hash into cur from public.finance_pins where business_id = p_business and user_id = auth.uid();
  if cur is not null and (p_current is null or crypt(p_current, cur) <> cur) then
    raise exception 'El PIN actual no es correcto.';
  end if;
  if p_pin is null or p_pin = '' then
    delete from public.finance_pins where business_id = p_business and user_id = auth.uid();
    return false;
  end if;
  if p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'El PIN debe tener entre 4 y 8 números.';
  end if;
  insert into public.finance_pins (business_id, user_id, pin_hash)
  values (p_business, auth.uid(), crypt(p_pin, gen_salt('bf')))
  on conflict (business_id, user_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null, updated_at = now();
  return true;
end;
$$;
revoke all on function public.finanzas_set_pin_v1(uuid, text, text) from public, anon;
grant execute on function public.finanzas_set_pin_v1(uuid, text, text) to authenticated;

-- Devuelve: 'sin_pin' | 'ok' | 'mal' | 'bloqueado'.
create or replace function public.finanzas_check_pin_v1(p_business uuid, p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.finance_pins%rowtype;
begin
  if not public.finanzas_can_access(p_business) then
    raise exception 'Finanzas está disponible solo para propietarios y socios.';
  end if;
  select * into r from public.finance_pins where business_id = p_business and user_id = auth.uid() for update;
  if not found then return 'sin_pin'; end if;
  if p_pin is null then return 'mal'; end if;
  if r.locked_until is not null and r.locked_until > now() then return 'bloqueado'; end if;
  if crypt(p_pin, r.pin_hash) = r.pin_hash then
    update public.finance_pins set failed = 0, locked_until = null where business_id = p_business and user_id = auth.uid();
    return 'ok';
  end if;
  update public.finance_pins
     set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
         locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' end
   where business_id = p_business and user_id = auth.uid();
  return 'mal';
end;
$$;
revoke all on function public.finanzas_check_pin_v1(uuid, text) from public, anon;
grant execute on function public.finanzas_check_pin_v1(uuid, text) to authenticated;

notify pgrst, 'reload schema';
