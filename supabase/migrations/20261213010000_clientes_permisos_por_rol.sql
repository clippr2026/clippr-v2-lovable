-- Permisos de Clientes por rol (pedido del dueño, 12/12/2026). Una sola ficha por cliente en todo el negocio.
--  · Propietario (y administración general): todos los clientes del negocio.
--  · Socio, encargado y recepción: los clientes de sus sucursales (creados ahí o con turnos o ventas ahí),
--    con teléfono y correo. Editar datos personales: solo con el permiso «Clientes» de su rol. Registrar: con
--    «Clientes», «Agenda» o «Caja».
--  · Profesional: solo sus clientes (los que atendió o tiene agendados), sin teléfono ni correo y sin editar.
--    No lee la tabla de clientes: los ve por las funciones de abajo, que ocultan el contacto.
--  · Un cliente de otra sucursal se recupera con su teléfono exacto (no se duplica la ficha). Al darle un turno o
--    una venta en la sucursal pasa a ser también cliente de esa sucursal.
-- La ficha genérica «Sin agendar» (sin datos personales) la ven todos los integrantes.

-- Teléfono comparable: mismos pasos que claveTelefono() de la app (sin signos, sin +54/9/0 de adelante).
create or replace function public._clave_telefono(p text)
returns text language sql immutable set search_path to 'public' as $$
  select ltrim(case
           when d like '549%' and length(d) >= 12 then substr(d, 4)
           when d like '54%' and length(d) >= 12 then substr(d, 3)
           when d like '9%' and length(d) = 11 then substr(d, 2)
           else d end, '0')
  from (select ltrim(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '0') as d) x
$$;

-- Integración activa de la persona en el negocio (misma regla de estado que user_can_access_branch).
create or replace function public._clientes_integrante(p_business uuid)
returns public.team_members language sql stable security definer set search_path to 'public' as $$
  select tm.* from public.team_members tm
  where tm.business_id = p_business
    and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
    and (tm.auth_user_id = auth.uid() or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
  order by (tm.role = 'profesional'), tm.created_at
  limit 1
$$;

-- 'total' | 'sucursal' | 'propios' | null (sin acceso)
create or replace function public._clientes_acceso(p_business uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when auth.uid() is null then null
    when public.clippr_es_dueno(p_business) then 'total'
    else (select case when tm.role = 'admin_general' then 'total'
                      when tm.role = 'profesional' then 'propios'
                      when tm.role is null then null
                      else 'sucursal' end
          from public._clientes_integrante(p_business) tm)
  end
$$;

-- Permiso de la persona según su rol, tal como lo configuró el dueño en Equipo (el propietario tiene todos).
create or replace function public._clientes_permiso(p_business uuid, p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public._clientes_acceso(p_business) = 'total'
      or coalesce((select (tm.permissions ->> p_clave) = 'true' from public._clientes_integrante(p_business) tm), false)
$$;

-- Perfiles profesionales de la persona (el dueño puede tener uno por sucursal).
create or replace function public._clientes_mis_profesionales(p_business uuid)
returns uuid[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select e.id from public.employees e where e.business_id = p_business and e.user_id = auth.uid()
    union
    select tm.professional_id from public.team_members tm
    where tm.business_id = p_business and tm.auth_user_id = auth.uid() and tm.professional_id is not null
  ) x
$$;

-- ¿La persona puede ver esta ficha? (para el profesional: solo las suyas; sin contacto, eso lo resuelven las funciones)
create or replace function public._cliente_visible(p_business uuid, p_client uuid, p_branch uuid, p_generico boolean)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case public._clientes_acceso(p_business)
    when 'total' then true
    when 'sucursal' then coalesce(p_generico, false)
      or (p_branch is not null and public.user_can_access_branch(p_business, p_branch))
      or exists (select 1 from public.appointments a where a.client_id = p_client and a.business_id = p_business
                 and a.branch_id is not null and public.user_can_access_branch(p_business, a.branch_id))
      or exists (select 1 from public.payments p where p.client_id = p_client and p.business_id = p_business
                 and p.branch_id is not null and public.user_can_access_branch(p_business, p.branch_id))
    when 'propios' then coalesce(p_generico, false)
      or exists (select 1 from public.appointments a where a.client_id = p_client and a.business_id = p_business
                 and a.employee_id = any(public._clientes_mis_profesionales(p_business)))
      or exists (select 1 from public.payments p where p.client_id = p_client and p.business_id = p_business
                 and p.employee_id = any(public._clientes_mis_profesionales(p_business)))
    else false end
$$;

-- Las mismas reglas, calculadas de una vez para todas las fichas de un negocio (rápido en listas y en la tabla).
-- p_lista = false: lectura directa de la tabla, donde el profesional solo ve la ficha genérica (sus clientes los ve
-- sin contacto por las funciones de abajo).
create or replace function public._clientes_ids(p_business uuid, p_lista boolean)
returns setof uuid language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_acc text := public._clientes_acceso(p_business);
  v_suc uuid[];
  v_emp uuid[];
begin
  if v_acc is null then return; end if;
  if v_acc = 'total' then
    return query select c.id from public.clients c where c.business_id = p_business;
    return;
  end if;
  return query select c.id from public.clients c where c.business_id = p_business and c.es_generico;
  if v_acc = 'sucursal' then
    select coalesce(array_agg(b.id), '{}') into v_suc from public.branches b
    where b.business_id = p_business and public.user_can_access_branch(p_business, b.id);
    return query
      select c.id from public.clients c where c.business_id = p_business and c.branch_id = any(v_suc)
      union select a.client_id from public.appointments a where a.business_id = p_business and a.client_id is not null and a.branch_id = any(v_suc)
      union select p.client_id from public.payments p where p.business_id = p_business and p.client_id is not null and p.branch_id = any(v_suc);
  elsif v_acc = 'propios' and p_lista then
    v_emp := public._clientes_mis_profesionales(p_business);
    return query
      select a.client_id from public.appointments a where a.business_id = p_business and a.client_id is not null and a.employee_id = any(v_emp)
      union select p.client_id from public.payments p where p.business_id = p_business and p.client_id is not null and p.employee_id = any(v_emp);
  end if;
end $$;

-- Fichas que la persona puede leer directo de la tabla, en todos sus negocios.
create or replace function public._clientes_ids_tabla()
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select public._clientes_ids(n.id, false) from (
    select b.id from public.businesses b
    where b.owner_id = auth.uid() or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email()))
    union
    select tm.business_id from public.team_members tm
    where tm.auth_user_id = auth.uid() or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email()))
  ) n
$$;

-- Sucursales y profesionales propios, para el historial y totales de la lista.
create or replace function public._clientes_mis_sucursales(p_business uuid)
returns uuid[] language sql stable security definer set search_path to 'public' as $$
  select case public._clientes_acceso(p_business)
    when 'total' then (select coalesce(array_agg(b.id), '{}') from public.branches b where b.business_id = p_business)
    when 'sucursal' then (select coalesce(array_agg(b.id), '{}') from public.branches b
                          where b.business_id = p_business and public.user_can_access_branch(p_business, b.id))
    else '{}'::uuid[] end
$$;

-- ¿Puede registrar un cliente nuevo en esta sucursal?
create or replace function public._clientes_puede_registrar(p_business uuid, p_branch uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case public._clientes_acceso(p_business)
    when 'total' then true
    when 'sucursal' then (p_branch is null or public.user_can_access_branch(p_business, p_branch))
      and (public._clientes_permiso(p_business, 'clientes') or public._clientes_permiso(p_business, 'agenda')
           or public._clientes_permiso(p_business, 'caja_cobro'))
    when 'propios' then (p_branch is null or public.user_can_access_branch(p_business, p_branch))
      and (public._clientes_permiso(p_business, 'clientes') or public._clientes_permiso(p_business, 'agenda')
           or public._clientes_permiso(p_business, 'caja_cobro'))
    else false end
$$;

-- Reglas de la tabla (restrictivas: se suman a las que ya exigen ser integrante del negocio).
drop policy if exists clients_rol_ver on public.clients;
drop policy if exists clients_rol_registrar on public.clients;
drop policy if exists clients_rol_editar on public.clients;
drop policy if exists clients_rol_borrar on public.clients;
create policy clients_rol_ver on public.clients as restrictive for select to authenticated
  using (id in (select public._clientes_ids_tabla()));
-- El profesional registra por clientes_registrar_v1 (la tabla no le devuelve la ficha creada).
create policy clients_rol_registrar on public.clients as restrictive for insert to authenticated
  with check (public._clientes_acceso(business_id) <> 'propios' and public._clientes_puede_registrar(business_id, branch_id));
create policy clients_rol_editar on public.clients as restrictive for update to authenticated
  using (id in (select public._clientes_ids_tabla())
         and public._clientes_acceso(business_id) <> 'propios' and public._clientes_permiso(business_id, 'clientes'))
  with check (public._clientes_acceso(business_id) <> 'propios' and public._clientes_permiso(business_id, 'clientes'));
create policy clients_rol_borrar on public.clients as restrictive for delete to authenticated
  using (public._clientes_acceso(business_id) = 'total');

-- Búsqueda de clientes (Caja y Agenda). Incluye el teléfono exacto de un cliente de otra sucursal, para atenderlo
-- sin duplicar su ficha (de ese solo se devuelve nombre y el teléfono que ya se escribió). Profesional: sin contacto.
create or replace function public.clientes_buscar_v1(p_business uuid, p_texto text, p_limite integer default 8)
returns table(id uuid, full_name text, phone text, email text, birth_date date)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_acc text := public._clientes_acceso(p_business);
  v_s text := nullif(btrim(regexp_replace(coalesce(p_texto, ''), '[%_\\]', ' ', 'g')), '');
  v_clave text := public._clave_telefono(p_texto);
begin
  if v_acc is null or v_s is null then return; end if;
  return query
  with vis as (
    select c.id, c.full_name, c.phone, c.email, c.birth_date, true as propia
    from public.clients c
    where c.business_id = p_business and not coalesce(c.es_generico, false)
      and (c.full_name ilike '%' || v_s || '%'
           or (v_acc <> 'propios' and (c.phone ilike '%' || v_s || '%' or c.email ilike '%' || v_s || '%')))
      and c.id in (select public._clientes_ids(p_business, true))
    order by c.full_name
    limit greatest(coalesce(p_limite, 8), 1)
  ), tel as (
    select c.id, c.full_name, c.phone, null::text as email, null::date as birth_date, false as propia
    from public.clients c
    where length(v_clave) >= 6 and c.business_id = p_business and not coalesce(c.es_generico, false)
      and public._clave_telefono(c.phone) = v_clave
      and not exists (select 1 from vis where vis.id = c.id)
    limit 3
  )
  select x.id, x.full_name,
         case when v_acc = 'propios' then null else x.phone end,
         case when v_acc = 'propios' then null else x.email end,
         x.birth_date
  from (select * from tel union all select * from vis) x;
end $$;

-- Ficha existente con ese teléfono exacto (para no duplicar). Devuelve solo id y nombre.
create or replace function public.clientes_por_telefono_v1(p_business uuid, p_telefono text, p_excluir uuid default null)
returns table(id uuid, full_name text)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.full_name from public.clients c
  where public._clientes_acceso(p_business) is not null
    and length(public._clave_telefono(p_telefono)) >= 6
    and c.business_id = p_business and not coalesce(c.es_generico, false)
    and (p_excluir is null or c.id <> p_excluir)
    and public._clave_telefono(c.phone) = public._clave_telefono(p_telefono)
  order by c.created_at
  limit 1
$$;

-- Registrar un cliente: si ya hay una ficha con ese teléfono en el negocio, devuelve esa (no duplica).
create or replace function public.clientes_registrar_v1(
  p_business uuid, p_branch uuid, p_nombre text, p_telefono text,
  p_email text default null, p_nacimiento date default null, p_notas text default null)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare v_id uuid; v_nombre text;
begin
  if p_branch is not null and not exists (select 1 from public.branches b where b.id = p_branch and b.business_id = p_business) then
    raise exception 'sucursal_invalida';
  end if;
  if not public._clientes_puede_registrar(p_business, p_branch) then
    raise exception 'sin_permiso_registrar_clientes';
  end if;
  select x.id, x.full_name into v_id, v_nombre from public.clientes_por_telefono_v1(p_business, p_telefono) x;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'existente', true, 'full_name', v_nombre);
  end if;
  insert into public.clients (business_id, branch_id, full_name, phone, email, birth_date, notes)
  values (p_business, p_branch, nullif(btrim(coalesce(p_nombre, '')), ''), nullif(btrim(coalesce(p_telefono, '')), ''),
          case when btrim(coalesce(p_email, '')) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then btrim(p_email) end,
          p_nacimiento, nullif(btrim(coalesce(p_notas, '')), ''))
  returning clients.id into v_id;
  return jsonb_build_object('id', v_id, 'existente', false, 'full_name', nullif(btrim(coalesce(p_nombre, '')), ''));
end $$;

-- Ficha de un cliente para el profesional (Clientes): sin teléfono ni correo, solo si es suyo.
create or replace function public.clientes_ficha_v1(p_client uuid)
returns table(id uuid, full_name text, notes text, birth_date date, created_at timestamptz,
              acquisition_source text, acquisition_source_custom text, acquisition_captured_at timestamptz, origen text)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.full_name, c.notes, c.birth_date, c.created_at, c.acquisition_source, c.acquisition_source_custom,
         c.acquisition_captured_at, c.origen
  from public.clients c
  where c.id = p_client and public._cliente_visible(c.business_id, c.id, c.branch_id, c.es_generico)
$$;

revoke all on function public._clientes_integrante(uuid) from public, anon;
revoke execute on function public.clientes_buscar_v1(uuid, text, integer), public.clientes_por_telefono_v1(uuid, text, uuid),
  public.clientes_registrar_v1(uuid, uuid, text, text, text, date, text), public.clientes_ficha_v1(uuid) from public, anon;
grant execute on function public.clientes_buscar_v1(uuid, text, integer), public.clientes_por_telefono_v1(uuid, text, uuid),
  public.clientes_registrar_v1(uuid, uuid, text, text, text, date, text), public.clientes_ficha_v1(uuid) to authenticated;

-- Lista de Clientes: la versión rápida ahora respeta el rol (antes: toda la administración veía todo el negocio).
create or replace function public.clippr_clients_list(p_business_id uuid, p_search text default ''::text, p_sort text default 'nombre'::text,
  p_status text default null::text, p_limit integer default 30, p_offset integer default 0, p_branch_id uuid default null::uuid)
returns table(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric,
  last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
language plpgsql stable set search_path to 'public' as $$
begin
  if public._clientes_acceso(p_business_id) is null then return; end if;
  return query select * from public.clippr_clients_list_fast(p_business_id, p_search, p_sort, p_status, p_limit, p_offset, p_branch_id);
end $$;

-- Versión rápida de la lista: misma consulta, con el acceso por rol y el contacto oculto para el profesional.
CREATE OR REPLACE FUNCTION public.clippr_clients_list_fast(p_business_id uuid, p_search text DEFAULT ''::text, p_sort text DEFAULT 'nombre'::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, full_name text, phone text, email text, created_at timestamp with time zone, visits bigint, spent numeric, last_visit timestamp with time zone, last_visit_days integer, status text, vip_tag text, total_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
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
       and (select public._clientes_acceso(p_business_id)) is not null
       and (p_branch_id is null or branch_id = p_branch_id)
       -- Historial que puede ver cada rol: socio/encargado/recepción solo de sus sucursales; profesional, sus atenciones.
       and (branch_id in (select unnest(public._clientes_mis_sucursales(p_business_id)))
            or employee_id in (select unnest(public._clientes_mis_profesionales(p_business_id)))
               and (select public._clientes_acceso(p_business_id)) = 'propios')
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
     select id, full_name,
            case when (select public._clientes_acceso(p_business_id)) = 'propios' then null else phone end as phone,
            case when (select public._clientes_acceso(p_business_id)) = 'propios' then null else email end as email,
            created_at, business_id,
            lower(btrim(full_name)) as name_key
     from public.clients
     where business_id = p_business_id
       and public._cliente_en_sucursal(id, branch_id, p_branch_id)
       and id in (select public._clientes_ids(p_business_id, true))
       and (
         coalesce(p_search, '') = ''
         or full_name ilike '%' || p_search || '%'
         -- El profesional no puede buscar por teléfono ni correo (no los ve).
         or ((select public._clientes_acceso(p_business_id)) <> 'propios' and (
              phone     ilike '%' || p_search || '%'
           or email     ilike '%' || p_search || '%'))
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
 $function$;

-- Fidelización en Caja: el correo del cliente solo para quien puede ver su ficha con contacto.
CREATE OR REPLACE FUNCTION public.fidelizacion_cliente(p_client uuid, p_branch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_g public.fidelizacion_programas;
  v_rama uuid;
  v_t uuid;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then raise exception 'sin_acceso'; end if;
  v_rama := public._sucursal_del_negocio(v_c.business_id, p_branch);
  select * into v_g from public.fidelizacion_programas where business_id = v_c.business_id and branch_id = v_rama;
  select id into v_t from public.fidelizacion_tarjetas where client_id = p_client and business_id = v_c.business_id and branch_id = v_rama;
  return jsonb_build_object(
    'programa', public._fid_programa_json(v_g),
    'tarjeta', case when v_t is null then null else public._fid_estado(v_t, true) end,
    'generico', v_c.es_generico,
    'email', case when public._fid_email_valido(v_c.email) and public._clientes_acceso(v_c.business_id) <> 'propios'
      and public._cliente_visible(v_c.business_id, v_c.id, v_c.branch_id, v_c.es_generico) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos,
    'slug', public._fid_slug_de(v_c.business_id, v_rama),
    'negocio', public._fid_negocio_json(v_c.business_id, v_rama));
end $function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_ultimo_sello(p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.clients;
  v_s public.fidelizacion_sellos;
  v_t public.fidelizacion_tarjetas;
  v_g public.fidelizacion_programas;
  v_e jsonb;
begin
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null or not public.user_is_business_member(v_c.business_id) then return null; end if;
  select s.* into v_s from public.fidelizacion_sellos s join public.fidelizacion_tarjetas t on t.id = s.tarjeta_id
   where t.client_id = p_client and s.anulado_at is null and s.creado_at > now() - interval '3 minutes'
     and t.business_id = v_c.business_id
   order by s.creado_at desc limit 1;
  if v_s.id is null then return null; end if;
  select * into v_t from public.fidelizacion_tarjetas where id = v_s.tarjeta_id;
  select * into v_g from public.fidelizacion_programas where business_id = v_t.business_id and branch_id = v_t.branch_id;
  v_e := public._fid_estado(v_s.tarjeta_id, false);
  return jsonb_build_object('nombre', v_c.full_name, 'visitas', v_g.visitas, 'recompensa', v_g.recompensa, 'recompensas', v_g.recompensas,
    'usadas', v_e -> 'usadas',
    'diseno', v_g.diseno, 'negocio', public._fid_negocio_json(v_t.business_id, v_t.branch_id),
    'correo', v_g.correo,
    'sellos', v_e -> 'sellos', 'disponibles', v_e -> 'disponibles',
    'completo', v_s.ciclo is not null,
    'email', case when public._fid_email_valido(v_c.email) and public._clientes_acceso(v_c.business_id) <> 'propios'
      and public._cliente_visible(v_c.business_id, v_c.id, v_c.branch_id, v_c.es_generico) then btrim(v_c.email) end,
    'acepta_correos', v_c.fidelizacion_correos);
end $function$;

-- Datos básicos (sin teléfono ni correo) de las fichas que la persona puede ver: los usan Grupos, contadores e
-- historial de grupos, que respetan el acceso de quien consulta a turnos y ventas. Así el profesional también ve los
-- grupos de sus clientes sin leer la tabla de clientes.
create or replace function public._clientes_basicos(p_business uuid)
returns table(id uuid, business_id uuid, full_name text, created_at timestamptz, branch_id uuid, es_generico boolean)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.business_id, c.full_name, c.created_at, c.branch_id, c.es_generico
  from public.clients c
  where c.business_id = p_business and c.id in (select public._clientes_ids(p_business, true))
$$;
create or replace function public._cliente_negocio(p_client uuid)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select c.business_id from public.clients c where c.id = p_client
$$;

CREATE OR REPLACE FUNCTION public.clippr_clientes_grupos_v1(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(client_id uuid, grupo text, cada_dias numeric, ultima_visita date, dias_visitas integer, gasto numeric)
 LANGUAGE sql
 STABLE
AS $function$
  -- Fichas visibles calculadas una sola vez; turnos por venir cruzados por ficha o por nombre sin OR.
  with cl as materialized (select * from public._clientes_basicos(p_business_id)),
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
    join cl c on c.business_id = p_business_id and lower(btrim(c.full_name)) = pg.k
    where pg.cid is null and pg.k is not null
  ),
  -- atendidos sin ningún cobro vinculado (servicios sin cargo)
  sin_cobro as (
    select coalesce(a.client_id, c.id) as client_id,
           least((a.starts_at at time zone (select z from tz))::date, (select d from hoy)) as d
    from public.appointments a
    left join cl c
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
  por_venir as (
    select c.id as client_id
    from cl c join public.appointments a on a.business_id = p_business_id and a.client_id = c.id
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
    union
    select c.id
    from cl c join public.appointments a
      on a.business_id = p_business_id and a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))
    where (p_branch_id is null or a.branch_id = p_branch_id) and a.starts_at >= now() and a.status in ('pending', 'confirmed')
  ),
  turno as (
    select c.id as client_id, exists (select 1 from por_venir v where v.client_id = c.id) as por_venir
    from cl c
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
    and public._cliente_en_sucursal(c.id, c.branch_id, p_branch_id);
$function$;

CREATE OR REPLACE FUNCTION public.clippr_clients_segment_counts(p_business_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(status text, count bigint)
 LANGUAGE sql
 STABLE
AS $function$
   -- Las fichas visibles se calculan UNA vez (materialized) y los turnos se cruzan por ficha o por nombre en dos
   -- uniones separadas (nunca un OR en el cruce, que obligaba a comparar cada cliente con cada turno).
   with cl as materialized (select * from public._clientes_basicos(p_business_id)),
   pay as (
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
     select x.client_id,
            bool_or(x.starts_at >= now() and x.status in ('pending', 'confirmed')) as has_upcoming_active,
            max(case when x.status = 'no_show' then x.starts_at end) as last_no_show_at
     from (
       select c.id as client_id, a.starts_at, a.status
       from cl c join public.appointments a on a.business_id = p_business_id and a.client_id = c.id
       where (p_branch_id is null or a.branch_id = p_branch_id)
       union all
       select c.id, a.starts_at, a.status
       from cl c join public.appointments a
         on a.business_id = p_business_id and a.client_id is null and lower(btrim(a.client_name)) = lower(btrim(c.full_name))
       where (p_branch_id is null or a.branch_id = p_branch_id)
     ) x
     group by x.client_id
   ),
   joined as (
     select
       c.id,
       coalesce(pc.visits, 0)::bigint as visits,
       pc.last_visit,
       coalesce(vc.last4, false) as last4,
       coalesce(af.has_upcoming_active, false) as has_upcoming_active,
       af.last_no_show_at
     from cl c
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

CREATE OR REPLACE FUNCTION public.clippr_client_grupo_historial_v1(p_client_id uuid)
 RETURNS TABLE(fecha date, grupo text, motivo text)
 LANGUAGE sql
 STABLE
AS $function$
  with c as (
    select cl.id, cl.business_id, lower(btrim(cl.full_name)) as k, cl.created_at
    from public._clientes_basicos(public._cliente_negocio(p_client_id)) cl where cl.id = p_client_id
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
