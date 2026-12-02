-- Propietario, administrador general y socio no fichan su jornada, aunque atiendan clientes.
-- Antes solo quedaban afuera el propietario y el administrador general. Ahora también el socio, y la base
-- lo hace cumplir: no se puede registrar un fichaje nuevo para ellos y no figuran entre quienes tienen
-- jornada programada (jornadas pendientes, tardanzas, cierre de caja). El historial ya guardado no se toca.

create or replace function public.es_ficha_de_administrador(p_business_id uuid, p_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_members t
    where t.business_id = p_business_id and t.professional_id = p_employee_id
      and t.role in ('admin_general', 'owner', 'socio')
  ) or exists (
    select 1 from public.profiles p
    where p.business_id = p_business_id and p.employee_id = p_employee_id
      and p.role in ('admin_general', 'owner', 'socio')
  )
$$;
revoke all on function public.es_ficha_de_administrador(uuid, uuid) from public, anon;
grant execute on function public.es_ficha_de_administrador(uuid, uuid) to authenticated, service_role;

-- Quién tiene jornada programada: sin propietario, administrador general ni socio.
create or replace function public.get_scheduled_professionals_for_date(
  p_business_id uuid, p_branch_id uuid, p_date date
) returns table (employee_id uuid, expected_start_at timestamptz)
language sql stable as $$
  select
    e.id,
    (
      (p_date::text || ' ' || (d.day_cfg ->> 'start'))::timestamp
      at time zone 'America/Argentina/Buenos_Aires'
    )
  from public.employees e
  join public.business_settings bs on bs.business_id = e.business_id
  cross join lateral (
    select bs.schedule -> '_employeeSchedules' -> e.id::text ->
      (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from p_date)::int + 1] as day_cfg
  ) d
  where e.business_id = p_business_id
    and e.branch_id = p_branch_id
    and e.is_active = true
    and d.day_cfg is not null
    and (d.day_cfg ->> 'enabled') is distinct from 'false'
    and (d.day_cfg ->> 'start') is not null
    and (d.day_cfg ->> 'end') is not null
    and not public.es_ficha_de_administrador(e.business_id, e.id);
$$;

-- Un fichaje nuevo para esas personas se rechaza, venga de donde venga (panel, kiosco, API).
create or replace function public.work_sessions_sin_fichaje_de_administradores()
returns trigger language plpgsql as $$
begin
  if public.es_ficha_de_administrador(NEW.business_id, NEW.employee_id) then
    raise exception 'El propietario y los socios no fichan su jornada.' using errcode = 'P0001';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_work_sessions_sin_fichaje_de_administradores on public.work_sessions;
create trigger trg_work_sessions_sin_fichaje_de_administradores
  before insert on public.work_sessions
  for each row execute function public.work_sessions_sin_fichaje_de_administradores();
