-- Retorno de clientes nuevos (Clientes, Asesor IA y Mi Panel): se evalúa a quien ya tuvo 45 días completos para volver
-- y cuenta si volvió dentro de esos 45 días; la ventana de análisis sigue siendo de 90 días. Los más recientes quedan
-- «en período de evaluación». Solo reemplaza funciones de lectura: no toca tablas ni datos.
-- Para volver atrás: las definiciones de 20261227050000 y 20261227060000.

CREATE OR REPLACE FUNCTION public.clippr_clientes_regreso_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(nuevos integer, evaluables integer, volvieron integer, en_plazo integer, desde date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with tz as (
    select coalesce((select timezone from public.businesses where id = p_business_id), 'America/Argentina/Buenos_Aires') as z
  ),
  hoy as (select (now() at time zone (select z from tz))::date as d),
  cl as materialized (select * from public._clientes_basicos(p_business_id) where not es_generico),
  tur as materialized (select * from public._turnos_visibles(p_business_id)),
  pagos as materialized (
    select coalesce(p.client_id, a.client_id) as cid,
           nullif(lower(btrim(p.client_name)), '') as k,
           p.branch_id,
           least(coalesce((a.starts_at at time zone (select z from tz))::date, (p.created_at at time zone (select z from tz))::date),
                 (select d from hoy)) as d
    from public._cobros_visibles(p_business_id) p
    left join tur a on a.id = p.appointment_id
    where (p_branch_id is null or p.branch_id = p_branch_id)
      and coalesce(p.status, '') not in ('anulado', 'reembolsado')
      and p.adjustment_of_payment_id is null
      -- la compra de solo producto no es una visita
      and not coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false)
  ),
  inicio as (select pg.branch_id, min(pg.d) + 60 as desde from pagos pg group by pg.branch_id),
  dias as (
    select c.id as client_id, pg.branch_id, pg.d from pagos pg join cl c on c.id = pg.cid
    union
    select c.id, pg.branch_id, pg.d from pagos pg join cl c on lower(btrim(c.full_name)) = pg.k where pg.cid is null
  ),
  primera as (select distinct on (client_id) client_id, branch_id, d from dias order by client_id, d, branch_id),
  previos as (
    -- con un turno anterior en la agenda (no cancelado ni ausente) ya era cliente
    select distinct pr.client_id
    from primera pr join tur a on a.client_id = pr.client_id
    where a.status not in ('cancelled', 'no_show', 'blocked') and (a.starts_at at time zone (select z from tz))::date < pr.d
  ),
  n as (
    select pr.d >= (select d from hoy) - 45 as reciente, -- todavía no pasaron sus 45 días completos
           exists (select 1 from dias x where x.client_id = pr.client_id and x.d > pr.d and x.d <= pr.d + 45) as volvio
    from primera pr
    join inicio i on i.branch_id is not distinct from pr.branch_id
    -- solo los nuevos de los últimos 90 días, contando hoy
    where pr.d >= i.desde and pr.d > (select d from hoy) - 90 and pr.client_id not in (select client_id from previos)
  )
  select count(*)::int,
         (count(*) filter (where not n.reciente))::int,
         (count(*) filter (where not n.reciente and n.volvio))::int,
         (count(*) filter (where n.reciente))::int,
         (select min(i.desde) from inicio i)
  from n
  -- Solo para quien ve toda la sucursal: con los cobros de un solo profesional el resultado sería engañoso.
  having public.is_business_admin(p_business_id);
$function$;

CREATE OR REPLACE FUNCTION public._est_metricas(p_business uuid, p_emps uuid[], p_desde date, p_hasta date)
 RETURNS TABLE(employee_id uuid, turnos integer, clientes integer, nuevos integer, recientes integer, evaluables integer, volvieron_negocio integer, volvieron_propio integer, una integer, dos integer, tres_mas integer, cancelados integer, no_asistieron integer, min_disponible integer, min_agendado integer, min_atendido integer, dias_trabajados integer, dias_fichados integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with cfg as (
  select coalesce(bs.schedule, '{}'::jsonb) biz,
         coalesce((select br.schedule from branch_settings br join employees e on e.branch_id = br.branch_id
                   where e.id = p_emps[1] limit 1), bs.schedule, '{}'::jsonb) semana
  from (select 1) x left join business_settings bs on bs.business_id = p_business
),
hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date d),
pagos as (
  select p.id, p.employee_id, p.appointment_id, p.items, p.branch_id,
         (coalesce(a.starts_at, p.charged_at, p.created_at) at time zone 'America/Argentina/Buenos_Aires')::date d,
         coalesce(p.client_id, a.client_id) cid,
         lower(regexp_replace(trim(coalesce(p.client_name, a.client_name, '')), '\s+', ' ', 'g')) nombre
  from payments p left join appointments a on a.id = p.appointment_id
  where p.business_id = p_business and coalesce(p.status, '') <> 'anulado' and p.employee_id is not null
    -- Un turno cobrado por adelantado cuenta recién el día del turno (no antes).
    and (coalesce(a.starts_at, p.charged_at, p.created_at) at time zone 'America/Argentina/Buenos_Aires')::date <= (now() at time zone 'America/Argentina/Buenos_Aires')::date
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
-- Primer cobro de cada sucursal: antes de los 60 días de uso no se puede saber si un cliente es nuevo o ya venía de antes.
inicio as (
  select em.id emp, (select min(pg.d) from pagos pg left join employees ep on ep.id = pg.employee_id
                     where coalesce(pg.branch_id, ep.branch_id) is not distinct from em.branch_id) + 60 desde
  from employees em where em.id = any (p_emps)
),
base as (
  select e.id,
    (select count(distinct v.unidad) from visitas v where v.employee_id = e.id and v.d between p_desde and p_hasta)::int turnos,
    (select count(distinct v.clave) from visitas v where v.employee_id = e.id and v.clave is not null and v.d between p_desde and p_hasta)::int clientes
  from emps e
),
nuevos as (
  select pr.*, pr.d >= (select d from hoy) - 45 reciente,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d and x.d <= pr.d + 45) volvio,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d and x.d <= pr.d + 45 and x.employee_id = pr.employee_id) volvio_propio
  from primera pr join inicio i on i.emp = pr.employee_id
  where pr.employee_id = any (p_emps) and pr.d between p_desde and p_hasta
    and pr.d >= i.desde
    -- Con un turno anterior en la agenda (no cancelado ni ausente) ya era cliente, aunque ese turno no se haya cobrado en Clippr.
    and not exists (select 1 from appointments ta where ta.business_id = p_business and ta.client_id::text = pr.clave
                    and ta.status not in ('cancelled', 'no_show', 'blocked')
                    and (ta.starts_at at time zone 'America/Argentina/Buenos_Aires')::date < pr.d)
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
  select e.id emp, g::date d from emps e, generate_series(p_desde, least(p_hasta, (select d from hoy) - 1), interval '1 day') g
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
      (select case when coalesce(((case when (select e9.branch_id from public.employees e9 where e9.id = pg.employee_id) is distinct from public._sucursal_principal(p_business) then coalesce(cfg.semana -> '_employeeServiceOverrides' -> pg.employee_id::text, cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text) else cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text end) -> c.id::text ->> 'useStandardDuration')::boolean, true) = false
                   then nullif((case when (select e9.branch_id from public.employees e9 where e9.id = pg.employee_id) is distinct from public._sucursal_principal(p_business) then coalesce(cfg.semana -> '_employeeServiceOverrides' -> pg.employee_id::text, cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text) else cfg.biz -> '_employeeServiceOverrides' -> pg.employee_id::text end) -> c.id::text ->> 'duration_min', '')::int end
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
  coalesce((select sum(least(j.atendido, j.disponible)) from jornadas j where j.emp = b.id and j.trabajado and j.disponible > 0), 0)::int,
  -- Jornadas trabajadas: días con al menos un servicio atendido o con fichaje (hasta hoy).
  (select count(*) from (
     select v.d from visitas v where v.employee_id = b.id and v.d between p_desde and least(p_hasta, (select d from hoy))
     union
     select f.d from fichados f where f.emp = b.id and f.d between p_desde and least(p_hasta, (select d from hoy))) x)::int,
  (select count(*) from fichados f where f.emp = b.id and f.d between p_desde and least(p_hasta, (select d from hoy)))::int
from base b
$function$;

CREATE OR REPLACE FUNCTION public.estadisticas_profesional(p_employee uuid, p_desde date, p_hasta date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  emp record;
  propio record;
  regreso record;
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
  nuevos_desde date;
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
  -- «Nuevos que volvieron»: siempre los últimos 90 días contando hoy, sin importar el período elegido (igual que en Clientes).
  select * into regreso from public._est_metricas(emp.business_id, array[p_employee], hoy - 89, hoy);

  -- Equipo: profesionales activos de la misma sucursal que atendieron en el período (incluye al propio).
  select array_agg(e.id) into equipo_ids from employees e
  where e.business_id = emp.business_id and e.is_active is not false
    and (emp.branch_id is null or e.branch_id is not distinct from emp.branch_id);
  for r in select * from public._est_metricas(emp.business_id, equipo_ids, p_desde, p_hasta) loop
    if r.turnos <= 0 then continue; end if;
    n := n + 1;
    if r.min_disponible > 0 then s_ocup := s_ocup + 100.0 * r.min_atendido / r.min_disponible; n_ocup := n_ocup + 1; end if;
    if r.una + r.dos + r.tres_mas >= 5 then s_rec := s_rec + 100.0 * (r.dos + r.tres_mas) / (r.una + r.dos + r.tres_mas); n_rec := n_rec + 1; end if;
    if r.turnos + r.no_asistieron >= 5 then s_ina := s_ina + 100.0 * r.no_asistieron / (r.turnos + r.no_asistieron); n_ina := n_ina + 1; end if;
  end loop;
  -- El retorno del equipo se mide con la misma ventana que el propio (últimos 90 días), no con el período elegido.
  for r in select * from public._est_metricas(emp.business_id, equipo_ids, hoy - 89, hoy) loop
    if r.evaluables >= 5 then s_ret := s_ret + 100.0 * r.volvieron_propio / r.evaluables; n_ret := n_ret + 1; end if;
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
  -- Jornadas trabajadas (con servicios atendidos o fichaje) siempre; la puntualidad solo si ficha.
  select jsonb_build_object('jornadas_trabajadas', propio.dias_trabajados, 'fichaje', not coalesce(sin_fichaje, false)) into asistencia;
  if not coalesce(sin_fichaje, false) then
    select asistencia || jsonb_build_object(
      'jornadas_fichadas', count(distinct (w.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date),
      'a_horario', count(*) filter (where coalesce(w.late_minutes, 0) <= 0),
      'tardanzas', count(*) filter (where coalesce(w.late_minutes, 0) > 0),
      'minutos_tarde', coalesce(sum(greatest(0, coalesce(w.late_minutes, 0))), 0))
    into asistencia
    from work_sessions w
    where w.employee_id = p_employee
      and (w.clock_in_at at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta;
  end if;

  -- Desde cuándo se pueden contar clientes nuevos (mismo criterio que _est_metricas): 60 días después del primer cobro de la sucursal.
  select min((coalesce(a.starts_at, p.charged_at, p.created_at) at time zone 'America/Argentina/Buenos_Aires')::date) + 60 into nuevos_desde
  from payments p left join appointments a on a.id = p.appointment_id left join employees ep on ep.id = p.employee_id
  where p.business_id = emp.business_id and coalesce(p.status, '') <> 'anulado' and p.employee_id is not null
    and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]' end) it
                where coalesce((it ->> 'is_catalog')::boolean, false) = false)
    and coalesce(p.branch_id, ep.branch_id) is not distinct from emp.branch_id;

  return jsonb_build_object(
    'propio', to_jsonb(propio) - 'employee_id' - 'dias_trabajados' - 'dias_fichados',
    -- Con menos de 3 profesionales el promedio dejaría deducir el número de otra persona: no se muestra.
    'equipo', case when n >= 3 then jsonb_build_object(
      'profesionales', n,
      'ocupacion', case when n_ocup >= 3 then round(s_ocup / n_ocup) end,
      'retencion_propia', case when n_ret >= 3 then round(s_ret / n_ret) end,
      'recurrentes', case when n_rec >= 3 then round(s_rec / n_rec) end,
      'inasistencias', case when n_ina >= 3 then round(s_ina / n_ina) end) end,
    'regreso', jsonb_build_object('nuevos', regreso.nuevos, 'evaluables', regreso.evaluables,
      'volvieron', regreso.volvieron_propio, 'en_plazo', regreso.recientes, 'desde', nuevos_desde),
    'evolucion', evolucion,
    'asistencia', asistencia,
    'nuevos_desde', nuevos_desde
  );
end $function$;
