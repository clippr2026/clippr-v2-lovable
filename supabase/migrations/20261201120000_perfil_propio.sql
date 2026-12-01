-- Los datos de la ficha (nombre, foto, teléfono, nacimiento, nacionalidad, experiencia) salen de «Mi perfil».
begin;

-- Fichas ligadas a una cuenta: acceso activo, o la ficha de la persona dueña.
create or replace function public.clippr_fichas_de(p_user uuid)
returns setof uuid language sql stable security definer set search_path to 'public' as $f$
  select tm.professional_id from public.team_members tm
   where tm.auth_user_id = p_user and tm.professional_id is not null
     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
  union
  select p.employee_id from public.profiles p
    join public.businesses b on b.id = p.business_id and b.owner_id = p.id
   where p.id = p_user and p.employee_id is not null
$f$;

-- Quien ya trabaja en un negocio arranca «Mi perfil» con los datos que hoy tiene su ficha (sin publicarlo).
insert into public.professional_profiles (user_id, full_name, avatar_url, nationality, experience_since, is_public, is_listed)
select distinct on (u.id) u.id, left(trim(e.full_name), 60), e.avatar_url, left(e.nationality, 40), e.experience_since, false, false
  from auth.users u
  cross join lateral public.clippr_fichas_de(u.id) f(ficha)
  join public.employees e on e.id = f.ficha
 where nullif(trim(e.full_name), '') is not null
 order by u.id, e.updated_at desc
on conflict (user_id) do nothing;

insert into public.professional_private (user_id, birth_date, whatsapp)
select distinct on (u.id) u.id, e.birth_date, nullif(left(regexp_replace(coalesce(e.phone, ''), '\D', '', 'g'), 20), '')
  from auth.users u
  cross join lateral public.clippr_fichas_de(u.id) f(ficha)
  join public.employees e on e.id = f.ficha
 where e.birth_date is not null or nullif(e.phone, '') is not null
 order by u.id, e.updated_at desc
on conflict (user_id) do nothing;

-- Lo que se guarda en «Mi perfil» pasa a la ficha. Un dato vacío solo borra si antes estaba cargado en el perfil.
create or replace function public.clippr_perfil_a_ficha()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  antes public.professional_profiles;
begin
  if tg_op = 'UPDATE' then antes := old; end if;
  update public.employees e set
    full_name = coalesce(nullif(trim(new.full_name), ''), e.full_name),
    avatar_url = case when new.avatar_url is not null then new.avatar_url when antes.avatar_url is not null then null else e.avatar_url end,
    nationality = case when new.nationality is not null then new.nationality when antes.nationality is not null then null else e.nationality end,
    experience_since = case when new.experience_since is not null then new.experience_since when antes.experience_since is not null then null else e.experience_since end
  where e.id in (select public.clippr_fichas_de(new.user_id));
  update public.team_members tm set full_name = coalesce(nullif(trim(new.full_name), ''), tm.full_name)
   where tm.auth_user_id = new.user_id and tm.professional_id in (select public.clippr_fichas_de(new.user_id));
  return null;
end
$f$;

create or replace function public.clippr_privado_a_ficha()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  antes public.professional_private;
begin
  if tg_op = 'UPDATE' then antes := old; end if;
  update public.employees e set
    birth_date = case when new.birth_date is not null then new.birth_date when antes.birth_date is not null then null else e.birth_date end,
    phone = case
      when new.whatsapp is not null and new.whatsapp is distinct from antes.whatsapp then new.whatsapp
      when new.whatsapp is null and antes.whatsapp is not null then null
      else e.phone end
  where e.id in (select public.clippr_fichas_de(new.user_id));
  return null;
end
$f$;

drop trigger if exists trg_perfil_a_ficha on public.professional_profiles;
create trigger trg_perfil_a_ficha after insert or update of full_name, avatar_url, nationality, experience_since on public.professional_profiles
  for each row execute function public.clippr_perfil_a_ficha();
drop trigger if exists trg_privado_a_ficha on public.professional_private;
create trigger trg_privado_a_ficha after insert or update of birth_date, whatsapp on public.professional_private
  for each row execute function public.clippr_privado_a_ficha();

-- La app pregunta esto para saber que ya puede dejar la ficha en solo lectura.
create or replace function public.perfil_propio_activo()
returns boolean language sql immutable as $f$ select true $f$;

revoke execute on function public.clippr_fichas_de(uuid), public.clippr_perfil_a_ficha(), public.clippr_privado_a_ficha(), public.perfil_propio_activo() from public, anon, authenticated;
grant execute on function public.perfil_propio_activo() to authenticated;

notify pgrst, 'reload schema';
commit;
