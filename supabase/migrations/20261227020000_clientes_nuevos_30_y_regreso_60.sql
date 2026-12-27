-- Clientes: «Nuevo» dura 30 días desde la primera visita (antes 21) y un cliente nuevo tiene 60 días para volver (antes 21)
-- en «Nuevos que volvieron» y en la retención de Mi Panel → Estadísticas. «Perdido» con una sola visita sigue en 45 días.
-- Solo cambia cómo se agrupan: no modifica datos. Vale para todos los negocios y sucursales.
-- Para volver atrás: las mismas cuatro funciones con 21 días (versiones anteriores en el historial de migraciones).

CREATE OR REPLACE FUNCTION public.clippr_clientes_grupos_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(client_id uuid, grupo text, cada_dias numeric, ultima_visita date, dias_visitas integer, gasto numeric)
 LANGUAGE sql
 STABLE
AS $function$
  -- Fichas visibles calculadas una sola vez; turnos por venir cruzados por ficha o por nombre sin OR.
  -- Cobros y turnos visibles: el permiso se resuelve una vez por consulta, no en cada fila.
  with cl as materialized (select * from public._clientes_basicos(p_business_id)),
  pag as materialized (select * from public._cobros_visibles(p_business_id)),
  tur as materialized (select * from public._turnos_visibles(p_business_id)),
  en_suc as materialized (
    select t.client_id from tur t where t.branch_id = p_branch_id and t.client_id is not null
    union
    select p.client_id from pag p where p.branch_id = p_branch_id and p.client_id is not null
  ),
  tz as (
    select coalesce((select timezone from public.businesses where id = p_business_id), 'America/Argentina/Buenos_Aires') as z
  ),
  hoy as (select (now() at time zone (select z from tz))::date as d),
  pagos as (
    select p.id,
           coalesce(p.client_id, a.client_id) as cid,
           nullif(lower(btrim(p.client_name)), '') as k,
           -- la atención es el día del turno; sin turno, el de la venta
           least(coalesce((a.starts_at at time zone (select z from tz))::date, (p.created_at at time zone (select z from tz))::date),
                 (select d from hoy)) as d,
           coalesce(p.total, p.amount, 0)::numeric as monto,
           -- una corrección de un cobro de día cerrado suma su importe, pero no es otra visita
           (f.solo_producto or p.adjustment_of_payment_id is not null) as solo_producto
    from pag p
    left join tur a on a.id = p.appointment_id
    cross join lateral (
      select coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false) as solo_producto
    ) f
    where (p_branch_id is null or p.branch_id = p_branch_id)
      and coalesce(p.status, '') not in ('anulado', 'reembolsado')
  ),
  -- dueño de cada pago: su cliente (directo o por el turno); sin cliente, todas las fichas con ese nombre
  dueno as (
    select pg.cid as client_id, pg.d, pg.monto, pg.solo_producto from pagos pg where pg.cid is not null
    union all
    select c.id, pg.d, pg.monto, pg.solo_producto
    from pagos pg
    join cl c on c.business_id = p_business_id and lower(btrim(c.full_name)) = pg.k
    where pg.cid is null and pg.k is not null
  ),
  -- atendidos sin ningún cobro vinculado (servicios sin cargo)
  sin_cobro as (
    select coalesce(a.client_id, c.id) as client_id,
           least((a.starts_at at time zone (select z from tz))::date, (select d from hoy)) as d
    from tur a
    left join cl c
      on a.client_id is null and lower(btrim(c.full_name)) = lower(btrim(a.client_name))
    where (p_branch_id is null or a.branch_id = p_branch_id)
      and a.status = 'charged'
      and not exists (select 1 from pag p where p.appointment_id = a.id)
  ),
  dias as (
    -- solo cuentan los días con un servicio; la compra de solo producto no es una visita
    select o.client_id, o.d from dueno o group by o.client_id, o.d having bool_or(not o.solo_producto)
    union
    select s.client_id, s.d from sin_cobro s where s.client_id is not null
  ),
  g as (
    select client_id, d,
           d - lag(d) over (partition by client_id order by d) as gap,
           row_number() over (partition by client_id order by d desc) as rn_desc
    from dias
  ),
  r as (
    select client_id, count(*)::int as n, max(d) as ultima, min(d) as primera,
           -- los dos últimos intervalos = las últimas 3 visitas
           avg(gap) filter (where rn_desc <= 2 and gap is not null) as frecuencia
    from g group by client_id
  ),
  gastos as (select o.client_id, sum(o.monto) as gasto from dueno o group by o.client_id),
  por_venir as (
    select c.id as client_id
    from cl c join tur a on a.client_id = c.id
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
    union
    select c.id
    from cl c join tur a
      on a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
  ),
  turno as (
    select c.id as client_id, v.client_id is not null as por_venir
    from cl c left join por_venir v on v.client_id = c.id
  )
  select c.id,
         case
           when coalesce(r.n, 0) = 0 then case when t.por_venir then 'nuevo' else 'sin_visitas' end
           when r.n = 1 then case when (select d from hoy) - r.primera < 30 then 'nuevo'
                                   when not t.por_venir and (select d from hoy) - r.primera >= 45 then 'perdido'
                                   else 'una_visita' end
           -- con 2 visitas o más, en los primeros 30 días desde la primera sigue siendo nuevo
           when (select d from hoy) - r.primera < 30 then 'nuevo'
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(2 * greatest(r.frecuencia, 7)) then 'perdido'
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(1.5 * greatest(r.frecuencia, 7)) then 'en_riesgo'
           when round(r.frecuencia) <= 10 then 'semanal'
           when round(r.frecuencia) <= 17 then 'quincenal'
           when round(r.frecuencia) <= 24 then 'tres_semanas'
           when round(r.frecuencia) <= 30 then 'mensual'
           else 'dos_meses'
         end,
         round(r.frecuencia, 1),
         r.ultima,
         coalesce(r.n, 0),
         coalesce(gs.gasto, 0)
  from cl c
  join turno t on t.client_id = c.id
  left join r on r.client_id = c.id
  left join gastos gs on gs.client_id = c.id
  where c.business_id = p_business_id
    and not c.es_generico
    and (p_branch_id is null or c.branch_id = p_branch_id or c.id in (select e.client_id from en_suc e));
$function$;

CREATE OR REPLACE FUNCTION public.clippr_client_grupo_historial_v1(p_client_id uuid)
 RETURNS TABLE(fecha date, grupo text, motivo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with c as (
    select cl.id, cl.business_id, lower(btrim(cl.full_name)) as k, cl.created_at
    from public._clientes_basicos(public._cliente_negocio(p_client_id)) cl where cl.id = p_client_id
  ),
  -- Mismos permisos que las reglas de acceso de payments/appointments, calculados UNA vez
  -- (antes se evaluaban fila por fila y la consulta pasaba los 8 s de límite):
  -- miembro del negocio, profesional solo lo suyo, y solo sucursales a las que accede.
  acc as (
    select public.user_is_business_member(c.business_id) as miembro,
           public.is_business_admin(c.business_id) as admin,
           public.current_professional_id() as prof
    from c
  ),
  ramas as (
    select br.id from public.branches br join c on br.business_id = c.business_id
    where public.user_can_access_branch(br.business_id, br.id)
  ),
  tz as (
    select coalesce((select b.timezone from public.businesses b join c on c.business_id = b.id), 'America/Argentina/Buenos_Aires') as z
  ),
  hoy as (select (now() at time zone (select z from tz))::date as d),
  v_todos as (
    select least(coalesce((a.starts_at at time zone (select z from tz))::date, (p.created_at at time zone (select z from tz))::date),
                 (select d from hoy)) as d,
           bool_or(not f.solo_producto) as con_servicio
    from public.payments p
    join c on p.business_id = c.business_id
    cross join acc
    left join public.appointments a on a.id = p.appointment_id
      and (acc.admin or a.employee_id = acc.prof)
      and (a.branch_id is null or a.branch_id in (select id from ramas))
    cross join lateral (
      select coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false) as solo_producto
    ) f
    where coalesce(p.status, '') not in ('anulado', 'reembolsado')
      and acc.miembro and (acc.admin or p.employee_id = acc.prof)
      and (p.branch_id is null or p.branch_id in (select id from ramas))
      and (coalesce(p.client_id, a.client_id) = c.id
           or (coalesce(p.client_id, a.client_id) is null and lower(btrim(p.client_name)) = c.k))
    group by 1
  ),
  v as (
    select t.d from v_todos t where t.con_servicio
    union
    select least((a.starts_at at time zone (select z from tz))::date, (select d from hoy))
    from public.appointments a
    join c on a.business_id = c.business_id
    cross join acc
    where a.status = 'charged'
      and acc.miembro and (acc.admin or a.employee_id = acc.prof)
      and (a.branch_id is null or a.branch_id in (select id from ramas))
      and (a.client_id = c.id or (a.client_id is null and lower(btrim(a.client_name)) = c.k))
      and not exists (select 1 from public.payments p where p.appointment_id = a.id
                        and (acc.admin or p.employee_id = acc.prof)
                        and (p.branch_id is null or p.branch_id in (select id from ramas)))
  ),
  vi as (
    select d, row_number() over (order by d) as i, lead(d) over (order by d) as siguiente from v
  ),
  g as (
    select d, i, siguiente, d - lag(d) over (order by d) as gap from vi
  ),
  gr as (
    -- frecuencia habitual en cada visita: promedio de los últimos 2 intervalos
    select d, i, siguiente, min(d) over () as primera,
           (select avg(x.gap) from (select g2.gap from g g2 where g2.i <= g.i and g2.gap is not null order by g2.i desc limit 2) x) as frecuencia
    from g
  ),
  eventos as (
    -- si la primera visita es anterior a la ficha (venta cargada solo con el nombre), la ficha se toma desde esa visita
    select (select least((c.created_at at time zone (select z from tz))::date, (select min(v.d) from v)) from c) as fecha,
           'sin_visitas'::text as grupo, 'Se cargó el cliente'::text as motivo, 0 as orden
    union all
    select d, 'nuevo', 'Primera visita', 1 from gr where i = 1
    union all
    select d + 30, 'una_visita', 'Pasaron 30 días sin volver', 2 from gr
      where i = 1 and (siguiente is null or siguiente > d + 30) and d + 30 <= (select d from hoy)
    union all
    select d + 45, 'perdido', 'Pasaron 45 días sin volver', 4 from gr
      where i = 1 and (siguiente is null or siguiente > d + 45) and d + 45 <= (select d from hoy)
    union all
    select d,
           case when d - primera < 30 then 'nuevo' when round(frecuencia) <= 10 then 'semanal' when round(frecuencia) <= 17 then 'quincenal'
                when round(frecuencia) <= 24 then 'tres_semanas' when round(frecuencia) <= 30 then 'mensual' else 'dos_meses' end,
           'Volvió: cada ' || round(frecuencia)::int || case when round(frecuencia)::int = 1 then ' día' else ' días' end, 1
    from gr where i >= 2
    union all
    -- a los 30 días de la primera visita deja de ser nuevo y toma su ritmo
    select primera + 30,
           case when round(frecuencia) <= 10 then 'semanal' when round(frecuencia) <= 17 then 'quincenal'
                when round(frecuencia) <= 24 then 'tres_semanas' when round(frecuencia) <= 30 then 'mensual' else 'dos_meses' end,
           'Volvió: cada ' || round(frecuencia)::int || case when round(frecuencia)::int = 1 then ' día' else ' días' end, 1
    from gr where i >= 2 and d - primera < 30 and (siguiente is null or siguiente >= primera + 30)
      and primera + 30 <= (select d from hoy)
    union all
    select greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 30), 'en_riesgo', 'Tarda más de lo habitual en volver', 3 from gr
      where i >= 2 and (siguiente is null or siguiente > greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 30))
        and greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 30) <= (select d from hoy)
    union all
    select greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 30), 'perdido', 'Pasó el doble de su tiempo habitual', 4 from gr
      where i >= 2 and (siguiente is null or siguiente > greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 30))
        and greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 30) <= (select d from hoy)
  ),
  ordenados as (
    select fecha, grupo, motivo, orden, lag(grupo) over (order by fecha, orden) as anterior from eventos
  )
  select fecha, grupo, motivo from ordenados where anterior is distinct from grupo order by fecha, orden;
$function$;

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
    select pr.d > (select d from hoy) - 60 as reciente,
           exists (select 1 from dias x where x.client_id = pr.client_id and x.d > pr.d) as volvio
    from primera pr
    join inicio i on i.branch_id is not distinct from pr.branch_id
    where pr.d >= i.desde and pr.client_id not in (select client_id from previos)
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
  select pr.*, pr.d > (select d from hoy) - 60 reciente,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d) volvio,
    exists (select 1 from dias_cliente x where x.clave = pr.clave and x.d > pr.d and x.employee_id = pr.employee_id) volvio_propio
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
