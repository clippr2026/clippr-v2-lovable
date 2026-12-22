-- Clima: la base pide los datos y los guarda ella misma (sin clave de servicio
-- en el servidor).
--
-- Flujo, cada 30 minutos:
--  1) clima_pedir_v1 (minutos 17 y 47): crea un pedido con un código de un solo
--     uso y llama al servidor de Clippr (pg_net) mandándole ese código.
--  2) El servidor canjea el código con clima_reservar_v1 (único acceso público):
--     recibe solo lo vencido —coordenadas y códigos de estaciones públicas— y
--     lo deja reservado 25 minutos para que nadie lo pida dos veces. Trae el
--     clima de MET Norway y Meteostat y lo devuelve en la respuesta, sin
--     escribir nada en la base.
--  3) clima_procesar_v1 (minutos 19 y 49): toma la respuesta guardada por
--     pg_net y la guarda con las funciones de la etapa 1.
-- Sin un código válido el servidor no consulta nada, así que llamarlo desde
-- afuera no genera consultas a los proveedores.

alter table public.clima_ubicaciones add column if not exists pron_reservado_hasta timestamptz;
alter table public.clima_estaciones add column if not exists hist_reservado_hasta timestamptz;

create table if not exists public.clima_pedidos (
  id uuid primary key default gen_random_uuid(),
  token text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  request_id bigint,
  created_at timestamptz not null default now(),
  canjeado_at timestamptz,
  procesado_at timestamptz,
  resultado text
);
alter table public.clima_pedidos enable row level security;
revoke all on public.clima_pedidos from anon, authenticated;

-- Pendientes, respetando las reservas en curso.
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
        and (u.pron_reservado_hasta is null or u.pron_reservado_hasta <= now())
        and (u.pron_expira is null or u.pron_expira <= now() or u.estaciones is null)
    ), '[]'::jsonb),
    'estaciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id,
               'desde', (select max(h.hora) from public.clima_historial h where h.estacion_id = e.id)))
      from public.clima_estaciones e
      where (e.hist_reservado_hasta is null or e.hist_reservado_hasta <= now())
        and (e.hist_actualizado is null or e.hist_actualizado <= now() - interval '20 hours')
    ), '[]'::jsonb)
  );
$$;

-- Canje del código (lo llama el servidor sin sesión). Un solo uso, vence a los 10 minutos.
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
  return v;
end;
$$;
revoke all on function public.clima_reservar_v1(text) from public;
grant execute on function public.clima_reservar_v1(text) to anon, authenticated, service_role;

-- Guarda una respuesta del servidor.
-- {estaciones:[{ubicacion, lista}], pronosticos:[{ubicacion, expira, last_modified, filas, error}],
--  historial:[{estacion, filas, completo, error}]}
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
  return format('pronóstico %s, historial %s', n_p, n_h);
end;
$$;
revoke all on function public.clima_guardar_respuesta_v1(jsonb) from public, anon, authenticated;
grant execute on function public.clima_guardar_respuesta_v1(jsonb) to service_role;

-- Procesa las respuestas que pg_net ya recibió.
create or replace function public.clima_procesar_v1()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  n integer := 0;
  v_res text;
begin
  if to_regclass('net._http_response') is null then
    return 0;
  end if;
  for r in
    select p.id, p.created_at, h.status_code, h.content, h.timed_out, h.error_msg, (h.id is not null) as llego
    from public.clima_pedidos p
    left join net._http_response h on h.id = p.request_id
    where p.procesado_at is null and p.request_id is not null
    order by p.created_at
  loop
    if not r.llego then
      if r.created_at < now() - interval '1 hour' then
        update public.clima_pedidos set procesado_at = now(), resultado = 'sin respuesta' where id = r.id;
      end if;
      continue;
    end if;
    begin
      if r.status_code = 200 and r.content is not null then
        v_res := public.clima_guardar_respuesta_v1(r.content::jsonb);
      else
        v_res := format('error %s %s', coalesce(r.status_code::text, ''), coalesce(r.error_msg, ''));
      end if;
    exception when others then
      v_res := 'error al guardar: ' || sqlerrm;
    end;
    update public.clima_pedidos set procesado_at = now(), resultado = left(v_res, 300) where id = r.id;
    n := n + 1;
  end loop;
  delete from public.clima_pedidos where created_at < now() - interval '7 days';
  return n;
end;
$$;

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
  if (select jsonb_array_length(v->'ubicaciones') + jsonb_array_length(v->'estaciones') from (select public.clima_pendientes_v1() v) s) = 0 then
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

revoke all on function public.clima_procesar_v1(), public.clima_pedir_v1() from public, anon, authenticated;
grant execute on function public.clima_procesar_v1(), public.clima_pedir_v1() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('clima-actualizar', 'clima-procesar');
    perform cron.schedule('clima-actualizar', '17,47 * * * *', 'select public.clima_pedir_v1()');
    perform cron.schedule('clima-procesar', '19,49 * * * *', 'select public.clima_procesar_v1()');
  end if;
end;
$$;
