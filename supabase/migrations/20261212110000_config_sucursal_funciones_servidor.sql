-- Funciones del servidor que usaban la configuración del negocio (Monserrat) para sucursales secundarias.
-- Pasan a leer la de la sucursal correspondiente (principal = business_settings; secundaria = branch_settings, con
-- caída a la del negocio si la sucursal no tiene dato). No cambian criterios de cálculo ni registros históricos.

create or replace function public._config_de_sucursal(p_business uuid, p_branch uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select bs.schedule from public.branch_settings bs
      where bs.business_id = p_business and bs.branch_id = p_branch
        and p_branch is distinct from public._sucursal_principal(p_business)),
    (select b2.schedule from public.business_settings b2 where b2.business_id = p_business),
    '{}'::jsonb)
$$;
revoke all on function public._config_de_sucursal(uuid, uuid) from public, anon;
grant execute on function public._config_de_sucursal(uuid, uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public._lateness_record_penalty(p_record_id uuid, p_points numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_prof uuid;
  v_amount numeric;
  v_amount_services numeric;
  v_items jsonb;
  v_sched jsonb;
  v_general numeric;
  v_svc numeric;
  v_line jsonb;
  v_cfg jsonb;
  v_rate numeric;
  v_line_rate numeric;
  v_lines int := 0;
begin
  if coalesce(p_points, 0) <= 0 then
    return 0;
  end if;

  select cr.professional_id, cr.amount, cr.amount_services, p.items, public._config_de_sucursal(cr.business_id, coalesce(p.branch_id, e.branch_id)), e.commission_pct
    into v_prof, v_amount, v_amount_services, v_items, v_sched, v_general
  from public.commission_records cr
  left join public.payments p on p.id = cr.sale_id
  left join public.employees e on e.id = cr.professional_id
  where cr.id = p_record_id;

  v_svc := public.lateness_service_commission(v_amount, v_amount_services, v_items);
  if v_svc <= 0 then
    return 0;
  end if;

  -- Tasa de cada línea de SERVICIO de la venta (mismo criterio que el cobro).
  for v_line in
    select it from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) it
    where not coalesce((it ->> 'is_catalog')::boolean, false)
  loop
    v_lines := v_lines + 1;
    v_cfg := v_sched -> '_employeeCommissions' -> v_prof::text -> (v_line ->> 'id');
    if v_cfg is not null and coalesce((v_cfg ->> 'enabled')::boolean, true) then
      if v_cfg ->> 'mode' = 'fixed' then
        return 0; -- importe fijo: sin penalización
      end if;
      v_line_rate := nullif(v_cfg ->> 'value', '')::numeric;
    else
      v_line_rate := v_general; -- sin configuración propia: tasa general
    end if;
    if v_line_rate is null or v_line_rate <= 0 then
      return 0;
    end if;
    if v_rate is not null and v_rate <> v_line_rate then
      return 0; -- varios servicios con tasas distintas: no hay una tasa única
    end if;
    v_rate := v_line_rate;
  end loop;

  if v_lines = 0 or v_rate is null then
    return 0;
  end if;

  return public.lateness_points_penalty(v_svc, v_rate, p_points);
end;
$function$;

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
  select x.id, b.name::text, b.email::text, coalesce(b.avatar_url, b.logo_url)::text,
         coalesce((public._config_de_sucursal(x.business_id, x.branch_id) -> '_branding')::jsonb, '{}'::jsonb)
    from candidatos x
    join public.businesses b on b.id = x.business_id
   order by x.starts_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$function$;
