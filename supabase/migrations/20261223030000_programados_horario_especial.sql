-- Profesionales programados en un día: el horario especial del profesional para
-- esa fecha (_employeeSpecialDates) manda sobre su horario semanal. Antes solo
-- se miraba el semanal: un profesional con ese día de la semana desactivado pero
-- con horario especial cargado quedaba fuera de la puntualidad del cierre (y al
-- revés, uno con el día libre por horario especial figuraba como programado).
-- Lo usan el cierre de caja (Validar asistencia), _compute_attendance y
-- check_attendance_confirmed_before_close. Vale para todos los negocios y
-- sucursales; no toca fichadas, descuentos aplicados ni cierres hechos.

create or replace function public.get_scheduled_professionals_for_date(p_business_id uuid, p_branch_id uuid, p_date date)
returns table (employee_id uuid, expected_start_at timestamptz)
language sql
stable
set search_path to 'public'
as $function$
  select
    e.id,
    (
      (p_date::text || ' ' || (d.day_cfg ->> 'start'))::timestamp
      at time zone 'America/Argentina/Buenos_Aires'
    )
  from public.employees e
  join public.business_settings bs on bs.business_id = e.business_id
  cross join lateral (
    select coalesce(
      -- Horario especial del profesional para esa fecha (si es un objeto).
      case when jsonb_typeof(bs.schedule -> '_employeeSpecialDates' -> e.id::text -> to_char(p_date, 'YYYY-MM-DD')) = 'object'
           then bs.schedule -> '_employeeSpecialDates' -> e.id::text -> to_char(p_date, 'YYYY-MM-DD') end,
      -- Si no tiene, su horario semanal.
      bs.schedule -> '_employeeSchedules' -> e.id::text ->
        (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from p_date)::int + 1]
    ) as day_cfg
  ) d
  where e.business_id = p_business_id
    and e.branch_id = p_branch_id
    and d.day_cfg is not null
    and (d.day_cfg ->> 'enabled') is distinct from 'false'
    and (d.day_cfg ->> 'start') is not null
    and (d.day_cfg ->> 'end') is not null
    and not public.es_ficha_de_administrador(e.business_id, e.id);
$function$;
