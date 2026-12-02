-- Quién del equipo ya creó su perfil profesional. Solo lo consulta el propietario (o un acceso de administración
-- activo): sirve para avisarle que puede autorizar a esa persona a atender clientes. Devuelve únicamente los
-- identificadores de cuenta de ese negocio, sin ningún dato del perfil.
create or replace function public.equipo_con_perfil_profesional(p_business uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select tm.auth_user_id
    from public.team_members tm
   where tm.business_id = p_business
     and tm.auth_user_id is not null
     and (
       public.clippr_es_dueno(p_business)
       or exists (
         select 1 from public.team_members yo
          where yo.business_id = p_business and yo.auth_user_id = auth.uid()
            and lower(coalesce(yo.status, 'active')) = 'active'
            and yo.role in ('admin_general', 'socio', 'admin_local')
       )
     )
     and exists (select 1 from public.professional_profiles pp where pp.user_id = tm.auth_user_id);
$$;
revoke all on function public.equipo_con_perfil_profesional(uuid) from public, anon;
grant execute on function public.equipo_con_perfil_profesional(uuid) to authenticated;
