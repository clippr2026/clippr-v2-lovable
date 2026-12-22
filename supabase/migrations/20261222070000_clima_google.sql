-- Clima: Google Weather como proveedor principal (clima actual, pronóstico por
-- hora y por día), con zonas compartidas y tope mensual.
--
-- · Zonas: cada ubicación se asigna sola a la zona más cercana (hasta 5 km del
--   centro de la zona); si no hay, se crea una nueva. Una consulta a Google sirve
--   para todas las sucursales y negocios de la zona.
-- · Actualización: clima actual y próximas 24 h cada hora (2 consultas por zona);
--   pronóstico de 10 días una vez por día (1 consulta por zona).
-- · Tope: 9.500 consultas por mes (el mes de Google, hora del Pacífico). Al
--   llegar, se deja de consultar y se usa el respaldo (SMN y MET Norway) hasta
--   que el cupo se renueva.
-- · Condiciones de Google: el clima actual y el pronóstico por hora se guardan
--   como máximo 1 hora y el pronóstico por día 24 h; después se borran. Nada de
--   Google se usa para historial ni análisis (eso sigue con Meteostat).

create table if not exists public.clima_zonas (
  id uuid primary key default gen_random_uuid(),
  lat numeric(6,2) not null,
  lon numeric(6,2) not null,
  google_hora_vence timestamptz,
  google_dia_vence timestamptz,
  google_reservado_hasta timestamptz,
  google_error text,
  created_at timestamptz not null default now()
);

alter table public.clima_ubicaciones add column if not exists zona_id uuid references public.clima_zonas(id) on delete set null;

-- Datos de Google (temporales). tipo: 'actual' | 'hora' | 'dia'.
create table if not exists public.clima_google (
  zona_id uuid not null references public.clima_zonas(id) on delete cascade,
  tipo text not null check (tipo in ('actual', 'hora', 'dia')),
  hora timestamptz not null,
  datos jsonb not null,
  obtenido timestamptz not null default now(),
  primary key (zona_id, tipo, hora)
);

-- Consultas a Google por mes (mes de facturación de Google: hora del Pacífico).
create table if not exists public.clima_google_uso (
  mes date primary key,
  consultas integer not null default 0,
  actualizado timestamptz not null default now()
);

alter table public.clima_zonas enable row level security;
alter table public.clima_google enable row level security;
alter table public.clima_google_uso enable row level security;
revoke all on public.clima_zonas, public.clima_google, public.clima_google_uso from anon, authenticated;

create or replace function public._clima_mes_google()
returns date
language sql
stable
as $$ select date_trunc('month', now() at time zone 'America/Los_Angeles')::date $$;

create or replace function public._clima_google_tope()
returns integer
language sql
immutable
as $$ select 9500 $$;

-- Asignación automática de zona.
create or replace function public._clima_zona_de_ubicacion()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
begin
  select z.id into v_id
  from public.clima_zonas z
  where 111.32 * sqrt(power(z.lat - new.lat, 2) + power((z.lon - new.lon) * cos(radians(new.lat)), 2)) <= 5
  order by power(z.lat - new.lat, 2) + power((z.lon - new.lon) * cos(radians(new.lat)), 2)
  limit 1;
  if v_id is null then
    insert into public.clima_zonas (lat, lon) values (new.lat, new.lon) returning id into v_id;
  end if;
  new.zona_id := v_id;
  return new;
end;
$$;

drop trigger if exists trg_clima_zona on public.clima_ubicaciones;
create trigger trg_clima_zona
before insert or update of lat, lon on public.clima_ubicaciones
for each row execute function public._clima_zona_de_ubicacion();

-- Ubicaciones existentes (de a una, para que se agrupen entre ellas).
do $$
declare r record;
begin
  for r in select id from public.clima_ubicaciones where zona_id is null order by created_at loop
    update public.clima_ubicaciones set lat = lat where id = r.id;
  end loop;
end;
$$;

-- Pendientes: se agrega Google (solo zonas con sucursales activas y si queda cupo).
create or replace function public.clima_pendientes_v1()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with activas as (
    select u.* from public.clima_ubicaciones u
    where exists (select 1 from public.branches b where b.clima_ubicacion_id = u.id and coalesce(b.is_active, true))
  ),
  uso as (
    select coalesce((select consultas from public.clima_google_uso where mes = public._clima_mes_google()), 0) as n
  ),
  zonas as (
    select z.*,
      (z.google_hora_vence is null or z.google_hora_vence <= now()) as hora,
      (z.google_dia_vence is null or z.google_dia_vence <= now()) as dia
    from public.clima_zonas z
    where exists (select 1 from activas a where a.zona_id = z.id)
      and (z.google_reservado_hasta is null or z.google_reservado_hasta <= now())
  ),
  vencidas as (
    select z.*, (case when z.hora then 2 else 0 end) + (case when z.dia then 1 else 0 end) as costo,
      sum((case when z.hora then 2 else 0 end) + (case when z.dia then 1 else 0 end)) over (order by z.created_at, z.id) as acumulado
    from zonas z where z.hora or z.dia
  )
  select jsonb_build_object(
    'ubicaciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'lat', u.lat, 'lon', u.lon,
               'last_modified', u.pron_last_modified, 'estaciones', u.estaciones,
               'pronostico_vencido', u.pron_expira is null or u.pron_expira <= now()))
      from activas u
      where (u.pron_reservado_hasta is null or u.pron_reservado_hasta <= now())
        and (u.pron_expira is null or u.pron_expira <= now() or u.estaciones is null)
    ), '[]'::jsonb),
    'estaciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id,
               'desde', (select max(h.hora) from public.clima_historial h where h.estacion_id = e.id)))
      from public.clima_estaciones e
      where (e.hist_reservado_hasta is null or e.hist_reservado_hasta <= now())
        and (e.hist_actualizado is null or e.hist_actualizado <= now() - interval '20 hours')
    ), '[]'::jsonb),
    'smn', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'lat', u.lat, 'lon', u.lon,
               'obs', u.smn_obs_vence is null or u.smn_obs_vence <= now(),
               'pron', u.smn_pron_vence is null or u.smn_pron_vence <= now()))
      from activas u
      where (u.smn_reservado_hasta is null or u.smn_reservado_hasta <= now())
        and (u.smn_obs_vence is null or u.smn_obs_vence <= now() or u.smn_pron_vence is null or u.smn_pron_vence <= now())
    ), '[]'::jsonb),
    -- Solo las zonas que entran en lo que queda del cupo del mes.
    'google', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'lat', v.lat, 'lon', v.lon, 'hora', v.hora, 'dia', v.dia))
      from vencidas v, uso
      where uso.n + v.acumulado <= public._clima_google_tope()
    ), '[]'::jsonb),
    -- Partes METAR: ubicaciones sin aeropuerto buscado, y aeropuertos para actualizar
    -- (cada hora; mientras se completa el historial, en cada corrida).
    'metar_buscar', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'lat', u.lat, 'lon', u.lon))
      from activas u
      where u.metar_buscado is null or (u.metar_icao is null and u.metar_buscado <= now() - interval '30 days')
    ), '[]'::jsonb),
    'metar', coalesce((
      select jsonb_agg(jsonb_build_object('icao', m.icao, 'desde', coalesce(m.hasta, now() - interval '150 days')))
      from public.clima_metar_estaciones m
      where exists (select 1 from activas u where u.metar_icao = m.icao)
        and (m.reservado_hasta is null or m.reservado_hasta <= now())
        and (m.actualizado is null or m.actualizado <= now() - interval '50 minutes' or m.hasta < now() - interval '1 day')
    ), '[]'::jsonb)
  );
$$;

create or replace function public.clima_reservar_v1(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_pedido uuid;
  v jsonb;
begin
  update public.clima_pedidos
  set canjeado_at = now()
  where token = p_token and canjeado_at is null and created_at > now() - interval '10 minutes'
  returning id into v_pedido;
  if v_pedido is null then
    return null;
  end if;
  v := public.clima_pendientes_v1();
  update public.clima_ubicaciones set pron_reservado_hasta = now() + interval '25 minutes'
  where id in (select (x->>'id')::uuid from jsonb_array_elements(v->'ubicaciones') x);
  update public.clima_estaciones set hist_reservado_hasta = now() + interval '25 minutes'
  where id in (select x->>'id' from jsonb_array_elements(v->'estaciones') x);
  update public.clima_ubicaciones set smn_reservado_hasta = now() + interval '25 minutes'
  where id in (select (x->>'id')::uuid from jsonb_array_elements(v->'smn') x);
  update public.clima_zonas set google_reservado_hasta = now() + interval '25 minutes'
  where id in (select (x->>'id')::uuid from jsonb_array_elements(v->'google') x);
  update public.clima_metar_estaciones set reservado_hasta = now() + interval '25 minutes'
  where icao in (select x->>'icao' from jsonb_array_elements(v->'metar') x);
  update public.clima_ubicaciones set metar_buscado = now()
  where id in (select (x->>'id')::uuid from jsonb_array_elements(v->'metar_buscar') x);
  return v;
end;
$$;

-- Guarda lo de Google. p = {llamadas, zonas:[{zona, actual?, horas?, dias?, error?, pidio_hora, pidio_dia}]}
create or replace function public.clima_guardar_google_v1(p jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  x jsonb;
  f jsonb;
  n integer := 0;
  v_zona uuid;
begin
  -- Toda consulta hecha cuenta, aunque haya fallado.
  insert into public.clima_google_uso (mes, consultas) values (public._clima_mes_google(), coalesce((p->>'llamadas')::int, 0))
  on conflict (mes) do update set consultas = public.clima_google_uso.consultas + excluded.consultas, actualizado = now();

  for x in select * from jsonb_array_elements(coalesce(p->'zonas', '[]'::jsonb)) loop
    v_zona := (x->>'zona')::uuid;
    if jsonb_typeof(x->'actual') = 'object' then
      delete from public.clima_google where zona_id = v_zona and tipo = 'actual';
      insert into public.clima_google (zona_id, tipo, hora, datos) values (v_zona, 'actual', coalesce((x->'actual'->>'hora')::timestamptz, now()), x->'actual');
      n := n + 1;
    end if;
    if jsonb_typeof(x->'horas') = 'array' then
      delete from public.clima_google where zona_id = v_zona and tipo = 'hora';
      for f in select * from jsonb_array_elements(x->'horas') loop
        insert into public.clima_google (zona_id, tipo, hora, datos) values (v_zona, 'hora', (f->>'hora')::timestamptz, f) on conflict do nothing;
        n := n + 1;
      end loop;
    end if;
    if jsonb_typeof(x->'dias') = 'array' then
      delete from public.clima_google where zona_id = v_zona and tipo = 'dia';
      for f in select * from jsonb_array_elements(x->'dias') loop
        insert into public.clima_google (zona_id, tipo, hora, datos) values (v_zona, 'dia', (f->>'dia')::date::timestamptz, f) on conflict do nothing;
        n := n + 1;
      end loop;
    end if;
    update public.clima_zonas set
      google_hora_vence = case when coalesce((x->>'pidio_hora')::boolean, false)
        then (case when x->>'error' is null then now() + interval '55 minutes' else now() + interval '20 minutes' end) else google_hora_vence end,
      google_dia_vence = case when coalesce((x->>'pidio_dia')::boolean, false)
        then (case when x->>'error' is null then now() + interval '23 hours' else now() + interval '20 minutes' end) else google_dia_vence end,
      google_error = x->>'error',
      google_reservado_hasta = null
    where id = v_zona;
  end loop;
  return n;
end;
$$;
revoke all on function public.clima_guardar_google_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_google_v1(jsonb) to service_role;

-- Borra lo de Google que ya no se puede guardar (1 h actual y por hora; 24 h por día).
create or replace function public.clima_google_limpiar_v1()
returns integer
language sql
security definer
set search_path to 'public'
as $$
  with b as (
    delete from public.clima_google
    where (tipo in ('actual', 'hora') and obtenido < now() - interval '1 hour')
       or (tipo = 'dia' and obtenido < now() - interval '24 hours')
    returning 1
  )
  select count(*)::int from b;
$$;
revoke all on function public.clima_google_limpiar_v1() from public, anon, authenticated;
grant execute on function public.clima_google_limpiar_v1() to service_role;

create or replace function public.clima_guardar_respuesta_v1(p jsonb)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  x jsonb;
  n_p integer := 0;
  n_h integer := 0;
  n_s integer := 0;
  n_g integer := 0;
  n_m integer := 0;
begin
  for x in select * from jsonb_array_elements(coalesce(p->'estaciones', '[]'::jsonb)) loop
    perform public.clima_guardar_estaciones_v1((x->>'ubicacion')::uuid, x->'lista');
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'pronosticos', '[]'::jsonb)) loop
    n_p := n_p + public.clima_guardar_pronostico_v1(
      (x->>'ubicacion')::uuid, (x->>'expira')::timestamptz, x->>'last_modified',
      case when jsonb_typeof(x->'filas') = 'array' then x->'filas' end, x->>'error');
    update public.clima_ubicaciones set pron_reservado_hasta = null where id = (x->>'ubicacion')::uuid;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'historial', '[]'::jsonb)) loop
    if x->>'error' is not null then
      perform public.clima_guardar_historial_v1(x->>'estacion', null, x->>'error');
    else
      n_h := n_h + public.clima_guardar_historial_v1(x->>'estacion', x->'filas', null);
      if coalesce((x->>'completo')::boolean, true) then
        perform public.clima_historial_listo_v1(x->>'estacion');
      end if;
    end if;
    update public.clima_estaciones set hist_reservado_hasta = null where id = x->>'estacion';
  end loop;
  if jsonb_typeof(p->'smn') = 'object' then
    n_s := public.clima_guardar_smn_v1(p->'smn');
  end if;
  if jsonb_typeof(p->'google') = 'object' then
    n_g := public.clima_guardar_google_v1(p->'google');
  end if;
  if jsonb_typeof(p->'metar') = 'object' then
    n_m := public.clima_guardar_metar_v1(p->'metar');
  end if;
  return format('pronóstico %s, historial %s, smn %s, google %s, metar %s', n_p, n_h, n_s, n_g, n_m);
end;
$$;
revoke all on function public.clima_guardar_respuesta_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_respuesta_v1(jsonb) to service_role;

-- Lectura para la app (solo integrantes del negocio y solo datos vigentes).
create or replace function public.clima_google_v1(p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  b record;
  v_zona uuid;
begin
  select br.business_id, br.clima_ubicacion_id into b from public.branches br where br.id = p_branch;
  if b.business_id is null or not public.user_is_business_member(b.business_id) or b.clima_ubicacion_id is null then
    return null;
  end if;
  select zona_id into v_zona from public.clima_ubicaciones where id = b.clima_ubicacion_id;
  if v_zona is null then
    return null;
  end if;
  return jsonb_build_object(
    'actual', (select g.datos || jsonb_build_object('obtenido', g.obtenido) from public.clima_google g
               where g.zona_id = v_zona and g.tipo = 'actual' and g.obtenido > now() - interval '1 hour' limit 1),
    'horas', coalesce((select jsonb_agg(g.datos || jsonb_build_object('obtenido', g.obtenido) order by g.hora) from public.clima_google g
               where g.zona_id = v_zona and g.tipo = 'hora' and g.obtenido > now() - interval '1 hour'), '[]'::jsonb),
    'dias', coalesce((select jsonb_agg(g.datos || jsonb_build_object('obtenido', g.obtenido) order by g.hora) from public.clima_google g
               where g.zona_id = v_zona and g.tipo = 'dia' and g.obtenido > now() - interval '24 hours'), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.clima_google_v1(uuid) from public, anon;
grant execute on function public.clima_google_v1(uuid) to authenticated;

-- Crea el pedido y llama al servidor.
create or replace function public.clima_pedir_v1()
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_token text;
  v_req bigint;
begin
  perform public.clima_procesar_v1();
  perform public.clima_google_limpiar_v1();
  if (select jsonb_array_length(v->'ubicaciones') + jsonb_array_length(v->'estaciones') + jsonb_array_length(v->'smn') + jsonb_array_length(v->'google') + jsonb_array_length(v->'metar') + jsonb_array_length(v->'metar_buscar') from (select public.clima_pendientes_v1() v) s) = 0 then
    return null; -- nada vencido: ni siquiera se llama al servidor
  end if;
  insert into public.clima_pedidos default values returning id, token into v_id, v_token;
  if to_regproc('net.http_post') is not null then
    select net.http_post(
      url := 'https://myclippr.com/api/clima-actualizar',
      body := jsonb_build_object('token', v_token),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 60000
    ) into v_req;
    update public.clima_pedidos set request_id = v_req where id = v_id;
  end if;
  return v_id;
end;
$$;

revoke all on function public.clima_pedir_v1() from public, anon, authenticated;
grant execute on function public.clima_pedir_v1() to service_role;

