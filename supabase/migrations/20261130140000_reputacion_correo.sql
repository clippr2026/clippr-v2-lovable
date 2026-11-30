-- ============================================================================
-- Reputación y reseñas · Correo con enlace  (APLICADO en producción el 30/11/2026, apagado)
-- ============================================================================
-- Solo agrega. Queda APAGADO: no sale ningún correo hasta activar
-- review_email_config (con autorización aparte, después de actualizar la función).
-- Reversión: drop function public.review_email_active(), public.review_requests_due(int),
--   public.review_request_sent(uuid), public.review_request_release(uuid);
--   drop table public.review_email_config;
-- ============================================================================
begin;
set local lock_timeout = '5s';

create table public.review_email_config (
  id boolean primary key default true check (id),
  active boolean not null default false,
  -- Solo se piden reseñas de turnos posteriores a la activación.
  since timestamptz
);
insert into public.review_email_config (id) values (true);
alter table public.review_email_config enable row level security;
revoke all on public.review_email_config from public, anon, authenticated;
grant all on public.review_email_config to service_role;

-- La usan las pantallas para saber si las reseñas ya entran solo por correo.
create or replace function public.review_email_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select coalesce((select active from public.review_email_config), false) $$;
revoke all on function public.review_email_active() from public;
grant execute on function public.review_email_active() to anon, authenticated, service_role;

-- Turnos cobrados hace más de 1 hora a los que todavía hay que pedirles la reseña
-- (uno por cliente y profesional), con la imagen del negocio para el correo.
create or replace function public.review_requests_due(p_limit int default 20)
returns table (appointment_id uuid, business_name text, business_email text, logo_url text, branding jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with candidatos as (
    select distinct on (a.business_id, a.client_id, a.employee_id)
           a.id, a.business_id, a.starts_at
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
         coalesce((s.schedule -> '_branding')::jsonb, '{}'::jsonb)
    from candidatos x
    join public.businesses b on b.id = x.business_id
    left join public.business_settings s on s.business_id = x.business_id
   order by x.starts_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.review_request_sent(p_token uuid)
returns void language sql security definer set search_path = public
as $$ update public.review_requests set sent_at = now() where token = p_token and sent_at is null $$;

-- Si el correo no salió por un problema pasajero, se libera para reintentar.
create or replace function public.review_request_release(p_token uuid)
returns void language sql security definer set search_path = public
as $$ delete from public.review_requests where token = p_token and sent_at is null and used_at is null $$;

revoke all on function public.review_requests_due(int), public.review_request_sent(uuid), public.review_request_release(uuid) from public, anon, authenticated;
grant execute on function public.review_requests_due(int), public.review_request_sent(uuid), public.review_request_release(uuid) to service_role;

commit;
