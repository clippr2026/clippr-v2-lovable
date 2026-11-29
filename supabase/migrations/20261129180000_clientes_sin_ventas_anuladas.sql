-- Clientes: una venta anulada o reembolsada no cuenta como visita ni como gasto.
-- Solo cambia las cuatro funciones de lectura de la sección Clientes; no modifica ningún dato.
-- (Las ventas pendientes de cobro siguen contando: el servicio se hizo.)

begin;

CREATE OR REPLACE FUNCTION public.clippr_client_grupo_historial_v1(p_client_id uuid)
  RETURNS TABLE(fecha date, grupo text, motivo text)
  LANGUAGE sql
  STABLE
 AS $function$
   with c as (
     select cl.id, cl.business_id, lower(btrim(cl.full_name)) as k, cl.created_at
     from public.clients cl where cl.id = p_client_id
   ),
   tz as (
     select coalesce((select b.timezone from public.businesses b join c on c.business_id = b.id), 'America/Argentina/Buenos_Aires') as z
   ),
   hoy as (select (now() at time zone (select z from tz))::date as d),
   v_todos as (
     select (p.created_at at time zone (select z from tz))::date as d,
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
   ),
   vi as (
     select d, row_number() over (order by d) as i, lead(d) over (order by d) as siguiente from v
   ),
   g as (
     select d, i, siguiente,
            d - lag(d) over (order by d) as gap
     from vi
   ),
   gr as (
     -- mediana de los últimos 3 espacios hasta cada visita
     select d, i, siguiente,
            (select percentile_cont(0.5) within group (order by x.gap) from (select gap from g g2 where g2.i <= g.i and g2.gap is not null order by g2.i desc limit 3) x) as gap_reciente
     from g
   ),
   eventos as (
     select (select (cl.created_at at time zone (select z from tz))::date from public.clients cl where cl.id = p_client_id) as fecha,
            'sin_visitas'::text as grupo, 'Se cargó el cliente'::text as motivo
     union all
     -- visita 1: nuevo; a los 30 días sin volver pasa a una visita y a los 60 a perdido
     select d, 'nuevo', 'Primera visita' from gr where i = 1
     union all
     select d + 30, 'una_visita', 'Pasó el mes sin volver' from gr
       where i = 1 and (siguiente is null or siguiente >= d + 30) and d + 30 <= (select d from hoy)
     union all
     select d + 60, 'perdido', 'Pasaron 60 días sin volver' from gr
       where i = 1 and (siguiente is null or siguiente >= d + 60) and d + 60 <= (select d from hoy)
     union all
     -- visitas 2 en adelante: grupo por frecuencia
     select d,
            case when gap_reciente <= 10 then 'semanal' when gap_reciente <= 17 then 'quincenal'
                 when gap_reciente <= 25 then 'tres_semanas' when gap_reciente <= 45 then 'mensual' else 'dos_meses' end,
            'Volvió: ritmo de ' || round(gap_reciente)::int || case when round(gap_reciente)::int = 1 then ' día' else ' días' end || ' entre visitas'
     from gr where i >= 2
     union all
     -- pasó a perdido si no volvió dentro del límite
     select d + (greatest(30, least(120, 1.5 * gap_reciente)))::int + 1, 'perdido', 'Pasó el tiempo sin volver'
     from gr
     where i >= 2 and (siguiente is null or siguiente - d > greatest(30, least(120, 1.5 * gap_reciente)))
       and d + (greatest(30, least(120, 1.5 * gap_reciente)))::int + 1 <= (select d from hoy)
   ),
   ordenados as (
     select fecha, grupo, motivo, lag(grupo) over (order by fecha, case grupo when 'sin_visitas' then 0 when 'nuevo' then 1 else 2 end) as anterior
     from eventos
   )
   select fecha, grupo, motivo from ordenados where anterior is distinct from grupo order by fecha;
 $function$
 ;

CREATE OR REPLACE FUNCTION public.clippr_clientes_grupos_v1(p_business_id uuid)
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
            (p.created_at at time zone (select z from tz))::date as d,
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
   dias as (
     -- solo cuentan los días con un servicio cobrado; la compra de solo producto no es una visita
     select o.client_id, o.d from dueno o group by o.client_id, o.d having bool_or(not o.solo_producto)
   ),
   g as (
     select client_id, d,
            d - lag(d) over (partition by client_id order by d) as gap,
            row_number() over (partition by client_id order by d desc) as rn_desc
     from dias
   ),
   r as (
     select client_id, count(*)::int as n, max(d) as ultima, min(d) as primera,
            percentile_cont(0.5) within group (order by gap) filter (where rn_desc <= 3 and gap is not null) as gap_reciente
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
            when coalesce(r.n, 0) = 0 then 'sin_visitas'
            when r.n = 1 then case when t.por_venir or (select d from hoy) - r.primera < 30 then 'nuevo'
                                    when (select d from hoy) - r.primera >= 60 then 'perdido'
                                    else 'una_visita' end
            when not t.por_venir
                 and (select d from hoy) - r.ultima > greatest(30, least(120, 1.5 * r.gap_reciente)) then 'perdido'
            when r.gap_reciente <= 10 then 'semanal'
            when r.gap_reciente <= 17 then 'quincenal'
            when r.gap_reciente <= 25 then 'tres_semanas'
            when r.gap_reciente <= 45 then 'mensual'
            else 'dos_meses'
          end,
          round(r.gap_reciente::numeric, 1),
          r.ultima,
          coalesce(r.n, 0),
          coalesce(gs.gasto, 0)
   from public.clients c
   join turno t on t.client_id = c.id
   left join r on r.client_id = c.id
   left join gastos gs on gs.client_id = c.id
   where c.business_id = p_business_id
     and not c.es_generico;
 $function$
 ;

CREATE OR REPLACE FUNCTION public.clippr_clients_list(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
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

CREATE OR REPLACE FUNCTION public.clippr_clients_segment_counts(p_business_id uuid)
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
 $function$
 ;

commit;
