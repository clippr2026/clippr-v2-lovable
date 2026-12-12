-- Grupo C: una misma persona (propietario/administrador/socio) puede tener un perfil profesional en cada sucursal.
-- Los perfiles adicionales se reconocen por employees.user_id (el primero sigue vinculado por el acceso/perfil).
-- 1) es_ficha_de_administrador: el perfil adicional de un propietario/administrador/socio también es «ficha de administrador»
--    (no ficha, no cuenta como profesional que debe fichar ni bloquea el cierre de caja por asistencia).
-- 2) perfiles_de_reserva: el perfil adicional muestra su biografía/especialidades/portafolio en la reserva pública.
-- No modifica registros.

create or replace function public.es_ficha_de_administrador(p_business_id uuid, p_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_members t
    where t.business_id = p_business_id and t.professional_id = p_employee_id
      and t.role in ('admin_general', 'owner', 'socio')
  ) or exists (
    select 1 from public.profiles p
    where p.business_id = p_business_id and p.employee_id = p_employee_id
      and p.role in ('admin_general', 'owner', 'socio')
  ) or exists (
    select 1 from public.employees e
    where e.id = p_employee_id and e.business_id = p_business_id and e.user_id is not null
      and (
        exists (select 1 from public.team_members t2
                 where t2.business_id = p_business_id and t2.auth_user_id = e.user_id
                   and t2.role in ('admin_general', 'owner', 'socio')
                   and lower(coalesce(t2.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked'))
        or exists (select 1 from public.profiles p2
                    where p2.id = e.user_id and p2.business_id = p_business_id and p2.role in ('admin_general', 'owner', 'socio'))
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.perfiles_de_reserva(p_business uuid)
 RETURNS TABLE(professional_id uuid, bio text, specialties text[], photos text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select f.id, f.bio, f.specialties, f.photos from (
    select e.id,
           case when e.mostrar_bio then nullif(trim(pp.bio), '') end as bio,
           case when e.mostrar_especialidades then pp.specialties else '{}'::text[] end as specialties,
           case when e.mostrar_portafolio then pp.photos else '{}'::text[] end as photos
      from public.employees e
      join lateral (
        select x.uid from (
          select tm.auth_user_id as uid, 1 as orden, tm.updated_at from public.team_members tm
           where tm.professional_id = e.id and tm.business_id = e.business_id and tm.auth_user_id is not null
             and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked', 'invited')
          union all
          select p.id, 2, p.updated_at from public.profiles p
            join public.businesses b on b.id = e.business_id and b.owner_id = p.id
           where p.employee_id = e.id
          union all
          select e.user_id, 3, e.updated_at where e.user_id is not null
        ) x order by x.orden, x.updated_at desc nulls last limit 1
      ) cuenta on true
      join public.professional_profiles pp on pp.user_id = cuenta.uid
     where e.business_id = p_business and coalesce(e.is_active, true)
  ) f
  where f.bio is not null or cardinality(f.specialties) > 0 or cardinality(f.photos) > 0
$function$;
