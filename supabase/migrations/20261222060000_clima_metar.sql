-- Clima: partes METAR del aeropuerto más cercano (archivo público del Iowa
-- Environmental Mesonet, Iowa State University; dominio público). Dan lo que se
-- observó cada hora (lluvia, llovizna, tormenta, niebla y nubosidad), sin
-- milímetros. Se usan en el historial para reemplazar el cielo y la lluvia que
-- Meteostat estima. Automático para toda ubicación: se busca el aeropuerto con
-- partes más cercano (hasta 35 km); el historial se completa en tandas de 31 días.

alter table public.clima_ubicaciones
  add column if not exists metar_icao text,
  add column if not exists metar_km numeric(5,1),
  add column if not exists metar_buscado timestamptz;

create table if not exists public.clima_metar_estaciones (
  icao text primary key,
  nombre text,
  lat numeric(7,4),
  lon numeric(7,4),
  hasta timestamptz,          -- última hora cargada
  actualizado timestamptz,
  reservado_hasta timestamptz,
  error text
);

create table if not exists public.clima_metar (
  icao text not null references public.clima_metar_estaciones(icao) on delete cascade,
  hora timestamptz not null,  -- hora en punto; resume los partes de esa hora
  condicion text,
  lluvia boolean not null default false,
  codigos text,               -- fenómenos informados (p. ej. «-RA», «TSRA»)
  primary key (icao, hora)
);

alter table public.clima_metar_estaciones enable row level security;
alter table public.clima_metar enable row level security;
revoke all on public.clima_metar_estaciones, public.clima_metar from anon, authenticated;

-- p = {buscados:[{ubicacion, icao?, nombre?, lat?, lon?, km?}], estaciones:[{icao, hasta?, horas:[{hora, condicion, lluvia, codigos}], error?}]}
create or replace function public.clima_guardar_metar_v1(p jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  x jsonb;
  f jsonb;
  n integer := 0;
begin
  for x in select * from jsonb_array_elements(coalesce(p->'buscados', '[]'::jsonb)) loop
    if x->>'icao' is not null then
      insert into public.clima_metar_estaciones (icao, nombre, lat, lon)
      values (x->>'icao', x->>'nombre', (x->>'lat')::numeric, (x->>'lon')::numeric)
      on conflict (icao) do update set nombre = excluded.nombre, lat = excluded.lat, lon = excluded.lon;
    end if;
    update public.clima_ubicaciones
    set metar_icao = x->>'icao', metar_km = (x->>'km')::numeric, metar_buscado = now()
    where id = (x->>'ubicacion')::uuid;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'estaciones', '[]'::jsonb)) loop
    for f in select * from jsonb_array_elements(coalesce(x->'horas', '[]'::jsonb)) loop
      insert into public.clima_metar (icao, hora, condicion, lluvia, codigos)
      values (x->>'icao', (f->>'hora')::timestamptz, f->>'condicion', coalesce((f->>'lluvia')::boolean, false), f->>'codigos')
      on conflict (icao, hora) do update set condicion = excluded.condicion, lluvia = excluded.lluvia, codigos = excluded.codigos;
      n := n + 1;
    end loop;
    update public.clima_metar_estaciones set
      hasta = case when x->>'error' is null then greatest(coalesce(hasta, '-infinity'), (x->>'hasta')::timestamptz) else hasta end,
      actualizado = now(),
      error = x->>'error',
      reservado_hasta = null
    where icao = x->>'icao';
  end loop;
  return n;
end;
$$;
revoke all on function public.clima_guardar_metar_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_metar_v1(jsonb) to service_role;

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
  update public.clima_metar_estaciones set reservado_hasta = now() + interval '25 minutes'
  where icao in (select x->>'icao' from jsonb_array_elements(v->'metar') x);
  update public.clima_ubicaciones set metar_buscado = now()
  where id in (select (x->>'id')::uuid from jsonb_array_elements(v->'metar_buscar') x);
  return v;
end;
$$;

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
  if jsonb_typeof(p->'metar') = 'object' then
    n_m := public.clima_guardar_metar_v1(p->'metar');
  end if;
  return format('pronóstico %s, historial %s, smn %s, metar %s', n_p, n_h, n_s, n_m);
end;
$$;

revoke all on function public.clima_guardar_respuesta_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_respuesta_v1(jsonb) to service_role;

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
  if (select jsonb_array_length(v->'ubicaciones') + jsonb_array_length(v->'estaciones') + jsonb_array_length(v->'smn') + jsonb_array_length(v->'metar') + jsonb_array_length(v->'metar_buscar') from (select public.clima_pendientes_v1() v) s) = 0 then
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
  v_icao text;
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
  select u.metar_icao into v_icao from public.clima_ubicaciones u where u.id = b.clima_ubicacion_id;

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
  hh_m as (
    select hh.*, m.condicion as m_cond, m.lluvia as m_lluvia
    from horas_hist hh
    left join public.clima_metar m on m.icao = v_icao and m.hora = hh.hora
  ),
  hist as (
    select hh.hora, 1::smallint as horas,
      case when hh.m_cond is not null then 'observado'
           when hh.temp is null and hh.precip is null and hh.condicion is null then 'sin_dato'
           when coalesce(public._clima_fuente_estimada(hh.temp_fuente), true) and coalesce(public._clima_fuente_estimada(hh.precip_fuente), true) then 'estimado'
           else 'observado' end as tipo,
      case when hh.m_cond is not null then hh.m_cond
           when hh.m_lluvia is not null and not hh.m_lluvia and hh.condicion in ('llovizna', 'lluvia_leve', 'lluvia_moderada', 'lluvia_intensa', 'tormenta', 'nieve') then 'nublado'
           else hh.condicion end as condicion,
      case when hh.m_cond is not null then 'observado'
           when hh.condicion is null then 'sin_dato' when public._clima_fuente_estimada(hh.condicion_fuente) then 'estimado' else 'observado' end as c1,
      hh.temp,
      case when hh.temp is null then 'sin_dato' when public._clima_fuente_estimada(hh.temp_fuente) then 'estimado' else 'observado' end as c2,
      hh.humedad, hh.viento,
      -- Lluvia estimada corregida con el parte: sin precipitación observada = 0 mm;
      -- con precipitación pero 0 mm estimados = sin dato de milímetros.
      case when hh.m_lluvia is null or not coalesce(public._clima_fuente_estimada(hh.precip_fuente), true) then hh.precip
           when not hh.m_lluvia then 0
           when coalesce(hh.precip, 0) = 0 then null
           else hh.precip end as precip,
      case when hh.m_lluvia is not null and not hh.m_lluvia and coalesce(public._clima_fuente_estimada(hh.precip_fuente), true) then 'observado'
           when hh.m_lluvia and coalesce(hh.precip, 0) = 0 and coalesce(public._clima_fuente_estimada(hh.precip_fuente), true) then 'sin_dato'
           when hh.precip is null then 'sin_dato' when public._clima_fuente_estimada(hh.precip_fuente) then 'estimado' else 'observado' end as c3,
      null::numeric as precip_prob,
      case when hh.m_cond is not null then 'Meteostat y METAR' else 'Meteostat' end::text as fuente,
      (select max(e.hist_actualizado) from public.clima_estaciones e where e.id = any(v_estaciones)) as actualizado
    from hh_m hh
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
