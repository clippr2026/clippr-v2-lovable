-- La página de reservas muestra descripción, especialidades y portafolio de «Mi perfil».
-- Solo esos tres datos, y solo de fichas visibles con una cuenta activa en ese local (o la persona dueña).
begin;
create or replace function public.perfiles_de_reserva(p_business uuid)
returns table (professional_id uuid, bio text, specialties text[], photos text[])
language sql stable security definer set search_path to 'public' as $f$
  select e.id, nullif(trim(pp.bio), ''), pp.specialties, pp.photos
    from public.employees e
    join lateral (
      select x.uid from (
        select tm.auth_user_id as uid, 1 as orden, tm.updated_at from public.team_members tm
         where tm.professional_id = e.id and tm.business_id = e.business_id and tm.auth_user_id is not null
           and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked', 'invited')
        union all
        select p.id, 2, p.updated_at from public.profiles p
          join public.businesses b on b.id = e.business_id and b.owner_id = p.id
         where p.employee_id = e.id
      ) x order by x.orden, x.updated_at desc nulls last limit 1
    ) cuenta on true
    join public.professional_profiles pp on pp.user_id = cuenta.uid
   where e.business_id = p_business and coalesce(e.is_active, true)
     and (nullif(trim(pp.bio), '') is not null or cardinality(pp.specialties) > 0 or cardinality(pp.photos) > 0)
$f$;
revoke execute on function public.perfiles_de_reserva(uuid) from public, anon, authenticated;
grant execute on function public.perfiles_de_reserva(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
