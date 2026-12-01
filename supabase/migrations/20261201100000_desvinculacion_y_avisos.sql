-- Desvincularse de un negocio, y avisos de reprogramación, horario y desvinculación.
begin;

create table if not exists public.clippr_avisos (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  professional_id uuid references public.employees(id) on delete cascade,
  tipo text not null check (tipo in ('reprogramacion', 'horario', 'desvinculacion')),
  datos jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists clippr_avisos_negocio on public.clippr_avisos (business_id, created_at desc);
alter table public.clippr_avisos enable row level security;
revoke all on public.clippr_avisos from anon, authenticated;
grant select on public.clippr_avisos to authenticated;
grant select, insert, update, delete on public.clippr_avisos to service_role;
drop policy if exists clippr_avisos_ver on public.clippr_avisos;
create policy clippr_avisos_ver on public.clippr_avisos for select to authenticated
  using (not public.clippr_acceso_limitado(business_id) or professional_id = public.clippr_mi_perfil(business_id));

-- Turno que cambia de horario o de profesional (si no lo movió esa misma persona). Nunca frena el guardado.
create or replace function public.clippr_aviso_reprogramacion()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  begin
    if (new.starts_at is distinct from old.starts_at or new.employee_id is distinct from old.employee_id)
       and new.employee_id is not null and new.starts_at > now()
       and coalesce(new.status, '') not in ('cancelled', 'blocked')
       and public.clippr_mi_perfil(new.business_id) is distinct from new.employee_id then
      insert into public.clippr_avisos (business_id, professional_id, tipo, datos)
      values (new.business_id, new.employee_id, 'reprogramacion',
              jsonb_build_object('cliente', new.client_name, 'antes', old.starts_at, 'nuevo', new.starts_at));
    end if;
  exception when others then
    raise warning 'aviso de reprogramación: %', sqlerrm;
  end;
  return null;
end
$f$;
drop trigger if exists trg_appointments_aviso on public.appointments;
create trigger trg_appointments_aviso after update of starts_at, employee_id on public.appointments
  for each row execute function public.clippr_aviso_reprogramacion();

-- Horario semanal o fechas especiales de un profesional cambiados por otra persona.
create or replace function public.clippr_aviso_horario()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  yo uuid;
  p record;
begin
  begin
    if (old.schedule -> '_employeeSchedules') is not distinct from (new.schedule -> '_employeeSchedules')
       and (old.schedule -> '_employeeSpecialDates') is not distinct from (new.schedule -> '_employeeSpecialDates') then
      return null;
    end if;
    yo := public.clippr_mi_perfil(new.business_id);
    for p in
      select e.id from public.employees e
       where e.business_id = new.business_id and e.id is distinct from yo
         and ((old.schedule -> '_employeeSchedules' -> e.id::text) is distinct from (new.schedule -> '_employeeSchedules' -> e.id::text)
           or coalesce(old.schedule -> '_employeeSpecialDates' -> e.id::text, '{}'::jsonb)
              is distinct from coalesce(new.schedule -> '_employeeSpecialDates' -> e.id::text, '{}'::jsonb))
    loop
      -- Varios guardados seguidos cuentan como un solo aviso.
      delete from public.clippr_avisos where business_id = new.business_id and professional_id = p.id
        and tipo = 'horario' and created_at > now() - interval '10 minutes';
      insert into public.clippr_avisos (business_id, professional_id, tipo) values (new.business_id, p.id, 'horario');
    end loop;
  exception when others then
    raise warning 'aviso de horario: %', sqlerrm;
  end;
  return null;
end
$f$;
drop trigger if exists trg_business_settings_aviso on public.business_settings;
create trigger trg_business_settings_aviso after update of schedule on public.business_settings
  for each row execute function public.clippr_aviso_horario();

-- El negocio donde trabaja quien está conectado.
create or replace function public.my_membership()
returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object(
    'business_id', b.id,
    'business_name', b.name,
    'logo_url', coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')),
    'branch_name', s.name,
    'role', tm.role,
    'job_title', tm.job_title,
    'puede_irse', tm.role = 'profesional' and not public.clippr_es_dueno(b.id),
    'turnos_futuros', (select count(*) from public.appointments a
       where a.business_id = b.id and a.employee_id = tm.professional_id and a.starts_at > now()
         and coalesce(a.status, '') not in ('cancelled', 'blocked', 'completed', 'done', 'no_show', 'charged')))
    from public.team_members tm
    join public.businesses b on b.id = tm.business_id
    left join public.employees e on e.id = tm.professional_id
    left join public.branches s on s.id = coalesce(tm.branch_id, e.branch_id)
   where tm.auth_user_id = auth.uid()
     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
   order by tm.updated_at desc nulls last
   limit 1
$f$;

-- Un profesional deja el negocio. No borra turnos, cobros, comisiones, liquidaciones ni reseñas.
create or replace function public.leave_business(p_business uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  v_uid uuid := auth.uid();
  m public.team_members;
  v_nombre text;
  v_turnos int := 0;
begin
  if v_uid is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  select * into m from public.team_members tm
   where tm.business_id = p_business and tm.auth_user_id = v_uid
     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
   limit 1 for update;
  if m.id is null or m.role <> 'profesional' or public.clippr_es_dueno(p_business) then
    raise exception 'no_podes_desvincularte' using errcode = '42501';
  end if;
  select coalesce(nullif(trim(pp.full_name), ''), nullif(trim(m.full_name), ''), e.full_name) into v_nombre
    from (select 1) uno
    left join public.professional_profiles pp on pp.user_id = v_uid
    left join public.employees e on e.id = m.professional_id;

  update public.team_members set status = 'removed' where business_id = p_business and auth_user_id = v_uid;

  if m.professional_id is not null then
    select count(*) into v_turnos from public.appointments a
     where a.business_id = p_business and a.employee_id = m.professional_id and a.starts_at > now()
       and coalesce(a.status, '') not in ('cancelled', 'blocked', 'completed', 'done', 'no_show', 'charged');
    -- Fuera de las reservas en línea. La ficha queda, con su historial.
    update public.employees set is_active = false, accepts_online_booking = false, user_id = coalesce(user_id, v_uid)
     where id = m.professional_id and business_id = p_business;
    update public.business_settings
       set schedule = coalesce(schedule, '{}'::jsonb) || jsonb_build_object('_publicVisibility',
             coalesce(schedule -> '_publicVisibility', '{}'::jsonb) || jsonb_build_object('employees',
               coalesce(schedule -> '_publicVisibility' -> 'employees', schedule -> '_employeeOnline', '{}'::jsonb)
               || jsonb_build_object(m.professional_id::text, false)))
     where business_id = p_business;
  end if;

  update public.profiles set business_id = null, employee_id = null, role = 'profesional'
   where id = v_uid and business_id = p_business;

  insert into public.clippr_avisos (business_id, professional_id, tipo, datos)
  values (p_business, m.professional_id, 'desvinculacion',
          jsonb_build_object('nombre', v_nombre, 'turnos_futuros', v_turnos));
  return jsonb_build_object('status', 'removed', 'turnos_futuros', v_turnos);
end
$f$;

revoke execute on function public.my_membership(), public.leave_business(uuid),
  public.clippr_aviso_reprogramacion(), public.clippr_aviso_horario() from public, anon, authenticated;
grant execute on function public.my_membership(), public.leave_business(uuid) to authenticated;

-- Volver a un negocio reutiliza la ficha anterior.
create or replace function public.clippr_incorporar(p_id uuid, p_decidio uuid)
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

-- Un acceso retirado deja de ver la lista del equipo.
CREATE OR REPLACE FUNCTION public.current_business_ids()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid    uuid := auth.uid();
  uemail text := nullif((current_setting('request.jwt.claims', true))::jsonb ->> 'email', '');
begin
  -- profiles
  return query
    select p.business_id from public.profiles p
     where p.id = uid and p.business_id is not null;

  -- team_members
  return query
    select tm.business_id from public.team_members tm
     where tm.auth_user_id = uid
       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked');

  -- businesses (dueño) — defensivo por columna
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='businesses' and column_name='owner_id') then
    return query execute 'select id from public.businesses where owner_id = $1' using uid;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='businesses' and column_name='user_id') then
    return query execute 'select id from public.businesses where user_id = $1' using uid;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='businesses' and column_name='created_by') then
    return query execute 'select id from public.businesses where created_by = $1' using uid;
  end if;
  if uemail is not null and exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='businesses' and column_name='owner_email') then
    return query execute 'select id from public.businesses where owner_email = $1' using uemail;
  end if;
  if uemail is not null and exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='businesses' and column_name='email') then
    return query execute 'select id from public.businesses where email = $1' using uemail;
  end if;
end;
$function$;


notify pgrst, 'reload schema';
commit;
