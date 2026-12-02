-- Datos públicos del perfil profesional de una persona del equipo, para que el propietario no tenga que cargárselos
-- al autorizar que atienda clientes: nombre, foto, nacionalidad y experiencia. No incluye nada privado
-- (nacimiento, teléfono). Solo lo consulta el propietario (o un acceso de administración activo) y solo de
-- personas que pertenecen a ese negocio.
create or replace function public.perfil_de_integrante(p_business uuid, p_auth_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select pp.full_name, pp.avatar_url, pp.nationality, pp.experience_since
      from public.professional_profiles pp
     where pp.user_id = p_auth_user
       and exists (select 1 from public.team_members tm where tm.business_id = p_business and tm.auth_user_id = p_auth_user)
       and (
         public.clippr_es_dueno(p_business)
         or exists (
           select 1 from public.team_members yo
            where yo.business_id = p_business and yo.auth_user_id = auth.uid()
              and lower(coalesce(yo.status, 'active')) = 'active'
              and yo.role in ('admin_general', 'socio', 'admin_local')
         )
       )
  ) x
$$;
revoke all on function public.perfil_de_integrante(uuid, uuid) from public, anon;
grant execute on function public.perfil_de_integrante(uuid, uuid) to authenticated;
