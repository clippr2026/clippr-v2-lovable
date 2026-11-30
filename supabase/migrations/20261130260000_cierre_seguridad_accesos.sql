-- Cierre de seguridad: nadie puede asignarse a un local, cambiarse el rol ni tocar el equipo
-- desde la API. Las funciones del servidor y la función de invitaciones siguen igual.
begin;

-- ¿La persona conectada es dueña del local?
create or replace function public.clippr_es_dueno(p_business uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (
    select 1 from public.businesses b
    where b.id = p_business
      and (b.owner_id = auth.uid()
        or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email())))
  )
$f$;

-- Acceso vigente de la persona conectada a ese local (null si no tiene).
create or replace function public.clippr_mi_acceso(p_business uuid)
returns public.team_members language sql stable security definer set search_path to 'public' as $f$
  select tm.* from public.team_members tm
  where tm.business_id = p_business
    and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
    and (tm.auth_user_id = auth.uid()
      or (tm.auth_user_id is null and nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
  order by (tm.auth_user_id = auth.uid()) desc nulls last, tm.created_at
  limit 1
$f$;

-- 1) Perfiles. Sin "security definer": current_user dice quién escribe (la API o una función del servidor).
create or replace function public.clippr_proteger_perfil()
returns trigger language plpgsql set search_path to 'public' as $f$
declare
  antes public.profiles;
  existe boolean;
  acceso public.team_members;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  select * into antes from public.profiles where id = new.id;
  existe := found;
  if existe and new.business_id is not distinct from antes.business_id
     and new.role is not distinct from antes.role
     and new.employee_id is not distinct from antes.employee_id then
    return new;
  end if;
  if new.business_id is null then return new; end if;
  if public.clippr_es_dueno(new.business_id) then return new; end if;
  acceso := public.clippr_mi_acceso(new.business_id);
  if acceso.id is null then
    raise exception 'sin_acceso_al_local' using errcode = '42501';
  end if;
  if new.role is distinct from acceso.role then
    raise exception 'rol_no_permitido' using errcode = '42501';
  end if;
  if new.employee_id is not null and new.employee_id is distinct from acceso.professional_id
     and not (acceso.role = 'profesional' and existe and new.employee_id is not distinct from antes.employee_id) then
    raise exception 'profesional_no_permitido' using errcode = '42501';
  end if;
  return new;
end
$f$;

drop trigger if exists trg_profiles_proteger on public.profiles;
create trigger trg_profiles_proteger before insert or update on public.profiles
  for each row execute function public.clippr_proteger_perfil();

-- 2) Equipo. Desde la API solo se permite vincular la propia invitación; el resto lo hace el servidor.
create or replace function public.clippr_proteger_equipo()
returns trigger language plpgsql set search_path to 'public' as $f$
declare
  libres constant text[] := array['auth_user_id', 'accepted_at', 'status', 'updated_at'];
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE'
     and nullif(auth.email(), '') is not null
     and lower(coalesce(old.email, '')) = lower(auth.email())
     and (old.auth_user_id is null or old.auth_user_id = auth.uid())
     and new.auth_user_id = auth.uid()
     and lower(coalesce(old.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
     and (new.status is not distinct from old.status or (old.status = 'invited' and new.status = 'active'))
     and (to_jsonb(new) - libres) = (to_jsonb(old) - libres) then
    return new;
  end if;
  raise exception 'equipo_solo_desde_el_servidor' using errcode = '42501';
end
$f$;

drop trigger if exists trg_team_members_proteger on public.team_members;
create trigger trg_team_members_proteger before insert or update or delete on public.team_members
  for each row execute function public.clippr_proteger_equipo();

-- 3) Dueño del local: solo la persona dueña puede cambiarlo.
create or replace function public.clippr_proteger_dueno()
returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if current_user in ('anon', 'authenticated')
     and (new.owner_id is distinct from old.owner_id or new.owner_email is distinct from old.owner_email)
     and old.owner_id is distinct from auth.uid() then
    raise exception 'solo_el_propietario' using errcode = '42501';
  end if;
  return new;
end
$f$;

drop trigger if exists trg_businesses_proteger_dueno on public.businesses;
create trigger trg_businesses_proteger_dueno before update on public.businesses
  for each row execute function public.clippr_proteger_dueno();

-- 4) Datos del local: los profesionales ya no pueden modificarlos.
alter policy business_admin_update_businesses on public.businesses
  using (public.clippr_es_dueno(id) or exists (
    select 1 from public.team_members tm
    where tm.auth_user_id = auth.uid() and tm.business_id = businesses.id
      and tm.role <> 'profesional' and tm.status <> 'suspended'))
  with check (public.clippr_es_dueno(id) or exists (
    select 1 from public.team_members tm
    where tm.auth_user_id = auth.uid() and tm.business_id = businesses.id
      and tm.role <> 'profesional' and tm.status <> 'suspended'));

-- 5) Un acceso suspendido o eliminado deja de entrar por el perfil (la persona dueña siempre entra).
create or replace function public.clippr_acceso_revocado(p_business uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select not public.clippr_es_dueno(p_business) and exists (
    select 1 from public.team_members tm
    where tm.business_id = p_business and tm.auth_user_id = auth.uid()
      and lower(coalesce(tm.status, 'active')) in ('suspended', 'deleted', 'removed', 'inactive', 'blocked'))
$f$;

create or replace function public.clippr_can_access_business(p_business_id uuid)
returns boolean language sql security definer set search_path to 'public' as $f$
  select
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.business_id = p_business_id
        and not public.clippr_acceso_revocado(p_business_id)
    )
    or exists (
      select 1 from public.team_members tm
      where tm.auth_user_id = auth.uid() and tm.business_id = p_business_id
        and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
    )
$f$;

create or replace function public.is_business_admin(b uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (
    select 1 from public.team_members tm
    where tm.auth_user_id = auth.uid() and tm.business_id = b
      and tm.role <> 'profesional' and tm.status <> 'suspended'
  )
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.business_id = b
      and (p.role is null or p.role <> 'profesional')
      and not public.clippr_acceso_revocado(b)
  )
$f$;

-- 6) Aceptar una invitación ya no reactiva accesos eliminados o bloqueados.
create or replace function public.accept_team_invitation()
returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  update public.team_members
  set auth_user_id = auth.uid(), status = 'active'
  where lower(coalesce(email, '')) = lower(coalesce(auth.email(), ''))
    and (auth_user_id is null or auth_user_id = auth.uid())
    and lower(coalesce(status, 'invited')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked');
end
$f$;

-- 7) Funciones viejas que la app no usa y permitían asignarse a un local o escribir en cualquiera.
revoke execute on function public.link_user_to_business(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.create_business_and_owner(text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.seed_new_business(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
