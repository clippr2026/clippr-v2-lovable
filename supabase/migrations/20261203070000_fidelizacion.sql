-- ============================================================================
-- Fidelización: tarjeta de sellos vinculada a la ficha del cliente
-- ============================================================================
-- Solo agrega (tablas, funciones, disparadores y una columna nueva en clients).
-- No modifica Caja, comisiones, señas, turnos ni liquidaciones: los disparadores
-- solo LEEN los cobros y, si algo falla, se registra un aviso y el cobro sigue igual.
--
-- Reglas:
-- · Un sello por cliente y por día con al menos un cobro COMPLETO (status cobrado) de un
--   servicio que participa (no productos, no cobros en $0, no ajustes). Si el cobro es de un
--   turno, el turno tiene que estar «charged». Sin sellos por cancelados, ausencias,
--   pendientes, parciales ni señas.
-- · Si el cobro se anula, se borra o deja de cumplir, el sello se anula (queda registrado).
--   Si la venta se restablece, el sello vuelve.
-- · La tarjeta tiene N visitas y una o más recompensas, cada una en una visita (la última, en la N).
--   La recompensa de la visita k se habilita al completar k-1 visitas válidas.
--   Canjear una intermedia no reinicia la tarjeta y esa visita cuenta como válida (aunque sea gratis).
--   La final se habilita con N-1 sellos: cierra el ciclo y empieza otra tarjeta; la visita en la que
--   se canjea la final no suma sello en la tarjeta nueva.
--   Si se anula un sello y la recompensa todavía no se canjeó, la recompensa se revoca.
-- · Nunca cuenta visitas anteriores a la activación de la tarjeta (ni del programa).
--
-- Reversión (probada en copia local): drop de los disparadores trg_fidelizacion_pago y trg_fidelizacion_turno,
-- de las tablas fidelizacion_* y de las funciones _fid_* y fidelizacion_*, y de la columna clients.fidelizacion_correos.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- Consentimiento para los correos de la tarjeta (se puede dar de baja desde el correo).
alter table public.clients add column if not exists fidelizacion_correos boolean not null default true;

create index if not exists payments_client_id_idx on public.payments (client_id);

create table public.fidelizacion_programas (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  activo boolean not null default false,
  visitas int not null default 8 check (visitas between 2 and 30),
  -- [{visita, tipo: porcentaje|monto|servicio|producto|otro, valor, descripcion}], la última en la visita N.
  recompensas jsonb not null default '[]'::jsonb,
  recompensa text not null default 'Un servicio gratis', -- descripción de la recompensa final (para textos cortos)
  servicios uuid[] not null default '{}', -- vacío = todos los servicios
  modalidad text not null default 'nuevos' check (modalidad in ('nuevos', 'todos', 'seleccionados')),
  correo text not null default 'cada_sello' check (correo in ('cada_sello', 'hitos')),
  diseno jsonb not null default '{}'::jsonb,
  activado_at timestamptz, -- primera vez que se activó: nada anterior cuenta
  actualizado_at timestamptz not null default now()
);

create table public.fidelizacion_tarjetas (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  token uuid not null default gen_random_uuid() unique,
  activada_at timestamptz not null default now(),
  origen text not null check (origen in ('automatica', 'manual', 'qr')),
  activada_por uuid,
  ciclo int not null default 1, -- tarjeta actual (cada recompensa final cierra un ciclo)
  unique (business_id, client_id)
);
create index fidelizacion_tarjetas_client_idx on public.fidelizacion_tarjetas (client_id);

create table public.fidelizacion_recompensas (
  id uuid primary key default gen_random_uuid(),
  tarjeta_id uuid not null references public.fidelizacion_tarjetas(id) on delete cascade,
  business_id uuid not null,
  ciclo int not null,
  posicion int not null, -- visita de la tarjeta en la que se usa
  final boolean not null default false,
  tipo text not null check (tipo in ('porcentaje', 'monto', 'servicio', 'producto', 'otro')),
  valor numeric,
  descripcion text not null,
  visitas int not null,
  ganada_at timestamptz not null default now(),
  estado text not null default 'disponible' check (estado in ('disponible', 'canjeada', 'revocada')),
  canjeada_at timestamptz,
  canjeada_por uuid,
  canjeada_por_nombre text,
  canjeada_dia date,
  payment_id uuid, -- cobro en el que se aplicó (sin FK: el historial queda aunque se borre)
  revocada_at timestamptz
);
create index fidelizacion_recompensas_tarjeta_idx on public.fidelizacion_recompensas (tarjeta_id);
-- Nunca dos recompensas vigentes para la misma visita del mismo ciclo (evita duplicados).
create unique index fidelizacion_recompensas_unica_uidx on public.fidelizacion_recompensas (tarjeta_id, ciclo, posicion) where estado <> 'revocada';
create index fidelizacion_recompensas_payment_idx on public.fidelizacion_recompensas (payment_id) where payment_id is not null;

create table public.fidelizacion_sellos (
  id uuid primary key default gen_random_uuid(),
  tarjeta_id uuid not null references public.fidelizacion_tarjetas(id) on delete cascade,
  business_id uuid not null,
  dia date not null,
  payment_id uuid, -- sin FK a propósito: si el cobro se borra, el sello anulado queda en el historial
  appointment_id uuid,
  employee_id uuid,
  creado_at timestamptz not null default now(),
  anulado_at timestamptz,
  anulado_motivo text,
  ciclo int, -- null = tarjeta actual; número = ciclo ya cerrado por su recompensa final
  unique (tarjeta_id, dia)
);
create index fidelizacion_sellos_business_idx on public.fidelizacion_sellos (business_id, creado_at);

create table public.fidelizacion_correos (
  id uuid primary key default gen_random_uuid(),
  tarjeta_id uuid not null references public.fidelizacion_tarjetas(id) on delete cascade,
  business_id uuid not null,
  tipo text not null check (tipo in ('activada', 'sello', 'recompensa', 'tarjeta')),
  creado_at timestamptz not null default now(),
  reclamado_at timestamptz,
  enviado_at timestamptz,
  intentos int not null default 0
);
-- Un solo correo pendiente por tarjeta: el correo muestra el estado al momento de enviarse.
create unique index fidelizacion_correos_pendiente_uidx on public.fidelizacion_correos (tarjeta_id) where enviado_at is null;

create table public.fidelizacion_codigos (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email text not null,
  codigo_hash text not null,
  creado_at timestamptz not null default now(),
  vence_at timestamptz not null,
  intentos int not null default 0,
  verificado_at timestamptz,
  usado_at timestamptz
);
create index fidelizacion_codigos_email_idx on public.fidelizacion_codigos (business_id, email, creado_at);

-- Lectura solo para el equipo del negocio; toda escritura pasa por las funciones de abajo.
do $$
declare t text;
begin
  foreach t in array array['fidelizacion_programas', 'fidelizacion_tarjetas', 'fidelizacion_recompensas', 'fidelizacion_sellos', 'fidelizacion_correos', 'fidelizacion_codigos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['fidelizacion_programas', 'fidelizacion_tarjetas', 'fidelizacion_recompensas', 'fidelizacion_sellos'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.user_is_business_member(business_id))', t || '_equipo_lee', t);
  end loop;
end $$;

-- ───────────────────────── reglas internas ─────────────────────────

create or replace function public._fid_admin(p_business uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (public.clippr_es_dueno(p_business) or exists (
    select 1 from public.team_members tm
     where tm.business_id = p_business and tm.auth_user_id = auth.uid()
       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
       and tm.role in ('admin_general', 'socio')))
$$;

create or replace function public._fid_momento(p public.payments)
returns timestamptz language sql immutable
as $$ select coalesce(p.paid_at, p.charged_at, p.created_at) $$;

create or replace function public._fid_dia(p public.payments)
returns date language sql immutable
as $$ select (coalesce(p.paid_at, p.charged_at, p.created_at) at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- ¿Este cobro cuenta como visita para el programa?
create or replace function public._fid_pago_valido(p public.payments, g public.fidelizacion_programas)
returns boolean language sql stable security definer set search_path = public
as $$
  select p.status = 'cobrado'
     and coalesce(p.payment_type, 'service') = 'service'
     and p.adjustment_of_payment_id is null
     -- Sin cargo no cuenta, salvo que sea la visita de una recompensa intermedia canjeada.
     and (coalesce(p.total, 0) > 0 or exists (select 1 from public.fidelizacion_recompensas r
                                               where r.payment_id = p.id and not r.final and r.estado = 'canjeada'))
     and (p.appointment_id is null or exists (select 1 from public.appointments a where a.id = p.appointment_id and a.status = 'charged'))
     and exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
        where coalesce(i ->> 'is_catalog', 'false') <> 'true'
          and (cardinality(g.servicios) = 0 or (i ->> 'id') = any (g.servicios::text[])))
$$;

create or replace function public._fid_email_valido(e text)
returns boolean language sql immutable
as $$ select btrim(coalesce(e, '')) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' $$;

-- Encola el correo de la tarjeta si corresponde (cliente con correo y sin baja).
create or replace function public._fid_encolar(p_tarjeta uuid, p_tipo text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_c public.clients;
  prioridad constant text[] := array['tarjeta', 'sello', 'activada', 'recompensa'];
begin
  select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta;
  if not found then return false; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id;
  select * into v_c from public.clients where id = v_t.client_id;
  if not public._fid_email_valido(v_c.email) or not coalesce(v_c.fidelizacion_correos, true) then return false; end if;
  if p_tipo = 'sello' and v_g.correo = 'hitos' then return false; end if;
  insert into public.fidelizacion_correos (tarjeta_id, business_id, tipo) values (v_t.id, v_t.business_id, p_tipo)
  on conflict (tarjeta_id) where enviado_at is null do update
    set tipo = case when array_position(prioridad, excluded.tipo) > array_position(prioridad, public.fidelizacion_correos.tipo)
                    then excluded.tipo else public.fidelizacion_correos.tipo end;
  return true;
end $$;

-- Habilita las recompensas que correspondan a la tarjeta actual y cierra el ciclo al llegar a la final.
-- Devuelve 2 si se habilitó una final, 1 si solo intermedias, 0 si nada.
create or replace function public._fid_formar_recompensas(p_tarjeta uuid)
returns int language plpgsql security definer set search_path = public
as $$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_n int;
  v_ids uuid[];
  r jsonb;
  k int;
  res int := 0;
begin
  select * into v_g from public.fidelizacion_programas where business_id = (select business_id from public.fidelizacion_tarjetas where id = p_tarjeta);
  if v_g.business_id is null then return 0; end if;
  loop
    select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta;
    select count(*) into v_n from public.fidelizacion_sellos where tarjeta_id = p_tarjeta and anulado_at is null and ciclo is null;
    -- Intermedias: la de la visita k se habilita con k-1 sellos; si se pierden sellos, la disponible se revoca.
    for r in select x from jsonb_array_elements(v_g.recompensas) x where (x ->> 'visita')::int < v_g.visitas loop
      k := (r ->> 'visita')::int;
      if v_n >= k - 1 then
        if not exists (select 1 from public.fidelizacion_recompensas where tarjeta_id = p_tarjeta and ciclo = v_t.ciclo and posicion = k and estado <> 'revocada') then
          insert into public.fidelizacion_recompensas (tarjeta_id, business_id, ciclo, posicion, final, tipo, valor, descripcion, visitas)
          values (p_tarjeta, v_t.business_id, v_t.ciclo, k, false, r ->> 'tipo', nullif(r ->> 'valor', '')::numeric, r ->> 'descripcion', v_g.visitas);
          res := greatest(res, 1);
        end if;
      else
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now()
         where tarjeta_id = p_tarjeta and ciclo = v_t.ciclo and posicion = k and estado = 'disponible';
      end if;
    end loop;
    exit when v_n < v_g.visitas - 1;
    -- Final: cierra el ciclo con N-1 sellos y empieza una tarjeta nueva.
    select array_agg(id) into v_ids from (
      select id from public.fidelizacion_sellos
       where tarjeta_id = p_tarjeta and anulado_at is null and ciclo is null
       order by dia, creado_at limit v_g.visitas - 1) s;
    select x into r from jsonb_array_elements(v_g.recompensas) x where (x ->> 'visita')::int = v_g.visitas limit 1;
    insert into public.fidelizacion_recompensas (tarjeta_id, business_id, ciclo, posicion, final, tipo, valor, descripcion, visitas)
    values (p_tarjeta, v_t.business_id, v_t.ciclo, v_g.visitas, true, coalesce(r ->> 'tipo', 'servicio'), nullif(r ->> 'valor', '')::numeric,
            coalesce(r ->> 'descripcion', v_g.recompensa), v_g.visitas);
    update public.fidelizacion_sellos set ciclo = v_t.ciclo where id = any (v_ids);
    update public.fidelizacion_tarjetas set ciclo = ciclo + 1 where id = p_tarjeta;
    res := 2;
  end loop;
  return res;
end $$;

-- Recalcula el sello de un día de una tarjeta a partir de los cobros reales (idempotente).
create or replace function public._fid_reevaluar(p_tarjeta uuid, p_dia date)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_p public.payments;
  v_s public.fidelizacion_sellos;
  v_f public.fidelizacion_recompensas;
  v_nuevo boolean := false;
  v_motivo text := 'Venta anulada o modificada';
  v_res int;
begin
  select * into v_t from public.fidelizacion_tarjetas where id = p_tarjeta for update;
  if not found then return; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id;
  if v_g.business_id is null then return; end if;

  select p.* into v_p from public.payments p
   where p.business_id = v_t.business_id and p.client_id = v_t.client_id
     and public._fid_dia(p) = p_dia
     and public._fid_momento(p) >= v_t.activada_at
     and public._fid_pago_valido(p, v_g)
   order by public._fid_momento(p), p.id
   limit 1;
  select * into v_s from public.fidelizacion_sellos where tarjeta_id = v_t.id and dia = p_dia for update;

  -- La visita en la que se canjea la recompensa final no suma sello en la tarjeta nueva.
  if v_p.id is not null and (v_s.id is null or v_s.ciclo is null) and exists (
       select 1 from public.fidelizacion_recompensas r
        where r.tarjeta_id = v_t.id and r.final and r.estado = 'canjeada' and r.canjeada_dia = p_dia) then
    v_p := null;
    v_motivo := 'Visita de la recompensa final';
  end if;

  if v_p.id is not null then
    if v_s.id is null then
      if not v_g.activo then return; end if; -- programa pausado: no suma sellos nuevos
      insert into public.fidelizacion_sellos (tarjeta_id, business_id, dia, payment_id, appointment_id, employee_id)
      values (v_t.id, v_t.business_id, p_dia, v_p.id, v_p.appointment_id, v_p.employee_id);
      v_nuevo := true;
    elsif v_s.anulado_at is not null then
      -- La venta se restableció: el sello vuelve a la tarjeta actual.
      update public.fidelizacion_sellos
         set anulado_at = null, anulado_motivo = null, ciclo = null,
             payment_id = v_p.id, appointment_id = v_p.appointment_id, employee_id = v_p.employee_id
       where id = v_s.id;
    elsif v_s.payment_id is distinct from v_p.id then
      update public.fidelizacion_sellos
         set payment_id = v_p.id, appointment_id = v_p.appointment_id, employee_id = v_p.employee_id
       where id = v_s.id;
    end if;
  elsif v_s.id is not null and v_s.anulado_at is null then
    update public.fidelizacion_sellos set anulado_at = now(), anulado_motivo = v_motivo where id = v_s.id;
    if v_s.ciclo is not null then
      -- El sello era de un ciclo ya cerrado: si su recompensa final no se canjeó, se revoca y ese
      -- ciclo se reabre (con los sellos posteriores); si ya se canjeó, queda como está.
      select * into v_f from public.fidelizacion_recompensas
       where tarjeta_id = v_t.id and ciclo = v_s.ciclo and final and estado <> 'revocada' limit 1;
      if v_f.id is not null and v_f.estado = 'disponible' then
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now() where id = v_f.id;
        update public.fidelizacion_recompensas set estado = 'revocada', revocada_at = now()
         where tarjeta_id = v_t.id and ciclo > v_s.ciclo and estado = 'disponible';
        update public.fidelizacion_sellos set ciclo = null where tarjeta_id = v_t.id and ciclo >= v_s.ciclo;
        update public.fidelizacion_tarjetas set ciclo = v_s.ciclo where id = v_t.id;
      end if;
    end if;
  end if;

  v_res := public._fid_formar_recompensas(v_t.id);
  if v_nuevo then
    perform public._fid_encolar(v_t.id, case
      when v_res > 0 then 'recompensa'
      when (select count(*) from public.fidelizacion_sellos where tarjeta_id = v_t.id) = 1 then 'activada'
      else 'sello' end);
  end if;
end $$;

-- Punto de entrada de los disparadores: activa la tarjeta si corresponde y recalcula el día.
create or replace function public._fid_procesar(p_business uuid, p_client uuid, p_dia date, p_payment uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_g public.fidelizacion_programas;
  v_t uuid;
  v_p public.payments;
begin
  if p_business is null or p_client is null or p_dia is null then return; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business;
  if v_g.business_id is null then return; end if;
  select id into v_t from public.fidelizacion_tarjetas where business_id = p_business and client_id = p_client;
  if v_t is null then
    if not v_g.activo or v_g.modalidad = 'seleccionados' or p_payment is null then return; end if;
    select * into v_p from public.payments where id = p_payment;
    if v_p.id is null or not public._fid_pago_valido(v_p, v_g) then return; end if;
    if v_g.activado_at is null or public._fid_momento(v_p) < v_g.activado_at then return; end if;
    if exists (select 1 from public.clients c where c.id = p_client and (c.es_generico or c.business_id <> p_business)) then return; end if;
    -- «Clientes nuevos»: solo si no tiene cobros de días anteriores.
    if v_g.modalidad = 'nuevos' and exists (
      select 1 from public.payments q
       where q.business_id = p_business and q.client_id = p_client and q.status = 'cobrado'
         and coalesce(q.payment_type, 'service') = 'service' and public._fid_dia(q) < p_dia) then
      return;
    end if;
    insert into public.fidelizacion_tarjetas (business_id, client_id, activada_at, origen)
    values (p_business, p_client, least(now(), public._fid_momento(v_p)), 'automatica')
    on conflict (business_id, client_id) do nothing;
    select id into v_t from public.fidelizacion_tarjetas where business_id = p_business and client_id = p_client;
  end if;
  perform public._fid_reevaluar(v_t, p_dia);
end $$;

create or replace function public._fid_trg_pago()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    if tg_op in ('UPDATE', 'DELETE') and old.client_id is not null then
      perform public._fid_procesar(old.business_id, old.client_id, public._fid_dia(old), null);
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.client_id is not null then
      perform public._fid_procesar(new.business_id, new.client_id, public._fid_dia(new), new.id);
    end if;
  exception when others then
    -- Nunca frenar un cobro por la fidelización.
    raise warning 'fidelizacion (pago): %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public._fid_trg_turno()
returns trigger language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  begin
    for r in select p.id, p.business_id, p.client_id, public._fid_dia(p) dia from public.payments p
              where p.appointment_id = new.id and p.client_id is not null loop
      perform public._fid_procesar(r.business_id, r.client_id, r.dia, r.id);
    end loop;
  exception when others then
    raise warning 'fidelizacion (turno): %', sqlerrm;
  end;
  return null;
end $$;

create trigger trg_fidelizacion_pago
  after insert or update of status, client_id, items, total, paid_at, charged_at, appointment_id, payment_type or delete
  on public.payments for each row execute function public._fid_trg_pago();
create trigger trg_fidelizacion_turno
  after update of status on public.appointments
  for each row when (old.status is distinct from new.status) execute function public._fid_trg_turno();

-- ───────────────────────── estado de una tarjeta ─────────────────────────

create or replace function public._fid_estado(p_tarjeta uuid, p_historial boolean)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id,
    'token', t.token,
    'activada_at', t.activada_at,
    'origen', t.origen,
    'ciclo', t.ciclo,
    'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
    'disponibles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'descripcion', r.descripcion, 'ganada_at', r.ganada_at,
                                   'tipo', r.tipo, 'valor', r.valor, 'posicion', r.posicion, 'final', r.final, 'ciclo', r.ciclo) order by r.ganada_at, r.posicion)
                     from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible'), '[]'::jsonb),
    -- Visitas de la tarjeta actual cuya recompensa ya se usó (para marcarlas en la tarjeta).
    'usadas', coalesce((select jsonb_agg(r.posicion) from public.fidelizacion_recompensas r
                         where r.tarjeta_id = t.id and r.ciclo = t.ciclo and r.estado = 'canjeada'), '[]'::jsonb),
    'canjeadas', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'canjeada'),
    'total_sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null),
    'historial', case when p_historial then coalesce((
      select jsonb_agg(h order by h ->> 'fecha' desc) from (
        select jsonb_build_object('tipo', case when s.anulado_at is null then 'sello' else 'sello_anulado' end,
                                  'fecha', coalesce(s.anulado_at, s.creado_at), 'dia', s.dia,
                                  'detalle', case when s.anulado_at is null then coalesce(e.full_name, '') else s.anulado_motivo end) h
          from public.fidelizacion_sellos s left join public.employees e on e.id = s.employee_id
         where s.tarjeta_id = t.id
        union all
        select jsonb_build_object('tipo', 'recompensa', 'fecha', r.ganada_at, 'detalle', r.descripcion)
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id
        union all
        select jsonb_build_object('tipo', 'canje', 'fecha', r.canjeada_at, 'detalle', r.descripcion || coalesce(' · ' || r.canjeada_por_nombre, ''))
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'canjeada'
        union all
        select jsonb_build_object('tipo', 'recompensa_revocada', 'fecha', r.revocada_at, 'detalle', r.descripcion)
          from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'revocada'
        union all
        select jsonb_build_object('tipo', 'activada', 'fecha', t.activada_at, 'detalle', t.origen)
      ) x), '[]'::jsonb) else null end)
  from public.fidelizacion_tarjetas t where t.id = p_tarjeta
$$;

create or replace function public._fid_programa_json(g public.fidelizacion_programas)
returns jsonb language sql stable
as $$
  select case when g.business_id is null then null else jsonb_build_object(
    'activo', g.activo, 'visitas', g.visitas, 'recompensas', g.recompensas, 'recompensa', g.recompensa,
    'servicios', to_jsonb(g.servicios), 'modalidad', g.modalidad, 'correo', g.correo, 'diseno', g.diseno,
    'activado_at', g.activado_at) end
$$;

-- Valida y ordena las recompensas configuradas. La última va siempre en la visita N.
create or replace function public._fid_normalizar_recompensas(p jsonb, p_visitas int)
returns jsonb language plpgsql immutable
as $$
declare
  r jsonb;
  v_out jsonb := '[]'::jsonb;
  v_visitas int[] := '{}';
  k int;
  v_tipo text;
  v_valor numeric;
  v_desc text;
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 or jsonb_array_length(p) > 6 then raise exception 'recompensas_invalidas'; end if;
  for r in select x from jsonb_array_elements(p) x loop
    k := (r ->> 'visita')::int;
    v_tipo := r ->> 'tipo';
    v_valor := nullif(r ->> 'valor', '')::numeric;
    v_desc := left(btrim(coalesce(r ->> 'descripcion', '')), 80);
    if k is null or k < 2 or k > p_visitas or k = any (v_visitas) then raise exception 'recompensas_invalidas'; end if;
    if v_tipo not in ('porcentaje', 'monto', 'servicio', 'producto', 'otro') then raise exception 'recompensas_invalidas'; end if;
    if v_tipo = 'porcentaje' and (v_valor is null or v_valor <= 0 or v_valor > 100) then raise exception 'recompensas_invalidas'; end if;
    if v_tipo = 'monto' and (v_valor is null or v_valor <= 0) then raise exception 'recompensas_invalidas'; end if;
    if v_tipo not in ('porcentaje', 'monto') then v_valor := null; end if;
    if v_desc = '' then
      v_desc := case v_tipo
        when 'porcentaje' then trim(to_char(v_valor, 'FM999')) || '% de descuento'
        when 'monto' then '$' || replace(trim(to_char(v_valor, 'FM999G999G999')), ',', '.') || ' de descuento'
        when 'servicio' then 'Servicio gratis'
        when 'producto' then 'Producto de regalo'
        else null end;
      if v_desc is null then raise exception 'recompensas_invalidas'; end if;
    end if;
    v_visitas := v_visitas || k;
    v_out := v_out || jsonb_build_object('visita', k, 'tipo', v_tipo, 'valor', v_valor, 'descripcion', v_desc);
  end loop;
  if not (p_visitas = any (v_visitas)) then raise exception 'falta_recompensa_final'; end if;
  return (select jsonb_agg(x order by (x ->> 'visita')::int) from jsonb_array_elements(v_out) x);
end $$;

-- ───────────────────────── funciones para el equipo ─────────────────────────

create or replace function public.fidelizacion_programa(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare v_g public.fidelizacion_programas;
begin
  if not public.user_is_business_member(p_business) then raise exception 'sin_acceso'; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business;
  return jsonb_build_object('programa', public._fid_programa_json(v_g),
    'puede_configurar', public._fid_admin(p_business),
    'slug', (select slug from public.businesses where id = p_business),
    'negocio', public._fid_negocio_json(p_business));
end $$;

create or replace function public.fidelizacion_programa_guardar(p_business uuid, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_g public.fidelizacion_programas;
  v_activo boolean := coalesce((p_datos ->> 'activo')::boolean, false);
  v_visitas int := (p_datos ->> 'visitas')::int;
  v_recompensas jsonb;
  v_diseno jsonb := coalesce(p_datos -> 'diseno', '{}'::jsonb);
  r record;
begin
  if not public._fid_admin(p_business) then raise exception 'sin_acceso'; end if;
  if v_visitas is null or v_visitas not between 2 and 30 then raise exception 'recompensas_invalidas'; end if;
  v_recompensas := public._fid_normalizar_recompensas(p_datos -> 'recompensas', v_visitas);
  if jsonb_typeof(v_diseno) <> 'object' then v_diseno := '{}'::jsonb; end if;
  v_diseno := jsonb_strip_nulls(jsonb_build_object(
    'color', case when (v_diseno ->> 'color') ~ '^#[0-9a-fA-F]{6}$' then v_diseno ->> 'color' end,
    'fondo', case when v_diseno ->> 'fondo' in ('oscuro', 'claro') then v_diseno ->> 'fondo' end,
    'logo', case when jsonb_typeof(v_diseno -> 'logo') = 'boolean' then v_diseno -> 'logo' end,
    'nombre', nullif(left(btrim(coalesce(v_diseno ->> 'nombre', '')), 40), ''),
    'lema', nullif(left(btrim(coalesce(v_diseno ->> 'lema', '')), 60), '')));
  insert into public.fidelizacion_programas as g (business_id, activo, visitas, recompensas, recompensa, servicios, modalidad, correo, diseno, activado_at, actualizado_at)
  values (p_business, v_activo, v_visitas, v_recompensas,
          (select x ->> 'descripcion' from jsonb_array_elements(v_recompensas) x where (x ->> 'visita')::int = v_visitas),
          coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_datos -> 'servicios', '[]'::jsonb)) x), '{}'),
          coalesce(p_datos ->> 'modalidad', 'nuevos'),
          coalesce(p_datos ->> 'correo', 'cada_sello'),
          v_diseno,
          case when v_activo then now() end,
          now())
  on conflict (business_id) do update set
    activo = excluded.activo, visitas = excluded.visitas, recompensas = excluded.recompensas,
    recompensa = excluded.recompensa, servicios = excluded.servicios, modalidad = excluded.modalidad,
    correo = excluded.correo, diseno = excluded.diseno,
    activado_at = coalesce(g.activado_at, excluded.activado_at), actualizado_at = now()
  returning * into v_g;
  -- Con la configuración nueva, las tarjetas que ya llegan a una recompensa la habilitan.
  for r in select id from public.fidelizacion_tarjetas where business_id = p_business loop
    if public._fid_formar_recompensas(r.id) > 0 then perform public._fid_encolar(r.id, 'recompensa'); end if;
  end loop;
  return public._fid_programa_json(v_g);
end $$;

create or replace function public.fidelizacion_cliente(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_c public.clients;
  v_g public.fidelizacion_programas;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_c.business_id;
  select id into v_t from public.fidelizacion_tarjetas where client_id = p_client and business_id = v_c.business_id;
  return jsonb_build_object(
    'programa', public._fid_programa_json(v_g),
    'tarjeta', case when v_t is null then null else public._fid_estado(v_t, true) end,
    'generico', v_c.es_generico,
    'email', case when public._fid_email_valido(v_c.email) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos,
    'slug', (select slug from public.businesses where id = v_c.business_id),
    'negocio', public._fid_negocio_json(v_c.business_id));
end $$;

create or replace function public.fidelizacion_activar(p_client uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_c public.clients;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  if v_c.es_generico then raise exception 'ficha_generica'; end if;
  if not exists (select 1 from public.fidelizacion_programas where business_id = v_c.business_id and activo) then
    raise exception 'programa_inactivo';
  end if;
  insert into public.fidelizacion_tarjetas (business_id, client_id, activada_at, origen, activada_por)
  values (v_c.business_id, v_c.id, now(), 'manual', auth.uid())
  on conflict (business_id, client_id) do nothing
  returning id into v_t;
  if v_t is not null then perform public._fid_encolar(v_t, 'activada'); end if;
  return public.fidelizacion_cliente(p_client);
end $$;

-- Canje (desde la ficha o al cobrar). Con p_payment queda vinculado al cobro donde se aplicó.
create or replace function public.fidelizacion_canjear(p_recompensa uuid, p_payment uuid default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_r public.fidelizacion_recompensas;
  v_t public.fidelizacion_tarjetas;
  v_p public.payments;
  v_nombre text;
  v_dia date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select * into v_r from public.fidelizacion_recompensas where id = p_recompensa for update;
  if v_r.id is null or not public.user_is_business_member(v_r.business_id) then raise exception 'sin_acceso'; end if;
  if v_r.estado <> 'disponible' then raise exception 'recompensa_no_disponible'; end if;
  select * into v_t from public.fidelizacion_tarjetas where id = v_r.tarjeta_id;
  if p_payment is not null then
    select * into v_p from public.payments where id = p_payment and business_id = v_r.business_id and client_id = v_t.client_id;
    if v_p.id is null then raise exception 'sin_acceso'; end if;
    v_dia := public._fid_dia(v_p);
  end if;
  select coalesce(nullif(btrim(tm.full_name), ''), nullif(btrim(p.full_name), '')) into v_nombre
    from (select auth.uid() uid) u
    left join public.team_members tm on tm.auth_user_id = u.uid and tm.business_id = v_r.business_id
    left join public.profiles p on p.id = u.uid
   limit 1;
  update public.fidelizacion_recompensas
     set estado = 'canjeada', canjeada_at = now(), canjeada_por = auth.uid(), canjeada_por_nombre = v_nombre,
         canjeada_dia = v_dia, payment_id = p_payment
   where id = v_r.id;
  -- Final: esa visita no suma sello en la tarjeta nueva. Intermedia: su visita cuenta aunque sea gratis.
  perform public._fid_reevaluar(v_t.id, v_dia);
  return public.fidelizacion_cliente(v_t.client_id);
end $$;

create or replace function public.fidelizacion_enviar(p_client uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  v_c public.clients;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  select id into v_t from public.fidelizacion_tarjetas where client_id = p_client and business_id = v_c.business_id;
  if v_t is null then raise exception 'sin_tarjeta'; end if;
  if not public._fid_email_valido(v_c.email) then raise exception 'sin_correo'; end if;
  -- Pedido explícito del negocio: vuelve a habilitar los correos de la tarjeta.
  update public.clients set fidelizacion_correos = true where id = p_client and not fidelizacion_correos;
  return public._fid_encolar(v_t, 'tarjeta');
end $$;

create or replace function public.fidelizacion_correos_cliente(p_client uuid, p_acepta boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare v_b uuid;
begin
  select business_id into v_b from public.clients where id = p_client;
  if v_b is null or not public.user_is_business_member(v_b) then raise exception 'sin_acceso'; end if;
  update public.clients set fidelizacion_correos = coalesce(p_acepta, true) where id = p_client;
end $$;

-- Para Caja: el sello que acaba de sumar este cliente (últimos 3 minutos).
create or replace function public.fidelizacion_ultimo_sello(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_c public.clients;
  v_s public.fidelizacion_sellos;
  v_g public.fidelizacion_programas;
  v_e jsonb;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then return null; end if;
  select s.* into v_s from public.fidelizacion_sellos s join public.fidelizacion_tarjetas t on t.id = s.tarjeta_id
   where t.client_id = p_client and s.anulado_at is null and s.creado_at > now() - interval '3 minutes'
     and t.business_id = v_c.business_id
   order by s.creado_at desc limit 1;
  if v_s.id is null then return null; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_c.business_id;
  v_e := public._fid_estado(v_s.tarjeta_id, false);
  return jsonb_build_object('nombre', v_c.full_name, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas,
    'usadas', v_e -> 'usadas',
    'diseno', v_g.diseno, 'negocio', public._fid_negocio_json(v_c.business_id),
    'correo', v_g.correo,
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles',
    'completo', v_s.ciclo is not null,
    'email', case when public._fid_email_valido(v_c.email) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos);
end $$;

create or replace function public.fidelizacion_panel(p_business uuid, p_buscar text default null)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_g public.fidelizacion_programas;
  v_q text := nullif(lower(btrim(coalesce(p_buscar, ''))), '');
begin
  if not public._fid_admin(p_business) then raise exception 'sin_acceso'; end if;
  select * into v_g from public.fidelizacion_programas where business_id = p_business;
  return jsonb_build_object(
    'participantes', (select count(*) from public.fidelizacion_tarjetas where business_id = p_business),
    'sellos', (select count(*) from public.fidelizacion_sellos where business_id = p_business and anulado_at is null),
    'disponibles', (select count(*) from public.fidelizacion_recompensas where business_id = p_business and estado = 'disponible'),
    'canjeadas', (select count(*) from public.fidelizacion_recompensas where business_id = p_business and estado = 'canjeada'),
    'clientes', coalesce((
      select jsonb_agg(x order by (x ->> 'disponibles')::int desc, (x ->> 'sellos')::int desc, x ->> 'nombre')
        from (
          select jsonb_build_object('client_id', c.id, 'nombre', c.full_name, 'telefono', c.phone,
                   'sellos', (select count(*) from public.fidelizacion_sellos s where s.tarjeta_id = t.id and s.anulado_at is null and s.ciclo is null),
                   'disponibles', (select count(*) from public.fidelizacion_recompensas r where r.tarjeta_id = t.id and r.estado = 'disponible'),
                   'activada_at', t.activada_at) x
            from public.fidelizacion_tarjetas t join public.clients c on c.id = t.client_id
           where t.business_id = p_business
             and (v_q is null or lower(c.full_name) like '%' || v_q || '%' or coalesce(c.phone, '') like '%' || v_q || '%'
                  or lower(coalesce(c.email, '')) like '%' || v_q || '%')
           limit 300) y), '[]'::jsonb),
    'visitas', v_g.visitas);
end $$;

-- ───────────────────────── página pública y QR ─────────────────────────

create or replace function public._fid_negocio_json(p_business uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('nombre', b.name, 'slug', b.slug, 'logo', coalesce(b.avatar_url, b.logo_url),
                            'branding', coalesce((s.schedule -> '_branding')::jsonb, '{}'::jsonb))
    from public.businesses b left join public.business_settings s on s.business_id = b.id
   where b.id = p_business
$$;

create or replace function public.fidelizacion_publica(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_b uuid;
  v_g public.fidelizacion_programas;
begin
  select id into v_b from public.businesses where slug = p_slug;
  if v_b is null then return null; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_b;
  if v_g.business_id is null then return jsonb_build_object('negocio', public._fid_negocio_json(v_b), 'programa', null); end if;
  return jsonb_build_object('negocio', public._fid_negocio_json(v_b),
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas,
      'diseno', v_g.diseno, 'inscripcion', v_g.activo and v_g.modalidad in ('nuevos', 'todos')));
end $$;

create or replace function public.fidelizacion_tarjeta(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_c public.clients;
  v_e jsonb;
begin
  select * into v_t from public.fidelizacion_tarjetas where token = p_token;
  if v_t.id is null then return null; end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id;
  select * into v_c from public.clients where id = v_t.client_id;
  v_e := public._fid_estado(v_t.id, true);
  return jsonb_build_object('negocio', public._fid_negocio_json(v_t.business_id),
    'programa', jsonb_build_object('activo', v_g.activo, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas, 'diseno', v_g.diseno),
    'cliente', split_part(btrim(v_c.full_name), ' ', 1),
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles', 'canjeadas', v_e -> 'canjeadas', 'usadas', v_e -> 'usadas',
    'activada_at', v_t.activada_at,
    -- Historial sin nombres del equipo.
    'historial', coalesce((select jsonb_agg(h - 'detalle' || case when h ->> 'tipo' in ('recompensa', 'canje') then jsonb_build_object('detalle', split_part(h ->> 'detalle', ' · ', 1)) else '{}'::jsonb end)
                             from jsonb_array_elements(v_e -> 'historial') h where h ->> 'tipo' <> 'activada'), '[]'::jsonb),
    'tiene_correo', public._fid_email_valido(v_c.email),
    'acepta_correos', v_c.fidelizacion_correos);
end $$;

create or replace function public.fidelizacion_baja(p_token uuid, p_acepta boolean)
returns boolean language sql security definer set search_path = public
as $$
  update public.clients c set fidelizacion_correos = coalesce(p_acepta, false)
    from public.fidelizacion_tarjetas t where t.token = p_token and c.id = t.client_id
  returning true
$$;

-- Lo usa la función del servidor que manda el código (nunca el navegador).
create or replace function public.fidelizacion_codigo_crear(p_slug text, p_email text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_b uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_codigo text := lpad((floor(random() * 1000000))::int::text, 6, '0');
  v_id uuid := gen_random_uuid();
begin
  select b.id into v_b from public.businesses b join public.fidelizacion_programas g on g.business_id = b.id
   where b.slug = p_slug and g.activo;
  if v_b is null or not public._fid_email_valido(v_email) then return null; end if;
  -- Límites: 3 códigos por correo cada 15 minutos y 60 por negocio por hora.
  if (select count(*) from public.fidelizacion_codigos where business_id = v_b and email = v_email and creado_at > now() - interval '15 minutes') >= 3
     or (select count(*) from public.fidelizacion_codigos where business_id = v_b and creado_at > now() - interval '1 hour') >= 60 then
    return null;
  end if;
  insert into public.fidelizacion_codigos (id, business_id, email, codigo_hash, vence_at)
  values (v_id, v_b, v_email, encode(extensions.digest(v_codigo || ':' || v_id::text, 'sha256'), 'hex'), now() + interval '15 minutes');
  return jsonb_build_object('codigo', v_codigo, 'email', v_email, 'negocio', public._fid_negocio_json(v_b));
end $$;

create or replace function public.fidelizacion_verificar(p_slug text, p_email text, p_codigo text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_b uuid;
  v_g public.fidelizacion_programas;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_k public.fidelizacion_codigos;
  v_c public.clients;
  v_t public.fidelizacion_tarjetas;
begin
  select id into v_b from public.businesses where slug = p_slug;
  select * into v_g from public.fidelizacion_programas where business_id = v_b;
  if v_g.business_id is null or not v_g.activo then return jsonb_build_object('estado', 'inactivo'); end if;
  select * into v_k from public.fidelizacion_codigos
   where business_id = v_b and email = v_email and usado_at is null and verificado_at is null
   order by creado_at desc limit 1 for update;
  if v_k.id is null or v_k.vence_at < now() then return jsonb_build_object('estado', 'vencido'); end if;
  if v_k.intentos >= 5 then return jsonb_build_object('estado', 'bloqueado'); end if;
  if encode(extensions.digest(btrim(coalesce(p_codigo, '')) || ':' || v_k.id::text, 'sha256'), 'hex') <> v_k.codigo_hash then
    update public.fidelizacion_codigos set intentos = intentos + 1 where id = v_k.id;
    return jsonb_build_object('estado', 'incorrecto', 'restantes', 4 - v_k.intentos);
  end if;
  update public.fidelizacion_codigos set verificado_at = now() where id = v_k.id;

  -- Ficha existente con ese correo (si hay varias, la que ya tiene tarjeta o la más usada).
  select c.* into v_c from public.clients c left join public.fidelizacion_tarjetas t on t.client_id = c.id
   where c.business_id = v_b and not c.es_generico and lower(btrim(coalesce(c.email, ''))) = v_email
   order by (t.id is not null) desc, coalesce(c.total_visits, 0) desc, c.created_at
   limit 1;
  if v_c.id is not null then
    update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
    select * into v_t from public.fidelizacion_tarjetas where client_id = v_c.id and business_id = v_b;
    if v_t.id is not null then return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token); end if;
    -- Sin tarjeta: «Todos» la activa; «Nuevos» solo si todavía no tuvo visitas.
    if v_g.modalidad = 'todos' or (v_g.modalidad = 'nuevos' and not exists (
         select 1 from public.payments q where q.client_id = v_c.id and q.status = 'cobrado' and coalesce(q.payment_type, 'service') = 'service')) then
      insert into public.fidelizacion_tarjetas (business_id, client_id, activada_at, origen)
      values (v_b, v_c.id, now(), 'qr') returning * into v_t;
      perform public._fid_encolar(v_t.id, 'activada');
      return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token);
    end if;
    return jsonb_build_object('estado', 'sin_tarjeta');
  end if;
  if v_g.modalidad in ('nuevos', 'todos') then return jsonb_build_object('estado', 'inscribir', 'ticket', v_k.id); end if;
  update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
  return jsonb_build_object('estado', 'sin_ficha');
end $$;

create or replace function public.fidelizacion_inscribir(p_ticket uuid, p_nombre text, p_telefono text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_k public.fidelizacion_codigos;
  v_g public.fidelizacion_programas;
  v_nombre text := left(btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_c uuid;
  v_t public.fidelizacion_tarjetas;
begin
  select * into v_k from public.fidelizacion_codigos where id = p_ticket for update;
  if v_k.id is null or v_k.verificado_at is null or v_k.usado_at is not null or v_k.verificado_at < now() - interval '30 minutes' then
    return jsonb_build_object('estado', 'vencido');
  end if;
  select * into v_g from public.fidelizacion_programas where business_id = v_k.business_id;
  if not coalesce(v_g.activo, false) or v_g.modalidad not in ('nuevos', 'todos') then return jsonb_build_object('estado', 'inactivo'); end if;
  if length(v_nombre) < 2 then return jsonb_build_object('estado', 'nombre'); end if;
  if v_tel <> '' and length(v_tel) < 8 then return jsonb_build_object('estado', 'telefono'); end if;
  -- Sin fichas duplicadas: si el teléfono ya está en otra ficha, se resuelve en el local.
  if v_tel <> '' and exists (select 1 from public.clients c where c.business_id = v_k.business_id and not c.es_generico
                               and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(v_tel, 8)) then
    return jsonb_build_object('estado', 'telefono_existente');
  end if;
  select id into v_c from public.clients where business_id = v_k.business_id and not es_generico and lower(btrim(coalesce(email, ''))) = v_k.email limit 1;
  if v_c is null then
    insert into public.clients (business_id, full_name, phone, email, origen, source)
    values (v_k.business_id, v_nombre, nullif(v_tel, ''), v_k.email, 'online', 'fidelizacion') returning id into v_c;
  end if;
  update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
  insert into public.fidelizacion_tarjetas (business_id, client_id, activada_at, origen)
  values (v_k.business_id, v_c, now(), 'qr')
  on conflict (business_id, client_id) do nothing;
  select * into v_t from public.fidelizacion_tarjetas where business_id = v_k.business_id and client_id = v_c;
  perform public._fid_encolar(v_t.id, 'activada');
  return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token);
end $$;

-- ───────────────────────── cola de correos (servidor) ─────────────────────────

create or replace function public.fidelizacion_correos_pendientes(p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v jsonb;
begin
  with elegidos as (
    select q.id from public.fidelizacion_correos q
     where q.enviado_at is null and q.intentos < 5
       and (q.reclamado_at is null or q.reclamado_at < now() - interval '10 minutes')
     order by q.creado_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), reclamados as (
    update public.fidelizacion_correos q set reclamado_at = now(), intentos = q.intentos + 1
      from elegidos e where q.id = e.id
    returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'tipo', r.tipo, 'email', btrim(c.email), 'cliente', split_part(btrim(c.full_name), ' ', 1),
    'token', t.token, 'negocio', public._fid_negocio_json(t.business_id),
    'business_email', b.email,
    'programa', jsonb_build_object('visitas', g.visitas, 'recompensa', g.recompensa, 'recompensas', g.recompensas, 'diseno', g.diseno),
    'estado', public._fid_estado(t.id, false) - 'historial',
    'valido', public._fid_email_valido(c.email) and c.fidelizacion_correos and g.activo)), '[]'::jsonb)
    into v
    from reclamados r
    join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
    join public.clients c on c.id = t.client_id
    join public.businesses b on b.id = t.business_id
    join public.fidelizacion_programas g on g.business_id = t.business_id;
  return v;
end $$;

create or replace function public.fidelizacion_correo_listo(p_id uuid, p_enviado boolean)
returns void language sql security definer set search_path = public
as $$
  update public.fidelizacion_correos
     set enviado_at = case when p_enviado then now() else enviado_at end,
         reclamado_at = case when p_enviado then reclamado_at else null end
   where id = p_id and enviado_at is null
$$;

-- ───────────────────────── permisos ─────────────────────────

revoke all on function
  public._fid_admin(uuid), public._fid_momento(public.payments), public._fid_dia(public.payments),
  public._fid_pago_valido(public.payments, public.fidelizacion_programas), public._fid_email_valido(text),
  public._fid_encolar(uuid, text), public._fid_formar_recompensas(uuid), public._fid_reevaluar(uuid, date),
  public._fid_procesar(uuid, uuid, date, uuid), public._fid_trg_pago(), public._fid_trg_turno(),
  public._fid_estado(uuid, boolean), public._fid_programa_json(public.fidelizacion_programas), public._fid_negocio_json(uuid),
  public._fid_normalizar_recompensas(jsonb, int),
  public.fidelizacion_programa(uuid), public.fidelizacion_programa_guardar(uuid, jsonb), public.fidelizacion_cliente(uuid),
  public.fidelizacion_activar(uuid), public.fidelizacion_canjear(uuid, uuid), public.fidelizacion_enviar(uuid),
  public.fidelizacion_correos_cliente(uuid, boolean), public.fidelizacion_ultimo_sello(uuid), public.fidelizacion_panel(uuid, text),
  public.fidelizacion_publica(text), public.fidelizacion_tarjeta(uuid), public.fidelizacion_baja(uuid, boolean),
  public.fidelizacion_codigo_crear(text, text), public.fidelizacion_verificar(text, text, text), public.fidelizacion_inscribir(uuid, text, text),
  public.fidelizacion_correos_pendientes(int), public.fidelizacion_correo_listo(uuid, boolean)
from public, anon, authenticated;

grant execute on function
  public.fidelizacion_programa(uuid), public.fidelizacion_programa_guardar(uuid, jsonb), public.fidelizacion_cliente(uuid),
  public.fidelizacion_activar(uuid), public.fidelizacion_canjear(uuid, uuid), public.fidelizacion_enviar(uuid),
  public.fidelizacion_correos_cliente(uuid, boolean), public.fidelizacion_ultimo_sello(uuid), public.fidelizacion_panel(uuid, text)
to authenticated;
grant execute on function
  public.fidelizacion_publica(text), public.fidelizacion_tarjeta(uuid), public.fidelizacion_baja(uuid, boolean),
  public.fidelizacion_verificar(text, text, text), public.fidelizacion_inscribir(uuid, text, text)
to anon, authenticated;
grant execute on function
  public.fidelizacion_codigo_crear(text, text), public.fidelizacion_correos_pendientes(int), public.fidelizacion_correo_listo(uuid, boolean)
to service_role;

commit;
