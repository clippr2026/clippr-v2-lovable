-- ============================================================================
-- Reputación y reseñas · Etapa 1 (base)  (APLICADO en producción el 29/11/2026)
-- ============================================================================
-- Solo agrega. La app publicada sigue funcionando igual: no se quita ni se cambia
-- ningún permiso, vista o función que use hoy. No toca turnos, clientes, pagos ni cajas.
--
--   · reviews: identidad permanente del profesional (sigue a la persona aunque cambie
--     de negocio), turno / cliente / sucursal / servicio, «verificado», respuestas y retiro.
--   · review_requests: el enlace privado por turno que se envía por correo (etapa 2).
--     No se vuelve a pedir si ese cliente ya opinó sobre ese profesional en ese negocio.
--   · review_reports y review_moderation_log: denuncias y moderación de Clippr.
--   · Completa las reseñas existentes. Solo se marca verificada la enviada desde la
--     página que coincide con un turno cobrado de un único cliente.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- ── 1. Columnas nuevas ──────────────────────────────────────────────────────
alter table public.reviews
  add column professional_user_id uuid,
  add column professional_name text,
  add column appointment_id uuid references public.appointments(id) on delete set null,
  add column client_id uuid references public.clients(id) on delete set null,
  add column branch_id uuid,
  add column service_name text,
  add column verified boolean not null default false,
  add column business_reply text,
  add column business_reply_at timestamptz,
  add column business_reply_by uuid,
  add column professional_reply text,
  add column professional_reply_at timestamptz,
  add column removed_at timestamptz,
  add column removed_by uuid,
  add column removal_reason text,
  add constraint reviews_business_reply_len check (business_reply is null or char_length(business_reply) <= 600),
  add constraint reviews_professional_reply_len check (professional_reply is null or char_length(professional_reply) <= 600);

-- 'removed' = retirada por Clippr (no cuenta en ningún puntaje).
alter table public.reviews drop constraint reviews_status_check;
alter table public.reviews add constraint reviews_status_check
  check (status in ('pending', 'published', 'hidden', 'removed'));

create unique index reviews_one_per_appointment on public.reviews (appointment_id) where appointment_id is not null;
create index reviews_professional_user on public.reviews (professional_user_id) where professional_user_id is not null;

-- ── 2. La persona detrás del profesional ────────────────────────────────────
create or replace function public.review_professional_user(p_employee uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select tm.auth_user_id from public.team_members tm
      where tm.professional_id = p_employee and tm.auth_user_id is not null
      order by (tm.status = 'active') desc nulls last, tm.updated_at desc nulls last, tm.created_at desc
      limit 1),
    (select e.user_id from public.employees e where e.id = p_employee));
$$;
revoke all on function public.review_professional_user(uuid) from public, anon, authenticated;

-- Quien usa la app no puede fabricar los datos que prueban la reseña ni revertir un retiro.
create or replace function public.reviews_guard()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.professional_user_id := null;
      new.professional_name := null;
      new.appointment_id := null;
      new.client_id := null;
      new.service_name := null;
      new.verified := false;
      new.business_reply := null; new.business_reply_at := null; new.business_reply_by := null;
      new.professional_reply := null; new.professional_reply_at := null;
      new.removed_at := null; new.removed_by := null; new.removal_reason := null;
      if new.status = 'removed' then raise exception 'Solo Clippr puede retirar reseñas'; end if;
    else
      if (new.appointment_id, new.client_id, new.service_name, new.verified, new.business_reply, new.business_reply_at, new.business_reply_by,
          new.professional_reply, new.professional_reply_at, new.removed_at, new.removed_by, new.removal_reason)
         is distinct from
         (old.appointment_id, old.client_id, old.service_name, old.verified, old.business_reply, old.business_reply_at, old.business_reply_by,
          old.professional_reply, old.professional_reply_at, old.removed_at, old.removed_by, old.removal_reason)
         or (new.professional_user_id is distinct from old.professional_user_id)
         or (new.professional_name is distinct from old.professional_name) then
        raise exception 'Esos datos de la reseña no se pueden modificar';
      end if;
      if old.status = 'removed' or new.status = 'removed' then
        raise exception 'Solo Clippr puede retirar reseñas';
      end if;
      -- Una reseña verificada es la palabra del cliente: ni puntaje, ni texto, ni destinatario.
      if old.verified and (new.rating, new.comment, new.client_name, new.review_date, new.professional_id, new.business_id)
         is distinct from (old.rating, old.comment, old.client_name, old.review_date, old.professional_id, old.business_id)
         and not (new.professional_id is null and old.professional_id is not null) then
        raise exception 'Una reseña verificada no se puede modificar';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Completa persona y nombre. Si se borra el profesional del negocio, la reseña los conserva.
create or replace function public.reviews_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.professional_id is not null
     and (tg_op = 'INSERT' or new.professional_id is distinct from old.professional_id) then
    new.professional_user_id := public.review_professional_user(new.professional_id);
    new.professional_name := (select e.full_name from public.employees e where e.id = new.professional_id);
  end if;
  return new;
end;
$$;

-- El nombre del trigger fija el orden: primero se controla lo que manda la app, después se completa.
create trigger trg_reviews_a_guard before insert or update on public.reviews
  for each row execute function public.reviews_guard();
create trigger trg_reviews_b_identity before insert or update of professional_id on public.reviews
  for each row execute function public.reviews_identity();

-- Cuando un profesional recién vincula su cuenta, sus reseñas sin dueño pasan a ser suyas.
create or replace function public.reviews_link_professional()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.professional_id is not null and new.auth_user_id is not null then
    update public.reviews
       set professional_user_id = new.auth_user_id
     where professional_id = new.professional_id and professional_user_id is null;
  end if;
  return null;
end;
$$;
create trigger trg_team_members_reviews after insert or update of auth_user_id, professional_id on public.team_members
  for each row execute function public.reviews_link_professional();

-- ── 3. Completar las reseñas existentes ─────────────────────────────────────
update public.reviews r
   set professional_user_id = public.review_professional_user(r.professional_id),
       professional_name = (select e.full_name from public.employees e where e.id = r.professional_id)
 where r.professional_id is not null;

with candidatas as (
  select r.id as review_id, a.id as appointment_id, a.client_id, a.branch_id, a.service_name,
         row_number() over (partition by r.id order by a.starts_at desc) as n,
         min(a.client_id::text) over (partition by r.id) = max(a.client_id::text) over (partition by r.id) as un_solo_cliente
    from public.reviews r
    join public.appointments a
      on a.business_id = r.business_id and a.employee_id = r.professional_id
     and a.status = 'charged' and a.starts_at <= r.created_at
    join public.clients c on c.id = a.client_id and c.business_id = a.business_id
   where r.source = 'page' and r.phone_key is not null
     and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = r.phone_key
)
update public.reviews r
   set appointment_id = k.appointment_id, client_id = k.client_id, branch_id = k.branch_id,
       service_name = k.service_name, verified = true
  from candidatas k
 where k.review_id = r.id and k.n = 1 and k.un_solo_cliente;

-- ── 4. Enlace privado por turno ─────────────────────────────────────────────
create table public.review_requests (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  professional_id uuid not null references public.employees(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  sent_at timestamptz,
  used_at timestamptz
);
create index review_requests_business on public.review_requests (business_id, created_at desc);
-- Nadie la lee desde la app (ni el negocio): el enlace solo viaja al correo del cliente.
alter table public.review_requests enable row level security;
revoke all on public.review_requests from public, anon, authenticated;
grant all on public.review_requests to service_role;

-- ¿Ese cliente (por ficha, correo o teléfono) ya opinó sobre ese profesional en ese negocio?
create or replace function public.review_already_given(p_business uuid, p_professional uuid, p_client uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with yo as (
    select c.id, nullif(lower(trim(c.email)), '') as email,
           nullif(right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8), '') as tel
      from public.clients c where c.id = p_client and c.business_id = p_business
  )
  select exists (
    select 1
      from public.reviews r
      cross join yo
      left join public.clients o on o.id = r.client_id
     where r.business_id = p_business
       and (r.professional_id = p_professional
            or r.professional_user_id = public.review_professional_user(p_professional))
       and (r.client_id = yo.id
            or (char_length(yo.tel) = 8 and r.phone_key = yo.tel)
            or lower(trim(o.email)) = yo.email
            or (char_length(yo.tel) = 8 and right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 8) = yo.tel))
  );
$$;
revoke all on function public.review_already_given(uuid, uuid, uuid) from public, anon, authenticated;

-- La usa el servidor al mandar el correo. Devuelve vacío si no corresponde pedir la reseña.
create or replace function public.review_request_create(p_appointment_id uuid)
returns table (token uuid, email text, client_name text, business_name text, business_slug text, professional_name text, service_name text, starts_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  a record;
  v_email text;
  v_token uuid;
begin
  select * into a from public.appointments x where x.id = p_appointment_id;
  if not found or a.status <> 'charged' or a.client_id is null or a.employee_id is null
     or a.starts_at < now() - interval '7 days' then
    return;
  end if;
  select nullif(trim(c.email), '') into v_email from public.clients c where c.id = a.client_id and c.business_id = a.business_id;
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then return; end if;
  if exists (select 1 from public.reviews r where r.appointment_id = a.id)
     or public.review_already_given(a.business_id, a.employee_id, a.client_id) then
    return;
  end if;

  insert into public.review_requests (appointment_id, business_id, client_id, professional_id, email)
  values (a.id, a.business_id, a.client_id, a.employee_id, v_email)
  on conflict (appointment_id) do nothing
  returning review_requests.token into v_token;
  if v_token is null then return; end if;

  return query
    select v_token, v_email, a.client_name::text, b.name::text, b.slug::text, e.full_name::text, a.service_name::text, a.starts_at
      from public.businesses b, public.employees e
     where b.id = a.business_id and e.id = a.employee_id;
end;
$$;
revoke all on function public.review_request_create(uuid) from public, anon, authenticated;
grant execute on function public.review_request_create(uuid) to service_role;

-- Lo que ve el cliente al abrir su enlace.
create or replace function public.public_review_request(p_token uuid)
returns table (business_name text, business_slug text, professional_name text, service_name text, starts_at timestamptz, state text)
language sql
stable
security definer
set search_path = public
as $$
  select b.name::text, b.slug::text, e.full_name::text, a.service_name::text, a.starts_at,
         case
           when q.used_at is not null or public.review_already_given(q.business_id, q.professional_id, q.client_id) then 'used'
           when q.expires_at < now() then 'expired'
           when a.status <> 'charged' then 'unavailable'
           else 'open'
         end
    from public.review_requests q
    join public.appointments a on a.id = q.appointment_id
    join public.businesses b on b.id = q.business_id
    join public.employees e on e.id = q.professional_id
   where q.token = p_token;
$$;

create or replace function public.public_submit_review_token(p_token uuid, p_rating smallint, p_comment text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  q record;
  a record;
  v_first text;
  v_last text;
  v_name text;
  v_id uuid;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Elegí de 1 a 5 estrellas'; end if;
  if p_comment is not null and char_length(p_comment) > 600 then raise exception 'El comentario es muy largo'; end if;
  select * into q from public.review_requests where token = p_token for update;
  if not found then raise exception 'El enlace no es válido'; end if;
  -- Dos enlaces del mismo cliente abiertos a la vez: entran de a uno.
  perform pg_advisory_xact_lock(hashtextextended(q.client_id::text || q.professional_id::text, 0));
  if q.used_at is not null or public.review_already_given(q.business_id, q.professional_id, q.client_id) then
    raise exception 'Ya dejaste tu reseña. ¡Gracias!';
  end if;
  if q.expires_at < now() then raise exception 'El enlace venció'; end if;
  select * into a from public.appointments x where x.id = q.appointment_id;
  if not found or a.status <> 'charged' or a.employee_id is distinct from q.professional_id then
    raise exception 'Ese turno ya no está disponible para opinar';
  end if;

  v_first := split_part(trim(coalesce(a.client_name, 'Cliente')), ' ', 1);
  v_last := nullif(split_part(trim(coalesce(a.client_name, '')), ' ', 2), '');
  v_name := coalesce(nullif(initcap(v_first), ''), 'Cliente') || coalesce(' ' || upper(left(v_last, 1)) || '.', '');

  insert into public.reviews (business_id, professional_id, client_name, rating, comment, status, source,
                              appointment_id, client_id, branch_id, service_name, verified)
  values (q.business_id, q.professional_id, v_name, p_rating, nullif(trim(coalesce(p_comment, '')), ''), 'published', 'page',
          a.id, q.client_id, a.branch_id, a.service_name, true)
  returning id into v_id;
  update public.review_requests set used_at = now() where id = q.id;
  return v_id;
end;
$$;
revoke all on function public.public_review_request(uuid) from public;
revoke all on function public.public_submit_review_token(uuid, smallint, text) from public;
grant execute on function public.public_review_request(uuid) to anon, authenticated;
grant execute on function public.public_submit_review_token(uuid, smallint, text) to anon, authenticated;

-- ── 5. Respuestas, denuncias y moderación ───────────────────────────────────
create table public.review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  reporter_id uuid not null,
  reporter_kind text not null check (reporter_kind in ('business', 'professional')),
  reason text not null check (reason in ('ofensivo', 'falsa', 'acoso', 'inapropiado', 'otro')),
  detail text check (detail is null or char_length(detail) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text check (resolution in ('removed', 'dismissed')),
  unique (review_id, reporter_id)
);
create table public.review_moderation_log (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null,
  action text not null check (action in ('removed', 'restored', 'dismissed')),
  reason text not null,
  admin_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.review_reports enable row level security;
alter table public.review_moderation_log enable row level security;
revoke all on public.review_reports, public.review_moderation_log from public, anon, authenticated;
grant all on public.review_reports, public.review_moderation_log to service_role;

create or replace function public.review_report(p_review uuid, p_reason text, p_detail text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_kind text;
begin
  select * into r from public.reviews where id = p_review;
  if found and auth.uid() is not null then
    if r.professional_user_id = auth.uid() then v_kind := 'professional';
    elsif public.bolsa_is_admin(r.business_id) then v_kind := 'business';
    end if;
  end if;
  if v_kind is null then raise exception 'No podés denunciar esta reseña'; end if;
  insert into public.review_reports (review_id, reporter_id, reporter_kind, reason, detail)
  values (p_review, auth.uid(), v_kind, p_reason, nullif(trim(coalesce(p_detail, '')), ''))
  on conflict (review_id, reporter_id) do nothing;
end;
$$;

-- p_as: 'business' (el negocio, respuesta pública) o 'professional' (quien la recibió). Texto vacío = quitar.
create or replace function public.review_reply(p_review uuid, p_as text, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_text text := nullif(trim(coalesce(p_text, '')), '');
begin
  select * into r from public.reviews where id = p_review and status = 'published';
  if not found or auth.uid() is null then raise exception 'No podés responder esta reseña'; end if;
  if p_as = 'business' and public.bolsa_is_admin(r.business_id) then
    update public.reviews set business_reply = v_text, business_reply_at = case when v_text is null then null else now() end,
           business_reply_by = case when v_text is null then null else auth.uid() end where id = p_review;
  elsif p_as = 'professional' and r.professional_user_id = auth.uid() then
    update public.reviews set professional_reply = v_text, professional_reply_at = case when v_text is null then null else now() end
     where id = p_review;
  else
    raise exception 'No podés responder esta reseña';
  end if;
end;
$$;

-- Solo la administración general de Clippr.
create or replace function public.review_moderate(p_review uuid, p_action text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.plataforma_admins p where p.user_id = auth.uid()) then
    raise exception 'Solo la administración de Clippr puede moderar';
  end if;
  if p_action not in ('removed', 'restored', 'dismissed') or nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Indicá la acción y el motivo';
  end if;
  if p_action = 'removed' then
    update public.reviews set status = 'removed', removed_at = now(), removed_by = auth.uid(), removal_reason = trim(p_reason), updated_at = now()
     where id = p_review and status <> 'removed';
  elsif p_action = 'restored' then
    update public.reviews set status = 'published', removed_at = null, removed_by = null, removal_reason = null, updated_at = now()
     where id = p_review and status = 'removed';
  else
    perform 1 from public.reviews where id = p_review;
  end if;
  if not found then raise exception 'La reseña no está en ese estado'; end if;
  if p_action in ('removed', 'dismissed') then
    update public.review_reports set resolved_at = now(), resolved_by = auth.uid(), resolution = p_action
     where review_id = p_review and resolved_at is null;
  end if;
  insert into public.review_moderation_log (review_id, action, reason, admin_id) values (p_review, p_action, trim(p_reason), auth.uid());
end;
$$;

revoke all on function public.review_report(uuid, text, text) from public, anon;
revoke all on function public.review_reply(uuid, text, text) from public, anon;
revoke all on function public.review_moderate(uuid, text, text) from public, anon;
grant execute on function public.review_report(uuid, text, text) to authenticated;
grant execute on function public.review_reply(uuid, text, text) to authenticated;
grant execute on function public.review_moderate(uuid, text, text) to authenticated;

commit;
