-- Acceso por sucursal (seguridad en la base, no solo en pantalla).
--  · El propietario accede a todas las sucursales.
--  · El resto del equipo (socio, encargado, recepcionista, profesional) accede SOLO a las sucursales asignadas
--    (team_member_branches). Sin ninguna sucursal asignada = sin acceso a ninguna (no hay «todas» por defecto).
--  · Las asignaciones actuales se conservan: cada integrante con branch_id queda asignado a esa sucursal; quien tenía
--    «todas» (branch_id vacío) queda asignado a todas las sucursales existentes.
-- Se agrega con políticas RESTRICTIVAS: se suman (AND) a las existentes, no las reemplazan ni las debilitan.
-- Reversión: drop policy ..._acceso_sucursal en cada tabla y drop de las funciones (ver final de este archivo).

create table if not exists public.team_member_branches (
  team_member_id uuid not null references public.team_members(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_member_id, branch_id)
);
create index if not exists idx_team_member_branches_branch on public.team_member_branches (branch_id);
create or replace function public._puede_asignar_sucursales(p_business uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses b where b.id = p_business
           and (b.owner_id = auth.uid() or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email()))))
      or exists (select 1 from public.team_members tm where tm.business_id = p_business and tm.auth_user_id = auth.uid()
           and tm.role = 'admin_general' and lower(coalesce(tm.status, 'active')) not in ('suspended','deleted','removed','inactive','blocked'))
$$;
revoke all on function public._puede_asignar_sucursales(uuid) from public, anon;
grant execute on function public._puede_asignar_sucursales(uuid) to authenticated;

alter table public.team_member_branches enable row level security;
drop policy if exists team_member_branches_select on public.team_member_branches;
create policy team_member_branches_select on public.team_member_branches for select to authenticated
  using (business_id in (select public.current_business_ids()));
drop policy if exists team_member_branches_admin_write on public.team_member_branches;
create policy team_member_branches_admin_write on public.team_member_branches for all to authenticated
  using (public._puede_asignar_sucursales(business_id)) with check (public._puede_asignar_sucursales(business_id));

-- Conservar accesos actuales.
insert into public.team_member_branches (team_member_id, branch_id, business_id)
select tm.id, tm.branch_id, tm.business_id from public.team_members tm where tm.branch_id is not null
on conflict do nothing;
insert into public.team_member_branches (team_member_id, branch_id, business_id)
select tm.id, b.id, tm.business_id from public.team_members tm
  join public.branches b on b.business_id = tm.business_id
 where tm.branch_id is null and lower(coalesce(tm.status,'active')) not in ('deleted','removed')
on conflict do nothing;

-- La sucursal principal de la ficha (branch_id) siempre queda dentro de las asignadas.
create or replace function public._tm_sync_sucursal() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.branch_id is not null then
    insert into public.team_member_branches (team_member_id, branch_id, business_id)
    values (new.id, new.branch_id, new.business_id) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_tm_sync_sucursal on public.team_members;
create trigger trg_tm_sync_sucursal after insert or update of branch_id on public.team_members
  for each row execute function public._tm_sync_sucursal();

-- Guarda las sucursales asignadas de un integrante (solo propietario/administración). La primera pasa a ser su principal.
create or replace function public.team_set_branches_v1(p_business uuid, p_email text, p_branch_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ids uuid[];
begin
  if not public._puede_asignar_sucursales(p_business) then
    raise exception 'Solo el propietario o la administración pueden asignar sucursales.';
  end if;
  select tm.id into v_id from public.team_members tm
   where tm.business_id = p_business and lower(tm.email) = lower(p_email) and lower(coalesce(tm.status,'')) not in ('deleted','removed') limit 1;
  if v_id is null then raise exception 'No se encontró al integrante.'; end if;
  select coalesce(array_agg(b.id), '{}') into v_ids from public.branches b where b.business_id = p_business and b.id = any(p_branch_ids);
  delete from public.team_member_branches where team_member_id = v_id and not (branch_id = any(v_ids));
  insert into public.team_member_branches (team_member_id, branch_id, business_id)
    select v_id, x, p_business from unnest(v_ids) x on conflict do nothing;
  update public.team_members set branch_id = case when branch_id = any(v_ids) then branch_id else v_ids[1] end, updated_at = now() where id = v_id;
end $$;
revoke all on function public.team_set_branches_v1(uuid, text, uuid[]) from public, anon;
grant execute on function public.team_set_branches_v1(uuid, text, uuid[]) to authenticated;

create or replace function public.user_can_access_branch(p_business uuid, p_branch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_branch is null
    or exists (
      select 1 from public.businesses b
       where b.id = p_business
         and (b.owner_id = auth.uid()
              or (nullif(auth.email(), '') is not null and lower(coalesce(b.owner_email, '')) = lower(auth.email())))
    )
    or exists (
      select 1 from public.team_members tm
       where tm.business_id = p_business
         and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
         and (tm.auth_user_id = auth.uid()
              or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
         and (tm.branch_id = p_branch
              or exists (select 1 from public.team_member_branches x where x.team_member_id = tm.id and x.branch_id = p_branch))
    )
    or exists (
      select 1 from public.profiles pr join public.employees e on e.id = pr.employee_id
       where pr.id = auth.uid() and pr.business_id = p_business and e.branch_id = p_branch
    )
    or exists (
      select 1 from public.profiles pr
       where pr.id = auth.uid() and pr.business_id = p_business
         and exists (select 1 from public.businesses bo where bo.id = p_business and bo.owner_id is null)
    )
$$;
revoke all on function public.user_can_access_branch(uuid, uuid) from public, anon;
grant execute on function public.user_can_access_branch(uuid, uuid) to authenticated;

-- Para tablas que guardan al profesional y no la sucursal: se usa la sucursal del profesional.
create or replace function public.user_can_access_employee(p_business uuid, p_employee uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_employee is null
      or public.user_can_access_branch(p_business, (select e.branch_id from public.employees e where e.id = p_employee))
$$;
revoke all on function public.user_can_access_employee(uuid, uuid) from public, anon;
grant execute on function public.user_can_access_employee(uuid, uuid) to authenticated;

do $$
declare
  t text;
  con_sucursal text[] := array[
    'appointment_deposits','appointments','attendance_adjustments','attendance_confirmations','autorizaciones_log',
    'branch_checkin_codes','branch_settings','caja_ajustes_posteriores','caja_cierre_extensiones','caja_cierres',
    'cash_movements','cash_sessions','clientes_no_atendidos','closures','employees','expenses',
    'fidelizacion_codigos','fidelizacion_programas','fidelizacion_tarjetas','finance_movements','finance_settings',
    'fixed_expense_defs','fixed_expense_payments','job_postings','join_requests','lateness_discounts','lateness_rules',
    'payable_expenses','payment_collections','payment_method_fees','payments','price_catalog','professional_advances',
    'reviews','settlement_payments','team_invitations','work_sessions'];
  por_profesional text[] := array['settlement_runs','commission_records','tip_records','commission_adjustment_queue',
    'business_movements','professional_settlements'];
  por_empleado text[] := array['commissions','prof_liquidations','professional_payouts','recurring_series','service_queue'];
begin
  foreach t in array con_sucursal loop
    execute format('drop policy if exists %I on public.%I', t || '_acceso_sucursal', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.user_can_access_branch(business_id, branch_id)) with check (public.user_can_access_branch(business_id, branch_id))', t || '_acceso_sucursal', t);
  end loop;
  foreach t in array por_profesional loop
    execute format('drop policy if exists %I on public.%I', t || '_acceso_sucursal', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.user_can_access_employee(business_id, professional_id)) with check (public.user_can_access_employee(business_id, professional_id))', t || '_acceso_sucursal', t);
  end loop;
  foreach t in array por_empleado loop
    execute format('drop policy if exists %I on public.%I', t || '_acceso_sucursal', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.user_can_access_employee(business_id, employee_id)) with check (public.user_can_access_employee(business_id, employee_id))', t || '_acceso_sucursal', t);
  end loop;
end $$;

-- La lista de sucursales que ve cada persona: solo las suyas.
drop policy if exists branches_acceso_sucursal on public.branches;
create policy branches_acceso_sucursal on public.branches as restrictive for select to authenticated
  using (public.user_can_access_branch(business_id, id));
