-- ============================================================================
-- Reputación y reseñas · Etapa 2 (visibilidad e integridad)  (APLICADO en producción el 30/11/2026)
-- ============================================================================
--   · El negocio ya no carga, edita ni borra reseñas. Las que están pendientes
--     (enviadas desde la página con el teléfono) se aprueban o no hasta que se active
--     el enlace por correo; después no habrá aprobación.
--   · Visibilidad pública elegida por el negocio (business_settings.schedule._reviews):
--     show_business y show_pros. Ocultar no borra nada ni cambia puntajes. La aplica la base.
--   · El puntaje de cada profesional es el histórico de la persona (todas las barberías);
--     sus comentarios en la página de un negocio son solo los de ese negocio.
-- No modifica ni borra reseñas. Va junto con las pantallas nuevas.
-- ============================================================================
begin;
set local lock_timeout = '5s';

drop policy reviews_insert on public.reviews;
drop policy reviews_update on public.reviews;
drop policy reviews_delete on public.reviews;
revoke insert, update, delete, truncate on public.reviews from anon, authenticated;

create or replace function public.review_approve_pending(p_review uuid, p_publish boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.reviews r
     set status = case when p_publish then 'published' else 'hidden' end, updated_at = now()
   where r.id = p_review and r.status = 'pending' and r.source = 'page' and public.bolsa_is_admin(r.business_id);
  if not found then raise exception 'No podés cambiar esta reseña'; end if;
end;
$$;
revoke all on function public.review_approve_pending(uuid, boolean) from public, anon;
grant execute on function public.review_approve_pending(uuid, boolean) to authenticated;

-- Cada quien ve el estado de sus propias denuncias.
grant select on public.review_reports to authenticated;
create policy review_reports_propias on public.review_reports for select using (reporter_id = auth.uid());

-- Mismas columnas de antes; las nuevas van al final.
create or replace view public.public_reviews as
  select r.id, r.business_id,
         case when v.show_pros then r.professional_id end as professional_id,
         case when v.show_pros then coalesce(e.full_name, r.professional_name) end as professional_name,
         r.client_name, r.rating, r.comment, r.review_date, r.featured,
         r.verified, r.service_name, r.business_reply,
         case when v.show_pros then r.professional_reply end as professional_reply,
         r.created_at
    from public.reviews r
    left join public.employees e on e.id = r.professional_id
    left join public.business_settings s on s.business_id = r.business_id
    cross join lateral (
      select coalesce(s.schedule #>> '{_reviews,show_business}', 'true') <> 'false' as show_business,
             coalesce(s.schedule #>> '{_reviews,show_pros}', 'true') <> 'false' as show_pros
    ) v
   where r.status = 'published'
     and (v.show_business or (v.show_pros and r.professional_id is not null));

create or replace view public.public_review_stats as
  with vis as (
    select b.id as business_id,
           coalesce(s.schedule #>> '{_reviews,show_business}', 'true') <> 'false' as show_business,
           coalesce(s.schedule #>> '{_reviews,show_pros}', 'true') <> 'false' as show_pros
      from public.businesses b
      left join public.business_settings s on s.business_id = b.id
  ),
  persona as (
    select e.id as employee_id, e.business_id,
           coalesce(
             (select tm.auth_user_id from public.team_members tm
               where tm.professional_id = e.id and tm.auth_user_id is not null
               order by (tm.status = 'active') desc nulls last, tm.updated_at desc nulls last, tm.created_at desc
               limit 1),
             e.user_id) as user_id
      from public.employees e
  )
  select r.business_id, null::uuid as professional_id,
         round(avg(r.rating)::numeric, 1) as avg_rating,
         count(*)::int as review_count,
         count(*)::int as local_count
    from public.reviews r
    join vis on vis.business_id = r.business_id and vis.show_business
   where r.status = 'published'
   group by r.business_id
  union all
  select p.business_id, p.employee_id,
         round(avg(r.rating)::numeric, 1),
         count(*)::int,
         (count(*) filter (where r.business_id = p.business_id))::int
    from persona p
    join vis on vis.business_id = p.business_id and vis.show_pros
    join public.reviews r
      on r.status = 'published' and (r.professional_id = p.employee_id or r.professional_user_id = p.user_id)
   group by p.business_id, p.employee_id;

grant select on public.public_reviews, public.public_review_stats to anon, authenticated;

commit;
