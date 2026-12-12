-- Grupo D: la página de gestión del turno y los correos de reserva, de reseña y de tarjeta de fidelización de una sucursal secundaria llevan SU nombre, logo,
-- dirección, correo de contacto (responder a) y enlace de reserva
-- (los mismos que ve en su página pública), no los de la sucursal principal. La principal no cambia:
-- 'branch_identity' es nulo para ella. No modifica registros.

CREATE OR REPLACE FUNCTION public.get_booking_email_context_v1(p_appointment_id uuid DEFAULT NULL::uuid, p_token uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
begin
  if p_appointment_id is not null then
    select * into a from public.appointments where id = p_appointment_id;
  elsif p_token is not null then
    select * into a from public.appointments where manage_token = p_token;
  end if;
  if a.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'appointment', jsonb_build_object(
      'id', a.id, 'business_id', a.business_id, 'manage_token', a.manage_token, 'employee_id', a.employee_id,
      'client_id', a.client_id, 'status', a.status::text, 'starts_at', a.starts_at, 'duration_min', a.duration_min,
      'service_name', a.service_name, 'service_price', a.service_price, 'client_name', a.client_name, 'created_at', a.created_at),
    'client', (select jsonb_build_object('email', c.email, 'phone', c.phone, 'full_name', c.full_name)
               from public.clients c where c.id = a.client_id),
    'employee_name', (select e.full_name from public.employees e where e.id = a.employee_id),
    'branding', (public._config_de_sucursal(a.business_id, a.branch_id) -> '_branding'),
    'branch_identity', (
      select jsonb_build_object(
               'name', nullif(trim(coalesce(br->>'name', '')), ''),
               'logo_url', coalesce(nullif(trim(coalesce(br->>'avatar_url', '')), ''), nullif(trim(coalesce(br->>'logo_url', '')), '')),
               'address', nullif(trim(coalesce(br->>'address', '')), ''),
               'email', nullif(trim(coalesce(br->>'email', '')), ''),
               'branch_id', a.branch_id)
        from (select public._config_de_sucursal(a.business_id, a.branch_id) -> '_branding' as br) x
       where a.branch_id is not null and a.branch_id is distinct from public._sucursal_principal(a.business_id)),
    'deposit', (select jsonb_build_object('status', d.status, 'amount', d.amount, 'expires_at', d.expires_at, 'note', d.decision_note)
                from public.appointment_deposits d where d.appointment_id = a.id)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_requests_due(p_limit integer DEFAULT 20)
 RETURNS TABLE(appointment_id uuid, business_name text, business_email text, logo_url text, branding jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with candidatos as (
    select distinct on (a.business_id, a.client_id, a.employee_id)
           a.id, a.business_id, a.starts_at, a.branch_id
      from public.review_email_config k
      join public.appointments a on a.starts_at >= k.since
      join public.clients c on c.id = a.client_id and c.business_id = a.business_id
     where k.active
       and a.status = 'charged'
       and a.employee_id is not null
       and a.starts_at > now() - interval '7 days'
       and coalesce(a.paid_at, a.updated_at) <= now() - interval '1 hour'
       and trim(coalesce(c.email, '')) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       and not exists (select 1 from public.review_requests q where q.appointment_id = a.id)
       and not exists (select 1 from public.review_requests q
                        where q.business_id = a.business_id and q.client_id = a.client_id
                          and q.professional_id = a.employee_id and q.created_at > now() - interval '24 hours')
       and not exists (select 1 from public.reviews r where r.appointment_id = a.id)
       and not public.review_already_given(a.business_id, a.employee_id, a.client_id)
     order by a.business_id, a.client_id, a.employee_id, a.starts_at desc
  )
  select x.id,
         coalesce(case when x.branch_id is distinct from public._sucursal_principal(x.business_id)
                       then nullif(trim(coalesce(public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding' ->> 'name', '')), '') end, b.name)::text,
         coalesce(case when x.branch_id is distinct from public._sucursal_principal(x.business_id)
                       then nullif(trim(coalesce(public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding' ->> 'email', '')), '') end, b.email)::text,
         coalesce(case when x.branch_id is distinct from public._sucursal_principal(x.business_id)
                       then coalesce(nullif(trim(coalesce(public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding' ->> 'avatar_url', '')), ''),
                                     nullif(trim(coalesce(public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding' ->> 'logo_url', '')), '')) end,
                  b.avatar_url, b.logo_url)::text,
         coalesce((public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding')::jsonb, '{}'::jsonb)
    from candidatos x
    join public.businesses b on b.id = x.business_id
   order by x.starts_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_correos_pendientes(p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb;
begin
  with elegidos as (
    select q.id from public.fidelizacion_correos q
     where q.enviado_at is null and q.intentos < 5
       and (q.reclamado_at is null or q.reclamado_at < now() - interval '10 minutes')
     order by q.creado_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), reclamados as (
    update public.fidelizacion_correos q set reclamado_at = now(), intentos = q.intentos + 1
      from elegidos e where q.id = e.id
    returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'tipo', r.tipo, 'email', btrim(c.email), 'cliente', split_part(btrim(c.full_name), ' ', 1),
    'token', t.token, 'negocio', public._fid_negocio_json(t.business_id, t.branch_id),
    'business_email', coalesce(case when t.branch_id is distinct from public._sucursal_principal(t.business_id)
                                  then nullif(trim(coalesce(public._config_de_sucursal(t.business_id, t.branch_id) -> '_branding' ->> 'email', '')), '') end, b.email),
    'programa', jsonb_build_object('visitas', g.visitas, 'recompensa', g.recompensa, 'recompensas', g.recompensas, 'diseno', g.diseno),
    'estado', public._fid_estado(t.id, false) - 'historial',
    'valido', public._fid_email_valido(c.email) and c.fidelizacion_correos and g.activo)), '[]'::jsonb)
    into v
    from reclamados r
    join public.fidelizacion_tarjetas t on t.id = r.tarjeta_id
    join public.clients c on c.id = t.client_id
    join public.businesses b on b.id = t.business_id
    join public.fidelizacion_programas g on g.business_id = t.business_id and g.branch_id = t.branch_id;
  return v;
end $function$;

-- Página de gestión del turno (el enlace del correo): misma identidad de la sucursal del turno.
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
  v_sec uuid := null;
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

  -- Sucursal secundaria: nombre, logo, dirección, contacto y colores propios (los de su página pública).
  if a.branch_id is not null and a.branch_id is distinct from public._sucursal_principal(a.business_id) then
    v_sec := a.branch_id;
    v_brand := public._config_de_sucursal(a.business_id, a.branch_id) -> '_branding';
    b.name := coalesce(nullif(btrim(coalesce(v_brand ->> 'name', '')), ''), b.name);
    b.address := coalesce(nullif(btrim(coalesce(v_brand ->> 'address', '')), ''), b.address);
    b.avatar_url := coalesce(nullif(btrim(coalesce(v_brand ->> 'avatar_url', '')), ''), nullif(btrim(coalesce(v_brand ->> 'logo_url', '')), ''), b.avatar_url);
  end if;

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
      'secondary_branch_id', v_sec,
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
