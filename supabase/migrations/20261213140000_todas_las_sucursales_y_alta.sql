-- Tres correcciones generales para negocios, sucursales e integrantes nuevos (pedido del dueño 13/12/2026).
-- No modifica datos existentes: Monserrat, Recoleta y los integrantes actuales quedan como están.
--
-- 1) Perfil al crear la cuenta. El rol por defecto de profiles («barber») no está permitido, así que la creación
--    automática del perfil fallaba siempre (quedaba solo un aviso y la app lo creaba al ingresar). Ahora el perfil
--    nace con el MISMO rol que la app le asigna al ingresar: el de su acceso en un equipo, el de la cuenta
--    (profesional) o «owner». No cambia ningún permiso: es el valor que ya quedaba guardado.
-- 2) Página pública de un negocio nuevo: nace en mantenimiento, igual que las sucursales que se crean después,
--    hasta que el dueño la habilita desde el botón WWW.
-- 3) «Todas las sucursales» pasa a ser un permiso guardado del integrante (team_members.todas_sucursales):
--    quien lo tiene recibe automáticamente cada sucursal nueva (o reactivada). Quien tiene sucursales elegidas
--    una por una conserva exactamente esa selección. Solo el servidor puede cambiarlo (el equipo no se edita
--    desde la app: trigger clippr_proteger_equipo) y solo el dueño o la administración general lo asignan.

-- ── 1) Perfil al crear la cuenta ───────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_permitidos constant text[] := array['admin_general','admin_local','owner','profesional','recepcionista','socio'];
  v_rol text;
begin
  -- Mismo criterio que la app al ingresar (use-auth): rol del acceso en el equipo, si no el de la cuenta, si no «owner».
  select tm.role into v_rol from public.team_members tm
   where lower(coalesce(tm.email, '')) = lower(coalesce(new.email, ''))
   order by tm.created_at asc limit 1;
  if v_rol is null or not (v_rol = any(v_permitidos)) then
    v_rol := nullif(new.raw_user_meta_data->>'role', '');
  end if;
  if v_rol is null or not (v_rol = any(v_permitidos)) then
    v_rol := 'owner';
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    v_rol
  )
  on conflict (id) do nothing;
  return new;
exception
  when others then
    -- Nunca bloquear la creación de la cuenta por un error del perfil (la app lo vuelve a crear al ingresar).
    raise warning 'handle_new_user failed for %: % %', new.email, sqlerrm, sqlstate;
    return new;
end;
$function$;

-- ── 2) Negocio nuevo: página pública en mantenimiento ─────────────────────────
create or replace function public.crear_mi_negocio_v1(p_nombre text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(nullif(trim(coalesce(auth.email(), '')), ''));
  v_meta jsonb;
  v_tipo text;
  v_nombre text;
  v_base text;
  v_slug text;
  v_n int := 1;
  v_biz uuid;
  v_branch uuid;
begin
  if v_uid is null then
    raise exception 'Sesión no válida';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('crear_mi_negocio:' || v_uid::text, 0));

  select id into v_biz from businesses
   where owner_id = v_uid or (v_email is not null and lower(coalesce(owner_email, '')) = v_email)
   order by created_at limit 1;
  if v_biz is not null then
    return v_biz;
  end if;

  if exists (select 1 from team_members
              where auth_user_id = v_uid or (v_email is not null and lower(coalesce(email, '')) = v_email)) then
    raise exception 'Esta cuenta pertenece al equipo de un negocio';
  end if;

  select raw_user_meta_data into v_meta from auth.users where id = v_uid;
  v_tipo := coalesce(v_meta->>'account_type', '');
  if v_tipo in ('profesional', 'embajador') then
    raise exception 'Esta cuenta no es de un negocio';
  end if;

  v_nombre := coalesce(nullif(trim(p_nombre), ''), nullif(trim(v_meta->>'business_name'), ''),
                       split_part(coalesce(v_email, ''), '@', 1), 'Mi negocio');
  v_nombre := coalesce(nullif(v_nombre, ''), 'Mi negocio');

  v_base := coalesce(nullif(_slug_texto(v_nombre), ''), 'negocio');
  v_slug := v_base;
  while exists (select 1 from businesses where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into businesses (name, slug, owner_id, owner_email)
  values (v_nombre, v_slug, v_uid, v_email)
  returning id into v_biz;

  -- La página pública de la sucursal principal vive en business_settings: nace en mantenimiento.
  insert into business_settings (business_id, schedule)
  values (v_biz, jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true)))
  on conflict (business_id) do nothing;

  insert into profiles (id, email, full_name, role, business_id)
  values (v_uid, v_email, coalesce(nullif(trim(v_meta->>'full_name'), ''), split_part(coalesce(v_email, ''), '@', 1)), 'owner', v_biz)
  on conflict (id) do update set business_id = excluded.business_id, role = 'owner', updated_at = now();

  insert into branches (business_id, name, is_active, is_principal)
  values (v_biz, 'Casa Central', true, true)
  returning id into v_branch;

  insert into branch_settings (business_id, branch_id, schedule)
  values (v_biz, v_branch, '{}'::jsonb)
  on conflict (business_id, branch_id) do nothing;

  return v_biz;
end $$;

revoke all on function public.crear_mi_negocio_v1(text) from public, anon;
grant execute on function public.crear_mi_negocio_v1(text) to authenticated;

-- ── 3) «Todas las sucursales» como permiso guardado ───────────────────────────
alter table public.team_members add column if not exists todas_sucursales boolean not null default false;
comment on column public.team_members.todas_sucursales is
  'Acceso a todas las sucursales, incluidas las que se creen después. Falso = solo las asignadas una por una (team_member_branches).';

-- Al aceptar una invitación: sin sucursal elegida = «Todas» (permiso guardado); con sucursal = solo esa.
create or replace function public.clippr_incorporar(p_id uuid, p_decidio uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v public.team_invitations;
  v_prof uuid;
  v_row uuid;
  v_foto text;
  v_tm uuid;
begin
  select * into v from public.team_invitations where id = p_id for update;
  -- Vale el nombre de «Mi perfil», y su foto pasa a la ficha.
  select coalesce(nullif(trim(pp.full_name), ''), v.claimed_name), pp.avatar_url into v.claimed_name, v_foto
    from (select 1) uno left join public.professional_profiles pp on pp.user_id = v.claimed_by;
  if exists (select 1 from public.team_members tm where tm.auth_user_id = v.claimed_by and tm.business_id <> v.business_id
             and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')) then
    raise exception 'ya_en_otro_negocio';
  end if;
  select tm.id into v_row from public.team_members tm
   where tm.business_id = v.business_id and (tm.auth_user_id = v.claimed_by or lower(tm.email) = v.claimed_email)
   order by (tm.auth_user_id = v.claimed_by) desc nulls last limit 1;
  if v_row is not null and exists (select 1 from public.team_members where id = v_row
       and lower(coalesce(status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked', 'invited')) then
    raise exception 'ya_sos_parte';
  end if;

  v_prof := v.professional_id;
  if v_prof is not null then
    if exists (select 1 from public.team_members tm where tm.business_id = v.business_id and tm.professional_id = v_prof
               and tm.id is distinct from v_row and tm.auth_user_id is not null
               and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')) then
      raise exception 'profesional_con_cuenta';
    end if;
  elsif v.role = 'profesional' then
    -- Si ya trabajó acá, vuelve a su ficha de siempre y conserva su historial.
    select e.id into v_prof from public.employees e
     where e.business_id = v.business_id and e.user_id = v.claimed_by
       and not exists (select 1 from public.team_members tm where tm.professional_id = e.id and tm.auth_user_id is distinct from v.claimed_by
                       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked'))
     order by e.updated_at desc nulls last limit 1;
    if v_prof is null then
      -- Perfil nuevo: queda oculto hasta que el negocio configure servicios y horarios.
      insert into public.employees (business_id, full_name, branch_id, is_active, user_id)
      values (v.business_id, v.claimed_name, v.branch_id, false, v.claimed_by)
      returning id into v_prof;
    end if;
  end if;
  if v_prof is not null then
    update public.employees set user_id = v.claimed_by, avatar_url = coalesce(nullif(avatar_url, ''), v_foto) where id = v_prof;
  end if;

  if v_row is null then
    insert into public.team_members (business_id, auth_user_id, email, full_name, role, permissions, professional_id, branch_id, status, job_title, accepted_at, todas_sucursales)
    values (v.business_id, v.claimed_by, v.claimed_email, v.claimed_name, v.role, v.permissions, v_prof, v.branch_id, 'active', v.job_title, now(), v.branch_id is null)
    returning id into v_tm;
  else
    update public.team_members
       set auth_user_id = v.claimed_by, email = v.claimed_email, full_name = coalesce(nullif(full_name, ''), v.claimed_name),
           role = v.role, permissions = v.permissions, professional_id = v_prof, branch_id = v.branch_id,
           status = 'active', job_title = v.job_title, accepted_at = now(), todas_sucursales = (v.branch_id is null)
     where id = v_row;
    v_tm := v_row;
  end if;
  -- Sin sucursal elegida = todas las sucursales activas del negocio (y las futuras, por todas_sucursales).
  if v.branch_id is null then
    insert into public.team_member_branches (team_member_id, branch_id, business_id)
      select v_tm, b.id, v.business_id from public.branches b
       where b.business_id = v.business_id and coalesce(b.is_active, true)
    on conflict do nothing;
    update public.team_members
       set branch_id = coalesce(public._sucursal_principal(v.business_id),
                                (select b.id from public.team_member_branches x join public.branches b on b.id = x.branch_id
                                  where x.team_member_id = v_tm order by b.is_principal desc nulls last, b.created_at limit 1))
     where id = v_tm and branch_id is null;
  end if;
  update public.team_invitations set status = 'accepted', professional_id = v_prof, decided_by = p_decidio, decided_at = now() where id = p_id;
  return jsonb_build_object('status', 'accepted', 'professional_id', v_prof);
end
$function$;

-- Equipo: asignar sucursales a un integrante. p_todas: true = «Todas» (permiso guardado, incluye las futuras);
-- false = solo las elegidas; null = no cambia el permiso (solo las elegidas, como team_set_branches_v1).
create or replace function public.team_set_branches_v2(p_business uuid, p_email text, p_branch_ids uuid[], p_todas boolean default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid; v_ids uuid[]; v_todas boolean;
begin
  if not public._puede_asignar_sucursales(p_business) then
    raise exception 'Solo el propietario o la administración pueden asignar sucursales.';
  end if;
  select tm.id, tm.todas_sucursales into v_id, v_todas from public.team_members tm
   where tm.business_id = p_business and lower(tm.email) = lower(p_email) and lower(coalesce(tm.status,'')) not in ('deleted','removed') limit 1;
  if v_id is null then raise exception 'No se encontró al integrante.'; end if;
  v_todas := coalesce(p_todas, v_todas);
  if v_todas then
    select coalesce(array_agg(b.id order by b.is_principal desc nulls last, b.created_at), '{}') into v_ids
      from public.branches b where b.business_id = p_business and coalesce(b.is_active, true);
  else
    select coalesce(array_agg(b.id), '{}') into v_ids from public.branches b where b.business_id = p_business and b.id = any(p_branch_ids);
  end if;
  delete from public.team_member_branches where team_member_id = v_id and not (branch_id = any(v_ids));
  insert into public.team_member_branches (team_member_id, branch_id, business_id)
    select v_id, x, p_business from unnest(v_ids) x on conflict do nothing;
  update public.team_members
     set branch_id = case when branch_id = any(v_ids) then branch_id else v_ids[1] end,
         todas_sucursales = v_todas, updated_at = now()
   where id = v_id;
end $function$;

revoke all on function public.team_set_branches_v2(uuid, text, uuid[], boolean) from public, anon;
grant execute on function public.team_set_branches_v2(uuid, text, uuid[], boolean) to authenticated;

-- Sucursal nueva (o reactivada): la reciben los integrantes vigentes con «Todas las sucursales».
create or replace function public._sucursal_para_todas()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if coalesce(new.is_active, true) then
    insert into public.team_member_branches (team_member_id, branch_id, business_id)
    select tm.id, new.id, new.business_id from public.team_members tm
     where tm.business_id = new.business_id and tm.todas_sucursales
       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
    on conflict do nothing;
  end if;
  return new;
end $function$;

drop trigger if exists sucursal_para_todas on public.branches;
create trigger sucursal_para_todas after insert or update of is_active on public.branches
  for each row execute function public._sucursal_para_todas();

-- Reversión:
--   drop trigger sucursal_para_todas on public.branches; drop function public._sucursal_para_todas();
--   drop function public.team_set_branches_v2(uuid, text, uuid[], boolean);
--   alter table public.team_members drop column todas_sucursales;
--   y volver a crear handle_new_user, crear_mi_negocio_v1 y clippr_incorporar con sus versiones anteriores
--   (20261213120000, 20261213130000 y la de handle_new_user guardada antes de aplicar).
