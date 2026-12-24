-- Grupos de clientes: «En riesgo» y «Perdido» usan un ritmo mínimo de 7 días (dos visitas muy seguidas
-- no dejan a nadie en riesgo a los pocos días) y, con 2 visitas o más, en los primeros 21 días desde la
-- primera visita el cliente sigue siendo «Nuevo». El historial del cliente aplica la misma regla.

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
           when r.n = 1 then case when (select d from hoy) - r.primera < 21 then 'nuevo'
                                   when not t.por_venir and (select d from hoy) - r.primera >= 45 then 'perdido'
                                   else 'una_visita' end
           -- con 2 visitas o más, en los primeros 21 días desde la primera sigue siendo nuevo
           when (select d from hoy) - r.primera < 21 then 'nuevo'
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
    select d + 21, 'una_visita', 'Pasaron 21 días sin volver', 2 from gr
      where i = 1 and (siguiente is null or siguiente > d + 21) and d + 21 <= (select d from hoy)
    union all
    select d + 45, 'perdido', 'Pasaron 45 días sin volver', 4 from gr
      where i = 1 and (siguiente is null or siguiente > d + 45) and d + 45 <= (select d from hoy)
    union all
    select d,
           case when d - primera < 21 then 'nuevo' when round(frecuencia) <= 10 then 'semanal' when round(frecuencia) <= 17 then 'quincenal'
                when round(frecuencia) <= 24 then 'tres_semanas' when round(frecuencia) <= 30 then 'mensual' else 'dos_meses' end,
           'Volvió: cada ' || round(frecuencia)::int || case when round(frecuencia)::int = 1 then ' día' else ' días' end, 1
    from gr where i >= 2
    union all
    -- a los 21 días de la primera visita deja de ser nuevo y toma su ritmo
    select primera + 21,
           case when round(frecuencia) <= 10 then 'semanal' when round(frecuencia) <= 17 then 'quincenal'
                when round(frecuencia) <= 24 then 'tres_semanas' when round(frecuencia) <= 30 then 'mensual' else 'dos_meses' end,
           'Volvió: cada ' || round(frecuencia)::int || case when round(frecuencia)::int = 1 then ' día' else ' días' end, 1
    from gr where i >= 2 and d - primera < 21 and (siguiente is null or siguiente >= primera + 21)
      and primera + 21 <= (select d from hoy)
    union all
    select greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 21), 'en_riesgo', 'Tarda más de lo habitual en volver', 3 from gr
      where i >= 2 and (siguiente is null or siguiente > greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 21))
        and greatest(d + ceil(1.5 * greatest(frecuencia, 7))::int, primera + 21) <= (select d from hoy)
    union all
    select greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 21), 'perdido', 'Pasó el doble de su tiempo habitual', 4 from gr
      where i >= 2 and (siguiente is null or siguiente > greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 21))
        and greatest(d + ceil(2 * greatest(frecuencia, 7))::int, primera + 21) <= (select d from hoy)
  ),
  ordenados as (
    select fecha, grupo, motivo, orden, lag(grupo) over (order by fecha, orden) as anterior from eventos
  )
  select fecha, grupo, motivo from ordenados where anterior is distinct from grupo order by fecha, orden;
$function$;
