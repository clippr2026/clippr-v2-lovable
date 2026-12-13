-- Invitaciones: «Todas las sucursales» (o ninguna elegida) asigna todas las sucursales del negocio.
--
-- Problema: al aprobar una invitación, clippr_incorporar copiaba solo la sucursal elegida. Con «Todas», o en un
-- negocio con una sola sucursal (donde la app no pregunta), el integrante quedaba sin ninguna sucursal asignada y,
-- por la regla de acceso por sucursal, no veía ninguna: no podía usar Agenda, Caja ni Clientes. Le pasaba a todo
-- socio, encargado o recepcionista de un negocio nuevo.
-- Corrección (general): si la invitación no fija una sucursal, el integrante recibe todas las sucursales activas del
-- negocio, igual que marcar «Todas las sucursales» en Equipo; su sucursal principal es la principal del negocio.
-- Con una sucursal elegida no cambia nada. Producción no tenía integrantes ni invitaciones en este caso (13/12).
-- Reversión: volver a crear la función con la definición anterior (respaldo pre-negocio-nuevo-20261213).

CREATE OR REPLACE FUNCTION public.clippr_incorporar(p_id uuid, p_decidio uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    insert into public.team_members (business_id, auth_user_id, email, full_name, role, permissions, professional_id, branch_id, status, job_title, accepted_at)
    values (v.business_id, v.claimed_by, v.claimed_email, v.claimed_name, v.role, v.permissions, v_prof, v.branch_id, 'active', v.job_title, now())
    returning id into v_tm;
  else
    update public.team_members
       set auth_user_id = v.claimed_by, email = v.claimed_email, full_name = coalesce(nullif(full_name, ''), v.claimed_name),
           role = v.role, permissions = v.permissions, professional_id = v_prof, branch_id = v.branch_id,
           status = 'active', job_title = v.job_title, accepted_at = now()
     where id = v_row;
    v_tm := v_row;
  end if;
  -- Sin sucursal elegida = todas las sucursales activas del negocio (como «Todas las sucursales» en Equipo).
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
