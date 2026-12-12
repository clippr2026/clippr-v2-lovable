-- Grupo D: los correos de reserva y de reseña de una sucursal secundaria llevan SU nombre, logo y dirección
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
               'address', nullif(trim(coalesce(br->>'address', '')), ''))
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
         b.email::text,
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
