-- ============================================================================
-- Rol Profesional: sin permisos administrativos (solo Mi Panel y su perfil)
-- ============================================================================
-- 1) Toda fila de team_members con rol 'profesional' se guarda solo con Mi Panel
--    (panel_profesionales); cualquier otro permiso queda en false. Vale para el alta,
--    la invitación aceptada y el cambio de rol (revoca lo anterior sin tocar perfil,
--    historial ni reseñas).
-- 2) clippr_acceso_limitado: un profesional siempre ve solo lo suyo (antes, con
--    «Configuración» encendido, veía todo el negocio).
-- Hoy ningún profesional tiene permisos administrativos guardados: no cambia datos.
-- No toca turnos, cobros, propinas, comisiones ni cajas.
--
-- Reversión:
--   drop trigger if exists trg_team_members_permisos_profesional on public.team_members;
--   drop function if exists public.clippr_permisos_de_profesional();
--   y volver clippr_acceso_limitado a la versión anterior
--   («m.role <> 'profesional' or m.permissions ->> 'configuracion' = 'true'»).
-- ============================================================================
begin;
set local lock_timeout = '5s';

create or replace function public.clippr_permisos_de_profesional()
returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if new.role = 'profesional' then
    new.permissions := coalesce(
      (select jsonb_object_agg(k, false) from jsonb_object_keys(coalesce(new.permissions, '{}'::jsonb)) k),
      '{}'::jsonb
    ) || '{"panel_profesionales": true}'::jsonb;
  end if;
  return new;
end
$f$;

drop trigger if exists trg_team_members_permisos_profesional on public.team_members;
create trigger trg_team_members_permisos_profesional
  before insert or update of role, permissions on public.team_members
  for each row execute function public.clippr_permisos_de_profesional();

create or replace function public.clippr_acceso_limitado(p_business uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with mios as (
    select tm.* from public.team_members tm
    where tm.business_id = p_business
      and (tm.auth_user_id = auth.uid()
        or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
  )
  select not (
    public.clippr_es_dueno(p_business)
    -- Un profesional siempre ve solo lo suyo: las tareas administrativas son de Socio, Encargado o Recepcionista.
    or exists (select 1 from mios m
               where lower(coalesce(m.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
                 and m.role <> 'profesional')
    -- Negocios antiguos sin propietario cargado: vale el vínculo del perfil.
    or (not exists (select 1 from mios)
        and exists (select 1 from public.businesses b where b.id = p_business and b.owner_id is null)
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.business_id = p_business
                    and p.role is distinct from 'profesional'))
  )
$function$;

notify pgrst, 'reload schema';
commit;
