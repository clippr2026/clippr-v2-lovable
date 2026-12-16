-- Ficha del cliente, pestaña Grupos: la consulta pasaba el límite de 8 s porque las reglas de acceso se
-- evaluaban cobro por cobro. Mismo resultado y mismos permisos, verificados una sola vez. Vale para todo negocio.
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

revoke all on function public.clippr_client_grupo_historial_v1(uuid) from public, anon;
grant execute on function public.clippr_client_grupo_historial_v1(uuid) to authenticated;
