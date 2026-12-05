-- Condiciones de cancelación y reprogramación por turno.
-- · Cada turno guarda al crearse los plazos vigentes («Cancelar hasta» y «Reprogramar hasta» de Reglas de reservas):
--   un cambio posterior de las reglas no se aplica a los turnos ya reservados.
-- · La página del turno (ver, cancelar, reprogramar) y la sugerencia de retener o devolver la seña usan esos plazos.
-- · Turnos activos ya existentes: se les guardan los plazos de hoy (desde ahora no cambian).
-- · public_senas_condiciones_v1: la página de reservas muestra las condiciones antes de confirmar el turno.

alter table public.appointments add column if not exists booking_policy jsonb;

create or replace function public._turno_guardar_condiciones()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v jsonb;
begin
  if new.booking_policy is null then
    v := public._booking_limits(new.business_id, new.branch_id);
    new.booking_policy := jsonb_build_object('minCancel', v -> 'minCancel', 'minReschedule', v -> 'minReschedule');
  end if;
  return new;
end;
$function$;

-- Después de trg_sucursal_por_defecto (orden alfabético), así ya tiene la sucursal.
drop trigger if exists trg_turno_guardar_condiciones on public.appointments;
create trigger trg_turno_guardar_condiciones
  before insert on public.appointments
  for each row execute function public._turno_guardar_condiciones();

update public.appointments ap
set booking_policy = jsonb_build_object('minCancel', l -> 'minCancel', 'minReschedule', l -> 'minReschedule')
from (select id, public._booking_limits(business_id, branch_id) as l from public.appointments
      where booking_policy is null and status::text in ('pending', 'confirmed') and starts_at > now()) x
where ap.id = x.id;

-- Para la página de reservas (antes de confirmar): si la sucursal pide señas y con qué plazos.
create or replace function public.public_senas_condiciones_v1(p_business_id uuid, p_branch_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_branch uuid := public._sucursal_del_negocio(p_business_id, p_branch_id);
  c jsonb := public._senas_config(p_business_id, v_branch);
  r jsonb := c -> 'rules';
  l jsonb := public._booking_limits(p_business_id, v_branch);
  v_on boolean;
begin
  v_on := coalesce((c ->> 'enabled')::boolean, false)
    and (r is null or jsonb_typeof(r) <> 'object'
         or exists (select 1 from jsonb_each(r) e where coalesce((e.value ->> 'enabled')::boolean, false)));
  return jsonb_build_object('enabled', v_on, 'minCancel', l -> 'minCancel', 'minReschedule', l -> 'minReschedule');
end;
$function$;

revoke all on function public.public_senas_condiciones_v1(uuid, uuid) from public;
grant execute on function public.public_senas_condiciones_v1(uuid, uuid) to anon, authenticated;
revoke all on function public._turno_guardar_condiciones() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_booking_v2(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  b record;
  d record;
  v_limits jsonb;
  v_brand jsonb;
  v_emp_name text;
  v_hours numeric;
  v_active boolean;
  v_deposit jsonb := null;
begin
  select ap.id, ap.business_id, ap.branch_id, ap.employee_id, ap.status::text as status,
         ap.starts_at, ap.ends_at, ap.duration_min, ap.service_name, ap.service_price,
         ap.client_name, ap.recurring_series_id, ap.booking_policy
    into a
  from public.appointments ap
  where ap.manage_token = p_token
  limit 1;

  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;

  select bz.name, bz.slug, bz.address, bz.phone, bz.logo_url, bz.avatar_url,
         bz.accent_color, coalesce(bz.timezone, 'America/Argentina/Buenos_Aires') as timezone
    into b
  from public.businesses bz
  where bz.id = a.business_id;

  select st.schedule -> '_branding'
    into v_brand
  from public.business_settings st
  where st.business_id = a.business_id;

  select e.full_name into v_emp_name from public.employees e where e.id = a.employee_id;

  select * into d from public.appointment_deposits where appointment_id = a.id;
  if d.id is not null then
    v_deposit := jsonb_build_object(
      'id', d.id,
      'status', d.status,
      'amount', d.amount,
      'paid_amount', d.paid_amount,
      'expires_at', d.expires_at,
      'rejected_note', case when d.status = 'rejected' then d.decision_note else null end,
      'instructions', case when d.status in ('pending', 'rejected') then public._deposit_instructions(a.business_id, a.branch_id) else null end
    );
  end if;

  v_limits := public._booking_limits(a.business_id, a.branch_id) || coalesce(a.booking_policy, '{}'::jsonb);
  v_hours := extract(epoch from (a.starts_at - now())) / 3600.0;
  v_active := a.status in ('pending', 'confirmed') and a.starts_at > now();

  return jsonb_build_object(
    'ok', true,
    'appointment', jsonb_build_object(
      'id', a.id,
      'status', a.status,
      'starts_at', a.starts_at,
      'ends_at', a.ends_at,
      'duration_min', a.duration_min,
      'service_name', a.service_name,
      'service_price', a.service_price,
      'client_name', a.client_name,
      'employee_id', a.employee_id,
      'employee_name', v_emp_name,
      'branch_id', a.branch_id,
      'is_series', a.recurring_series_id is not null
    ),
    'business', jsonb_build_object(
      'id', a.business_id,
      'name', b.name,
      'slug', b.slug,
      'address', b.address,
      'phone', coalesce(nullif(v_brand ->> 'phone', ''), b.phone),
      'logo_url', coalesce(b.avatar_url, b.logo_url),
      'accent_color', b.accent_color,
      'timezone', b.timezone,
      'branding', v_brand
    ),
    'limits', v_limits,
    'deposit', v_deposit,
    -- Con seña sin pagar no se puede "confirmar asistencia": primero se paga.
    'can_confirm', a.status = 'pending' and a.starts_at > now()
                   and (d.id is null or d.status in ('paid', 'applied')),
    'can_cancel', v_active and v_hours >= (v_limits ->> 'minCancel')::numeric,
    'can_reschedule', v_active and v_hours >= (v_limits ->> 'minReschedule')::numeric
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public._deposit_on_appointment_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d record;
  v_limits jsonb;
  v_suggest text;
begin
  if new.status is not distinct from old.status then
    return null;
  end if;

  select * into d from public.appointment_deposits where appointment_id = new.id;
  if d.id is null then
    return null;
  end if;

  if new.status in ('cancelled', 'no_show') then
    if d.status = 'paid' then
      if new.status = 'no_show' then
        v_suggest := 'retain';
      else
        v_limits := public._booking_limits(new.business_id, new.branch_id) || coalesce(new.booking_policy, '{}'::jsonb);
        v_suggest := case
          when coalesce(new.cancelled_at, now()) <= new.starts_at - make_interval(mins => round((v_limits ->> 'minCancel')::numeric * 60)::int)
            then 'refund' else 'retain' end;
      end if;
      update public.appointment_deposits
      set status = 'to_decide',
          suggested_action = v_suggest,
          events = events || jsonb_build_object('at', now(), 'action', 'to_decide', 'by', 'system', 'note', new.status)
      where id = d.id;
    elsif d.status = 'pending' then
      update public.appointment_deposits
      set status = 'expired',
          events = events || jsonb_build_object('at', now(), 'action', 'expired', 'by', 'system', 'note', new.status)
      where id = d.id;
    end if;
  elsif new.status in ('done', 'completed', 'charged') then
    if d.status = 'paid' then
      update public.appointment_deposits
      set status = 'applied',
          applied_at = now(),
          events = events || jsonb_build_object('at', now(), 'action', 'applied', 'by', 'system')
      where id = d.id;
    end if;
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_public_booking_v2(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  v_limits jsonb;
begin
  select id, business_id, branch_id, status::text as status, starts_at, booking_policy
    into a
  from public.appointments
  where manage_token = p_token
  for update;

  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;
  if a.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;
  if a.status not in ('pending', 'confirmed') or a.starts_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'not_active', 'error', 'Este turno ya no se puede cancelar');
  end if;

  v_limits := public._booking_limits(a.business_id, a.branch_id) || coalesce(a.booking_policy, '{}'::jsonb);
  if extract(epoch from (a.starts_at - now())) / 3600.0 < (v_limits ->> 'minCancel')::numeric then
    return jsonb_build_object('ok', false, 'code', 'too_late',
      'error', 'Ya pasó el plazo para cancelar este turno', 'limit_hours', v_limits -> 'minCancel');
  end if;

  update public.appointments
  set status = 'cancelled',
      cancelled_at = now(),
      cancel_reason = 'Cancelado por el cliente',
      cancelled_by_name = 'Cliente',
      cancelled_by_role = 'public',
      updated_at = now()
  where id = a.id;

  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$function$;

CREATE OR REPLACE FUNCTION public.reschedule_public_booking_v2(p_token uuid, p_starts_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  v_limits jsonb;
  v_tz text;
  v_new_end timestamptz;
  v_dur interval;
begin
  select id, business_id, branch_id, employee_id, status::text as status, starts_at, ends_at, duration_min, booking_policy
    into a
  from public.appointments
  where manage_token = p_token
  for update;

  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;
  if a.status not in ('pending', 'confirmed') or a.starts_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'not_active', 'error', 'Este turno ya no se puede reprogramar');
  end if;

  v_limits := public._booking_limits(a.business_id, a.branch_id) || coalesce(a.booking_policy, '{}'::jsonb);

  if extract(epoch from (a.starts_at - now())) / 3600.0 < (v_limits ->> 'minReschedule')::numeric then
    return jsonb_build_object('ok', false, 'code', 'too_late',
      'error', 'Ya pasó el plazo para reprogramar este turno', 'limit_hours', v_limits -> 'minReschedule');
  end if;

  if p_starts_at is null or p_starts_at < now() + make_interval(mins => (v_limits ->> 'minAdvance')::int) then
    return jsonb_build_object('ok', false, 'code', 'too_soon', 'error', 'Elegí un horario con más anticipación');
  end if;
  if p_starts_at > now() + make_interval(days => (v_limits ->> 'maxAdvance')::int) then
    return jsonb_build_object('ok', false, 'code', 'too_far', 'error', 'Elegí una fecha más cercana');
  end if;

  select coalesce(timezone, 'America/Argentina/Buenos_Aires') into v_tz
  from public.businesses where id = a.business_id;

  if exists (
    select 1 from public.closures c
    where c.business_id = a.business_id
      and c.branch_id is not distinct from a.branch_id
      and (p_starts_at at time zone v_tz)::date between c.start_date and c.end_date
  ) then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'El negocio está cerrado ese día');
  end if;

  v_dur := coalesce(a.ends_at - a.starts_at, make_interval(mins => coalesce(a.duration_min, 30)));
  v_new_end := p_starts_at + v_dur;

  -- Evita que dos reprogramaciones simultáneas ocupen el mismo hueco.
  perform pg_advisory_xact_lock(hashtext(a.employee_id::text));

  if exists (
    select 1 from public.appointments x
    where x.business_id = a.business_id
      and x.employee_id = a.employee_id
      and x.id <> a.id
      and coalesce(x.status, 'pending') not in ('cancelled', 'canceled', 'no_show')
      and x.starts_at < v_new_end
      and coalesce(x.ends_at, x.starts_at + make_interval(mins => coalesce(x.duration_min, 30))) > p_starts_at
  ) then
    return jsonb_build_object('ok', false, 'code', 'busy', 'error', 'Ese horario ya no está disponible');
  end if;

  update public.appointments
  set starts_at = p_starts_at,
      ends_at = v_new_end,
      status = 'pending',
      updated_at = now()
  where id = a.id;

  return jsonb_build_object('ok', true, 'status', 'pending',
    'old_starts_at', a.starts_at, 'starts_at', p_starts_at, 'ends_at', v_new_end);
end;
$function$;
