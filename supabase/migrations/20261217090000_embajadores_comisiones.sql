-- Recomendá y ganá, etapa 4: comisiones en dinero y liquidaciones.
-- Cada cobro aprobado de la suscripción de un negocio recomendado genera la comisión de su embajador:
--   neto = cobrado sin IVA incluido y sin costo del medio de pago; comisión = neto × % vigente (se guarda el % usado).
-- Una anulación genera un ajuste negativo enlazado (la comisión original nunca se edita ni se borra).
-- Estados: en_revision (la recomendación espera confirmación de Clippr) → retenida (N días) → disponible →
-- en liquidación → liquidada. Sin comisión en prueba, sin cargo, pendientes ni rechazados (no hay cobro).
-- Vale igual para todo negocio, sucursal y embajador; los valores se editan desde el panel Clippr.

alter table public.clippr_config_embajadores
  add column dias_retencion int not null default 30 check (dias_retencion between 0 and 180),
  add column dia_liquidacion int not null default 10 check (dia_liquidacion between 1 and 28),
  add column minimo_liquidacion numeric(12,2) not null default 10000 check (minimo_liquidacion >= 0),
  add column iva_pct numeric(5,2) not null default 21 check (iva_pct between 0 and 50);
comment on column public.clippr_config_embajadores.iva_pct is 'IVA incluido en el precio de la suscripción (0 si no corresponde). Se descuenta para calcular el neto.';

alter table public.suscripcion_cobros
  add column costo_medio numeric(12,2) not null default 0 check (costo_medio >= 0);
comment on column public.suscripcion_cobros.costo_medio is 'Costo del medio de pago (comisión del procesador). Manual: 0.';

create table public.embajador_liquidaciones (
  id uuid primary key default gen_random_uuid(),
  embajador_id uuid not null references public.embajadores(id),
  monto numeric(12,2) not null,
  estado text not null default 'preparada' check (estado in ('preparada', 'pagada', 'anulada')),
  referencia text,
  pagada_at timestamptz,
  anulada_motivo text,
  creado_por uuid,
  created_at timestamptz not null default now()
);
create index embajador_liquidaciones_emb on public.embajador_liquidaciones (embajador_id, created_at desc);

create table public.embajador_comisiones (
  id uuid primary key default gen_random_uuid(),
  embajador_id uuid not null references public.embajadores(id),
  business_id uuid not null references public.businesses(id) on delete cascade,
  cobro_id uuid not null references public.suscripcion_cobros(id),
  tipo text not null check (tipo in ('comision', 'ajuste')),
  comision_original_id uuid references public.embajador_comisiones(id),
  bruto numeric(12,2) not null,
  iva numeric(12,2) not null,
  costo_medio numeric(12,2) not null,
  neto numeric(12,2) not null,
  porcentaje numeric(5,2) not null,
  monto numeric(12,2) not null,
  estado text not null check (estado in ('en_revision', 'retenida', 'liquidada')),
  disponible_desde date not null,
  liquidacion_id uuid references public.embajador_liquidaciones(id),
  created_at timestamptz not null default now(),
  unique (cobro_id, tipo)
);
create index embajador_comisiones_emb on public.embajador_comisiones (embajador_id, created_at desc);

alter table public.embajador_liquidaciones enable row level security;
alter table public.embajador_comisiones enable row level security;
revoke all on public.embajador_liquidaciones, public.embajador_comisiones from public, anon, authenticated;

-- ── Generación automática al registrar / anular un cobro ──
create or replace function public._embajador_comision_por_cobro()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  a embajador_atribuciones;
  cfg clippr_config_embajadores;
  o embajador_comisiones;
  v_iva numeric; v_neto numeric; v_pct numeric;
begin
  if tg_op = 'INSERT' and new.estado = 'aprobado' and new.monto > 0 then
    select * into a from embajador_atribuciones where business_id = new.business_id;
    if a.business_id is null then return null; end if;
    select * into cfg from clippr_config_embajadores limit 1;
    v_iva := round(new.monto - new.monto / (1 + cfg.iva_pct / 100), 2);
    v_neto := greatest(new.monto - v_iva - new.costo_medio, 0);
    v_pct := public._embajador_porcentaje(a.embajador_id);
    if coalesce(v_pct, 0) <= 0 then return null; end if;
    insert into embajador_comisiones (embajador_id, business_id, cobro_id, tipo, bruto, iva, costo_medio, neto, porcentaje, monto, estado, disponible_desde)
    values (a.embajador_id, new.business_id, new.id, 'comision', new.monto, v_iva, new.costo_medio, v_neto, v_pct,
            round(v_neto * v_pct / 100, 2),
            case when a.revision = 'pendiente' then 'en_revision' else 'retenida' end,
            (now() at time zone 'America/Argentina/Buenos_Aires')::date + cfg.dias_retencion)
    on conflict (cobro_id, tipo) do nothing;
  elsif tg_op = 'UPDATE' and old.estado = 'aprobado' and new.estado = 'anulado' then
    select * into o from embajador_comisiones where cobro_id = new.id and tipo = 'comision';
    if o.id is null then return null; end if;
    insert into embajador_comisiones (embajador_id, business_id, cobro_id, tipo, comision_original_id, bruto, iva, costo_medio, neto, porcentaje, monto, estado, disponible_desde)
    values (o.embajador_id, o.business_id, o.cobro_id, 'ajuste', o.id, -o.bruto, -o.iva, -o.costo_medio, -o.neto, o.porcentaje, -o.monto,
            case when o.estado = 'en_revision' then 'en_revision' else 'retenida' end,
            -- si la original no se liquidó, el ajuste se libera junto con ella y se netean; si ya se pagó, se descuenta en la próxima
            case when o.estado = 'liquidada' then (now() at time zone 'America/Argentina/Buenos_Aires')::date else o.disponible_desde end)
    on conflict (cobro_id, tipo) do nothing;
  end if;
  return null;
end $$;
create trigger embajador_comision_por_cobro after insert or update on public.suscripcion_cobros
  for each row execute function public._embajador_comision_por_cobro();

-- ── Recomendación confirmada o corregida por Clippr ──
create or replace function public._embajador_comisiones_por_atribucion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Corrección a otro embajador: lo no liquidado pasa al nuevo (con el mismo importe ya calculado).
  if new.embajador_id is distinct from old.embajador_id then
    update embajador_comisiones set embajador_id = new.embajador_id
     where business_id = new.business_id and estado <> 'liquidada' and liquidacion_id is null;
  end if;
  -- Confirmada (o sin revisión): lo que esperaba revisión pasa a retenido con su plazo normal.
  if coalesce(new.revision, 'confirmada') = 'confirmada' then
    update embajador_comisiones set estado = 'retenida'
     where business_id = new.business_id and estado = 'en_revision';
  end if;
  return null;
end $$;
create trigger embajador_comisiones_por_atribucion after update on public.embajador_atribuciones
  for each row execute function public._embajador_comisiones_por_atribucion();

-- ── Saldos de un embajador (una sola fuente para panel del embajador y panel Clippr) ──
create or replace function public._embajador_saldos(p_embajador uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d)
  select jsonb_build_object(
    'en_revision', coalesce(sum(c.monto) filter (where c.estado = 'en_revision'), 0),
    'pendiente', coalesce(sum(c.monto) filter (where c.estado = 'en_revision'
                    or (c.estado = 'retenida' and c.liquidacion_id is null and c.disponible_desde > (select d from hoy))), 0),
    'disponible', coalesce(sum(c.monto) filter (where c.estado = 'retenida'
                    and (c.liquidacion_id is not null or c.disponible_desde <= (select d from hoy))), 0),
    'liquidable', coalesce(sum(c.monto) filter (where c.estado = 'retenida' and c.liquidacion_id is null
                    and c.disponible_desde <= (select d from hoy)), 0),
    'liquidado', coalesce(sum(c.monto) filter (where c.estado = 'liquidada'), 0))
  from embajador_comisiones c where c.embajador_id = p_embajador
$$;
revoke all on function public._embajador_saldos(uuid) from public, anon, authenticated;

-- ── Panel del embajador: saldos reales y estado real de cada recomendado ──
create or replace function public.embajador_mi_panel_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  e embajadores;
  c embajador_categorias;
  d embajador_datos_cobro;
  v_cuenta text;
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  select * into e from embajadores where user_id = auth.uid();
  if e.id is null then return null; end if;
  select * into c from embajador_categorias where id = e.categoria_id;
  select * into d from embajador_datos_cobro where embajador_id = e.id;
  v_cuenta := case when d.cbu_alias is null then null
                   when d.cbu_alias ~ '^\d{22}$' then 'CBU terminado en ' || right(d.cbu_alias, 4)
                   else 'Alias ' || left(d.cbu_alias, 2) || repeat('•', greatest(length(d.cbu_alias) - 4, 2)) || right(d.cbu_alias, 2) end;
  return jsonb_build_object(
    'codigo', e.codigo,
    'nombre', e.nombre,
    'telefono', e.telefono,
    'estado', e.estado,
    'categoria', jsonb_build_object('id', c.id, 'nombre', c.nombre),
    'porcentaje', coalesce(e.porcentaje_individual, c.porcentaje),
    'porcentaje_individual', e.porcentaje_individual is not null,
    'desde', e.created_at,
    'saldos', public._embajador_saldos(e.id),
    'datos_cobro', case when d.embajador_id is null then null
                        else jsonb_build_object('titular', d.titular, 'cuenta', v_cuenta, 'cuit_cargado', d.cuit is not null, 'actualizado', d.updated_at) end,
    'recomendados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nombre', b.name,
               'sucursales', (s.e->>'sucursales')::int,
               'registrado', b.created_at,
               'estado', case s.e->>'estado' when 'prueba' then 'en_prueba' when 'activa' then 'activa'
                              when 'gracia' then 'activa' else 'sin_suscripcion' end,
               'prueba_hasta', (s.e->>'prueba_hasta')::date,
               'en_revision', a.revision = 'pendiente')
             order by a.created_at desc)
        from embajador_atribuciones a join businesses b on b.id = a.business_id
        cross join lateral (select public._suscripcion_estado(b.id) as e) s
       where a.embajador_id = e.id), '[]'::jsonb)
  );
end $$;

create or replace function public.embajador_mis_comisiones_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  select id into v_id from embajadores where user_id = auth.uid();
  if v_id is null then return null; end if;
  return jsonb_build_object(
    'comisiones', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'negocio', b.name, 'tipo', c.tipo, 'fecha', c.created_at, 'bruto', c.bruto, 'iva', c.iva,
        'costo_medio', c.costo_medio, 'neto', c.neto, 'porcentaje', c.porcentaje, 'monto', c.monto, 'estado', c.estado,
        'disponible_desde', c.disponible_desde, 'en_liquidacion', c.liquidacion_id is not null) order by c.created_at desc)
      from embajador_comisiones c join businesses b on b.id = c.business_id where c.embajador_id = v_id), '[]'::jsonb),
    'liquidaciones', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'monto', l.monto, 'estado', l.estado, 'fecha', l.created_at, 'pagada_at', l.pagada_at) order by l.created_at desc)
      from embajador_liquidaciones l where l.embajador_id = v_id and l.estado <> 'anulada'), '[]'::jsonb));
end $$;
revoke all on function public.embajador_mis_comisiones_v1() from public, anon;
grant execute on function public.embajador_mis_comisiones_v1() to authenticated;

-- ── Panel Clippr: comisiones y liquidaciones ──
create or replace function public.admin_comisiones_v1()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'config', (select jsonb_build_object('dias_retencion', c.dias_retencion, 'dia_liquidacion', c.dia_liquidacion,
                  'minimo_liquidacion', c.minimo_liquidacion, 'iva_pct', c.iva_pct) from clippr_config_embajadores c limit 1),
    'embajadores', coalesce((select jsonb_agg(x order by (x->'saldos'->>'liquidable')::numeric desc) from (
        select jsonb_build_object('id', e.id, 'nombre', e.nombre, 'codigo', e.codigo, 'estado', e.estado,
                 'datos_cobro', exists (select 1 from embajador_datos_cobro d where d.embajador_id = e.id),
                 'saldos', public._embajador_saldos(e.id)) as x
          from embajadores e where exists (select 1 from embajador_comisiones c where c.embajador_id = e.id)) t), '[]'::jsonb),
    'liquidaciones', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'embajador', e.nombre, 'codigo', e.codigo, 'monto', l.monto, 'estado', l.estado, 'fecha', l.created_at,
        'pagada_at', l.pagada_at, 'referencia', l.referencia, 'anulada_motivo', l.anulada_motivo) order by l.created_at desc)
      from embajador_liquidaciones l join embajadores e on e.id = l.embajador_id), '[]'::jsonb));
end $$;

-- Prepara una liquidación por embajador activo con saldo disponible >= mínimo.
create or replace function public.admin_preparar_liquidaciones_v1()
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; v_min numeric; v_liq uuid; n int := 0; v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  select minimo_liquidacion into v_min from clippr_config_embajadores limit 1;
  for r in
    select c.embajador_id, sum(c.monto) as total
      from embajador_comisiones c join embajadores e on e.id = c.embajador_id
     where e.estado = 'activo' and c.estado = 'retenida' and c.liquidacion_id is null and c.disponible_desde <= v_hoy
     group by c.embajador_id having sum(c.monto) >= greatest(v_min, 0.01)
  loop
    insert into embajador_liquidaciones (embajador_id, monto, creado_por) values (r.embajador_id, r.total, auth.uid()) returning id into v_liq;
    update embajador_comisiones set liquidacion_id = v_liq
     where embajador_id = r.embajador_id and estado = 'retenida' and liquidacion_id is null and disponible_desde <= v_hoy;
    insert into embajador_historial (actor, accion, embajador_id, despues) values (auth.uid(), 'liquidacion_preparada', r.embajador_id, jsonb_build_object('liquidacion_id', v_liq, 'monto', r.total));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.admin_liquidacion_pagar_v1(p_liquidacion uuid, p_referencia text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare l embajador_liquidaciones;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  update embajador_liquidaciones set estado = 'pagada', pagada_at = now(), referencia = nullif(btrim(coalesce(p_referencia, '')), '')
   where id = p_liquidacion and estado = 'preparada' returning * into l;
  if l.id is null then raise exception 'liquidacion_inexistente'; end if;
  update embajador_comisiones set estado = 'liquidada' where liquidacion_id = l.id;
  insert into embajador_historial (actor, accion, embajador_id, despues) values (auth.uid(), 'liquidacion_pagada', l.embajador_id, jsonb_build_object('liquidacion_id', l.id, 'monto', l.monto, 'referencia', l.referencia));
end $$;

create or replace function public.admin_liquidacion_anular_v1(p_liquidacion uuid, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare l embajador_liquidaciones;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  update embajador_liquidaciones set estado = 'anulada', anulada_motivo = btrim(p_motivo)
   where id = p_liquidacion and estado = 'preparada' returning * into l;
  if l.id is null then raise exception 'liquidacion_inexistente'; end if;
  update embajador_comisiones set liquidacion_id = null where liquidacion_id = l.id;
  insert into embajador_historial (actor, accion, embajador_id, antes, motivo) values (auth.uid(), 'liquidacion_anulada', l.embajador_id, jsonb_build_object('liquidacion_id', l.id, 'monto', l.monto), btrim(p_motivo));
end $$;

create or replace function public.admin_config_comisiones_v1(p_dias_retencion int, p_dia_liquidacion int, p_minimo numeric, p_iva_pct numeric, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare antes jsonb;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  select jsonb_build_object('dias_retencion', dias_retencion, 'dia_liquidacion', dia_liquidacion, 'minimo_liquidacion', minimo_liquidacion, 'iva_pct', iva_pct)
    into antes from clippr_config_embajadores limit 1;
  update clippr_config_embajadores set dias_retencion = p_dias_retencion, dia_liquidacion = p_dia_liquidacion,
         minimo_liquidacion = p_minimo, iva_pct = p_iva_pct, updated_at = now(), updated_by = auth.uid();
  insert into embajador_historial (actor, accion, antes, despues, motivo)
  values (auth.uid(), 'config_comisiones', antes, jsonb_build_object('dias_retencion', p_dias_retencion, 'dia_liquidacion', p_dia_liquidacion,
          'minimo_liquidacion', p_minimo, 'iva_pct', p_iva_pct), btrim(p_motivo));
end $$;

revoke all on function public.admin_comisiones_v1(), public.admin_preparar_liquidaciones_v1(), public.admin_liquidacion_pagar_v1(uuid, text),
  public.admin_liquidacion_anular_v1(uuid, text), public.admin_config_comisiones_v1(int, int, numeric, numeric, text) from public, anon;
grant execute on function public.admin_comisiones_v1(), public.admin_preparar_liquidaciones_v1(), public.admin_liquidacion_pagar_v1(uuid, text),
  public.admin_liquidacion_anular_v1(uuid, text), public.admin_config_comisiones_v1(int, int, numeric, numeric, text) to authenticated;
