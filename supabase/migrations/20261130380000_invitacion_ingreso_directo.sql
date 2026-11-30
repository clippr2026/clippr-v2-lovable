-- Una invitación de Profesional incorpora al aceptar; Socio y Administrador siguen esperando aprobación.
begin;

create function public.clippr_incorporar(p_id uuid, p_decidio uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
  v_prof uuid;
  v_row uuid;
  v_foto text;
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
    -- Perfil nuevo: queda oculto hasta que el negocio configure servicios y horarios.
    insert into public.employees (business_id, full_name, branch_id, is_active, user_id)
    values (v.business_id, v.claimed_name, v.branch_id, false, v.claimed_by)
    returning id into v_prof;
  end if;
  if v_prof is not null then
    update public.employees set user_id = v.claimed_by, avatar_url = coalesce(nullif(avatar_url, ''), v_foto) where id = v_prof;
  end if;

  if v_row is null then
    insert into public.team_members (business_id, auth_user_id, email, full_name, role, permissions, professional_id, branch_id, status, job_title, accepted_at)
    values (v.business_id, v.claimed_by, v.claimed_email, v.claimed_name, v.role, v.permissions, v_prof, v.branch_id, 'active', v.job_title, now());
  else
    update public.team_members
       set auth_user_id = v.claimed_by, email = v.claimed_email, full_name = coalesce(nullif(full_name, ''), v.claimed_name),
           role = v.role, permissions = v.permissions, professional_id = v_prof, branch_id = v.branch_id,
           status = 'active', job_title = v.job_title, accepted_at = now()
     where id = v_row;
  end if;
  update public.team_invitations set status = 'accepted', professional_id = v_prof, decided_by = p_decidio, decided_at = now() where id = p_id;
  return jsonb_build_object('status', 'accepted', 'professional_id', v_prof);
end
$f$;
revoke execute on function public.clippr_incorporar(uuid, uuid) from public, anon, authenticated;

create or replace function public.decide_team_invitation(p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
begin
  select * into v from public.team_invitations where id = p_id for update;
  if not found then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform public.clippr_validar_acceso(v.business_id, v.role, v.permissions);
  if v.status <> 'awaiting' then raise exception 'invitacion_no_disponible'; end if;
  if v.claimed_by = auth.uid() then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if not p_approve then
    update public.team_invitations set status = 'rejected', decided_by = auth.uid(), decided_at = now() where id = p_id;
    return jsonb_build_object('status', 'rejected');
  end if;
  return public.clippr_incorporar(p_id, auth.uid());
end
$f$;

create or replace function public.claim_team_invitation(p_code text, p_name text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
  v_uid uuid := auth.uid();
  v_mail text;
  v_name text;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '42501'; end if;
  select * into v from public.team_invitations
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) for update;
  if not found or v.status <> 'pending' or v.expires_at <= now() then
    if found and v.claimed_by = v_uid and v.status = 'awaiting' then return jsonb_build_object('status', 'awaiting'); end if;
    raise exception 'invitacion_no_disponible';
  end if;
  select u.email, coalesce(nullif(trim(p_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1))
    into v_mail, v_name from auth.users u where u.id = v_uid;
  if public.clippr_es_dueno(v.business_id) or exists (
       select 1 from public.team_members tm where tm.business_id = v.business_id
         and (tm.auth_user_id = v_uid or lower(tm.email) = lower(v_mail))
         and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')) then
    raise exception 'ya_sos_parte';
  end if;
  -- Hoy cada cuenta trabaja en un solo negocio a la vez.
  if exists (select 1 from public.businesses where owner_id = v_uid and id <> v.business_id)
     or exists (select 1 from public.team_members tm where tm.auth_user_id = v_uid and tm.business_id <> v.business_id
                and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')) then
    raise exception 'ya_en_otro_negocio';
  end if;
  if v.role = 'profesional' then
    -- Quien invitó tiene que seguir pudiendo sumar gente.
    if not exists (select 1 from public.businesses b where b.id = v.business_id and b.owner_id = v.created_by)
       and not exists (select 1 from public.team_members tm where tm.business_id = v.business_id and tm.auth_user_id = v.created_by
                       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
                       and (tm.role in ('admin_general', 'socio') or (tm.role <> 'profesional' and tm.permissions ->> 'equipo' = 'true'))) then
      raise exception 'invitacion_no_disponible';
    end if;
  end if;
  update public.team_invitations
     set status = 'awaiting', claimed_by = v_uid, claimed_name = left(v_name, 80), claimed_email = lower(v_mail), claimed_at = now()
   where id = v.id;
  -- Socio y Administrador esperan la aprobación del negocio.
  if v.role <> 'profesional' then
    return jsonb_build_object('status', 'awaiting');
  end if;
  -- Profesional: la invitación ya es la aprobación, queda incorporado al aceptar.
  perform public.clippr_incorporar(v.id, v.created_by);
  return jsonb_build_object('status', 'accepted');
end
$f$;

notify pgrst, 'reload schema';
commit;
