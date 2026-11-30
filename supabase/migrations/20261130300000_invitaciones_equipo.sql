-- Invitaciones al equipo: código de un solo uso, 30 minutos, con aprobación del negocio.
begin;

create table public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  code text not null unique,
  role text not null check (role in ('socio', 'admin_local', 'profesional')),
  job_title text check (job_title is null or job_title in ('profesional', 'encargado', 'recepcionista')),
  branch_id uuid references public.branches(id) on delete set null,
  permissions jsonb not null default '{}'::jsonb,
  professional_id uuid references public.employees(id) on delete cascade,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'awaiting', 'accepted', 'cancelled', 'rejected')),
  claimed_by uuid,
  claimed_name text,
  claimed_email text,
  claimed_at timestamptz,
  decided_by uuid,
  decided_at timestamptz
);
create index team_invitations_business_idx on public.team_invitations (business_id, created_at desc);
-- Sin acceso directo: todo pasa por las funciones, que validan quién pide qué.
alter table public.team_invitations enable row level security;
revoke all on public.team_invitations from public, anon, authenticated;

create function public.clippr_nivel_equipo(p_business uuid)
returns text language sql stable security definer set search_path to 'public' as $f$
  select case
    when public.clippr_es_dueno(p_business) then 'propietario'
    else (
      select case
        when tm.role = 'admin_general' then 'propietario'
        when tm.role = 'socio' then 'socio'
        when tm.role <> 'profesional' and tm.permissions ->> 'equipo' = 'true' then 'administrador'
      end
      from public.team_members tm
      where tm.business_id = p_business and tm.auth_user_id = auth.uid()
        and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
      limit 1)
  end
$f$;

-- Mismas reglas que la función de invitaciones: lanza un error si la persona conectada no puede dar ese acceso.
create function public.clippr_validar_acceso(p_business uuid, p_role text, p_permissions jsonb)
returns void language plpgsql stable security definer set search_path to 'public' as $f$
declare
  nivel text := public.clippr_nivel_equipo(p_business);
begin
  if nivel is null then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if p_role not in ('socio', 'admin_local', 'profesional') then raise exception 'rol_invalido'; end if;
  if nivel = 'administrador' then
    if p_role <> 'profesional' then raise exception 'rol_no_permitido' using errcode = '42501'; end if;
    if exists (
      select 1 from jsonb_each_text(coalesce(p_permissions, '{}'::jsonb)) x
      where x.value = 'true' and x.key <> 'panel_profesionales'
        and not exists (select 1 from public.team_members tm
                        where tm.business_id = p_business and tm.auth_user_id = auth.uid() and tm.permissions ->> x.key = 'true')
    ) then raise exception 'permisos_no_permitidos' using errcode = '42501'; end if;
  end if;
end
$f$;

create function public.clippr_codigo_invitacion()
returns text language sql volatile set search_path to 'public', 'extensions' as $f$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(10) b) r, generate_series(0, 9) i
$f$;

create function public.create_team_invitation(
  p_business uuid, p_role text, p_job_title text default null, p_branch uuid default null,
  p_permissions jsonb default '{}'::jsonb, p_professional uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
begin
  perform public.clippr_validar_acceso(p_business, p_role, p_permissions);
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and business_id = p_business) then
    raise exception 'sucursal_invalida';
  end if;
  if p_professional is not null then
    if not exists (select 1 from public.employees where id = p_professional and business_id = p_business) then
      raise exception 'profesional_invalido';
    end if;
    if exists (select 1 from public.team_members where business_id = p_business and professional_id = p_professional
               and auth_user_id is not null and lower(coalesce(status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')) then
      raise exception 'profesional_con_cuenta';
    end if;
    update public.team_invitations set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
      where business_id = p_business and professional_id = p_professional and status in ('pending', 'awaiting');
  end if;
  insert into public.team_invitations (business_id, code, role, job_title, branch_id, permissions, professional_id, created_by, expires_at)
  values (p_business, public.clippr_codigo_invitacion(), p_role, p_job_title, p_branch,
          coalesce(p_permissions, '{}'::jsonb) || '{"plan_facturacion": false}'::jsonb,
          p_professional, auth.uid(), now() + interval '30 minutes')
  returning * into v;
  return jsonb_build_object('id', v.id, 'code', v.code, 'expires_at', v.expires_at);
end
$f$;

create function public.team_invitation_preview(p_code text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare
  v record;
begin
  select i.*, b.name as business_name into v
    from public.team_invitations i join public.businesses b on b.id = i.business_id
   where i.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  return jsonb_build_object(
    'status', case
      when v.status = 'pending' and v.expires_at <= now() then 'expired'
      when v.status = 'pending' then 'pending'
      when v.claimed_by is not null and v.claimed_by = auth.uid() then v.status
      else 'used' end,
    'business_name', v.business_name, 'role', v.role, 'job_title', v.job_title, 'expires_at', v.expires_at);
end
$f$;

create function public.claim_team_invitation(p_code text, p_name text default null)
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
  update public.team_invitations
     set status = 'awaiting', claimed_by = v_uid, claimed_name = left(v_name, 80), claimed_email = lower(v_mail), claimed_at = now()
   where id = v.id;
  return jsonb_build_object('status', 'awaiting');
end
$f$;

create function public.team_invitations_list(p_business uuid)
returns table (id uuid, status text, role text, job_title text, branch_id uuid, professional_id uuid, code text,
               created_at timestamptz, expires_at timestamptz, claimed_name text, claimed_email text)
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if public.clippr_nivel_equipo(p_business) is null then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    select i.id,
           case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
           i.role, i.job_title, i.branch_id, i.professional_id,
           case when i.status = 'pending' and i.expires_at > now() then i.code end,
           i.created_at, i.expires_at, i.claimed_name, i.claimed_email
      from public.team_invitations i
     where i.business_id = p_business and i.created_at > now() - interval '30 days'
     order by i.created_at desc limit 50;
end
$f$;

create function public.cancel_team_invitation(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
begin
  select * into v from public.team_invitations where id = p_id for update;
  if not found then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform public.clippr_validar_acceso(v.business_id, v.role, v.permissions);
  if v.status not in ('pending', 'awaiting') then raise exception 'invitacion_no_disponible'; end if;
  update public.team_invitations set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id;
end
$f$;

create function public.decide_team_invitation(p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v public.team_invitations;
  v_prof uuid;
  v_row uuid;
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
    update public.employees set user_id = v.claimed_by where id = v_prof;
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

revoke execute on function public.clippr_nivel_equipo(uuid), public.clippr_validar_acceso(uuid, text, jsonb), public.clippr_codigo_invitacion() from public, anon, authenticated;
revoke execute on function public.create_team_invitation(uuid, text, text, uuid, jsonb, uuid), public.claim_team_invitation(text, text),
  public.team_invitations_list(uuid), public.cancel_team_invitation(uuid), public.decide_team_invitation(uuid, boolean),
  public.team_invitation_preview(text) from public, anon, authenticated;
grant execute on function public.create_team_invitation(uuid, text, text, uuid, jsonb, uuid), public.claim_team_invitation(text, text),
  public.team_invitations_list(uuid), public.cancel_team_invitation(uuid), public.decide_team_invitation(uuid, boolean) to authenticated;
grant execute on function public.team_invitation_preview(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
