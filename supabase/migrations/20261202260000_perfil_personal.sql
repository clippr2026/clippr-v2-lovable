-- Perfil personal para todas las cuentas, independiente del perfil profesional.
-- La fila de professional_profiles guarda nombre y foto de la persona; la nueva marca es_profesional dice si además
-- tiene perfil profesional (descripción, especialidades, portafolio). Las filas que ya existen son profesionales
-- (true); quien solo completa sus datos personales queda con false. Tener perfil personal no es atender clientes.

alter table public.professional_profiles add column if not exists es_profesional boolean not null default true;

-- Solo cuentan como «con perfil profesional» las que lo son de verdad.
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
     and exists (select 1 from public.professional_profiles pp where pp.user_id = tm.auth_user_id and pp.es_profesional);
$$;

create or replace function public.perfil_de_integrante(p_business uuid, p_auth_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select pp.full_name, pp.avatar_url, pp.nationality, pp.experience_since
      from public.professional_profiles pp
     where pp.user_id = p_auth_user and pp.es_profesional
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

-- Nombre y foto de las personas del equipo (para las tarjetas de Equipo y Editar integrante). Solo para el
-- propietario o un acceso de administración activo, y solo de ese negocio. No incluye datos privados.
create or replace function public.equipo_perfiles(p_business uuid)
returns table (auth_user_id uuid, full_name text, avatar_url text, es_profesional boolean)
language sql stable security definer set search_path = public as $$
  select pp.user_id, pp.full_name::text, pp.avatar_url::text, pp.es_profesional
    from public.professional_profiles pp
   where pp.user_id in (select tm.auth_user_id from public.team_members tm where tm.business_id = p_business and tm.auth_user_id is not null)
     and (
       public.clippr_es_dueno(p_business)
       or exists (
         select 1 from public.team_members yo
          where yo.business_id = p_business and yo.auth_user_id = auth.uid()
            and lower(coalesce(yo.status, 'active')) = 'active'
            and yo.role in ('admin_general', 'socio', 'admin_local')
       )
     );
$$;
revoke all on function public.equipo_perfiles(uuid) from public, anon;
grant execute on function public.equipo_perfiles(uuid) to authenticated;
