-- Clima: datos del Servicio Meteorológico Nacional (SMN, datos abiertos).
--
-- · Observación actual: la estación del SMN más cercana a cada ubicación (hasta
--   30 km), actualizada cada hora. Es lo que «está pasando ahora».
-- · Pronóstico: el punto del SMN más cercano (hasta 40 km), en bloques de 3 h
--   (temperatura, viento y lluvia acumulada en las 3 h previas a la hora).
-- Fuera de Argentina no hay estación ni punto cerca y todo sigue igual (MET Norway).
-- Mismo flujo sin clave que el resto del clima: la base pide (clima_pedir_v1),
-- el servidor trae y ordena, la base guarda (clima_guardar_respuesta_v1).

alter table public.clima_ubicaciones
  add column if not exists smn_obs_vence timestamptz,
  add column if not exists smn_pron_vence timestamptz,
  add column if not exists smn_reservado_hasta timestamptz;

create table if not exists public.clima_smn_obs (
  ubicacion_id uuid primary key references public.clima_ubicaciones(id) on delete cascade,
  estacion text not null,
  distancia_km numeric(5,1),
  hora timestamptz not null,
  condicion text,
  texto text,
  temp numeric(4,1),
  sensacion numeric(4,1),
  humedad numeric(4,1),
  viento_kmh numeric(5,1),
  actualizado timestamptz not null default now()
);

create table if not exists public.clima_smn_pron (
  ubicacion_id uuid not null references public.clima_ubicaciones(id) on delete cascade,
  hora timestamptz not null, -- fin del bloque de 3 h
  punto text not null,
  temp numeric(4,1),
  viento_kmh numeric(5,1),
  precip_mm numeric(6,1),
  actualizado timestamptz not null default now(),
  primary key (ubicacion_id, hora)
);

alter table public.clima_smn_obs enable row level security;
alter table public.clima_smn_pron enable row level security;
revoke all on public.clima_smn_obs, public.clima_smn_pron from anon, authenticated;

-- Pendientes: se agrega lo del SMN (observación cada hora, pronóstico cada 3 h).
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
  return v;
end;
$$;

-- Guarda lo del SMN. p = {obs_ok, pron_ok, ubicaciones:[id], obs:[...], pron:[{ubicacion, punto, filas:[...]}]}
create or replace function public.clima_guardar_smn_v1(p jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  x jsonb;
  n integer := 0;
  v_ids uuid[];
begin
  select coalesce(array_agg((v)::uuid), '{}') into v_ids from jsonb_array_elements_text(coalesce(p->'ubicaciones', '[]'::jsonb)) v;

  if coalesce((p->>'obs_ok')::boolean, false) then
    -- Sin estación cerca (o sin dato reciente): se borra la observación vieja.
    delete from public.clima_smn_obs o
    where o.ubicacion_id = any(v_ids)
      and not exists (select 1 from jsonb_array_elements(coalesce(p->'obs', '[]'::jsonb)) y where (y->>'ubicacion')::uuid = o.ubicacion_id);
    for x in select * from jsonb_array_elements(coalesce(p->'obs', '[]'::jsonb)) loop
      insert into public.clima_smn_obs (ubicacion_id, estacion, distancia_km, hora, condicion, texto, temp, sensacion, humedad, viento_kmh, actualizado)
      values ((x->>'ubicacion')::uuid, x->>'estacion', (x->>'distancia_km')::numeric, (x->>'hora')::timestamptz, x->>'condicion', x->>'texto',
              (x->>'temp')::numeric, (x->>'sensacion')::numeric, (x->>'humedad')::numeric, (x->>'viento_kmh')::numeric, now())
      on conflict (ubicacion_id) do update set estacion = excluded.estacion, distancia_km = excluded.distancia_km, hora = excluded.hora,
        condicion = excluded.condicion, texto = excluded.texto, temp = excluded.temp, sensacion = excluded.sensacion,
        humedad = excluded.humedad, viento_kmh = excluded.viento_kmh, actualizado = now();
      n := n + 1;
    end loop;
    -- Próxima: 10 minutos después de la siguiente hora en punto (el SMN publica a la hora).
    update public.clima_ubicaciones
    set smn_obs_vence = date_trunc('hour', now()) + interval '1 hour 10 minutes'
    where id = any(v_ids);
  end if;

  if coalesce((p->>'pron_ok')::boolean, false) then
    for x in select * from jsonb_array_elements(coalesce(p->'pron', '[]'::jsonb)) loop
      delete from public.clima_smn_pron where ubicacion_id = (x->>'ubicacion')::uuid;
      insert into public.clima_smn_pron (ubicacion_id, hora, punto, temp, viento_kmh, precip_mm, actualizado)
      select (x->>'ubicacion')::uuid, (f->>'hora')::timestamptz, x->>'punto', (f->>'temp')::numeric, (f->>'viento_kmh')::numeric, (f->>'precip_mm')::numeric, now()
      from jsonb_array_elements(x->'filas') f
      on conflict do nothing;
      n := n + 1;
    end loop;
    delete from public.clima_smn_pron s
    where s.ubicacion_id = any(v_ids)
      and not exists (select 1 from jsonb_array_elements(coalesce(p->'pron', '[]'::jsonb)) y where (y->>'ubicacion')::uuid = s.ubicacion_id);
    update public.clima_ubicaciones set smn_pron_vence = now() + interval '3 hours' where id = any(v_ids);
  end if;

  update public.clima_ubicaciones set smn_reservado_hasta = null where id = any(v_ids);
  return n;
end;
$$;
revoke all on function public.clima_guardar_smn_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_smn_v1(jsonb) to service_role;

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
  return format('pronóstico %s, historial %s, smn %s', n_p, n_h, n_s);
end;
$$;
revoke all on function public.clima_guardar_respuesta_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_respuesta_v1(jsonb) to service_role;

-- Lectura para la app (solo integrantes del negocio).
create or replace function public.clima_smn_v1(p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  b record;
begin
  select br.business_id, br.clima_ubicacion_id into b from public.branches br where br.id = p_branch;
  if b.business_id is null or not public.user_is_business_member(b.business_id) or b.clima_ubicacion_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'ahora', (
      select to_jsonb(o) - 'ubicacion_id' from public.clima_smn_obs o
      where o.ubicacion_id = b.clima_ubicacion_id and o.hora > now() - interval '3 hours'
    ),
    'bloques', coalesce((
      select jsonb_agg(jsonb_build_object('hora', s.hora, 'punto', s.punto, 'temp', s.temp, 'precip_mm', s.precip_mm, 'actualizado', s.actualizado) order by s.hora)
      from public.clima_smn_pron s
      where s.ubicacion_id = b.clima_ubicacion_id and s.hora > now() - interval '1 day'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.clima_smn_v1(uuid) from public, anon;
grant execute on function public.clima_smn_v1(uuid) to authenticated;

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
  if (select jsonb_array_length(v->'ubicaciones') + jsonb_array_length(v->'estaciones') + jsonb_array_length(v->'smn') from (select public.clima_pendientes_v1() v) s) = 0 then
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

-- Revisar cada 10 minutos (solo llama al servidor si algo venció).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('clima-actualizar', 'clima-procesar');
    perform cron.schedule('clima-actualizar', '7-57/10 * * * *', 'select public.clima_pedir_v1()');
    perform cron.schedule('clima-procesar', '9-59/10 * * * *', 'select public.clima_procesar_v1()');
  end if;
end;
$$;
