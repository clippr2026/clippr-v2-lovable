-- Aviso de lluvia: solo cuando de verdad conviene avisar.
--  * Lluvia en el 70% o más del horario de atención de la sucursal.
--  * Probabilidad de 70% o más en cada hora que cuenta. El pronóstico actual no
--    da probabilidad fuera de Europa: sin ese dato, tienen que coincidir los dos
--    pronósticos (MET Norway y SMN) en que llueve. Donde no llega el SMN, vale
--    el único que hay.
--  * Una sola revisión, a las 19 h de cada negocio.
--  * Solo para el propietario, en la campanita y en el celular.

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
      (select p.precip_prob from public.clima_pronostico p
        where p.ubicacion_id = (select id from u) and p.actualizado > now() - interval '24 hours'
          and p.hora <= a.hora and p.hora + make_interval(hours => p.horas) > a.hora
        order by p.horas, p.hora desc limit 1) prob,
      (select round(s.precip_mm / 3.0, 1) from public.clima_smn_pron s
        where s.ubicacion_id = (select id from u) and s.actualizado > now() - interval '24 hours'
          and s.precip_mm is not null
          and s.hora - interval '3 hours' <= a.hora and s.hora >= a.hora + interval '1 hour'
        order by s.hora limit 1) mm
    from public._clima_horas_atencion(p_branch, p_fecha, p_fecha) a
  ),
  r as (
    select h.*, coalesce(h.clase in ('lluvia_leve', 'lluvia_moderada', 'lluvia_fuerte', 'tormenta'), false)
                and case when h.prob is not null then h.prob >= 70
                         else coalesce(h.mm > 0, true) end llueve
    from h
  )
  select coalesce(sum(minutos_abierto), 0)::int,
         coalesce(sum(minutos_abierto) filter (where llueve), 0)::int,
         min(hora_local) filter (where llueve),
         (max(hora_local) filter (where llueve) + 1)::smallint
  from r;
$$;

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
    where s.business_id = p_business and s.app = 'clippr'
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'email', r.email, 'role', 'authenticated')::text, true);
    if public.user_is_business_member(p_business) and public.user_can_access_branch(p_business, p_branch)
       and public._es_propietario_negocio(p_business) then
      v := v || r.user_id;
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_antes, ''), true);
  return v;
end $$;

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
    continue when extract(hour from v_local) <> 19 or extract(minute from v_local) >= 30;
    v_manana := v_local::date + 1;
    continue when exists (select 1 from public.clima_alertas a where a.branch_id = r.id and a.fecha = v_manana);
    select * into x from public._clima_lluvia_jornada(r.id, v_manana);
    continue when x.abierto = 0 or x.lluvia * 10 < x.abierto * 7;

    v_usuarios := public._clima_destinatarios(r.business_id, r.id);
    v_token := case when cardinality(v_usuarios) > 0
                    then replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') end;
    v_id := null;
    insert into public.clima_alertas (branch_id, business_id, fecha, ini, fin, tipo, turnos, texto, push_token, push_usuarios)
    values (r.id, r.business_id, v_manana, x.ini, x.fin, 'lluvia', 0,
            'Se prevén lluvias durante gran parte de tu jornada laboral. Anticipate a posibles cancelaciones y organizá tu agenda.',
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

create or replace function public.clima_alertas_v1(p_business uuid, p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v_hoy date := (now() at time zone public._clima_tz(p_business))::date;
begin
  if not public.user_is_business_member(p_business) or not public._es_propietario_negocio(p_business) then return '[]'::jsonb; end if;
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
