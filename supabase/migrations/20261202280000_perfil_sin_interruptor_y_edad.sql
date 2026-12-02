-- ============================================================================
-- Perfil profesional sin interruptor + «Mostrar mi edad en el perfil público»
-- ============================================================================
-- 1) La página de reservas muestra la descripción, especialidades y portafolio
--    que cada profesional tenga cargados (ya no depende de «Mostrar perfil profesional»).
-- 2) La edad se publica solo si la persona lo elige (apagado por defecto).
--    Nunca se publica la fecha de nacimiento: solo la edad calculada.
--    - professional_private.mostrar_edad: lo elige cada cuenta desde su perfil.
--    - employees.mostrar_edad: ficha del negocio (se sincroniza desde la cuenta).
-- No toca turnos, cobros, propinas, comisiones ni cajas. Columnas nuevas con valor por defecto.
--
-- Reversión: restaurar perfiles_de_reserva (20261202100000_interruptor_perfil_reserva.sql),
-- clippr_privado_a_ficha y su disparador (20261201120000_perfil_propio.sql) y la vista
-- (20261108010000_empleados_perfil_publico.sql); luego borrar las dos columnas.
-- ============================================================================
begin;
set local lock_timeout = '5s';

alter table public.employees add column if not exists mostrar_edad boolean not null default false;
alter table public.professional_private add column if not exists mostrar_edad boolean not null default false;

-- La edad pública solo con permiso; mismas columnas y orden que antes (conserva permisos).
create or replace view public.public_booking_employees as
  select id, business_id, full_name, avatar_url, is_active, branch_id,
         case when birth_date is null or not mostrar_edad then null
              else date_part('year', age(current_date, birth_date))::int end as age_years,
         nationality,
         case when experience_since is null then null
              else date_part('year', age(current_date, experience_since))::int end as experience_years
    from public.employees
   where coalesce(is_active, true) = true;

-- La cuenta decide: al cambiar su fecha o su elección, la ficha del negocio la sigue.
create or replace function public.clippr_privado_a_ficha()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  antes public.professional_private;
begin
  if tg_op = 'UPDATE' then antes := old; end if;
  update public.employees e set
    birth_date = case when new.birth_date is not null then new.birth_date when antes.birth_date is not null then null else e.birth_date end,
    mostrar_edad = new.birth_date is not null and coalesce(new.mostrar_edad, false),
    phone = case
      when new.whatsapp is not null and new.whatsapp is distinct from antes.whatsapp then new.whatsapp
      when new.whatsapp is null and antes.whatsapp is not null then null
      else e.phone end
  where e.id in (select public.clippr_fichas_de(new.user_id));
  return null;
end
$f$;

drop trigger if exists trg_privado_a_ficha on public.professional_private;
create trigger trg_privado_a_ficha after insert or update of birth_date, whatsapp, mostrar_edad on public.professional_private
  for each row execute function public.clippr_privado_a_ficha();

-- Sin interruptor: se muestra lo que esté cargado.
create or replace function public.perfiles_de_reserva(p_business uuid)
 returns table(professional_id uuid, bio text, specialties text[], photos text[])
 language sql stable security definer set search_path to 'public'
as $function$
  select e.id, nullif(trim(pp.bio), ''), pp.specialties, pp.photos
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
     and (nullif(trim(pp.bio), '') is not null or cardinality(pp.specialties) > 0 or cardinality(pp.photos) > 0)
$function$;

notify pgrst, 'reload schema';
commit;
