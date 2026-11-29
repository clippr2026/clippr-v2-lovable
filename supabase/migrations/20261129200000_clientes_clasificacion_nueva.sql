-- Clientes: nuevas reglas de clasificación (10 categorías). Solo cambia dos funciones de lectura; no modifica datos.
--
-- Visita = un día con un servicio realmente hecho (no la fecha de un cobro posterior):
--   · venta con servicio no anulada ni reembolsada, en la fecha del turno si viene de un turno;
--   · turno atendido («cobrado») sin ningún cobro vinculado (sin cargo).
--   Las señas, cancelaciones, inasistencias y compras de solo productos no cuentan; varios servicios en un día son una.
--
-- Frecuencia habitual = promedio de días entre las últimas 3 visitas (con 2 visitas, el intervalo entre ambas).
--   Categoría por frecuencia redondeada: ≤10 semanal · 11 a 17 · 18 a 24 · 25 a 30 mensual · 31 o más.
--   En riesgo: desde 1,5 veces la frecuencia real (hacia arriba). Perdido: desde 2 veces.
--   Una sola visita: nuevo hasta el día 20 · una visita del 21 al 44 · perdido desde el 45.
--   Con un próximo turno vigente nunca figura en riesgo ni perdido. Sin visitas pero con turno: nuevo.

begin;

create or replace function public.clippr_clientes_grupos_v1(p_business_id uuid)
returns table(client_id uuid, grupo text, cada_dias numeric, ultima_visita date, dias_visitas integer, gasto numeric)
language sql
stable
as $function$
  with tz as (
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
           f.solo_producto
    from public.payments p
    left join public.appointments a on a.id = p.appointment_id
    cross join lateral (
      select coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false) as solo_producto
    ) f
    where p.business_id = p_business_id
      and coalesce(p.status, '') not in ('anulado', 'reembolsado')
  ),
  -- dueño de cada pago: su cliente (directo o por el turno); sin cliente, todas las fichas con ese nombre
  dueno as (
    select pg.cid as client_id, pg.d, pg.monto, pg.solo_producto from pagos pg where pg.cid is not null
    union all
    select c.id, pg.d, pg.monto, pg.solo_producto
    from pagos pg
    join public.clients c on c.business_id = p_business_id and lower(btrim(c.full_name)) = pg.k
    where pg.cid is null and pg.k is not null
  ),
  -- atendidos sin ningún cobro vinculado (servicios sin cargo)
  sin_cobro as (
    select coalesce(a.client_id, c.id) as client_id,
           least((a.starts_at at time zone (select z from tz))::date, (select d from hoy)) as d
    from public.appointments a
    left join public.clients c
      on a.client_id is null and c.business_id = a.business_id and lower(btrim(c.full_name)) = lower(btrim(a.client_name))
    where a.business_id = p_business_id
      and a.status = 'charged'
      and not exists (select 1 from public.payments p where p.appointment_id = a.id)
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
  turno as (
    select c.id as client_id,
           exists (
             select 1 from public.appointments a
             where a.business_id = c.business_id
               and (a.client_id = c.id or (a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))))
               and a.starts_at >= now() and a.status in ('pending', 'confirmed')
           ) as por_venir
    from public.clients c
    where c.business_id = p_business_id
  )
  select c.id,
         case
           when coalesce(r.n, 0) = 0 then case when t.por_venir then 'nuevo' else 'sin_visitas' end
           when r.n = 1 then case when (select d from hoy) - r.primera < 21 then 'nuevo'
                                   when not t.por_venir and (select d from hoy) - r.primera >= 45 then 'perdido'
                                   else 'una_visita' end
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(2 * r.frecuencia) then 'perdido'
           when not t.por_venir and (select d from hoy) - r.ultima >= ceil(1.5 * r.frecuencia) then 'en_riesgo'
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
  from public.clients c
  join turno t on t.client_id = c.id
  left join r on r.client_id = c.id
  left join gastos gs on gs.client_id = c.id
  where c.business_id = p_business_id
    and not c.es_generico;
$function$;

create or replace function public.clippr_client_grupo_historial_v1(p_client_id uuid)
returns table(fecha date, grupo text, motivo text)
language sql
stable
as $function$
  with c as (
    select cl.id, cl.business_id, lower(btrim(cl.full_name)) as k, cl.created_at
    from public.clients cl where cl.id = p_client_id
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
    left join public.appointments a on a.id = p.appointment_id
    cross join lateral (
      select coalesce(
        jsonb_typeof(p.items) = 'array' and jsonb_array_length(p.items) > 0
        and not exists (select 1 from jsonb_array_elements(p.items) it where not coalesce((it ->> 'is_catalog')::boolean, false)),
        false) as solo_producto
    ) f
    where coalesce(p.status, '') not in ('anulado', 'reembolsado')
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
    where a.status = 'charged'
      and (a.client_id = c.id or (a.client_id is null and lower(btrim(a.client_name)) = c.k))
      and not exists (select 1 from public.payments p where p.appointment_id = a.id)
  ),
  vi as (
    select d, row_number() over (order by d) as i, lead(d) over (order by d) as siguiente from v
  ),
  g as (
    select d, i, siguiente, d - lag(d) over (order by d) as gap from vi
  ),
  gr as (
    -- frecuencia habitual en cada visita: promedio de los últimos 2 intervalos
    select d, i, siguiente,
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
           case when round(frecuencia) <= 10 then 'semanal' when round(frecuencia) <= 17 then 'quincenal'
                when round(frecuencia) <= 24 then 'tres_semanas' when round(frecuencia) <= 30 then 'mensual' else 'dos_meses' end,
           'Volvió: cada ' || round(frecuencia)::int || case when round(frecuencia)::int = 1 then ' día' else ' días' end, 1
    from gr where i >= 2
    union all
    select d + ceil(1.5 * frecuencia)::int, 'en_riesgo', 'Tarda más de lo habitual en volver', 3 from gr
      where i >= 2 and (siguiente is null or siguiente > d + ceil(1.5 * frecuencia)::int)
        and d + ceil(1.5 * frecuencia)::int <= (select d from hoy)
    union all
    select d + ceil(2 * frecuencia)::int, 'perdido', 'Pasó el doble de su tiempo habitual', 4 from gr
      where i >= 2 and (siguiente is null or siguiente > d + ceil(2 * frecuencia)::int)
        and d + ceil(2 * frecuencia)::int <= (select d from hoy)
  ),
  ordenados as (
    select fecha, grupo, motivo, orden, lag(grupo) over (order by fecha, orden) as anterior from eventos
  )
  select fecha, grupo, motivo from ordenados where anterior is distinct from grupo order by fecha, orden;
$function$;

commit;
