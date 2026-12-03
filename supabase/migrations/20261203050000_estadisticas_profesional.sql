-- Mi Panel → Estadísticas: números personales de cada profesional y el promedio de su sucursal.
-- Se calcula en el servidor porque un profesional solo puede leer sus propios turnos y cobros (RLS): así puede ver
-- «volvieron al negocio» y el promedio del equipo sin recibir nunca datos de otros profesionales.
-- Solo lectura: no modifica turnos, cobros, comisiones, liquidaciones ni caja.
--
-- Definiciones (las mismas que el análisis de retención):
--   · Visita: un servicio cobrado (no anulado). Pagos parciales, señas o varios medios de pago del mismo turno cuentan
--     una sola vez (se agrupan por turno; sin turno, por cliente y día).
--   · Cliente: su ficha (si no es la genérica) o, si el cobro no tiene ficha, su nombre normalizado.
--   · Fecha de la visita: la del turno si viene de uno; si no, la del cobro (hora de Argentina).
--   · Cliente nuevo: su primera visita al negocio cae en el período y fue con este profesional.
--   · Retención: de los clientes nuevos que ya tuvieron al menos 21 días para volver, cuántos volvieron (al negocio o
--     con el mismo profesional). Los más recientes se informan aparte y no cuentan en el porcentaje.
--   · Ocupación: igual que la Agenda — horario del profesional (∩ horario del local, o su horario especial del día)
--     menos descanso y bloqueos, solo en días trabajados y hasta hoy. Tope de 100% por día.

create or replace function public._est_hhmm(t text) returns int
language sql immutable as $$
  select case when t ~ '^\d{1,2}:\d{2}' then split_part(t, ':', 1)::int * 60 + left(split_part(t, ':', 2), 2)::int end
$$;

-- Minutos disponibles de un profesional en una fecha (sin restar bloqueos).
create or replace function public._est_minutos_horario(biz jsonb, semana jsonb, emp uuid, dia date)
returns table (ini int, fin int, minutos int)
language plpgsql immutable as $$
declare
  clave_dia text := (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from dia)::int + 1];
  k text := to_char(dia, 'YYYY-MM-DD');
  esp jsonb := biz -> '_employeeSpecialDates' -> emp::text -> k;
  neg jsonb := coalesce(biz -> '_specialDates' -> k, semana -> clave_dia);
  pro jsonb := biz -> '_employeeSchedules' -> emp::text -> clave_dia;
  a int; b int; da int; db int; desc_min int := 0;
begin
  if esp is not null then
    if coalesce((esp ->> 'enabled')::boolean, true) = false then return query select 0, 0, 0; return; end if;
    a := public._est_hhmm(esp ->> 'start'); b := public._est_hhmm(esp ->> 'end');
    da := public._est_hhmm(esp ->> 'breakStart'); db := public._est_hhmm(esp ->> 'breakEnd');
  else
    if neg is null or coalesce((neg ->> 'enabled')::boolean, true) = false then return query select 0, 0, 0; return; end if;
    a := public._est_hhmm(neg ->> 'start'); b := public._est_hhmm(neg ->> 'end');
    if pro is null then
      da := public._est_hhmm(coalesce(neg #>> '{breaks,0,start}', neg ->> 'breakStart'));
      db := public._est_hhmm(coalesce(neg #>> '{breaks,0,end}', neg ->> 'breakEnd'));
    else
      if coalesce((pro ->> 'enabled')::boolean, true) = false then return query select 0, 0, 0; return; end if;
      a := greatest(a, public._est_hhmm(pro ->> 'start')); b := least(b, public._est_hhmm(pro ->> 'end'));
      da := public._est_hhmm(pro ->> 'breakStart'); db := public._est_hhmm(pro ->> 'breakEnd');
    end if;
  end if;
  if a is null or b is null or b <= a then return query select 0, 0, 0; return; end if;
  if da is not null and db is not null and db > da then
    desc_min := greatest(0, least(b, db) - greatest(a, da));
  end if;
  return query select a, b, greatest(0, (b - a) - desc_min);
end $$;

-- Métricas de un grupo de profesionales en un período. Uso interno (no se expone a la app).
create or replace function public._est_metricas(p_business uuid, p_emps uuid[], p_desde date, p_hasta date)
returns table (
  employee_id uuid, turnos int, clientes int, nuevos int, recientes int, evaluables int, volvieron_negocio int,
  volvieron_propio int, una int, dos int, tres_mas int, cancelados int, no_asistieron int,
  min_disponible int, min_agendado int, min_atendido int
)
language sql stable security definer set search_path = public as $$
with cfg as (
  select coalesce(bs.schedule, '{}'::jsonb) biz,
         coalesce((select br.schedule from branch_settings br join employees e on e.branch_id = br.branch_id
                   where e.id = p_emps[1] limit 1), bs.schedule, '{}'::jsonb) semana
  from (select 1) x left join business_settings bs on bs.business_id = p_business
),
hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date d),
pagos as (
  select p.id, p.employee_id, p.appointment_id, p.items,
         (coalesce(a.starts_at, p.charged_at, p.created_at) at time zone 'America/Argentina/Buenos_Aires')::date d,
         coalesce(p.client_id, a.client_id) cid,
         lower(regexp_replace(trim(coalesce(p.client_name, a.client_name, '')), '\s+', ' ', 'g')) nombre
  from payments p left join appointments a on a.id = p.appointment_id
  where p.business_id = p_business and coalesce(p.status, '') <> 'anulado' and p.employee_id is not null
    and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]' end) it
                where coalesce((it ->> 'is_catalog')::boolean, false) = false)
),
claves as (
  select pg.*, case
      when pg.cid is not null and not coalesce(c.es_generico, false) then pg.cid::text
      when pg.cid is null and pg.nombre not in ('', 'cliente', 'cliente del mostrador', 'sin agendar', 'consumidor final') then 'n:' || pg.nombre
    end clave
  from pagos pg left join clients c on c.id = pg.cid
),
visitas as (
  select distinct employee_id, d, clave,
         coalesce('a:' || appointment_id::text, 'c:' || clave || '|' || d::text, 'p:' || id::text) unidad
  from claves
),
dias_cliente as (select distinct clave, employee_id, d from visitas where clave is not null),
primera as (select distinct on (clave) clave, employee_id, d from dias_cliente order by clave, d, employee_id),
emps as (select unnest(p_emps) id),
base as (
  select e.id,
    (select count(distinct v.unidad) from visitas v where v.employee_id = e.id and v.d between p_desde and p_hasta)::int turnos,
    (select count(distinct v.clave) from visitas v where v.employee_id = e.id and v.clave is not null and v.d between p_desde and p_hasta)::int clientes
  from emps e
),
nuevos as (
  select pr.*, pr.d > (select d from hoy) - 21 reciente,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d) volvio,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d and x.employee_id = pr.employee_id) volvio_propio
  from primera pr where pr.employee_id = any (p_emps) and pr.d between p_desde and p_hasta
),
recurrencia as (
  select dc.employee_id, dc.clave, count(distinct dc.d) visitas
  from dias_cliente dc
  where dc.employee_id = any (p_emps) and dc.d <= p_hasta
    and exists (select 1 from dias_cliente y where y.clave = dc.clave and y.employee_id = dc.employee_id and y.d between p_desde and p_hasta)
  group by 1, 2
),
turnos_ag as (
  select a.employee_id, a.status, a.starts_at, a.ends_at, (a.starts_at at time zone 'America/Argentina/Buenos_Aires')::date d
  from appointments a
  where a.business_id = p_business and a.employee_id = any (p_emps)
    and (a.starts_at at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta
),
dias as (
  select e.id emp, g::date d from emps e, generate_series(p_desde, least(p_hasta, (select d from hoy)), interval '1 day') g
),
horario as (
  select di.emp, di.d, h.ini, h.fin, h.minutos
  from dias di cross join cfg cross join lateral public._est_minutos_horario(cfg.biz, cfg.semana, di.emp, di.d) h
),
bloqueos as (
  select h.emp, h.d, sum(greatest(0,
      least(h.fin, extract(hour from t.ends_at at time zone 'America/Argentina/Buenos_Aires')::int * 60 + extract(minute from t.ends_at at time zone 'America/Argentina/Buenos_Aires')::int)
      - greatest(h.ini, extract(hour from t.starts_at at time zone 'America/Argentina/Buenos_Aires')::int * 60 + extract(minute from t.starts_at at time zone 'America/Argentina/Buenos_Aires')::int)
    ))::int minutos
  from horario h join turnos_ag t on t.employee_id = h.emp and t.d = h.d and t.status = 'blocked' and t.ends_at is not null
  where h.minutos > 0 group by 1, 2
),
reservado as (
  -- Rangos unidos: un minuto superpuesto no se cuenta dos veces. Los cancelados liberan el horario.
  select emp, d, sum(extract(epoch from (fin - ini)) / 60)::int minutos from (
    select emp, d, min(ini) ini, max(fin) fin from (
      select emp, d, ini, fin, sum(nuevo) over (partition by emp, d order by ini) grupo from (
        select t.employee_id emp, t.d, t.starts_at ini, t.ends_at fin,
               case when t.starts_at <= max(t.ends_at) over (partition by t.employee_id, t.d order by t.starts_at rows between unbounded preceding and 1 preceding) then 0 else 1 end nuevo
        from turnos_ag t where t.ends_at is not null and t.status in ('pending', 'confirmed', 'completed', 'charged', 'no_show')
      ) r
    ) g group by emp, d, grupo
  ) u group by 1, 2
),
catalogo as (
  select id, lower(trim(name)) nombre, nullif(duration_min, 0) dur from price_catalog where business_id = p_business
),
atendido as (
  select pg.employee_id emp, pg.d, sum(coalesce(
      (select case when coalesce((cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text -> c.id::text ->> 'useStandardDuration')::boolean, true) = false
                   then nullif(cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text -> c.id::text ->> 'duration_min', '')::int end
       from cfg),
      c.dur, 30) * greatest(1, coalesce((it ->> 'qty')::int, 1)))::int minutos
  from pagos pg
  cross join lateral jsonb_array_elements(pg.items) it
  left join lateral (select * from catalogo c where c.nombre = lower(trim(it ->> 'name')) limit 1) c on true
  where pg.employee_id = any (p_emps) and pg.d between p_desde and p_hasta and coalesce((it ->> 'is_catalog')::boolean, false) = false
  group by 1, 2
),
fichados as (
  select distinct w.employee_id emp, (w.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date d
  from work_sessions w where w.business_id = p_business and w.employee_id = any (p_emps)
),
jornadas as (
  select h.emp, h.d, greatest(0, h.minutos - coalesce(b.minutos, 0)) disponible, coalesce(r.minutos, 0) agendado, coalesce(at.minutos, 0) atendido,
         (f.emp is not null or coalesce(r.minutos, 0) > 0 or coalesce(at.minutos, 0) > 0) trabajado
  from horario h
  left join bloqueos b on b.emp = h.emp and b.d = h.d
  left join reservado r on r.emp = h.emp and r.d = h.d
  left join atendido at on at.emp = h.emp and at.d = h.d
  left join fichados f on f.emp = h.emp and f.d = h.d
)
select b.id, b.turnos, b.clientes,
  (select count(*) from nuevos n where n.employee_id = b.id)::int,
  (select count(*) from nuevos n where n.employee_id = b.id and n.reciente)::int,
  (select count(*) from nuevos n where n.employee_id = b.id and not n.reciente)::int,
  (select count(*) from nuevos n where n.employee_id = b.id and not n.reciente and n.volvio)::int,
  (select count(*) from nuevos n where n.employee_id = b.id and not n.reciente and n.volvio_propio)::int,
  (select count(*) from recurrencia r where r.employee_id = b.id and r.visitas = 1)::int,
  (select count(*) from recurrencia r where r.employee_id = b.id and r.visitas = 2)::int,
  (select count(*) from recurrencia r where r.employee_id = b.id and r.visitas >= 3)::int,
  (select count(*) from turnos_ag t where t.employee_id = b.id and t.status = 'cancelled')::int,
  (select count(*) from turnos_ag t where t.employee_id = b.id and t.status = 'no_show')::int,
  coalesce((select sum(j.disponible) from jornadas j where j.emp = b.id and j.trabajado and j.disponible > 0), 0)::int,
  coalesce((select sum(least(j.agendado, j.disponible)) from jornadas j where j.emp = b.id and j.trabajado and j.disponible > 0), 0)::int,
  coalesce((select sum(least(j.atendido, j.disponible)) from jornadas j where j.emp = b.id and j.trabajado and j.disponible > 0), 0)::int
from base b
$$;

revoke all on function public._est_metricas(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public._est_minutos_horario(jsonb, jsonb, uuid, date) from public, anon, authenticated;

-- Estadísticas de un profesional: las propias, el promedio de su sucursal (sin nombres ni números individuales) y la
-- evolución de los últimos 6 meses. Solo el propio profesional o el propietario / administrador general / socio.
create or replace function public.estadisticas_profesional(p_employee uuid, p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  emp record;
  propio record;
  equipo_ids uuid[];
  r record;
  n int := 0;
  s_ocup numeric := 0; n_ocup int := 0;
  s_ret numeric := 0; n_ret int := 0;
  s_rec numeric := 0; n_rec int := 0;
  s_ina numeric := 0; n_ina int := 0;
  evolucion jsonb := '[]'::jsonb;
  mes date;
  m record;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  asistencia jsonb;
  sin_fichaje boolean;
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    raise exception 'periodo_invalido';
  end if;
  select e.id, e.business_id, e.branch_id, e.profile_id, e.user_id into emp from employees e where e.id = p_employee;
  if emp.id is null then raise exception 'sin_acceso'; end if;
  -- «is true» en cada condición: un valor vacío nunca da acceso.
  if auth.uid() is null or not (
    (emp.profile_id = auth.uid()) is true or (emp.user_id = auth.uid()) is true
    or (public.current_professional_id() = p_employee) is true
    or exists (select 1 from businesses b where b.id = emp.business_id and b.owner_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.employee_id = p_employee)
    or exists (select 1 from team_members tm where tm.auth_user_id = auth.uid() and tm.business_id = emp.business_id
               and tm.role in ('admin_general', 'socio') and tm.status <> 'suspended')
    or exists (select 1 from profiles p where p.id = auth.uid() and p.business_id = emp.business_id and p.role in ('owner', 'admin_general'))
  ) then
    raise exception 'sin_acceso';
  end if;

  select * into propio from public._est_metricas(emp.business_id, array[p_employee], p_desde, p_hasta);

  -- Equipo: profesionales activos de la misma sucursal que atendieron en el período (incluye al propio).
  select array_agg(e.id) into equipo_ids from employees e
  where e.business_id = emp.business_id and e.is_active is not false
    and (emp.branch_id is null or e.branch_id is not distinct from emp.branch_id);
  for r in select * from public._est_metricas(emp.business_id, equipo_ids, p_desde, p_hasta) loop
    if r.turnos <= 0 then continue; end if;
    n := n + 1;
    if r.min_disponible > 0 then s_ocup := s_ocup + 100.0 * r.min_atendido / r.min_disponible; n_ocup := n_ocup + 1; end if;
    if r.evaluables >= 5 then s_ret := s_ret + 100.0 * r.volvieron_propio / r.evaluables; n_ret := n_ret + 1; end if;
    if r.una + r.dos + r.tres_mas >= 5 then s_rec := s_rec + 100.0 * (r.dos + r.tres_mas) / (r.una + r.dos + r.tres_mas); n_rec := n_rec + 1; end if;
    if r.turnos + r.no_asistieron >= 5 then s_ina := s_ina + 100.0 * r.no_asistieron / (r.turnos + r.no_asistieron); n_ina := n_ina + 1; end if;
  end loop;

  -- Evolución: los 6 meses que terminan en el mes del período (solo los propios).
  for i in reverse 5..0 loop
    mes := (date_trunc('month', p_hasta) - make_interval(months => i))::date;
    exit when mes > hoy;
    select * into m from public._est_metricas(emp.business_id, array[p_employee], mes, (mes + interval '1 month - 1 day')::date);
    evolucion := evolucion || jsonb_build_object(
      'mes', to_char(mes, 'YYYY-MM'), 'turnos', m.turnos, 'nuevos', m.nuevos,
      'min_disponible', m.min_disponible, 'min_atendido', m.min_atendido,
      'evaluables', m.evaluables, 'volvieron_propio', m.volvieron_propio);
  end loop;

  select coalesce((bs.schedule -> '_employeeSinFichaje' ->> p_employee::text)::boolean, false) into sin_fichaje
  from business_settings bs where bs.business_id = emp.business_id;
  if not coalesce(sin_fichaje, false) then
    select jsonb_build_object(
      'jornadas', count(distinct (w.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date),
      'a_horario', count(*) filter (where coalesce(w.late_minutes, 0) <= 0),
      'tardanzas', count(*) filter (where coalesce(w.late_minutes, 0) > 0),
      'minutos_tarde', coalesce(sum(greatest(0, coalesce(w.late_minutes, 0))), 0))
    into asistencia
    from work_sessions w
    where w.employee_id = p_employee
      and (w.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta;
  end if;

  return jsonb_build_object(
    'propio', to_jsonb(propio) - 'employee_id',
    -- Con menos de 3 profesionales el promedio dejaría deducir el número de otra persona: no se muestra.
    'equipo', case when n >= 3 then jsonb_build_object(
      'profesionales', n,
      'ocupacion', case when n_ocup >= 3 then round(s_ocup / n_ocup) end,
      'retencion_propia', case when n_ret >= 3 then round(s_ret / n_ret) end,
      'recurrentes', case when n_rec >= 3 then round(s_rec / n_rec) end,
      'inasistencias', case when n_ina >= 3 then round(s_ina / n_ina) end) end,
    'evolucion', evolucion,
    'asistencia', asistencia
  );
end $$;

revoke all on function public.estadisticas_profesional(uuid, date, date) from public, anon;
grant execute on function public.estadisticas_profesional(uuid, date, date) to authenticated;
