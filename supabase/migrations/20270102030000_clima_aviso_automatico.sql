-- Aviso automático de lluvia, sin configuración.
--
-- Entre las 19 y las 22 h de cada negocio se mira el pronóstico de mañana. Si
-- llueve al menos la mitad del horario de atención de la sucursal, se crea UN
-- aviso para esa sucursal y esa jornada (unique branch_id + fecha). Se repasa
-- hasta las 22 por si a las 19 faltaba el pronóstico. Un día cerrado no tiene
-- horas de atención, así que nunca avisa. No se toca ningún turno.

alter table public.clima_alertas
  add column if not exists push_token text,
  add column if not exists push_usuarios uuid[],
  add column if not exists push_canjeado_at timestamptz;

-- Minutos de atención de un día y cuántos tienen lluvia prevista. Misma regla
-- que las pantallas: el pronóstico por hora, corregido con la lluvia del SMN
-- donde la haya (bloques de 3 h, acumulada en las 3 h previas).
create or replace function public._clima_lluvia_jornada(p_branch uuid, p_fecha date)
returns table(abierto integer, lluvia integer, ini smallint, fin smallint)
language sql
stable
security definer
set search_path to 'public'
as $$
  with u as (select b.clima_ubicacion_id id from public.branches b where b.id = p_branch),
  h as (
    select a.hora_local, a.minutos_abierto,
      (select public._clima_clase(p.condicion) from public.clima_pronostico p
        where p.ubicacion_id = (select id from u) and p.actualizado > now() - interval '24 hours'
          and p.hora <= a.hora and p.hora + make_interval(hours => p.horas) > a.hora
        order by p.horas, p.hora desc limit 1) clase,
      (select round(s.precip_mm / 3.0, 1) from public.clima_smn_pron s
        where s.ubicacion_id = (select id from u) and s.actualizado > now() - interval '24 hours'
          and s.precip_mm is not null
          and s.hora - interval '3 hours' <= a.hora and s.hora >= a.hora + interval '1 hour'
        order by s.hora limit 1) mm
    from public._clima_horas_atencion(p_branch, p_fecha, p_fecha) a
  ),
  r as (
    select h.*, case when h.mm is not null then h.mm > 0
                     else coalesce(h.clase in ('lluvia_leve', 'lluvia_moderada', 'lluvia_fuerte', 'tormenta'), false) end llueve
    from h
  )
  select coalesce(sum(minutos_abierto), 0)::int,
         coalesce(sum(minutos_abierto) filter (where llueve), 0)::int,
         min(hora_local) filter (where llueve),
         (max(hora_local) filter (where llueve) + 1)::smallint
  from r;
$$;
revoke all on function public._clima_lluvia_jornada(uuid, date) from public, anon, authenticated;

-- A quién le llega al celular: la misma regla que la campanita (acceso a la
-- sucursal y a la agenda, sin los profesionales), evaluada con los permisos de
-- cada persona que activó los avisos.
create or replace function public._clima_destinatarios(p_business uuid, p_branch uuid)
returns uuid[]
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record; v uuid[] := '{}'; v_antes text := current_setting('request.jwt.claims', true);
begin
  for r in
    select distinct s.user_id, x.email
    from public.push_subscriptions s
    join auth.users x on x.id = s.user_id
    left join public.profiles p on p.id = s.user_id
    where s.business_id = p_business and s.app = 'clippr' and coalesce(p.role, '') <> 'profesional'
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'email', r.email, 'role', 'authenticated')::text, true);
    if public.user_is_business_member(p_business) and public.user_can_access_branch(p_business, p_branch)
       and public._clima_puede(p_business, 'agenda') then
      v := v || r.user_id;
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_antes, ''), true);
  return v;
end $$;
revoke all on function public._clima_destinatarios(uuid, uuid) from public, anon, authenticated;

create or replace function public.clima_alertas_generar_v1()
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record; x record; v_local timestamp; v_manana date; v_id uuid; v_token text; v_usuarios uuid[]; n int := 0;
begin
  for r in
    select b.id, b.business_id, public._clima_tz(b.business_id) tz
    from public.branches b
    where b.clima_ubicacion_id is not null and coalesce(b.is_active, true)
  loop
    v_local := now() at time zone r.tz;
    continue when extract(hour from v_local) not between 19 and 21;
    v_manana := v_local::date + 1;
    continue when exists (select 1 from public.clima_alertas a where a.branch_id = r.id and a.fecha = v_manana);
    select * into x from public._clima_lluvia_jornada(r.id, v_manana);
    continue when x.abierto = 0 or x.lluvia * 2 < x.abierto;

    v_usuarios := public._clima_destinatarios(r.business_id, r.id);
    v_token := case when cardinality(v_usuarios) > 0
                    then replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') end;
    v_id := null;
    insert into public.clima_alertas (branch_id, business_id, fecha, ini, fin, tipo, turnos, texto, push_token, push_usuarios)
    values (r.id, r.business_id, v_manana, x.ini, x.fin, 'lluvia', 0,
            'Se esperan lluvias durante gran parte de tu jornada laboral. Tenelo en cuenta para organizar tus turnos y anticiparte a posibles cancelaciones.',
            v_token, v_usuarios)
    on conflict (branch_id, fecha) do nothing
    returning id into v_id;
    continue when v_id is null;
    n := n + 1;
    if v_token is not null and to_regproc('net.http_post') is not null then
      perform net.http_post(
        url := 'https://myclippr.com/api/clima-aviso',
        body := jsonb_build_object('token', v_token),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        timeout_milliseconds := 30000);
    end if;
  end loop;
  delete from public.clima_alertas where fecha < current_date - 7;
  return format('%s avisos', n);
end $$;

revoke all on function public.clima_alertas_generar_v1() from public, anon, authenticated;

-- Nombre de la sucursal para el aviso; vacío si el negocio tiene una sola.
create or replace function public._clima_nombre_sucursal(p_branch uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select case when (select count(*) from public.branches o where o.business_id = b.business_id and coalesce(o.is_active, true)) < 2 then null
              when b.name ~* '^\s*sucursal\M' then trim(b.name)
              else 'Sucursal ' || trim(b.name) end
  from public.branches b where b.id = p_branch;
$$;
revoke all on function public._clima_nombre_sucursal(uuid) from public, anon, authenticated;

-- Canje del código de un solo uso (lo llama el servidor, sin sesión). Vence a
-- la hora: un aviso viejo no se manda nunca.
create or replace function public.clima_aviso_canjear_v1(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare a public.clima_alertas;
begin
  update public.clima_alertas set push_canjeado_at = now()
  where push_token = p_token and push_canjeado_at is null and creado > now() - interval '1 hour'
  returning * into a;
  if a.id is null then return null; end if;
  return jsonb_build_object('business_id', a.business_id, 'fecha', a.fecha, 'usuarios', to_jsonb(a.push_usuarios),
    'sucursal', public._clima_nombre_sucursal(a.branch_id), 'texto', a.texto);
end $$;
revoke all on function public.clima_aviso_canjear_v1(text) from public;
grant execute on function public.clima_aviso_canjear_v1(text) to anon, authenticated, service_role;

create or replace function public.clima_alertas_v1(p_business uuid, p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v_hoy date := (now() at time zone public._clima_tz(p_business))::date;
begin
  if not public.user_is_business_member(p_business) or not public._clima_puede(p_business, 'agenda') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'branch_id', a.branch_id, 'fecha', a.fecha, 'ini', a.ini, 'fin', a.fin,
                                        'tipo', a.tipo, 'turnos', a.turnos, 'texto', a.texto, 'creado', a.creado,
                                        'manana', a.fecha > v_hoy, 'sucursal', public._clima_nombre_sucursal(a.branch_id))
                     order by a.creado desc)
    from public.clima_alertas a
    where a.business_id = p_business and (p_branch is null or a.branch_id = p_branch)
      and public.user_can_access_branch(p_business, a.branch_id)
      and a.fecha >= v_hoy
  ), '[]'::jsonb);
end $$;

do $$
declare j bigint;
begin
  if to_regclass('cron.job') is not null then
    for j in select jobid from cron.job where command ~ 'clima_alertas_generar_v1' loop
      perform cron.alter_job(j, schedule := '*/30 * * * *');
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
