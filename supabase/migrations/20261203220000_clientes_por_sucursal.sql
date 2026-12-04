-- Clientes por sucursal: con una sucursal elegida, cada pantalla de Clientes cuenta solo los clientes de esa
-- sucursal (los creados ahí o con turnos o cobros ahí) y solo sus visitas en esa sucursal. Sin sucursal, igual que antes.

create or replace function public._cliente_en_sucursal(p_client uuid, p_client_branch uuid, p_branch uuid)
returns boolean language sql stable set search_path = public
as $$
  select p_branch is null
      or p_client_branch = p_branch
      or exists (select 1 from public.appointments a where a.client_id = p_client and a.branch_id = p_branch)
      or exists (select 1 from public.payments p where p.client_id = p_client and p.branch_id = p_branch)
$$;
grant execute on function public._cliente_en_sucursal(uuid, uuid, uuid) to authenticated, service_role;

drop function if exists public.clippr_clients_list(uuid, text, text, text, integer, integer);
drop function if exists public.clippr_clients_segment_counts(uuid);
drop function if exists public.clippr_clientes_grupos_v1(uuid);

CREATE OR REPLACE FUNCTION public.clippr_clients_list(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE sql
 STABLE
AS $function$
   with pay as (
     select
       lower(btrim(client_name)) as name_key,
       coalesce(total, amount, 0)::numeric as amount,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day
     from public.payments
     where business_id = p_business_id
       and (p_branch_id is null or branch_id = p_branch_id)
       and coalesce(status, '') not in ('anulado', 'reembolsado')
       and client_name is not null
       and btrim(client_name) <> ''
   ),
   per_client_pay as (
     select name_key,
            count(*)::bigint as visits,
            sum(amount)::numeric as spent,
            max(created_at) as last_visit
     from pay
     group by name_key
   ),
   days_distinct as (
     select distinct name_key, visit_day from pay
   ),
   gaps as (
     select name_key,
            row_number() over (partition by name_key order by visit_day) as rn,
            count(*) over (partition by name_key) as total_days,
            (visit_day - lag(visit_day) over (partition by name_key order by visit_day)) as gap_prev
     from days_distinct
   ),
   chains as (
     select name_key, rn, total_days,
            (gap_prev <= 15
             and lag(gap_prev) over (partition by name_key order by rn) <= 15
             and lag(gap_prev, 2) over (partition by name_key order by rn) <= 15) as chain4_end
     from gaps
   ),
   vip_calc as (
     select name_key,
            bool_or(coalesce(chain4_end, false)) as any4,
            bool_or(coalesce(chain4_end, false) and rn = total_days) as last4
     from chains
     group by name_key
   ),
   clients_filtered as (
     select id, full_name, phone, email, created_at, business_id,
            lower(btrim(full_name)) as name_key
     from public.clients
     where business_id = p_business_id
       and public._cliente_en_sucursal(id, branch_id, p_branch_id)
       and (
         coalesce(p_search, '') = ''
         or full_name ilike '%' || p_search || '%'
         or phone     ilike '%' || p_search || '%'
         or email     ilike '%' || p_search || '%'
       )
   ),
   appt_flags as (
     select
       cf.id as client_id,
       bool_or(a.starts_at >= now() and a.status in ('pending', 'confirmed')) as has_upcoming_active,
       max(case when a.status = 'no_show' then a.starts_at end) as last_no_show_at
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and (
           a.client_id = cf.id
           or (a.client_id is null and lower(btrim(a.client_name)) = cf.name_key)
          )
      and (p_branch_id is null or a.branch_id = p_branch_id)
     group by cf.id
   ),
   joined as (
     select
       cf.id, cf.full_name, cf.phone, cf.email, cf.created_at,
       coalesce(pc.visits, 0)::bigint as visits,
       coalesce(pc.spent, 0)::numeric as spent,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(vc.any4, false) as any4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from clients_filtered cf
     left join per_client_pay pc on pc.name_key = cf.name_key
     left join vip_calc vc on vc.name_key = cf.name_key
     left join appt_flags af on af.client_id = cf.id
   ),
   computed as (
     select j.*,
       (case when j.last_visit is null then null
             else floor(extract(epoch from (now() - j.last_visit)) / 86400)::int end) as last_visit_days,
       (case when j.last_no_show_at is null then null
             else floor(extract(epoch from (now() - j.last_no_show_at)) / 86400)::int end) as days_since_no_show,
       (case when j.last4 then 'vip'
             when j.any4  then 'ex_vip'
             else null end) as vip_tag
     from joined j
   ),
   with_status as (
     select c.*,
       (case
         when c.visits = 0 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.days_since_no_show is null then 'nuevo'
             when c.days_since_no_show <= 45 then 'nuevo'
             when c.days_since_no_show < 60 then 'inactivo'
             else 'perdido'
           end
         when c.visits = 1 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.last_visit_days <= 45 then 'nuevo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
         else
           case
             when c.vip_tag = 'vip' then 'vip'
             when c.has_upcoming_active then 'activo'
             when c.last_visit_days <= 45 then 'activo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
       end) as status
     from computed c
   ),
   final as (
     select ws.*
     from with_status ws
     where p_status is null
        or ws.status = p_status
   )
   select
     id, full_name, phone, email, created_at, visits, spent, last_visit,
     last_visit_days, status, vip_tag,
     count(*) over () as total_count
   from final
   order by
     case when p_sort = 'gasto'     then spent end desc nulls last,
     case when p_sort = 'recientes' then created_at end desc nulls last,
     case when p_sort = 'nombre'    then lower(full_name) end asc nulls last,
     lower(full_name) asc
   limit greatest(p_limit, 0)
   offset greatest(p_offset, 0);
 $function$;

CREATE OR REPLACE FUNCTION public.clippr_clients_segment_counts(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(status text, count bigint)
 LANGUAGE sql
 STABLE
AS $function$
   with pay as (
     select
       lower(btrim(client_name)) as name_key,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day
     from public.payments
     where business_id = p_business_id
       and (p_branch_id is null or branch_id = p_branch_id)
       and coalesce(status, '') not in ('anulado', 'reembolsado')
       and client_name is not null
       and btrim(client_name) <> ''
   ),
   per_client_pay as (
     select name_key,
            count(*)::bigint as visits,
            max(created_at) as last_visit
     from pay
     group by name_key
   ),
   days_distinct as (
     select distinct name_key, visit_day from pay
   ),
   gaps as (
     select name_key,
            row_number() over (partition by name_key order by visit_day) as rn,
            count(*) over (partition by name_key) as total_days,
            (visit_day - lag(visit_day) over (partition by name_key order by visit_day)) as gap_prev
     from days_distinct
   ),
   chains as (
     select name_key, rn, total_days,
            (gap_prev <= 15
             and lag(gap_prev) over (partition by name_key order by rn) <= 15
             and lag(gap_prev, 2) over (partition by name_key order by rn) <= 15) as chain4_end
     from gaps
   ),
   vip_calc as (
     select name_key,
            bool_or(coalesce(chain4_end, false) and rn = total_days) as last4
     from chains
     group by name_key
   ),
   appt_flags as (
     select
       c.id as client_id,
       bool_or(a.starts_at >= now() and a.status in ('pending', 'confirmed')) as has_upcoming_active,
       max(case when a.status = 'no_show' then a.starts_at end) as last_no_show_at
     from public.clients c
     join public.appointments a
       on a.business_id = c.business_id
      and (
           a.client_id = c.id
           or (a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name)))
          )
     where c.business_id = p_business_id
       and (p_branch_id is null or a.branch_id = p_branch_id)
     group by c.id
   ),
   joined as (
     select
       c.id,
       coalesce(pc.visits, 0)::bigint as visits,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from public.clients c
     left join per_client_pay pc on pc.name_key = lower(btrim(c.full_name))
     left join vip_calc vc on vc.name_key = lower(btrim(c.full_name))
     left join appt_flags af on af.client_id = c.id
     where c.business_id = p_business_id
       and public._cliente_en_sucursal(c.id, c.branch_id, p_branch_id)
   ),
   computed as (
     select j.*,
       (case when j.last_visit is null then null
             else floor(extract(epoch from (now() - j.last_visit)) / 86400)::int end) as last_visit_days,
       (case when j.last_no_show_at is null then null
             else floor(extract(epoch from (now() - j.last_no_show_at)) / 86400)::int end) as days_since_no_show
     from joined j
   ),
   with_status as (
     select
       (case
         when c.visits = 0 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.days_since_no_show is null then 'nuevo'
             when c.days_since_no_show <= 45 then 'nuevo'
             when c.days_since_no_show < 60 then 'inactivo'
             else 'perdido'
           end
         when c.visits = 1 then
           case
             when c.has_upcoming_active then 'nuevo'
             when c.last_visit_days <= 45 then 'nuevo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
         else
           case
             when c.last4 then 'vip'
             when c.has_upcoming_active then 'activo'
             when c.last_visit_days <= 45 then 'activo'
             when c.last_visit_days < 60 then 'inactivo'
             else 'perdido'
           end
       end) as status
     from computed c
   )
   select status, count(*)::bigint
   from with_status
   group by status;
 $function$;

CREATE OR REPLACE FUNCTION public.clippr_clientes_grupos_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(client_id uuid, grupo text, cada_dias numeric, ultima_visita date, dias_visitas integer, gasto numeric)
 LANGUAGE sql
 STABLE
AS $function$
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
      and (p_branch_id is null or p.branch_id = p_branch_id)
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
      and (p_branch_id is null or a.branch_id = p_branch_id)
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
               and (p_branch_id is null or a.branch_id = p_branch_id)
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
    and not c.es_generico
    and public._cliente_en_sucursal(c.id, c.branch_id, p_branch_id);
$function$;

revoke all on function public.clippr_clientes_grupos_v1(uuid, uuid) from public, anon;
grant execute on function public.clippr_clientes_grupos_v1(uuid, uuid) to authenticated, service_role;
grant execute on function public.clippr_clients_list(uuid, text, text, text, integer, integer, uuid) to authenticated;
grant execute on function public.clippr_clients_segment_counts(uuid, uuid) to authenticated;
