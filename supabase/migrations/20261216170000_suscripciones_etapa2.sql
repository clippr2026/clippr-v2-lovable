-- Suscripciones, etapa 2: configuración comercial, control comercial por negocio y cobro manual.
-- Todo vale igual para todos los negocios y sucursales, actuales y futuros; nada depende de un negocio puntual
-- (un negocio exento, como Auro Stylo, se marca «sin cargo» desde el panel, como cualquier otro).
-- Estados: sin_cargo · prueba · activa · gracia · solo_lectura · suspendida.
-- En esta etapa el estado se MUESTRA (panel Clippr y Mi suscripción); el bloqueo de solo lectura no se aplica todavía.
-- Nada se borra: los cobros se anulan con motivo, las condiciones se dan de baja con motivo y todo queda en el historial.

-- ── Configuración comercial (con historial: rige la última con vigente_desde <= hoy) ──
create table public.clippr_config_comercial (
  id uuid primary key default gen_random_uuid(),
  precio_sucursal numeric(12,2) not null check (precio_sucursal >= 0),
  dias_prueba int not null check (dias_prueba between 0 and 365),
  dias_gracia int not null check (dias_gracia between 0 and 90),
  vigente_desde date not null default current_date,
  motivo text,
  creado_por uuid,
  created_at timestamptz not null default now()
);
insert into public.clippr_config_comercial (precio_sucursal, dias_prueba, dias_gracia, vigente_desde, motivo)
values (30000, 30, 7, date '2026-01-01', 'Valores iniciales');

-- ── Condiciones comerciales por negocio ──
create table public.negocio_condiciones (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tipo text not null check (tipo in ('sin_cargo', 'extension_prueba', 'descuento_pct', 'descuento_monto', 'precio_especial', 'suspension')),
  valor numeric(12,2),
  desde date not null default current_date,
  hasta date,
  motivo text not null,
  creado_por uuid,
  created_at timestamptz not null default now(),
  baja_at timestamptz,
  baja_por uuid,
  baja_motivo text,
  check (hasta is null or hasta >= desde),
  check (tipo in ('sin_cargo', 'suspension') or valor is not null)
);
create index negocio_condiciones_business_idx on public.negocio_condiciones (business_id) where baja_at is null;

-- ── Cobros de la suscripción (independientes del proveedor; hoy: manual) ──
create table public.suscripcion_cobros (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  periodo_desde date not null,
  periodo_hasta date not null,
  meses int not null check (meses between 1 and 24),
  sucursales int not null check (sucursales >= 0),
  monto numeric(12,2) not null check (monto >= 0),
  medio text not null check (medio in ('transferencia', 'efectivo', 'mercadopago', 'otro')),
  proveedor text not null default 'manual',
  referencia text,
  notas text,
  estado text not null default 'aprobado' check (estado in ('aprobado', 'anulado')),
  anulado_at timestamptz,
  anulado_por uuid,
  anulado_motivo text,
  creado_por uuid,
  created_at timestamptz not null default now(),
  check (periodo_hasta >= periodo_desde)
);
create index suscripcion_cobros_business_idx on public.suscripcion_cobros (business_id, periodo_hasta desc) where estado = 'aprobado';

-- ── Historial comercial (cada acción de Clippr, con valor y motivo) ──
create table public.suscripcion_historial (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  accion text not null,
  detalle jsonb not null default '{}'::jsonb,
  motivo text,
  admin_id uuid,
  created_at timestamptz not null default now()
);
create index suscripcion_historial_business_idx on public.suscripcion_historial (business_id, created_at desc);

-- Solo se accede por las funciones de abajo.
alter table public.clippr_config_comercial enable row level security;
alter table public.negocio_condiciones enable row level security;
alter table public.suscripcion_cobros enable row level security;
alter table public.suscripcion_historial enable row level security;
revoke all on public.clippr_config_comercial, public.negocio_condiciones, public.suscripcion_cobros, public.suscripcion_historial
  from public, anon, authenticated;

-- ── Cálculo del estado (única fuente: la usan el panel y Mi suscripción) ──
create or replace function public._config_comercial_vigente()
returns public.clippr_config_comercial language sql stable security definer set search_path = public as $$
  select c from clippr_config_comercial c where c.vigente_desde <= current_date
  order by c.vigente_desde desc, c.created_at desc limit 1
$$;

create or replace function public._suscripcion_estado(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg clippr_config_comercial;
  v_b businesses;
  v_tz text;
  v_hoy date;
  v_suc int;
  v_ext int;
  v_prueba_hasta date;
  v_pagado_hasta date;
  v_vence date;
  v_gracia_hasta date;
  v_precio numeric;
  v_bruto numeric;
  v_desc numeric := 0;
  v_estado text;
  v_ultimo jsonb;
begin
  select * into v_b from businesses where id = p_business;
  if not found then return null; end if;
  v_cfg := _config_comercial_vigente();
  v_tz := coalesce(nullif(v_b.timezone, ''), 'America/Argentina/Buenos_Aires');
  v_hoy := (now() at time zone v_tz)::date;
  select count(*) into v_suc from branches br where br.business_id = p_business and coalesce(br.is_active, true);
  v_suc := greatest(v_suc, 1);

  select coalesce(sum(c.valor), 0)::int into v_ext from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'extension_prueba' and c.baja_at is null;
  v_prueba_hasta := (v_b.created_at at time zone v_tz)::date + v_cfg.dias_prueba + v_ext - 1;
  select max(periodo_hasta) into v_pagado_hasta from suscripcion_cobros where business_id = p_business and estado = 'aprobado';
  v_vence := greatest(v_prueba_hasta, coalesce(v_pagado_hasta, v_prueba_hasta));
  v_gracia_hasta := v_vence + v_cfg.dias_gracia;

  -- Importe mensual: precio especial vigente (si hay) o el general; descuento vigente (el último cargado).
  select c.valor into v_precio from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'precio_especial'
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;
  v_precio := coalesce(v_precio, v_cfg.precio_sucursal);
  v_bruto := v_precio * v_suc;
  select case when c.tipo = 'descuento_pct' then round(v_bruto * least(c.valor, 100) / 100, 2) else least(c.valor, v_bruto) end
    into v_desc
    from negocio_condiciones c
   where c.business_id = p_business and c.tipo in ('descuento_pct', 'descuento_monto')
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;
  v_desc := coalesce(v_desc, 0);

  if exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'suspension'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'suspendida';
  elsif exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'sin_cargo'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'sin_cargo';
  elsif v_hoy <= v_vence then
    v_estado := case when v_pagado_hasta is not null and v_pagado_hasta >= v_hoy then 'activa' else 'prueba' end;
  elsif v_hoy <= v_gracia_hasta then
    v_estado := 'gracia';
  else
    v_estado := 'solo_lectura';
  end if;

  select jsonb_build_object('fecha', c.created_at, 'monto', c.monto, 'medio', c.medio, 'hasta', c.periodo_hasta)
    into v_ultimo from suscripcion_cobros c
   where c.business_id = p_business and c.estado = 'aprobado' order by c.created_at desc limit 1;

  return jsonb_build_object(
    'estado', v_estado,
    'hoy', v_hoy,
    'sucursales', v_suc,
    'precio_sucursal', v_precio,
    'precio_general', v_cfg.precio_sucursal,
    'bruto', v_bruto,
    'descuento', v_desc,
    'monto_mensual', greatest(v_bruto - v_desc, 0),
    'prueba_hasta', v_prueba_hasta,
    'pagado_hasta', v_pagado_hasta,
    'vence', v_vence,
    'gracia_hasta', v_gracia_hasta,
    'dias_restantes', v_vence - v_hoy,
    'dias_prueba', v_cfg.dias_prueba,
    'dias_gracia', v_cfg.dias_gracia,
    'ultimo_cobro', v_ultimo);
end $$;
revoke all on function public._config_comercial_vigente(), public._suscripcion_estado(uuid) from public, anon, authenticated;

-- ── Mi suscripción (dueño y administración del negocio) ──
create or replace function public.mi_suscripcion_v1(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_business_member(p_business) then raise exception 'sin_permiso'; end if;
  return public._suscripcion_estado(p_business);
end $$;
revoke all on function public.mi_suscripcion_v1(uuid) from public, anon;
grant execute on function public.mi_suscripcion_v1(uuid) to authenticated;

-- ── Panel Clippr: lista de negocios ──
create or replace function public.admin_negocios_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public._config_comercial_vigente() c),
    'negocios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'nombre', b.name, 'slug', b.slug, 'registrado', b.created_at,
               'dueno_email', coalesce(u.email, b.owner_email),
               'integrantes', (select count(*) from team_members tm where tm.business_id = b.id
                                 and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')),
               'suscripcion', public._suscripcion_estado(b.id))
             order by b.created_at desc)
        from businesses b left join auth.users u on u.id = b.owner_id), '[]'::jsonb));
end $$;

-- ── Panel Clippr: ficha comercial de un negocio ──
create or replace function public.admin_negocio_detalle_v1(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'suscripcion', public._suscripcion_estado(p_business),
    'sucursales', coalesce((select jsonb_agg(jsonb_build_object('id', br.id, 'nombre', br.name, 'activa', coalesce(br.is_active, true),
                     'principal', coalesce(br.is_principal, false), 'desde', br.created_at) order by br.created_at)
                     from branches br where br.business_id = p_business), '[]'::jsonb),
    'condiciones', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from negocio_condiciones c where c.business_id = p_business), '[]'::jsonb),
    'cobros', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from suscripcion_cobros c where c.business_id = p_business), '[]'::jsonb),
    'historial', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (
                     select * from suscripcion_historial where business_id = p_business order by created_at desc limit 100) h), '[]'::jsonb));
end $$;

-- ── Panel Clippr: agregar una condición comercial ──
create or replace function public.admin_negocio_condicion_v1(
  p_business uuid, p_tipo text, p_valor numeric default null, p_desde date default null, p_hasta date default null, p_motivo text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  if not exists (select 1 from businesses where id = p_business) then raise exception 'negocio_inexistente'; end if;
  if p_tipo = 'extension_prueba' and (p_valor is null or p_valor < 1 or p_valor > 365) then raise exception 'dias_invalidos'; end if;
  if p_tipo = 'descuento_pct' and (p_valor is null or p_valor <= 0 or p_valor > 100) then raise exception 'porcentaje_invalido'; end if;
  if p_tipo in ('descuento_monto', 'precio_especial') and (p_valor is null or p_valor < 0) then raise exception 'monto_invalido'; end if;
  insert into negocio_condiciones (business_id, tipo, valor, desde, hasta, motivo, creado_por)
  values (p_business, p_tipo, case when p_tipo in ('sin_cargo', 'suspension') then null else p_valor end,
          coalesce(p_desde, current_date), p_hasta, btrim(p_motivo), auth.uid())
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (p_business, 'condicion_' || p_tipo,
          jsonb_build_object('condicion_id', v_id, 'valor', p_valor, 'desde', coalesce(p_desde, current_date), 'hasta', p_hasta),
          btrim(p_motivo), auth.uid());
  return v_id;
end $$;

-- ── Panel Clippr: dar de baja una condición (no se borra) ──
create or replace function public.admin_negocio_condicion_baja_v1(p_condicion uuid, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_c negocio_condiciones;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  update negocio_condiciones set baja_at = now(), baja_por = auth.uid(), baja_motivo = btrim(p_motivo)
   where id = p_condicion and baja_at is null returning * into v_c;
  if not found then raise exception 'condicion_inexistente'; end if;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (v_c.business_id, 'baja_' || v_c.tipo, jsonb_build_object('condicion_id', v_c.id, 'valor', v_c.valor), btrim(p_motivo), auth.uid());
end $$;

-- ── Panel Clippr: registrar un cobro manual ──
-- El período empieza al día siguiente del vencimiento si todavía está cubierto (prueba, pago o gracia),
-- o hoy si ya pasó a solo lectura; dura `p_meses` meses.
create or replace function public.admin_registrar_cobro_v1(
  p_business uuid, p_meses int, p_monto numeric, p_medio text, p_referencia text default null, p_notas text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_est jsonb; v_desde date; v_hasta date; v_id uuid; v_vence date; v_hoy date;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if p_meses is null or p_meses < 1 or p_meses > 24 then raise exception 'meses_invalidos'; end if;
  if p_monto is null or p_monto < 0 then raise exception 'monto_invalido'; end if;
  perform 1 from businesses where id = p_business for update;
  if not found then raise exception 'negocio_inexistente'; end if;
  v_est := public._suscripcion_estado(p_business);
  v_vence := (v_est->>'vence')::date;
  v_hoy := (v_est->>'hoy')::date;
  v_desde := case when (v_est->>'gracia_hasta')::date >= v_hoy then v_vence + 1 else v_hoy end;
  v_hasta := (v_desde + make_interval(months => p_meses))::date - 1;
  insert into suscripcion_cobros (business_id, periodo_desde, periodo_hasta, meses, sucursales, monto, medio, referencia, notas, creado_por)
  values (p_business, v_desde, v_hasta, p_meses, (v_est->>'sucursales')::int, p_monto, p_medio,
          nullif(btrim(coalesce(p_referencia, '')), ''), nullif(btrim(coalesce(p_notas, '')), ''), auth.uid())
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (p_business, 'cobro_registrado',
          jsonb_build_object('cobro_id', v_id, 'monto', p_monto, 'medio', p_medio, 'meses', p_meses, 'desde', v_desde, 'hasta', v_hasta),
          nullif(btrim(coalesce(p_notas, '')), ''), auth.uid());
  return v_id;
end $$;

-- ── Panel Clippr: anular un cobro (queda registrado, no se borra) ──
create or replace function public.admin_anular_cobro_v1(p_cobro uuid, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_c suscripcion_cobros;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  update suscripcion_cobros set estado = 'anulado', anulado_at = now(), anulado_por = auth.uid(), anulado_motivo = btrim(p_motivo)
   where id = p_cobro and estado = 'aprobado' returning * into v_c;
  if not found then raise exception 'cobro_inexistente'; end if;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (v_c.business_id, 'cobro_anulado', jsonb_build_object('cobro_id', v_c.id, 'monto', v_c.monto), btrim(p_motivo), auth.uid());
end $$;

-- ── Panel Clippr: cambiar precio / prueba / gracia (nueva fila con vigencia; no reescribe el pasado) ──
create or replace function public.admin_config_comercial_v1(
  p_precio_sucursal numeric, p_dias_prueba int, p_dias_gracia int, p_vigente_desde date, p_motivo text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  insert into clippr_config_comercial (precio_sucursal, dias_prueba, dias_gracia, vigente_desde, motivo, creado_por)
  values (p_precio_sucursal, p_dias_prueba, p_dias_gracia, coalesce(p_vigente_desde, current_date), btrim(p_motivo), auth.uid())
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (null, 'config_comercial', jsonb_build_object('precio_sucursal', p_precio_sucursal, 'dias_prueba', p_dias_prueba,
          'dias_gracia', p_dias_gracia, 'vigente_desde', coalesce(p_vigente_desde, current_date)), btrim(p_motivo), auth.uid());
  return v_id;
end $$;

revoke all on function public.admin_negocios_v1(), public.admin_negocio_detalle_v1(uuid),
  public.admin_negocio_condicion_v1(uuid, text, numeric, date, date, text), public.admin_negocio_condicion_baja_v1(uuid, text),
  public.admin_registrar_cobro_v1(uuid, int, numeric, text, text, text), public.admin_anular_cobro_v1(uuid, text),
  public.admin_config_comercial_v1(numeric, int, int, date, text)
  from public, anon;
grant execute on function public.admin_negocios_v1(), public.admin_negocio_detalle_v1(uuid),
  public.admin_negocio_condicion_v1(uuid, text, numeric, date, date, text), public.admin_negocio_condicion_baja_v1(uuid, text),
  public.admin_registrar_cobro_v1(uuid, int, numeric, text, text, text), public.admin_anular_cobro_v1(uuid, text),
  public.admin_config_comercial_v1(numeric, int, int, date, text)
  to authenticated;
