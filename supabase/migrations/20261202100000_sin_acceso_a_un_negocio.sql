-- Quien deja un negocio (o es sacado) pierde sus permisos al instante, aunque tenga la sesión abierta, y no pierde su cuenta.
begin;

-- Estado de la cuenta conectada: ¿pertenece a un negocio vigente? ¿tiene perfil profesional propio?
create or replace function public.mi_cuenta_estado()
returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object(
    'tiene_negocio',
      exists (select 1 from public.businesses b where b.owner_id = auth.uid()
               or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email())))
      or exists (select 1 from public.team_members tm where tm.auth_user_id = auth.uid()
                  and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')),
    'tiene_perfil',
      exists (select 1 from public.professional_profiles pp where pp.user_id = auth.uid())
      or exists (select 1 from public.employees e where e.user_id = auth.uid()))
$f$;
revoke execute on function public.mi_cuenta_estado() from public, anon;
grant execute on function public.mi_cuenta_estado() to authenticated;

-- Cuando un acceso deja de estar vigente se corta lo que daba el perfil (las políticas lo usan): el negocio sale
-- del perfil, o pasa al otro negocio vigente si lo hay. La persona dueña no se toca.
create or replace function public.clippr_revocar_acceso()
returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  o public.team_members;
begin
  if old.auth_user_id is null then return null; end if;
  if lower(coalesce(old.status, 'active')) in ('suspended', 'deleted', 'removed', 'inactive', 'blocked') then return null; end if;
  if tg_op = 'UPDATE' and lower(coalesce(new.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
     and new.business_id is not distinct from old.business_id and new.auth_user_id is not distinct from old.auth_user_id then
    return null;
  end if;
  if exists (select 1 from public.businesses b where b.id = old.business_id and b.owner_id = old.auth_user_id) then return null; end if;
  select * into o from public.team_members tm
   where tm.auth_user_id = old.auth_user_id and tm.id <> old.id
     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
   order by tm.updated_at desc nulls last limit 1;
  update public.profiles
     set business_id = o.business_id, employee_id = o.professional_id, role = coalesce(o.role, 'profesional')
   where id = old.auth_user_id and business_id = old.business_id;
  return null;
end
$f$;
revoke execute on function public.clippr_revocar_acceso() from public, anon, authenticated;
drop trigger if exists trg_team_members_revocar on public.team_members;
create trigger trg_team_members_revocar after update of status, auth_user_id, business_id or delete on public.team_members
  for each row execute function public.clippr_revocar_acceso();

-- Cualquier rol (menos la persona dueña) puede desvincularse; la respuesta dice si le queda un perfil profesional propio.
CREATE OR REPLACE FUNCTION public.leave_business(p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if m.id is null or m.role = 'admin_general' or public.clippr_es_dueno(p_business) then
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
  return jsonb_build_object('status', 'removed', 'turnos_futuros', v_turnos,
    'tiene_perfil', exists (select 1 from public.professional_profiles pp where pp.user_id = v_uid)
                    or exists (select 1 from public.employees e where e.user_id = v_uid));
end
$function$;

-- Ofrecer «Desvincularme» a todos los roles menos el de propietario.
CREATE OR REPLACE FUNCTION public.my_membership()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'business_id', b.id,
    'business_name', b.name,
    'logo_url', coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')),
    'branch_name', s.name,
    'role', tm.role,
    'job_title', tm.job_title,
    'puede_irse', tm.role <> 'admin_general' and not public.clippr_es_dueno(b.id),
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
$function$;

notify pgrst, 'reload schema';
commit;
