-- «Nuevos que volvieron» (Clientes): el que vuelve cuenta desde ese momento, aunque su primera visita sea de los últimos
-- 21 días. Solo quedan afuera los de los últimos 21 días que todavía no volvieron. Sigue mirando los últimos 90 días.
-- Devuelve: nuevos (todos los del tramo), evaluables, volvieron, en_plazo (recientes sin volver, que no cuentan) y desde.
-- Solo lectura, no modifica datos. Para volver atrás: la versión de 20261227040000.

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
    select pr.d > (select d from hoy) - 21 as reciente,
           exists (select 1 from dias x where x.client_id = pr.client_id and x.d > pr.d) as volvio
    from primera pr
    join inicio i on i.branch_id is not distinct from pr.branch_id
    -- solo los nuevos de los últimos 90 días, contando hoy
    where pr.d >= i.desde and pr.d > (select d from hoy) - 90 and pr.client_id not in (select client_id from previos)
  )
  select count(*)::int,
         (count(*) filter (where n.volvio or not n.reciente))::int,
         (count(*) filter (where n.volvio))::int,
         (count(*) filter (where n.reciente and not n.volvio))::int,
         (select min(i.desde) from inicio i)
  from n
  -- Solo para quien ve toda la sucursal: con los cobros de un solo profesional el resultado sería engañoso.
  having public.is_business_admin(p_business_id);
$function$;
