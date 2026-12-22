-- Clima por sucursal — etapa 1: datos guardados en la base.
--
-- · Cada sucursal con latitud/longitud queda asociada sola a una "ubicación
--   meteorológica" (coordenadas redondeadas a 2 decimales, ~1 km): sucursales
--   muy cercanas comparten ubicación y los datos se piden una sola vez.
-- · Pronóstico (MET Norway): se guarda por ubicación. Las horas que ya pasaron
--   quedan como registro propio del último pronóstico.
-- · Historial (Meteostat): se guarda por estación, con la fuente de CADA
--   variable, para distinguir observado / estimado. Un valor nulo es "sin dato",
--   nunca "cero" ni "sin lluvia".
-- · Solo se envían coordenadas a los proveedores; ningún dato de clientes,
--   ventas ni turnos.
-- · La app lee con clima_sucursal_v1 (solo integrantes del negocio). Las tablas
--   no tienen acceso directo; escribe únicamente el servidor (service_role).

create table if not exists public.clima_ubicaciones (
  id uuid primary key default gen_random_uuid(),
  lat numeric(6,2) not null,
  lon numeric(6,2) not null,
  -- Estaciones de Meteostat más cercanas, en orden de distancia:
  -- [{id, nombre, km}]. null = todavía no se buscaron.
  estaciones jsonb,
  pron_expira timestamptz,
  pron_last_modified text,
  pron_actualizado timestamptz,
  pron_error text,
  created_at timestamptz not null default now(),
  unique (lat, lon)
);

create table if not exists public.clima_pronostico (
  ubicacion_id uuid not null references public.clima_ubicaciones(id) on delete cascade,
  hora timestamptz not null,
  horas smallint not null default 1,          -- 1 = dato por hora; 6 = bloque de 6 horas
  condicion text,                             -- ver CONDICIONES en src/lib/clima/condiciones.ts
  simbolo text,                               -- código original del proveedor
  temp numeric(4,1),
  humedad numeric(4,1),
  viento_kmh numeric(5,1),
  precip_mm numeric(6,1),                     -- total del período (1 o 6 horas)
  precip_prob numeric(4,1),                   -- solo si el proveedor la da
  nubes numeric(4,1),
  actualizado timestamptz not null default now(),
  primary key (ubicacion_id, hora)
);

create table if not exists public.clima_estaciones (
  id text primary key,
  nombre text,
  lat numeric(7,4),
  lon numeric(7,4),
  hist_actualizado timestamptz,
  hist_error text
);

create table if not exists public.clima_historial (
  estacion_id text not null references public.clima_estaciones(id) on delete cascade,
  hora timestamptz not null,
  temp numeric(4,1), temp_fuente text,
  humedad numeric(4,1), humedad_fuente text,
  viento_kmh numeric(5,1), viento_fuente text,
  precip_mm numeric(6,1), precip_fuente text,
  condicion text, condicion_fuente text,
  primary key (estacion_id, hora)
);

alter table public.clima_ubicaciones enable row level security;
alter table public.clima_pronostico enable row level security;
alter table public.clima_estaciones enable row level security;
alter table public.clima_historial enable row level security;
revoke all on public.clima_ubicaciones, public.clima_pronostico, public.clima_estaciones, public.clima_historial from anon, authenticated;

alter table public.branches add column if not exists clima_ubicacion_id uuid references public.clima_ubicaciones(id) on delete set null;

-- Asociación automática: al crear una sucursal o cambiar su ubicación.
create or replace function public._clima_ubicacion_de_sucursal()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_lat numeric(6,2);
  v_lon numeric(6,2);
  v_id uuid;
begin
  if new.latitude is null or new.longitude is null
     or new.latitude not between -90 and 90 or new.longitude not between -180 and 180
     or (new.latitude = 0 and new.longitude = 0) then
    new.clima_ubicacion_id := null;
    return new;
  end if;
  v_lat := round(new.latitude::numeric, 2);
  v_lon := round(new.longitude::numeric, 2);
  insert into public.clima_ubicaciones (lat, lon) values (v_lat, v_lon)
  on conflict (lat, lon) do update set lat = excluded.lat
  returning id into v_id;
  new.clima_ubicacion_id := v_id;
  return new;
end;
$$;

drop trigger if exists trg_clima_ubicacion on public.branches;
create trigger trg_clima_ubicacion
before insert or update of latitude, longitude on public.branches
for each row execute function public._clima_ubicacion_de_sucursal();

-- Sucursales existentes.
update public.branches set latitude = latitude where latitude is not null and longitude is not null;

-- Fuentes de Meteostat que son modelos (estimación), no estaciones.
create or replace function public._clima_fuente_estimada(p_fuente text)
returns boolean
language sql
immutable
as $$
  select p_fuente is not null and (p_fuente ilike '%forecast%' or p_fuente ilike '%mosmix%' or p_fuente ilike '%model%'
    or p_fuente ilike 'era5%' or p_fuente ilike 'gfs%' or p_fuente ilike 'icon%' or p_fuente ilike 'ecmwf%');
$$;

-- ── Escritura (solo el servidor) ─────────────────────────────────────────────

-- Qué hay que actualizar: ubicaciones con el pronóstico vencido y estaciones
-- con el historial de más de 20 horas. Solo ubicaciones con alguna sucursal activa.
create or replace function public.clima_pendientes_v1()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'ubicaciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'lat', u.lat, 'lon', u.lon,
               'last_modified', u.pron_last_modified, 'estaciones', u.estaciones,
               'pronostico_vencido', u.pron_expira is null or u.pron_expira <= now()))
      from public.clima_ubicaciones u
      where exists (select 1 from public.branches b where b.clima_ubicacion_id = u.id and coalesce(b.is_active, true))
        and (u.pron_expira is null or u.pron_expira <= now() or u.estaciones is null)
    ), '[]'::jsonb),
    'estaciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id,
               'desde', (select max(h.hora) from public.clima_historial h where h.estacion_id = e.id)))
      from public.clima_estaciones e
      where e.hist_actualizado is null or e.hist_actualizado <= now() - interval '20 hours'
    ), '[]'::jsonb)
  );
$$;

create or replace function public.clima_guardar_estaciones_v1(p_ubicacion uuid, p_estaciones jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  e jsonb;
begin
  for e in select * from jsonb_array_elements(coalesce(p_estaciones, '[]'::jsonb)) loop
    insert into public.clima_estaciones (id, nombre, lat, lon)
    values (e->>'id', e->>'nombre', (e->>'lat')::numeric, (e->>'lon')::numeric)
    on conflict (id) do update set nombre = excluded.nombre, lat = excluded.lat, lon = excluded.lon;
  end loop;
  update public.clima_ubicaciones set estaciones = coalesce(p_estaciones, '[]'::jsonb) where id = p_ubicacion;
end;
$$;

-- Pronóstico nuevo: reemplaza las horas desde la primera hora recibida.
-- p_filas = [{hora, horas, condicion, simbolo, temp, humedad, viento_kmh, precip_mm, precip_prob, nubes}]
-- p_filas null = el proveedor respondió "sin cambios" (solo se renueva el vencimiento).
create or replace function public.clima_guardar_pronostico_v1(
  p_ubicacion uuid, p_expira timestamptz, p_last_modified text, p_filas jsonb, p_error text default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_desde timestamptz;
  n integer := 0;
begin
  if p_error is not null then
    update public.clima_ubicaciones
    set pron_error = left(p_error, 300), pron_expira = greatest(coalesce(p_expira, now()), now() + interval '30 minutes')
    where id = p_ubicacion;
    return 0;
  end if;
  if p_filas is not null and jsonb_array_length(p_filas) > 0 then
    select min((f->>'hora')::timestamptz) into v_desde from jsonb_array_elements(p_filas) f;
    delete from public.clima_pronostico where ubicacion_id = p_ubicacion and hora >= v_desde;
    insert into public.clima_pronostico (ubicacion_id, hora, horas, condicion, simbolo, temp, humedad, viento_kmh, precip_mm, precip_prob, nubes)
    select p_ubicacion, (f->>'hora')::timestamptz, coalesce((f->>'horas')::smallint, 1), f->>'condicion', f->>'simbolo',
           (f->>'temp')::numeric, (f->>'humedad')::numeric, (f->>'viento_kmh')::numeric,
           (f->>'precip_mm')::numeric, (f->>'precip_prob')::numeric, (f->>'nubes')::numeric
    from jsonb_array_elements(p_filas) f
    on conflict (ubicacion_id, hora) do nothing;
    get diagnostics n = row_count;
  end if;
  update public.clima_ubicaciones
  set pron_expira = greatest(coalesce(p_expira, now()), now() + interval '3 hours'),
      pron_last_modified = coalesce(p_last_modified, pron_last_modified),
      pron_actualizado = now(),
      pron_error = null
  where id = p_ubicacion;
  return n;
end;
$$;

-- Historial: upsert por hora. p_filas = [{hora, temp, temp_fuente, humedad, ..., condicion, condicion_fuente}]
create or replace function public.clima_guardar_historial_v1(p_estacion text, p_filas jsonb, p_error text default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  n integer := 0;
begin
  if p_error is not null then
    update public.clima_estaciones set hist_error = left(p_error, 300), hist_actualizado = now() - interval '18 hours' where id = p_estacion;
    return 0;
  end if;
  insert into public.clima_historial (estacion_id, hora, temp, temp_fuente, humedad, humedad_fuente, viento_kmh, viento_fuente,
                                      precip_mm, precip_fuente, condicion, condicion_fuente)
  select p_estacion, (f->>'hora')::timestamptz,
         (f->>'temp')::numeric, f->>'temp_fuente', (f->>'humedad')::numeric, f->>'humedad_fuente',
         (f->>'viento_kmh')::numeric, f->>'viento_fuente', (f->>'precip_mm')::numeric, f->>'precip_fuente',
         f->>'condicion', f->>'condicion_fuente'
  from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) f
  on conflict (estacion_id, hora) do update set
    temp = excluded.temp, temp_fuente = excluded.temp_fuente,
    humedad = excluded.humedad, humedad_fuente = excluded.humedad_fuente,
    viento_kmh = excluded.viento_kmh, viento_fuente = excluded.viento_fuente,
    precip_mm = excluded.precip_mm, precip_fuente = excluded.precip_fuente,
    condicion = excluded.condicion, condicion_fuente = excluded.condicion_fuente;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.clima_historial_listo_v1(p_estacion text)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update public.clima_estaciones set hist_actualizado = now(), hist_error = null where id = p_estacion;
$$;

revoke all on function public.clima_pendientes_v1(), public.clima_guardar_estaciones_v1(uuid, jsonb),
  public.clima_guardar_pronostico_v1(uuid, timestamptz, text, jsonb, text),
  public.clima_guardar_historial_v1(text, jsonb, text), public.clima_historial_listo_v1(text)
  from public, anon, authenticated;
grant execute on function public.clima_pendientes_v1(), public.clima_guardar_estaciones_v1(uuid, jsonb),
  public.clima_guardar_pronostico_v1(uuid, timestamptz, text, jsonb, text),
  public.clima_guardar_historial_v1(text, jsonb, text), public.clima_historial_listo_v1(text)
  to service_role;

-- ── Lectura (la app) ─────────────────────────────────────────────────────────

-- Clima por hora de una sucursal entre dos momentos.
--  · Horas pasadas: historial de las estaciones (la más cercana primero; si
--    le falta una variable se toma de la siguiente). tipo = observado/estimado
--    según la fuente; sin ninguna fuente → sin_dato.
--  · Horas sin historial (las más recientes y el futuro): el pronóstico
--    guardado. tipo = pronostico.
--  · sensacion: calculada (temperatura aparente de Steadman) cuando hay
--    temperatura, humedad y viento; si falta alguno, null.
create or replace function public.clima_sucursal_v1(p_branch uuid, p_desde timestamptz, p_hasta timestamptz)
returns table (
  hora timestamptz, horas smallint, tipo text, condicion text, condicion_tipo text,
  temp numeric, temp_tipo text, sensacion numeric, humedad numeric, viento_kmh numeric,
  precip_mm numeric, precip_tipo text, precip_prob numeric, fuente text, actualizado timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  b record;
  v_estaciones text[];
begin
  select br.business_id, br.clima_ubicacion_id into b from public.branches br where br.id = p_branch;
  if b.business_id is null or not public.user_is_business_member(b.business_id) or b.clima_ubicacion_id is null then
    return;
  end if;
  if p_hasta - p_desde > interval '400 days' then
    p_hasta := p_desde + interval '400 days';
  end if;
  select array_agg(e->>'id' order by ord) into v_estaciones
  from public.clima_ubicaciones u, jsonb_array_elements(coalesce(u.estaciones, '[]'::jsonb)) with ordinality as x(e, ord)
  where u.id = b.clima_ubicacion_id;

  return query
  with horas_hist as (
    select h.hora,
      (array_agg(h.temp order by array_position(v_estaciones, h.estacion_id)) filter (where h.temp is not null))[1] as temp,
      (array_agg(h.temp_fuente order by array_position(v_estaciones, h.estacion_id)) filter (where h.temp is not null))[1] as temp_fuente,
      (array_agg(h.humedad order by array_position(v_estaciones, h.estacion_id)) filter (where h.humedad is not null))[1] as humedad,
      (array_agg(h.viento_kmh order by array_position(v_estaciones, h.estacion_id)) filter (where h.viento_kmh is not null))[1] as viento,
      (array_agg(h.precip_mm order by public._clima_fuente_estimada(h.precip_fuente), array_position(v_estaciones, h.estacion_id)) filter (where h.precip_mm is not null))[1] as precip,
      (array_agg(h.precip_fuente order by public._clima_fuente_estimada(h.precip_fuente), array_position(v_estaciones, h.estacion_id)) filter (where h.precip_mm is not null))[1] as precip_fuente,
      (array_agg(h.condicion order by public._clima_fuente_estimada(h.condicion_fuente), array_position(v_estaciones, h.estacion_id)) filter (where h.condicion is not null))[1] as condicion,
      (array_agg(h.condicion_fuente order by public._clima_fuente_estimada(h.condicion_fuente), array_position(v_estaciones, h.estacion_id)) filter (where h.condicion is not null))[1] as condicion_fuente
    from public.clima_historial h
    where h.estacion_id = any(v_estaciones) and h.hora >= p_desde and h.hora < p_hasta
    group by h.hora
  ),
  hist as (
    select hh.hora, 1::smallint as horas,
      case when hh.temp is null and hh.precip is null and hh.condicion is null then 'sin_dato'
           when coalesce(public._clima_fuente_estimada(hh.temp_fuente), true) and coalesce(public._clima_fuente_estimada(hh.precip_fuente), true) then 'estimado'
           else 'observado' end as tipo,
      hh.condicion,
      case when hh.condicion is null then 'sin_dato' when public._clima_fuente_estimada(hh.condicion_fuente) then 'estimado' else 'observado' end as c1,
      hh.temp,
      case when hh.temp is null then 'sin_dato' when public._clima_fuente_estimada(hh.temp_fuente) then 'estimado' else 'observado' end as c2,
      hh.humedad, hh.viento, hh.precip,
      case when hh.precip is null then 'sin_dato' when public._clima_fuente_estimada(hh.precip_fuente) then 'estimado' else 'observado' end as c3,
      null::numeric as precip_prob,
      'Meteostat'::text as fuente,
      (select max(e.hist_actualizado) from public.clima_estaciones e where e.id = any(v_estaciones)) as actualizado
    from horas_hist hh
  ),
  pron as (
    select p.hora, p.horas, 'pronostico'::text as tipo, p.condicion, case when p.condicion is null then 'sin_dato' else 'pronostico' end as c1,
      p.temp, case when p.temp is null then 'sin_dato' else 'pronostico' end as c2,
      p.humedad, p.viento_kmh as viento, p.precip_mm as precip, case when p.precip_mm is null then 'sin_dato' else 'pronostico' end as c3,
      p.precip_prob, 'MET Norway'::text as fuente, p.actualizado
    from public.clima_pronostico p
    where p.ubicacion_id = b.clima_ubicacion_id and p.hora >= p_desde and p.hora < p_hasta
      and not exists (select 1 from horas_hist hh where hh.hora = p.hora and (hh.temp is not null or hh.precip is not null))
  ),
  todo as (
    select * from hist
    union all
    select * from pron
  )
  select t.hora, t.horas, t.tipo, t.condicion, t.c1, t.temp, t.c2,
    case when t.temp is not null and t.humedad is not null and t.viento is not null then
      round((t.temp + 0.33 * (t.humedad / 100.0 * 6.105 * exp(17.27 * t.temp / (237.7 + t.temp))) - 0.70 * (t.viento / 3.6) - 4.00)::numeric, 1)
    end,
    t.humedad, t.viento, t.precip, t.c3, t.precip_prob, t.fuente, t.actualizado
  from todo t
  order by t.hora;
end;
$$;

revoke all on function public.clima_sucursal_v1(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.clima_sucursal_v1(uuid, timestamptz, timestamptz) to authenticated;

-- ── Programador ──────────────────────────────────────────────────────────────
-- Cada 30 minutos le avisa al servidor de Clippr. El servidor solo consulta lo
-- vencido (pronóstico cada 3 horas como mínimo, historial una vez por día), así
-- que llamarlo de más no genera consultas a los proveedores.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'clima-actualizar';
    perform cron.schedule('clima-actualizar', '17,47 * * * *',
      $cmd$select net.http_post(url := 'https://myclippr.com/api/clima-actualizar', headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 60000)$cmd$);
  end if;
end;
$$;
