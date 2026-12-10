-- «Movimientos» de quien se une a negocios: además de la invitación, si después se desvinculó por su cuenta
-- («left») o lo desvinculó el negocio («removed»). Solo agrega una columna de lectura y un dato en el aviso.
-- Para revertir: restaurar las definiciones anteriores de leave_business y my_team_invitations.

CREATE OR REPLACE FUNCTION public.leave_business(p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_tiene boolean;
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
          jsonb_build_object('nombre', v_nombre, 'turnos_futuros', v_turnos, 'auth_user_id', v_uid));
  v_tiene := exists (select 1 from public.professional_profiles pp where pp.user_id = v_uid)
             or exists (select 1 from public.employees e where e.user_id = v_uid);
  -- Sin perfil profesional la cuenta no tiene nada más que hacer en Clippr: se elimina.
  -- (Los registros del negocio se conservan: el acceso queda como «removed» y la ficha, si la hubo, sigue con su historial.)
  if not v_tiene then
    delete from auth.users where id = v_uid;
  end if;
  return jsonb_build_object('status', 'removed', 'turnos_futuros', v_turnos, 'tiene_perfil', v_tiene, 'cuenta_eliminada', not v_tiene);
end
$function$;

drop function if exists public.my_team_invitations();
create function public.my_team_invitations()
 returns table(code text, status text, business_name text, logo_url text, branch_name text, role text, job_title text, claimed_at timestamptz, acceso text)
 language sql stable security definer set search_path to 'public'
as $function$
  select i.code, i.status, b.name, coalesce(nullif(b.avatar_url, ''), nullif(b.logo_url, '')), s.name, i.role, i.job_title, i.claimed_at,
         case
           when i.status <> 'accepted' then null
           when exists (select 1 from public.team_members tm
                         where tm.business_id = i.business_id and tm.auth_user_id = auth.uid()
                           and lower(coalesce(tm.status, '')) in ('removed', 'deleted'))
             then case when exists (select 1 from public.clippr_avisos a
                                     where a.business_id = i.business_id and a.tipo = 'desvinculacion'
                                       and a.datos ->> 'auth_user_id' = auth.uid()::text)
                       then 'left' else 'removed' end
           else null
         end
    from public.team_invitations i join public.businesses b on b.id = i.business_id
    left join public.branches s on s.id = i.branch_id
   where i.claimed_by = auth.uid() and i.claimed_at > now() - interval '90 days'
   order by i.claimed_at desc limit 10
$function$;
revoke all on function public.my_team_invitations() from public, anon;
grant execute on function public.my_team_invitations() to authenticated;
