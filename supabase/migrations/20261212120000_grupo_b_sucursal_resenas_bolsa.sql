-- Grupo B (auditoría multisucursal): sucursal de los registros nuevos y datos públicos de la bolsa de trabajo.
-- 1) Un registro nuevo que trae solo professional_id (p. ej. una reseña de la página pública) quedaba en la sucursal principal
--    aunque el profesional fuera de otra. Ahora se usa la sucursal del profesional.
-- 2) La bolsa de trabajo mostraba logo, portada, teléfono, Instagram y calificación del negocio (principal) para avisos de
--    sucursales secundarias. Ahora usa los datos de la sucursal del aviso, con caída a los del negocio si no tiene.
-- 3) Estadísticas (_est_metricas): la duración propia de cada profesional por servicio se lee de la configuración de su sucursal.
-- No modifica registros existentes.

CREATE OR REPLACE FUNCTION public._sucursal_por_defecto()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_fila jsonb := to_jsonb(new);
  v_branch uuid;
begin
  if new.branch_id is not null then return new; end if;
  if (v_fila ->> 'appointment_id') is not null then
    select a.branch_id into v_branch from public.appointments a where a.id = (v_fila ->> 'appointment_id')::uuid;
  end if;
  if v_branch is null and (v_fila ->> 'employee_id') is not null then
    select e.branch_id into v_branch from public.employees e where e.id = (v_fila ->> 'employee_id')::uuid;
  end if;
  if v_branch is null and (v_fila ->> 'professional_id') is not null then
    select e.branch_id into v_branch from public.employees e where e.id = (v_fila ->> 'professional_id')::uuid;
  end if;
  if v_branch is null then
    select b.id into v_branch from public.branches b
     where b.business_id = new.business_id and coalesce(b.is_active, true)
     order by b.is_principal desc nulls last, b.created_at limit 1;
  end if;
  new.branch_id := v_branch;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.public_job_postings()
 RETURNS TABLE(id uuid, business_name text, title text, zone text, job_type text, description text, created_at timestamp with time zone, contact text, kind text, price text, request_status text, schedule text, instagram text, address text, logo_url text, cover_url text, reviews_avg numeric, reviews_count integer, business_start_date date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jp.id, jp.business_name, jp.title, coalesce(nullif(trim(br.address), ''), nullif(trim(b.address), ''), jp.zone), jp.job_type,
         jp.description, jp.created_at, coalesce(nullif(trim(bb.b ->> 'phone'), ''), nullif(trim(b.phone), ''), jp.contact), jp.kind, jp.price,
         case when jp.kind = 'alquiler'
           then (select r.status from public.rental_requests r where auth.uid() is not null and r.posting_id = jp.id and r.user_id = auth.uid())
           else (select r.status from public.join_requests r where auth.uid() is not null and r.business_id = jp.business_id and r.user_id = auth.uid())
         end,
         jp.schedule, coalesce(nullif(trim(bb.b ->> 'instagram'), ''), nullif(trim(b.instagram), '')), coalesce(nullif(trim(br.address), ''), nullif(trim(b.address), '')),
         coalesce(nullif(trim(bb.b ->> 'avatar_url'), ''), nullif(trim(b.logo_url), ''), nullif(trim(b.avatar_url), '')), coalesce(nullif(trim(bb.b ->> 'cover_url'), ''), nullif(trim(b.cover_url), '')),
         rv.avg_rating, coalesce(rv.cnt, 0)::integer, b.business_start_date
  from public.job_postings jp
  join public.businesses b on b.id = jp.business_id
  left join public.branches br on br.id = jp.branch_id
  left join lateral (select (public._config_de_sucursal(jp.business_id, jp.branch_id) -> '_branding') as b where br.id is not null and not coalesce(br.is_principal, false)) bb on true
  left join lateral (
    select round(avg(rw.rating), 1) as avg_rating, count(*) as cnt
    from public.reviews rw where rw.business_id = jp.business_id and rw.status = 'published' and (jp.branch_id is null or rw.branch_id = jp.branch_id)
  ) rv on true
  where jp.is_active
  order by jp.created_at desc
  limit 200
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
  select p.id, p.employee_id, p.appointment_id, p.items,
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
