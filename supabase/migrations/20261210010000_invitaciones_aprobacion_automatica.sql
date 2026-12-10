-- Invitaciones al equipo:
--  1) Ya no hace falta que el negocio apruebe: quien usa el enlace queda incorporado al reclamarlo.
--  2) El enlace es de una sola persona: la primera que se registra con él lo reserva (aunque todavía no haya
--     confirmado el correo) y nadie más puede usarlo.

create or replace function public.clippr_titular_invitacion(p_code text)
returns uuid
language sql stable security definer set search_path to 'public'
as $$
  select u.id from auth.users u
   where u.raw_user_meta_data ->> 'invitacion' = p_code
   order by u.created_at, u.id limit 1
$$;
revoke all on function public.clippr_titular_invitacion(text) from public, anon, authenticated;

create or replace function public.claim_team_invitation(p_code text, p_name text default null)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v public.team_invitations;
  v_uid uuid := auth.uid();
  v_mail text;
  v_name text;
  v_titular uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '42501'; end if;
  select * into v from public.team_invitations
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) for update;
  if not found or v.status <> 'pending' or v.expires_at <= now() then
    if found and v.claimed_by = v_uid and v.status in ('awaiting', 'accepted') then return jsonb_build_object('status', v.status); end if;
    raise exception 'invitacion_no_disponible';
  end if;
  -- Si alguien más se registró primero con este enlace, es suyo.
  v_titular := public.clippr_titular_invitacion(v.code);
  if v_titular is not null and v_titular <> v_uid then raise exception 'invitacion_no_disponible'; end if;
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
  -- Quien invitó tiene que seguir pudiendo sumar gente con ese rol.
  if not exists (select 1 from public.businesses b where b.id = v.business_id and b.owner_id = v.created_by)
     and not exists (select 1 from public.team_members tm where tm.business_id = v.business_id and tm.auth_user_id = v.created_by
                     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
                     and (tm.role in ('admin_general', 'socio')
                          or (v.role = 'profesional' and tm.role <> 'profesional' and tm.permissions ->> 'equipo' = 'true'))) then
    raise exception 'invitacion_no_disponible';
  end if;
  update public.team_invitations
     set status = 'awaiting', claimed_by = v_uid, claimed_name = left(v_name, 80), claimed_email = lower(v_mail), claimed_at = now()
   where id = v.id;
  -- Sin aprobación: la invitación del negocio ya es la autorización.
  perform public.clippr_incorporar(v.id, v.created_by);
  return jsonb_build_object('status', 'accepted');
end
$function$;

create or replace function public.team_invitation_preview(p_code text)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v record;
  v_titular uuid;
begin
  select i.*, b.name as business_name, coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')) as logo_url, s.name as branch_name into v
    from public.team_invitations i join public.businesses b on b.id = i.business_id
    left join public.branches s on s.id = i.branch_id
   where i.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  v_titular := public.clippr_titular_invitacion(v.code);
  v.status := case
      when v.status = 'pending' and v.expires_at <= now() then 'expired'
      -- Ya la reservó otra persona al registrarse.
      when v.status = 'pending' and auth.uid() is not null and v_titular is not null and v_titular <> auth.uid() then 'used'
      when v.status = 'pending' then 'pending'
      when v.claimed_by is not null and v.claimed_by = auth.uid() then v.status
      when v.status = 'cancelled' then 'cancelled'
      else 'used' end;
  -- Una invitación que ya no sirve no muestra datos del negocio.
  if v.status not in ('pending', 'awaiting', 'accepted') then
    return jsonb_build_object('status', v.status);
  end if;
  return jsonb_build_object(
    'status', v.status, 'business_name', v.business_name, 'logo_url', v.logo_url, 'branch_name', v.branch_name,
    'role', v.role, 'job_title', v.job_title, 'expires_at', v.expires_at);
end
$function$;

-- Las solicitudes que ya estaban esperando aprobación siguen su curso (se aprueban como siempre).
