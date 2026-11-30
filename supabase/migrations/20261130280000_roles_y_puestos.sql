-- Roles de acceso y puestos de trabajo.
-- Los identificadores internos no cambian: admin_general = Propietario, socio = Socio,
-- admin_local = Administrador, profesional = Profesional.
begin;

-- 1) Puesto de trabajo (informativo: no da permisos).
alter table public.team_members add column if not exists job_title text;
alter table public.team_members add constraint team_members_job_title_check
  check (job_title is null or job_title in ('profesional', 'encargado', 'recepcionista'));

-- 2) Recepcionista pasa a ser Administrador con puesto Recepcionista. Sus permisos no se tocan.
update public.profiles p set role = 'admin_local'
 where p.role = 'recepcionista';
update public.team_members set role = 'admin_local', job_title = 'recepcionista' where role = 'recepcionista';
update public.team_members set job_title = 'profesional' where role = 'profesional' and job_title is null;

-- 3) Bolsa de trabajo: ser "Administrador" ya no alcanza, hace falta el permiso de Equipo.
create or replace function public.bolsa_is_admin(p_business uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select public.clippr_es_dueno(p_business) or exists (
    select 1 from public.team_members tm
    where tm.business_id = p_business and tm.auth_user_id = auth.uid()
      and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
      and (tm.role in ('admin_general', 'socio')
        or (tm.role <> 'profesional' and tm.permissions ->> 'equipo' = 'true'))
  )
$f$;

alter policy job_postings_insert_admin on public.job_postings with check (public.bolsa_is_admin(business_id));
alter policy job_postings_update_admin on public.job_postings
  using (public.bolsa_is_admin(business_id)) with check (public.bolsa_is_admin(business_id));
alter policy job_postings_delete_admin on public.job_postings using (public.bolsa_is_admin(business_id));

-- 4) Fichas de profesionales (comisiones, precios, horarios): solo propietario, socio o
--    administrador con permiso de Equipo o de Servicios.
create or replace function public.clippr_puede_gestionar_fichas(p_business uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select public.clippr_es_dueno(p_business) or exists (
    select 1 from public.team_members tm
    where tm.business_id = p_business and tm.auth_user_id = auth.uid()
      and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
      and (tm.role in ('admin_general', 'socio')
        or (tm.role <> 'profesional' and (tm.permissions ->> 'equipo' = 'true' or tm.permissions ->> 'servicios' = 'true')))
  )
$f$;

create policy clippr_fichas_alta on public.employees as restrictive for insert to authenticated
  with check (public.clippr_puede_gestionar_fichas(business_id));
create policy clippr_fichas_cambio on public.employees as restrictive for update to authenticated
  using (public.clippr_puede_gestionar_fichas(business_id)) with check (public.clippr_puede_gestionar_fichas(business_id));
create policy clippr_fichas_baja on public.employees as restrictive for delete to authenticated
  using (public.clippr_puede_gestionar_fichas(business_id));

-- 5) El Socio puede configurar la contraseña de autorización de caja.
CREATE OR REPLACE FUNCTION public.set_caja_authorization_password(p_business_id uuid, p_action_type text, p_new_password text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_role text;
  v_caller_business uuid;
begin
  if p_action_type not in ('correction', 'void') then
    raise exception 'Tipo de acción inválido';
  end if;

  if p_new_password is null or length(trim(p_new_password)) < 4 then
    raise exception 'La contraseña debe tener al menos 4 caracteres';
  end if;

  select p.role, p.business_id into v_role, v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  if v_role not in ('owner', 'admin_general', 'socio') then
    raise exception 'Solo el propietario o un socio puede configurar esta contraseña';
  end if;

  insert into public.caja_authorization_codes (
    business_id, action_type, password_hash, failed_attempts, locked_until, updated_at, updated_by
  ) values (
    p_business_id, p_action_type, extensions.crypt(p_new_password, extensions.gen_salt('bf')),
    0, null, now(), auth.uid()
  )
  on conflict (business_id, action_type) do update
    set password_hash = excluded.password_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now(),
        updated_by = auth.uid();
end;
$function$
;

notify pgrst, 'reload schema';
commit;
