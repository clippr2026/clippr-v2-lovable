-- Solicitudes: cancelar la propia, y mostrar nombre y foto de «Mi perfil».
begin;
create function public.withdraw_team_invitation(p_code text)
returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '42501'; end if;
  update public.team_invitations
     set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
     and claimed_by = auth.uid() and status = 'awaiting';
  if not found then raise exception 'invitacion_no_disponible'; end if;
end
$f$;
revoke execute on function public.withdraw_team_invitation(text) from public, anon, authenticated;
grant execute on function public.withdraw_team_invitation(text) to authenticated;
drop function public.team_invitations_list(uuid);
create function public.team_invitations_list(p_business uuid)
returns table (id uuid, status text, role text, job_title text, branch_id uuid, professional_id uuid, code text,
               created_at timestamptz, expires_at timestamptz, claimed_name text, claimed_email text, claimed_avatar text)
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if public.clippr_nivel_equipo(p_business) is null then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    select i.id,
           case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
           i.role, i.job_title, i.branch_id, i.professional_id,
           case when i.status = 'pending' and i.expires_at > now() then i.code end,
           i.created_at, i.expires_at,
           -- Nombre y foto de «Mi perfil» de quien envió la solicitud.
           coalesce(nullif(trim(pp.full_name), ''), i.claimed_name), i.claimed_email, pp.avatar_url
      from public.team_invitations i
      left join public.professional_profiles pp on pp.user_id = i.claimed_by
     where i.business_id = p_business and i.created_at > now() - interval '30 days'
     order by i.created_at desc limit 50;
end
$f$;

revoke execute on function public.team_invitations_list(uuid) from public, anon, authenticated;
grant execute on function public.team_invitations_list(uuid) to authenticated;
create or replace function public.decide_team_invitation(p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
  v_prof uuid;
  v_row uuid;
  v_foto text;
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
  update public.team_invitations set status = 'accepted', professional_id = v_prof, decided_by = auth.uid(), decided_at = now() where id = p_id;
  return jsonb_build_object('status', 'accepted', 'professional_id', v_prof);
end
$f$;

notify pgrst, 'reload schema';
commit;
