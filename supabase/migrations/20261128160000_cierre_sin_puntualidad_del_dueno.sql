-- El dueño o administrador general que además atiende como barbero no ficha y no aparece en la
-- revisión de puntualidad del cierre (ver getFichasDeAdministradores en src/lib/fichaje.ts), pero el
-- trigger de cierre seguía exigiendo su confirmación: la caja de sus días no se podía cerrar.
-- Solo cambia a quién se exige; el resto del trigger queda igual.

-- security definer: quien cierra la caja no siempre puede leer el perfil de otra persona.
create or replace function public.es_ficha_de_administrador(p_business_id uuid, p_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_members t
    where t.business_id = p_business_id and t.professional_id = p_employee_id
      and t.role in ('admin_general', 'owner')
  ) or exists (
    select 1 from public.profiles p
    where p.business_id = p_business_id and p.employee_id = p_employee_id
      and p.role in ('admin_general', 'owner')
  )
$$;
revoke all on function public.es_ficha_de_administrador(uuid, uuid) from public, anon;
grant execute on function public.es_ficha_de_administrador(uuid, uuid) to authenticated, service_role;

create or replace function public.check_attendance_confirmed_before_close()
returns trigger language plpgsql as $$
declare
  v_missing text;
begin
  if coalesce(NEW.eventos -> -1 ->> 'tipo', '') is distinct from 'cierre' then
    return NEW;
  end if;

  if NEW.fecha < public.attendance_system_start_date() then
    return NEW;
  end if;

  select string_agg(e.full_name, ', ')
    into v_missing
  from public.get_scheduled_professionals_for_date(NEW.business_id, NEW.branch_id, NEW.fecha) s
  join public.employees e on e.id = s.employee_id
  where not public.es_ficha_de_administrador(NEW.business_id, s.employee_id)
    and not exists (
      select 1 from public.attendance_confirmations ac
      where ac.business_id = NEW.business_id
        and ac.employee_id = s.employee_id
        and ac.date = NEW.fecha
    );

  if v_missing is not null then
    raise exception 'No se puede cerrar: presentismo sin confirmar para %', v_missing;
  end if;

  select coalesce(jsonb_agg(to_jsonb(ac) - 'id' - 'business_id' - 'branch_id'), '[]'::jsonb)
    into NEW.presentismo_snapshot
  from public.attendance_confirmations ac
  where ac.business_id = NEW.business_id
    and ac.date = NEW.fecha
    and (ac.branch_id = NEW.branch_id or (NEW.branch_id is null and ac.branch_id is null));

  return NEW;
end;
$$;
