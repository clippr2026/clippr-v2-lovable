-- Clientes: el listado tardaba ~1 s con 825 clientes y en horas de carga superaba el límite de 8 s de la base.
-- La causa es el control de acceso por fila (se evaluaba una función por cada cobro/turno/cliente).
-- Se mantiene la misma función pública con el mismo resultado:
--   · dueño/administración -> versión rápida (SECURITY DEFINER) que comprueba el permiso una sola vez y filtra por negocio;
--   · profesionales -> versión original (con el acceso por fila de siempre).

CREATE OR REPLACE FUNCTION public.clippr_clients_list_rls(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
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
 $function$
;

CREATE OR REPLACE FUNCTION public.clippr_clients_list_fast(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
   with pay as (
     select
       lower(btrim(client_name)) as name_key,
       coalesce(total, amount, 0)::numeric as amount,
       created_at,
       (created_at at time zone 'UTC')::date as visit_day
     from public.payments
     where business_id = p_business_id
       and (select public.is_business_admin(p_business_id))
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
       and (select public.is_business_admin(p_business_id))
       and public._cliente_en_sucursal(id, branch_id, p_branch_id)
       and (
         coalesce(p_search, '') = ''
         or full_name ilike '%' || p_search || '%'
         or phone     ilike '%' || p_search || '%'
         or email     ilike '%' || p_search || '%'
       )
   ),
   appt_match as (
     -- Turnos del cliente: por client_id, o (si el turno no tiene client_id) por nombre.
     -- Se separan en dos uniones para que cada una use un join por igualdad (antes un OR obligaba a
     -- comparar cada cliente contra cada turno).
     select cf.id as client_id, a.starts_at, a.status
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and a.client_id = cf.id
      and (p_branch_id is null or a.branch_id = p_branch_id)
     union all
     select cf.id as client_id, a.starts_at, a.status
     from clients_filtered cf
     join public.appointments a
       on a.business_id = cf.business_id
      and a.client_id is null
      and lower(btrim(a.client_name)) = cf.name_key
      and (p_branch_id is null or a.branch_id = p_branch_id)
   ),
   appt_flags as (
     select
       m.client_id,
       bool_or(m.starts_at >= now() and m.status in ('pending', 'confirmed')) as has_upcoming_active,
       max(case when m.status = 'no_show' then m.starts_at end) as last_no_show_at
     from appt_match m
     group by m.client_id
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
 $function$
;

revoke all on function public.clippr_clients_list_rls(uuid, text, text, text, integer, integer, uuid) from public, anon;
revoke all on function public.clippr_clients_list_fast(uuid, text, text, text, integer, integer, uuid) from public, anon;
grant execute on function public.clippr_clients_list_rls(uuid, text, text, text, integer, integer, uuid) to authenticated;
grant execute on function public.clippr_clients_list_fast(uuid, text, text, text, integer, integer, uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.clippr_clients_list(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE plpgsql
 STABLE
AS $function$
begin
  -- Dueño/administración: ven todo el negocio, así que se usa la versión rápida (que evalúa el permiso una sola vez
  -- en vez de una vez por fila). El resto (profesionales) sigue con la versión que respeta el acceso por fila.
  if public.is_business_admin(p_business_id) then
    return query select * from public.clippr_clients_list_fast(p_business_id, p_search, p_sort, p_status, p_limit, p_offset, p_branch_id);
  else
    return query select * from public.clippr_clients_list_rls(p_business_id, p_search, p_sort, p_status, p_limit, p_offset, p_branch_id);
  end if;
end;
$function$;

notify pgrst, 'reload schema';
