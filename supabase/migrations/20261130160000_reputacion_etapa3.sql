-- ============================================================================
-- Reputación y reseñas · Etapa 3 (el profesional)  (APLICADO en producción el 30/11/2026)
-- ============================================================================
-- Solo funciones; no toca tablas ni datos. Las reseñas se buscan por la persona
-- (professional_user_id), así la siguen entre negocios. Antes se buscaban por
-- employees.user_id, que está vacío, y «Mis reseñas» y la bolsa no mostraban ninguna.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- Mi panel → Mis reseñas: solo las propias.
create or replace function public.my_reviews_detail()
returns table (id uuid, client_name text, rating smallint, comment text, review_date date, created_at timestamptz,
               business_id uuid, business_name text, current_business boolean, service_name text, verified boolean, status text,
               business_reply text, professional_reply text, reported boolean)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.client_name, r.rating, r.comment, r.review_date, r.created_at, r.business_id, b.name::text,
         exists (select 1 from public.employees e
                  where e.business_id = r.business_id and e.is_active is not false
                    and public.review_professional_user(e.id) = auth.uid()),
         r.service_name, r.verified, r.status, r.business_reply, r.professional_reply,
         exists (select 1 from public.review_reports x where x.review_id = r.id and x.reporter_id = auth.uid())
    from public.reviews r
    join public.businesses b on b.id = r.business_id
   where r.professional_user_id = auth.uid() and r.status in ('published', 'removed')
   order by r.review_date desc, r.created_at desc, r.id
$$;

-- Comentarios de una persona (perfil y bolsa de trabajo): todas sus reseñas publicadas.
create or replace function public.professional_review_list(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'cliente', r.client_name, 'estrellas', r.rating, 'comentario', r.comment,
           'fecha', r.review_date, 'negocio', b.name, 'verificada', r.verified, 'respuesta', r.professional_reply)
           order by r.review_date desc, r.created_at desc), '[]'::jsonb)
    from public.reviews r join public.businesses b on b.id = r.business_id
   where r.professional_user_id = p_user and r.status = 'published'
$$;

-- Para el negocio que mira un candidato: mismo permiso que sus referencias.
create or replace function public.professional_reviews(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when p_user = auth.uid()
      or exists (select 1 from public.professional_profiles pp where pp.user_id = p_user and pp.is_listed)
      or exists (select 1 from public.join_requests j where j.user_id = p_user and public.bolsa_is_admin(j.business_id))
      or exists (select 1 from public.rental_requests q where q.user_id = p_user and public.bolsa_is_admin(q.business_id))
    then public.professional_review_list(p_user) else '[]'::jsonb end
$$;

revoke all on function public.my_reviews_detail(), public.professional_review_list(uuid), public.professional_reviews(uuid) from public, anon, authenticated;
grant execute on function public.my_reviews_detail(), public.professional_reviews(uuid) to authenticated;

create or replace function public.my_reviews()
returns table (id uuid, client_name text, rating smallint, comment text, review_date date, business_name text)
language sql
stable
security definer
set search_path = public
as $$
  select rw.id, rw.client_name, rw.rating, rw.comment, rw.review_date, b.name
  from public.reviews rw
  join public.businesses b on b.id = rw.business_id
  where rw.professional_user_id = auth.uid() and rw.status = 'published'
  order by rw.review_date desc nulls last, rw.created_at desc
$$;

create or replace function public.my_review_stats()
returns table (reviews_count integer, reviews_avg numeric)
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer, round(avg(rw.rating), 1)
  from public.reviews rw
  where rw.professional_user_id = auth.uid() and rw.status = 'published'
$$;

-- Bolsa de trabajo: puntaje e historial de la persona.
CREATE OR REPLACE FUNCTION public.list_bolsa_profiles(p_business uuid)
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, zone text, experience_since date, specialties text[], bio text, instagram text, nationality text, photos text[], reviews_count integer, reviews_avg numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.bolsa_is_admin(p_business) then raise exception 'sin_permiso'; end if;
  return query
    select pp.user_id, pp.full_name, pp.avatar_url, pp.zone, pp.experience_since, pp.specialties,
           pp.bio, pp.instagram, pp.nationality, pp.photos,
           coalesce(rv.cnt, 0)::integer, rv.avg_rating
    from public.professional_profiles pp
    left join lateral (
      select count(*) as cnt, round(avg(rw.rating), 1) as avg_rating
      from public.reviews rw
      where rw.professional_user_id = pp.user_id and rw.status = 'published'
    ) rv on true
    where pp.is_listed
      and not exists (
        select 1 from public.join_requests r
        where r.business_id = p_business and r.user_id = pp.user_id and r.status in ('invited', 'pending', 'accepted', 'blocked')
      )
      and not exists (
        select 1 from public.professional_blocks k where k.business_id = p_business and k.user_id = pp.user_id
      )
    order by pp.updated_at desc;
end;
$function$
;
drop function public.public_bolsa_profiles();
CREATE OR REPLACE FUNCTION public.public_bolsa_profiles()
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, zone text, experience_since date, specialties text[], bio text, instagram text, nationality text, photos text[], reviews_count integer, reviews_avg numeric, whatsapp text, refs jsonb, reviews jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when auth.uid() is not null then pp.user_id end,
         pp.full_name, pp.avatar_url, pp.zone, pp.experience_since, pp.specialties, pp.bio,
         pp.instagram, pp.nationality, pp.photos,
         coalesce(rv.cnt, 0)::integer, rv.avg_rating, pr.whatsapp,
         (
           select coalesce(jsonb_agg(jsonb_build_object('n', x.place_name, 'l', x.locality, 'f', x.from_date, 't', x.to_date, 'i', x.instagram)
                                     order by x.from_date desc nulls last, x.created_at desc), '[]'::jsonb)
           from public.professional_references x where x.user_id = pp.user_id
         ),
         public.professional_review_list(pp.user_id)
  from public.professional_profiles pp
  left join public.professional_private pr on pr.user_id = pp.user_id
  left join lateral (
    select count(*) as cnt, round(avg(rw.rating), 1) as avg_rating
    from public.reviews rw
    where rw.professional_user_id = pp.user_id and rw.status = 'published'
  ) rv on true
  where pp.is_listed
    and not exists (
      select 1 from public.professional_blocks k
      where k.user_id = pp.user_id and public.bolsa_is_admin(k.business_id)
    )
  order by pp.updated_at desc
  limit 200
$function$
;

revoke all on function public.public_bolsa_profiles() from public;
grant execute on function public.public_bolsa_profiles() to anon, authenticated;

commit;
