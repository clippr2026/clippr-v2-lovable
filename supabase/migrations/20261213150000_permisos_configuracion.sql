-- Permiso «Configuración» respetado también en el servidor (pedido del dueño 13/12/2026), para todos los negocios.
--
-- Problema: el menú ocultaba Configuración a quien no tenía el permiso, pero la base dejaba que cualquier
-- integrante (salvo el profesional) guardara la configuración del negocio y de su sucursal, cambiara precios y
-- productos de su sucursal o creara y editara sucursales, escribiendo directo a la base.
--
-- Solución: lo que es configuración solo lo cambia el propietario, la administración general o quien tenga
-- el permiso «Configuración» en Equipo (exactamente lo que dice su ficha). Se mantiene abierto, como hoy, lo que
-- la operación diaria guarda en esos mismos lugares, cada cosa con su propio permiso:
--   · Caja (permiso Caja): ventas pendientes (_pendingWalkInSales), sesión de caja (_cajaSession) y el stock de
--     productos (ventas, ingresos y retiros desde Caja/Inventario).
--   · Agenda (permiso Agenda): mover un descanso de un profesional (_employeeSpecialDates).
--   · Inicio (permiso Inicio): el anuncio de 24 horas (_branding.profile_note, _active, _at).
-- Las funciones del servidor (SECURITY DEFINER) y el panel de Supabase no se ven afectados: tienen sus propios controles.
-- No cambia datos ni otras reglas de negocio.

-- ¿Quien llama tiene ese permiso en ese negocio? Propietario y administración general: siempre.
create or replace function public.clippr_tiene_permiso(p_business uuid, p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.clippr_es_dueno(p_business) or exists (
    select 1 from public.team_members tm
     where tm.business_id = p_business and tm.auth_user_id = auth.uid()
       and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
       and (tm.role = 'admin_general' or (tm.role <> 'profesional' and tm.permissions ->> p_permiso = 'true'))
  )
$$;
revoke all on function public.clippr_tiene_permiso(uuid, text) from public, anon;
grant execute on function public.clippr_tiene_permiso(uuid, text) to authenticated;

-- La configuración sin los datos de la operación diaria que se indican (para comparar si cambió otra cosa).
create or replace function public._config_sin(p_schedule jsonb, p_claves text[], p_anuncio boolean)
returns jsonb
language plpgsql
immutable
as $$
declare
  v jsonb := coalesce(p_schedule, '{}'::jsonb);
  v_brand jsonb;
begin
  if jsonb_typeof(v) <> 'object' then
    return case when v = '[]'::jsonb then '{}'::jsonb else v end;
  end if;
  v := v - p_claves;
  if p_anuncio and jsonb_typeof(v -> '_branding') = 'object' then
    v_brand := (v -> '_branding') - array['profile_note', 'profile_note_active', 'profile_note_at'];
    v := case when v_brand = '{}'::jsonb then v - '_branding' else jsonb_set(v, '{_branding}', v_brand) end;
  end if;
  return v;
end $$;

-- Control de business_settings y branch_settings. Los disparadores no son SECURITY DEFINER: así current_user es quien
-- escribe (anon/authenticated) y las funciones del servidor quedan afuera, como en clippr_proteger_ajustes.
-- Complementan a clippr_proteger_ajustes / clippr_proteger_catalogo (que limitan al profesional) para el resto del equipo.
create or replace function public._proteger_configuracion()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_old jsonb;
  v_libres text[] := '{}';
  v_anuncio boolean;
  v_existe boolean;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if public.clippr_tiene_permiso(new.business_id, 'configuracion') then return new; end if;

  if tg_op = 'INSERT' then
    -- Un «upsert» sobre una fila que ya existe se controla en el UPDATE que le sigue.
    if tg_table_name = 'business_settings' then
      select true into v_existe from public.business_settings where business_id = new.business_id;
    else
      select true into v_existe from public.branch_settings where business_id = new.business_id and branch_id = new.branch_id;
    end if;
    if coalesce(v_existe, false) then return new; end if;
    v_old := '{}'::jsonb;
  else
    -- Fuera de schedule no hay nada de la operación diaria.
    if (to_jsonb(new) - 'schedule' - 'updated_at') is distinct from (to_jsonb(old) - 'schedule' - 'updated_at') then
      raise exception 'sin_permiso_configuracion' using errcode = '42501';
    end if;
    v_old := old.schedule;
  end if;

  if public.clippr_tiene_permiso(new.business_id, 'caja_cobro') then
    v_libres := v_libres || array['_pendingWalkInSales', '_cajaSession'];
  end if;
  if public.clippr_tiene_permiso(new.business_id, 'agenda') then
    v_libres := v_libres || array['_employeeSpecialDates'];
  end if;
  v_anuncio := public.clippr_tiene_permiso(new.business_id, 'dashboard');

  if public._config_sin(new.schedule, v_libres, v_anuncio) is distinct from public._config_sin(v_old, v_libres, v_anuncio) then
    raise exception 'sin_permiso_configuracion' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists proteger_configuracion on public.business_settings;
create trigger proteger_configuracion before insert or update on public.business_settings
  for each row execute function public._proteger_configuracion();
drop trigger if exists proteger_configuracion on public.branch_settings;
create trigger proteger_configuracion before insert or update on public.branch_settings
  for each row execute function public._proteger_configuracion();

-- Servicios y productos: crearlos, cambiarlos o darlos de baja es Configuración; el stock lo mueve también Caja.
create or replace function public._proteger_catalogo_configuracion()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_biz uuid := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
begin
  if current_user not in ('anon', 'authenticated') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if public.clippr_tiene_permiso(v_biz, 'configuracion') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and public.clippr_tiene_permiso(v_biz, 'caja_cobro')
     and (to_jsonb(new) - 'stock') = (to_jsonb(old) - 'stock') then
    return new;
  end if;
  raise exception 'sin_permiso_configuracion' using errcode = '42501';
end $$;

drop trigger if exists proteger_catalogo_configuracion on public.price_catalog;
create trigger proteger_catalogo_configuracion before insert or update or delete on public.price_catalog
  for each row execute function public._proteger_catalogo_configuracion();

-- Sucursales: crearlas, editarlas o desactivarlas es Configuración.
create or replace function public._proteger_sucursales()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if public.clippr_tiene_permiso(case when tg_op = 'DELETE' then old.business_id else new.business_id end, 'configuracion') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'sin_permiso_configuracion' using errcode = '42501';
end $$;

drop trigger if exists proteger_sucursales on public.branches;
create trigger proteger_sucursales before insert or update or delete on public.branches
  for each row execute function public._proteger_sucursales();

-- Crear una sucursal desde Configuración (socio o administración con el permiso): hasta ahora solo funcionaba para
-- el propietario, porque la guardia de sucursales frenaba la configuración inicial que arma el servidor para la
-- sucursal nueva (todavía sin integrantes asignados). Se deja pasar solo esa configuración inicial, de esa sucursal.
CREATE OR REPLACE FUNCTION public._guardia_sucursal_operacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_nueva uuid;
  v_vieja uuid;
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    v_business := old.business_id; v_vieja := old.branch_id;
  else
    v_business := new.business_id; v_nueva := new.branch_id;
    if tg_op = 'UPDATE' then v_vieja := old.branch_id; end if;
  end if;
  -- Alta de una sucursal: la configuración y las finanzas iniciales que arma el servidor (_sucursal_config_vacia)
  -- para ESA sucursal nueva no son una escritura del integrante, que todavía no la tiene asignada.
  if pg_trigger_depth() > 1 and current_setting('clippr.alta_sucursal', true) = v_nueva::text then
    return coalesce(new, old);
  end if;
  -- Solo para integrantes del negocio; el resto lo resuelven las funciones y políticas de siempre.
  if not public.user_is_business_member(v_business)
     and not exists (select 1 from public.profiles pr where pr.id = v_uid and pr.business_id = v_business) then
    return coalesce(new, old);
  end if;
  if (v_nueva is not null and not public.user_can_access_branch(v_business, v_nueva))
     or (v_vieja is not null and v_vieja is distinct from v_nueva and not public.user_can_access_branch(v_business, v_vieja)) then
    raise exception 'No tenés acceso a esta sucursal.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public._sucursal_config_vacia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_base jsonb;
begin
  if not coalesce(new.is_principal, false) then
    perform set_config('clippr.alta_sucursal', new.id::text, true);
    select jsonb_strip_nulls(jsonb_build_object('_caja', schedule->'_caja', '_settings', schedule->'_settings'))
      into v_base from public.business_settings where business_id = new.business_id;
    insert into public.branch_settings (business_id, branch_id, schedule)
    values (new.business_id, new.id,
            coalesce(v_base, '{}'::jsonb) || jsonb_build_object('_publicSiteStatus', jsonb_build_object('maintenance', true)))
    on conflict (business_id, branch_id) do nothing;

    insert into public.finance_settings (business_id, branch_id, start_date, reserve_target_months, reserve_amount)
    select f.business_id, new.id, (now() at time zone 'America/Argentina/Buenos_Aires')::date, f.reserve_target_months, 0
      from public.finance_settings f
     where f.business_id = new.business_id and f.branch_id = public._sucursal_principal(new.business_id)
    on conflict do nothing;
    perform set_config('clippr.alta_sucursal', '', true);
  end if;
  return new;
end $function$;

-- Reversión:
--   drop trigger proteger_configuracion on public.business_settings; drop trigger proteger_configuracion on public.branch_settings;
--   drop trigger proteger_catalogo_configuracion on public.price_catalog; drop trigger proteger_sucursales on public.branches;
--   drop function public._proteger_configuracion(); drop function public._proteger_catalogo_configuracion(); drop function public._proteger_sucursales();
--   drop function public._config_sin(jsonb, text[], boolean); drop function public.clippr_tiene_permiso(uuid, text);
--   _guardia_sucursal_operacion y _sucursal_config_vacia: volver a su versión anterior (sin las líneas de clippr.alta_sucursal).
