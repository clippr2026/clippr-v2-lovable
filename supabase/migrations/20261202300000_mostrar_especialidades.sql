-- ============================================================================
-- Página de reservas: el negocio también elige si se ven las especialidades
-- ============================================================================
-- Equipo → «Visible en la página de reservas» → Especialidades (marcado por defecto).
-- No toca turnos, cobros, propinas, comisiones ni cajas. Columna nueva con valor por defecto.
-- Reversión: perfiles_de_reserva de 20261202280000_perfil_sin_interruptor_y_edad.sql;
-- luego alter table public.employees drop column mostrar_especialidades.
-- ============================================================================
begin;
set local lock_timeout = '5s';

alter table public.employees add column if not exists mostrar_especialidades boolean not null default true;

create or replace function public.perfiles_de_reserva(p_business uuid)
 returns table(professional_id uuid, bio text, specialties text[], photos text[])
 language sql stable security definer set search_path to 'public'
as $function$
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
        ) x order by x.orden, x.updated_at desc nulls last limit 1
      ) cuenta on true
      join public.professional_profiles pp on pp.user_id = cuenta.uid
     where e.business_id = p_business and coalesce(e.is_active, true)
  ) f
  where f.bio is not null or cardinality(f.specialties) > 0 or cardinality(f.photos) > 0
$function$;

notify pgrst, 'reload schema';
commit;
