-- Reservas y fichaje: el servidor usa el horario de la sucursal del profesional (no siempre el del negocio/principal).
-- No toca datos. Reversión: volver a la definición anterior (ver historial de migraciones).

CREATE OR REPLACE FUNCTION public._reserva_fuera_de_horario(p_business uuid, p_employee uuid, p_starts_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_s jsonb;
  v_tz text;
  v_local timestamp;
  v_fecha text;
  v_dia text;
  v_min int;
  v_eo jsonb;
  v_biz jsonb;
  v_ew jsonb;
  v_bs jsonb;
  v_ini int;
  v_fin int;
begin
  select bs.schedule, coalesce(nullif(bs.timezone, ''), nullif(b.timezone, ''), 'America/Argentina/Buenos_Aires')
    into v_s, v_tz
  from public.businesses b
  left join public.business_settings bs on bs.business_id = b.id
  where b.id = p_business;
  if v_s is null or jsonb_typeof(v_s) <> 'object' then return false; end if;

  -- Sucursal secundaria del profesional: sus horarios y fechas especiales son los de su propia configuración
  -- (los datos por profesional se guardan en la del negocio). La principal usa la del negocio, como siempre.
  select s.schedule into v_bs
    from public.employees e
    join public.branches br on br.id = e.branch_id and not coalesce(br.is_principal, false)
    join public.branch_settings s on s.branch_id = br.id
   where e.id = p_employee;
  if v_bs is not null and jsonb_typeof(v_bs) = 'object' then
    v_s := jsonb_strip_nulls(
      jsonb_build_object(
        '_employeeSpecialDates', coalesce(v_s -> '_employeeSpecialDates', '{}'::jsonb) || coalesce(v_bs -> '_employeeSpecialDates', '{}'::jsonb),
        '_employeeSchedules', coalesce(v_s -> '_employeeSchedules', '{}'::jsonb) || coalesce(v_bs -> '_employeeSchedules', '{}'::jsonb),
        '_specialDates', v_bs -> '_specialDates',
        'sun', v_bs -> 'sun', 'mon', v_bs -> 'mon', 'tue', v_bs -> 'tue', 'wed', v_bs -> 'wed',
        'thu', v_bs -> 'thu', 'fri', v_bs -> 'fri', 'sat', v_bs -> 'sat'));
  end if;

  v_local := p_starts_at at time zone v_tz;
  v_fecha := to_char(v_local, 'YYYY-MM-DD');
  v_dia := (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from v_local)::int + 1];
  v_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;

  -- 1) Horario especial del profesional para esa fecha.
  v_eo := v_s -> '_employeeSpecialDates' -> p_employee::text -> v_fecha;
  if jsonb_typeof(v_eo) = 'object' then
    if v_eo -> 'enabled' = 'false'::jsonb then return true; end if;
    v_ini := public._reserva_minutos(v_eo ->> 'start');
    v_fin := public._reserva_minutos(v_eo ->> 'end');
    if v_ini is null or v_fin is null or v_fin <= v_ini then return false; end if;
    return v_min < v_ini or v_min >= v_fin;
  end if;

  -- 2) Negocio: especial de la fecha o semanal.
  v_biz := coalesce(v_s -> '_specialDates' -> v_fecha, v_s -> v_dia);
  if jsonb_typeof(v_biz) = 'object' and v_biz -> 'enabled' = 'false'::jsonb then return true; end if;

  -- 3) Semanal del profesional (solo si tiene horario propio con inicio y fin).
  v_ew := v_s -> '_employeeSchedules' -> p_employee::text -> v_dia;
  if jsonb_typeof(v_ew) = 'object' and jsonb_typeof(v_ew -> 'start') = 'string' and jsonb_typeof(v_ew -> 'end') = 'string' then
    if v_ew -> 'enabled' = 'false'::jsonb then return true; end if;
  else
    v_ew := null;
  end if;

  if jsonb_typeof(v_biz) = 'object' then
    v_ini := public._reserva_minutos(v_biz ->> 'start');
    v_fin := public._reserva_minutos(v_biz ->> 'end');
  end if;
  if v_ew is not null then
    v_ini := greatest(v_ini, public._reserva_minutos(v_ew ->> 'start'));
    v_fin := least(v_fin, public._reserva_minutos(v_ew ->> 'end'));
  end if;
  if v_ini is null or v_fin is null then return false; end if;
  if v_fin <= v_ini then return true; end if;
  return v_min < v_ini or v_min >= v_fin;
end;
$function$;

-- Profesionales programados para el día: todo profesional que trabaja ficha, reciba o no reservas online
-- (employees.is_active es «Acepta reservas en línea»).
create or replace function public.get_scheduled_professionals_for_date(p_business_id uuid, p_branch_id uuid, p_date date)
returns table(employee_id uuid, expected_start_at timestamptz)
language sql stable set search_path to 'public'
as $f$
  select
    e.id,
    (
      (p_date::text || ' ' || (d.day_cfg ->> 'start'))::timestamp
      at time zone 'America/Argentina/Buenos_Aires'
    )
  from public.employees e
  join public.business_settings bs on bs.business_id = e.business_id
  left join public.branch_settings brs on brs.branch_id = e.branch_id
  cross join lateral (
    select coalesce(brs.schedule -> '_employeeSchedules' -> e.id::text, bs.schedule -> '_employeeSchedules' -> e.id::text) ->
      (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from p_date)::int + 1] as day_cfg
  ) d
  where e.business_id = p_business_id
    and e.branch_id = p_branch_id
    and d.day_cfg is not null
    and (d.day_cfg ->> 'enabled') is distinct from 'false'
    and (d.day_cfg ->> 'start') is not null
    and (d.day_cfg ->> 'end') is not null
    and not public.es_ficha_de_administrador(e.business_id, e.id);
$f$;
