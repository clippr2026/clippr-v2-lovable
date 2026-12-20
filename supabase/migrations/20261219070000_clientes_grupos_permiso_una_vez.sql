-- Clientes: los grupos (Semanal, Nuevos, En riesgo…) tardaban hasta 5 s o más porque el permiso de acceso se volvía a
-- calcular en cada cobro y cada turno. Ahora se resuelve una vez por consulta. Mismas reglas y mismos resultados,
-- para todo negocio, sucursal y rol. No modifica datos. Para revertir: volver a crear la versión anterior
-- de clippr_clientes_grupos_v1 y borrar _cobros_visibles y _turnos_visibles.

-- Equivale a leer payments con sus políticas de lectura, para un negocio.
create or replace function public._cobros_visibles(p_business uuid)
returns table(id uuid, client_id uuid, client_name text, appointment_id uuid, branch_id uuid, created_at timestamptz,
              total numeric, amount numeric, items jsonb, adjustment_of_payment_id uuid, status text)
language plpgsql stable security definer rows 2000
set search_path to 'public'
as $f$
declare
  v_todos boolean := public.user_is_business_member(p_business)
    or public.clippr_can_access_business(p_business)
    or (coalesce(public.auth_business_id() = p_business, false) and coalesce(public.auth_role() in ('owner', 'manager', 'receptionist'), false));
  v_barbero boolean := coalesce(public.auth_business_id() = p_business, false) and coalesce(public.auth_role() = 'barber', false);
  v_admin boolean := public.is_business_admin(p_business);
  v_prof uuid := public.current_professional_id();
  v_suc uuid[];
begin
  if not (v_todos or v_barbero) or not (v_admin or v_prof is not null) then return; end if;
  select coalesce(array_agg(b.id), '{}') into v_suc from public.branches b
   where b.business_id = p_business and public.user_can_access_branch(p_business, b.id);
  return query
    select p.id, p.client_id, p.client_name::text, p.appointment_id, p.branch_id, p.created_at,
           p.total::numeric, p.amount::numeric, p.items, p.adjustment_of_payment_id, p.status::text
      from public.payments p
     where p.business_id = p_business
       and (p.branch_id is null or p.branch_id = any(v_suc))
       and (v_admin or p.employee_id = v_prof)
       and (v_todos or p.employee_id in (select e.id from public.employees e where e.profile_id = auth.uid()));
end $f$;

-- Equivale a leer appointments con sus políticas de lectura, para un negocio.
create or replace function public._turnos_visibles(p_business uuid)
returns table(id uuid, client_id uuid, client_name text, branch_id uuid, starts_at timestamptz, status text)
language plpgsql stable security definer rows 2000
set search_path to 'public'
as $f$
declare
  v_admin boolean := public.is_business_admin(p_business);
  v_prof uuid := public.current_professional_id();
  v_suc uuid[];
begin
  if not (public.user_is_business_member(p_business) or coalesce(public.auth_business_id() = p_business, false))
     or not (v_admin or v_prof is not null) then return; end if;
  select coalesce(array_agg(b.id), '{}') into v_suc from public.branches b
   where b.business_id = p_business and public.user_can_access_branch(p_business, b.id);
  return query
    select a.id, a.client_id, a.client_name::text, a.branch_id, a.starts_at, a.status::text
      from public.appointments a
     where a.business_id = p_business
       and (a.branch_id is null or a.branch_id = any(v_suc))
       and (v_admin or a.employee_id = v_prof);
end $f$;

revoke all on function public._cobros_visibles(uuid) from public, anon;
revoke all on function public._turnos_visibles(uuid) from public, anon;
grant execute on function public._cobros_visibles(uuid) to authenticated, service_role;
grant execute on function public._turnos_visibles(uuid) to authenticated, service_role;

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
  from cl c
  join turno t on t.client_id = c.id
  left join r on r.client_id = c.id
  left join gastos gs on gs.client_id = c.id
  where c.business_id = p_business_id
    and not c.es_generico
    and (p_branch_id is null or c.branch_id = p_branch_id or c.id in (select e.client_id from en_suc e));
$function$;
