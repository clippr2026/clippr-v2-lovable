-- Un profesional ya no puede cambiar los ajustes del negocio ni el catálogo desde fuera de la app.
-- Solo afecta a las escrituras directas (anon/authenticated); las funciones del servidor siguen igual.
begin;

-- ¿Quien está conectado tiene acceso limitado en este negocio? (no es dueño, ni administra, ni tiene «Configuración»)
create or replace function public.clippr_acceso_limitado(p_business uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  with mios as (
    select tm.* from public.team_members tm
    where tm.business_id = p_business
      and (tm.auth_user_id = auth.uid()
        or (nullif(auth.email(), '') is not null and lower(coalesce(tm.email, '')) = lower(auth.email())))
  )
  select not (
    public.clippr_es_dueno(p_business)
    or exists (select 1 from mios m
               where lower(coalesce(m.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
                 and (m.role <> 'profesional' or m.permissions ->> 'configuracion' = 'true'))
    -- Negocios antiguos sin propietario cargado: vale el vínculo del perfil.
    or (not exists (select 1 from mios)
        and exists (select 1 from public.businesses b where b.id = p_business and b.owner_id is null)
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.business_id = p_business
                    and p.role is distinct from 'profesional'))
  )
$f$;

-- Permiso puntual y perfil profesional de quien está conectado.
create or replace function public.clippr_mi_permiso(p_business uuid, p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from public.team_members tm
    where tm.business_id = p_business and tm.auth_user_id = auth.uid()
      and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
      and tm.permissions ->> p_clave = 'true')
$f$;

create or replace function public.clippr_mi_perfil(p_business uuid)
returns uuid language sql stable security definer set search_path to 'public' as $f$
  select coalesce(tm.professional_id, p.employee_id)
    from public.team_members tm
    left join public.profiles p on p.id = tm.auth_user_id and p.business_id = tm.business_id
   where tm.business_id = p_business and tm.auth_user_id = auth.uid()
     and lower(coalesce(tm.status, 'active')) not in ('suspended', 'deleted', 'removed', 'inactive', 'blocked')
   limit 1
$f$;

-- Ajustes: con acceso limitado solo se puede tocar lo que usa la operación diaria.
create or replace function public.clippr_proteger_ajustes()
returns trigger language plpgsql set search_path to 'public' as $f$
declare
  negocio uuid;
  yo text;
  libres text[] := array[]::text[];
  viejo jsonb;
  nuevo jsonb;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then negocio := old.business_id; else negocio := new.business_id; end if;
  if not public.clippr_acceso_limitado(negocio) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Al guardar sobre una fila existente primero pasa por acá: la revisión se hace en la actualización.
    if exists (select 1 from public.business_settings b where b.business_id = negocio) then return new; end if;
    raise exception 'ajustes_sin_permiso' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then raise exception 'ajustes_sin_permiso' using errcode = '42501'; end if;

  if (to_jsonb(new) - 'schedule' - 'updated_at') is distinct from (to_jsonb(old) - 'schedule' - 'updated_at') then
    raise exception 'ajustes_sin_permiso' using errcode = '42501';
  end if;
  viejo := coalesce(old.schedule, '{}'::jsonb);
  nuevo := coalesce(new.schedule, '{}'::jsonb);
  yo := public.clippr_mi_perfil(negocio)::text;

  if public.clippr_mi_permiso(negocio, 'caja_cobro') then
    libres := libres || array['_cajaSession', '_pendingWalkInSales'];
  elsif (viejo -> '_pendingWalkInSales') is distinct from (nuevo -> '_pendingWalkInSales') then
    -- Enviar a caja: solo se pueden agregar o quitar ventas propias.
    if exists (
      with a as (select e from jsonb_array_elements(coalesce(viejo -> '_pendingWalkInSales', '[]'::jsonb)) e),
           b as (select e from jsonb_array_elements(coalesce(nuevo -> '_pendingWalkInSales', '[]'::jsonb)) e),
           cambios as ((select e from a except all select e from b) union all (select e from b except all select e from a))
      select 1 from cambios where yo is null or (e ->> 'employee_id') is distinct from yo
    ) then raise exception 'ajustes_sin_permiso' using errcode = '42501'; end if;
    libres := libres || array['_pendingWalkInSales'];
  end if;

  if public.clippr_mi_permiso(negocio, 'agenda') then
    libres := libres || array['_employeeSpecialDates'];
  elsif (viejo -> '_employeeSpecialDates') is distinct from (nuevo -> '_employeeSpecialDates') then
    -- «Cambiar su horario»: solo sus propias fechas y solo con el permiso.
    if yo is null
       or (viejo -> '_employeeScheduleEdit' ->> yo) is distinct from 'true'
       or (coalesce(viejo -> '_employeeSpecialDates', '{}'::jsonb) - yo)
          is distinct from (coalesce(nuevo -> '_employeeSpecialDates', '{}'::jsonb) - yo) then
      raise exception 'ajustes_sin_permiso' using errcode = '42501';
    end if;
    libres := libres || array['_employeeSpecialDates'];
  end if;

  if (viejo - libres) is distinct from (nuevo - libres) then
    raise exception 'ajustes_sin_permiso' using errcode = '42501';
  end if;
  return new;
end
$f$;

drop trigger if exists trg_business_settings_proteger on public.business_settings;
create trigger trg_business_settings_proteger before insert or update or delete on public.business_settings
  for each row execute function public.clippr_proteger_ajustes();

-- Catálogo (precios y productos): con acceso limitado y permiso de caja, solo el stock.
create or replace function public.clippr_proteger_catalogo()
returns trigger language plpgsql set search_path to 'public' as $f$
declare
  negocio uuid;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then negocio := old.business_id; else negocio := new.business_id; end if;
  if not public.clippr_acceso_limitado(negocio) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and public.clippr_mi_permiso(negocio, 'caja_cobro')
     and (to_jsonb(new) - 'stock') = (to_jsonb(old) - 'stock') then
    return new;
  end if;
  raise exception 'catalogo_sin_permiso' using errcode = '42501';
end
$f$;

drop trigger if exists trg_price_catalog_proteger on public.price_catalog;
create trigger trg_price_catalog_proteger before insert or update or delete on public.price_catalog
  for each row execute function public.clippr_proteger_catalogo();

grant execute on function public.clippr_acceso_limitado(uuid), public.clippr_mi_permiso(uuid, text), public.clippr_mi_perfil(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
