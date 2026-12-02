-- ============================================================================
-- Página de reservas: el negocio elige qué se muestra de cada integrante
-- ============================================================================
-- Configuración → Equipo → cada integrante (también el propietario):
-- Sobre mí, Reseñas, Fotos del portafolio, Años de experiencia, Nacionalidad y Edad.
-- Lo decide el negocio aunque la persona lo tenga cargado en su perfil.
-- - La edad arranca oculta; lo demás visible (si está cargado).
-- - Nunca se publica la fecha de nacimiento: solo la edad calculada.
-- - Ya no existe «Mostrar perfil profesional»: perfiles_de_reserva deja de mirar ese interruptor.
-- No toca turnos, cobros, propinas, comisiones ni cajas. Columnas nuevas con valor por defecto.
--
-- Reversión: restaurar perfiles_de_reserva (20261202100000_interruptor_perfil_reserva.sql)
-- y la vista (20261108010000_empleados_perfil_publico.sql: hay que hacer drop view + create
-- + grants, porque se le agrega una columna); luego borrar las seis columnas.
-- ============================================================================
begin;
set local lock_timeout = '5s';

alter table public.employees
  add column if not exists mostrar_edad boolean not null default false,
  add column if not exists mostrar_bio boolean not null default true,
  add column if not exists mostrar_resenas boolean not null default true,
  add column if not exists mostrar_experiencia boolean not null default true,
  add column if not exists mostrar_nacionalidad boolean not null default true,
  add column if not exists mostrar_portafolio boolean not null default true;

-- Mismas columnas y orden que antes, más mostrar_resenas al final (conserva permisos).
create or replace view public.public_booking_employees as
  select id, business_id, full_name, avatar_url, is_active, branch_id,
         case when birth_date is null or not mostrar_edad then null
              else date_part('year', age(current_date, birth_date))::int end as age_years,
         case when mostrar_nacionalidad then nationality end as nationality,
         case when experience_since is null or not mostrar_experiencia then null
              else date_part('year', age(current_date, experience_since))::int end as experience_years,
         mostrar_resenas
    from public.employees
   where coalesce(is_active, true) = true;

-- Sin interruptor general: lo cargado y permitido por el negocio.
create or replace function public.perfiles_de_reserva(p_business uuid)
 returns table(professional_id uuid, bio text, specialties text[], photos text[])
 language sql stable security definer set search_path to 'public'
as $function$
  select f.id, f.bio, f.specialties, f.photos from (
    select e.id,
           case when e.mostrar_bio then nullif(trim(pp.bio), '') end as bio,
           pp.specialties,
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
