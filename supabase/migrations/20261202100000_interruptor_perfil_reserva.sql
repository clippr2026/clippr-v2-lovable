-- La página de reservas muestra el perfil de trabajo solo si el negocio lo habilitó para esa persona.
begin;
CREATE OR REPLACE FUNCTION public.perfiles_de_reserva(p_business uuid)
 RETURNS TABLE(professional_id uuid, bio text, specialties text[], photos text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     -- El negocio decide a quién se le muestra (Equipo → «Mostrar Sobre mí y portafolio»).
     and exists (select 1 from public.business_settings bs where bs.business_id = e.business_id
                   and bs.schedule -> '_employeePerfilReserva' ->> e.id::text = 'true')
     and (nullif(trim(pp.bio), '') is not null or cardinality(pp.specialties) > 0 or cardinality(pp.photos) > 0)
$function$;
notify pgrst, 'reload schema';
commit;
