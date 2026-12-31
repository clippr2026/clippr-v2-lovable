-- Retorno de clientes nuevos: quiénes son los que volvieron, los que no y los que están en evaluación. Usa las mismas reglas
-- que clippr_clientes_regreso_v1 (si se cambia una, cambiar la otra). Solo agrega una función de lectura.
-- Para volver atrás: drop function public.clippr_clientes_regreso_detalle_v1(uuid, uuid);

CREATE OR REPLACE FUNCTION public.clippr_clientes_regreso_detalle_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(client_id uuid, nombre text, telefono text, primera_visita date, volvio_el date, proximo_turno timestamptz, estado text)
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
    select pr.client_id, pr.d as primera_visita,
           pr.d >= (select d from hoy) - 45 as reciente,
           -- primera vez que volvió, haya sido dentro de los 45 días o después
           (select min(x.d) from dias x where x.client_id = pr.client_id and x.d > pr.d) as volvio_el
    from primera pr
    join inicio i on i.branch_id is not distinct from pr.branch_id
    where pr.d >= i.desde and pr.d > (select d from hoy) - 90 and pr.client_id not in (select client_id from previos)
  )
  select n.client_id, c.full_name, c.phone, n.primera_visita, n.volvio_el,
         (select min(a.starts_at) from tur a where a.client_id = n.client_id and a.status in ('pending', 'confirmed') and a.starts_at > now()) as proximo_turno,
         case when n.reciente then 'en_evaluacion'
              when n.volvio_el <= n.primera_visita + 45 then 'volvio'
              else 'no_volvio' end as estado
  from n join public.clients c on c.id = n.client_id
  where public.is_business_admin(p_business_id);
$function$;

revoke all on function public.clippr_clientes_regreso_detalle_v1(uuid, uuid) from public, anon;
grant execute on function public.clippr_clientes_regreso_detalle_v1(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
