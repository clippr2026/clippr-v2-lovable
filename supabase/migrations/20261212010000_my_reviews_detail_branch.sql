-- my_reviews_detail ahora devuelve la sucursal de cada reseña (para que los avisos respeten la sucursal activa).
drop function if exists public.my_reviews_detail();
create function public.my_reviews_detail()
 returns table(id uuid, client_name text, rating smallint, comment text, review_date date, created_at timestamptz, business_id uuid, business_name text, current_business boolean, service_name text, verified boolean, status text, business_reply text, professional_reply text, reported boolean, branch_id uuid)
 language sql stable security definer set search_path to 'public'
as $function$
  select r.id, r.client_name, r.rating, r.comment, r.review_date, r.created_at, r.business_id, b.name::text,
         exists (select 1 from public.employees e
                  where e.business_id = r.business_id and e.is_active is not false
                    and public.review_professional_user(e.id) = auth.uid()),
         r.service_name, r.verified, r.status, r.business_reply, r.professional_reply,
         exists (select 1 from public.review_reports x where x.review_id = r.id and x.reporter_id = auth.uid()),
         r.branch_id
    from public.reviews r
    join public.businesses b on b.id = r.business_id
   where r.professional_user_id = auth.uid() and r.status in ('published', 'removed')
   order by r.review_date desc, r.created_at desc, r.id
$function$;
revoke execute on function public.my_reviews_detail() from public, anon;
grant execute on function public.my_reviews_detail() to authenticated;
