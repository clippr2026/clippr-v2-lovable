-- Seguridad: una sola clave de autorización para corregir cobros, anular ventas y usar fondos, con un interruptor por
-- operación. Lo que ya está configurado sigue funcionando igual hasta que el propietario guarde la clave única.
-- No toca cobros, ventas, comisiones ni saldos.

create table if not exists public.negocio_clave_autorizacion (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.negocio_clave_autorizacion enable row level security;
revoke all on public.negocio_clave_autorizacion from public, anon, authenticated;

-- Intentos de confirmar la identidad (contraseña de la cuenta), por persona.
create table if not exists public.seguridad_intentos (
  user_id uuid primary key,
  fallidos integer not null default 0,
  bloqueado_hasta timestamptz
);
alter table public.seguridad_intentos enable row level security;
revoke all on public.seguridad_intentos from public, anon, authenticated;

-- El historial y las claves son solo del servidor: desde la app no se pueden modificar ni vaciar.
revoke insert, update, delete, truncate, references, trigger on public.payment_authorization_log, public.autorizaciones_log from anon, authenticated;
revoke all on public.caja_authorization_codes from anon, authenticated;

-- Confirma quién es: compara con la contraseña de la cuenta. Devuelve el estado (sin error) para que cuenten los intentos.
create or replace function public._seguridad_identidad(p_contrasena text)
 returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_hash text; v_i seguridad_intentos;
begin
  if auth.uid() is null then return 'identidad'; end if;
  insert into seguridad_intentos (user_id) values (auth.uid()) on conflict do nothing;
  select * into v_i from seguridad_intentos where user_id = auth.uid() for update;
  if v_i.bloqueado_hasta > now() then return 'bloqueada'; end if;
  select encrypted_password into v_hash from auth.users where id = auth.uid();
  if coalesce(v_hash, '') = '' or coalesce(p_contrasena, '') = '' or extensions.crypt(p_contrasena, v_hash) is distinct from v_hash then
    update seguridad_intentos
       set fallidos = case when fallidos + 1 >= 5 then 0 else fallidos + 1 end,
           bloqueado_hasta = case when fallidos + 1 >= 5 then now() + interval '15 minutes' end
     where user_id = auth.uid();
    return 'identidad';
  end if;
  update seguridad_intentos set fallidos = 0, bloqueado_hasta = null where user_id = auth.uid();
  return 'ok';
end $$;
revoke all on function public._seguridad_identidad(text) from public, anon, authenticated;

create or replace function public.seguridad_estado_v1(p_business uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'Solo el propietario puede ver esta configuración'; end if;
  return jsonb_build_object(
    'clave', exists (select 1 from negocio_clave_autorizacion where business_id = p_business),
    'actualizada', (select updated_at from negocio_clave_autorizacion where business_id = p_business),
    'correction', exists (select 1 from caja_authorization_codes where business_id = p_business and action_type = 'correction'),
    'void', exists (select 1 from caja_authorization_codes where business_id = p_business and action_type = 'void'),
    'fondos', exists (select 1 from caja_authorization_codes where business_id = p_business and action_type = 'fondos'));
end $$;
revoke all on function public.seguridad_estado_v1(uuid) from public, anon;
grant execute on function public.seguridad_estado_v1(uuid) to authenticated;

-- Crea o cambia la clave única: pasa a valer para todas las operaciones protegidas. Si no había ninguna, protege las tres.
create or replace function public.seguridad_guardar_clave_v1(p_business uuid, p_clave text, p_contrasena text)
 returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_r text; v_hash text; v_nombre text; v_nueva boolean; r record;
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'Solo el propietario puede cambiar la clave'; end if;
  if length(trim(coalesce(p_clave, ''))) < 4 then raise exception 'La clave debe tener al menos 4 caracteres'; end if;
  v_r := public._seguridad_identidad(p_contrasena);
  if v_r <> 'ok' then return v_r; end if;
  if p_clave = p_contrasena then return 'igual'; end if;
  select nombre into v_nombre from public._autorizacion_actor();
  v_hash := extensions.crypt(p_clave, extensions.gen_salt('bf', 10));
  v_nueva := not exists (select 1 from negocio_clave_autorizacion where business_id = p_business);
  insert into negocio_clave_autorizacion (business_id, password_hash, updated_by) values (p_business, v_hash, auth.uid())
  on conflict (business_id) do update set password_hash = excluded.password_hash, updated_at = now(), updated_by = excluded.updated_by;
  insert into autorizaciones_log (business_id, kind, performed_by, performed_by_name) values (p_business, 'contrasena_cambiada', auth.uid(), v_nombre);
  if v_nueva and not exists (select 1 from caja_authorization_codes where business_id = p_business) then
    for r in select unnest(array['correction', 'void', 'fondos']) as accion loop
      insert into caja_authorization_codes (business_id, action_type, password_hash, updated_by) values (p_business, r.accion, v_hash, auth.uid());
      insert into autorizaciones_log (business_id, kind, action_type, performed_by, performed_by_name) values (p_business, 'proteccion_activada', r.accion, auth.uid(), v_nombre);
    end loop;
  else
    update caja_authorization_codes set password_hash = v_hash, failed_attempts = 0, locked_until = null, updated_at = now(), updated_by = auth.uid()
     where business_id = p_business;
  end if;
  return 'ok';
end $$;
revoke all on function public.seguridad_guardar_clave_v1(uuid, text, text) from public, anon;
grant execute on function public.seguridad_guardar_clave_v1(uuid, text, text) to authenticated;

-- Interruptor de cada operación. Desactivar exige la contraseña de la cuenta; activar usa la clave ya guardada.
create or replace function public.seguridad_proteccion_v1(p_business uuid, p_accion text, p_activar boolean, p_contrasena text default null)
 returns text language plpgsql security definer set search_path to 'public' as $$
declare v_r text; v_hash text; v_nombre text;
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'Solo el propietario puede cambiar la protección'; end if;
  if p_accion is null or p_accion not in ('correction', 'void', 'fondos') then raise exception 'Tipo de acción inválido'; end if;
  select nombre into v_nombre from public._autorizacion_actor();
  if p_activar then
    select password_hash into v_hash from negocio_clave_autorizacion where business_id = p_business;
    if v_hash is null then return 'sin_clave'; end if;
    insert into caja_authorization_codes (business_id, action_type, password_hash, updated_by) values (p_business, p_accion, v_hash, auth.uid())
    on conflict (business_id, action_type) do nothing;
    if not found then return 'ok'; end if;
  else
    v_r := public._seguridad_identidad(p_contrasena);
    if v_r <> 'ok' then return v_r; end if;
    delete from caja_authorization_codes where business_id = p_business and action_type = p_accion;
    if not found then return 'ok'; end if;
  end if;
  insert into autorizaciones_log (business_id, kind, action_type, performed_by, performed_by_name)
  values (p_business, case when p_activar then 'proteccion_activada' else 'proteccion_desactivada' end, p_accion, auth.uid(), v_nombre);
  return 'ok';
end $$;
revoke all on function public.seguridad_proteccion_v1(uuid, text, boolean, text) from public, anon;
grant execute on function public.seguridad_proteccion_v1(uuid, text, boolean, text) to authenticated;

-- Las funciones anteriores no confirmaban la identidad en el servidor: dejan de estar disponibles desde la app.
revoke execute on function public.set_caja_authorization_password(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.disable_caja_authorization(uuid, text) from public, anon, authenticated;

-- La clave no reemplaza los permisos: corregir, anular, restablecer, eliminar un cobro o perdonar una deuda exige además
-- tener permiso de cobro en Caja (o ser propietario o socio), con la protección activada o no.
create or replace function public._verify_caja_authorization_password(p_business_id uuid, p_action_type text, p_password text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_row public.caja_authorization_codes;
  v_max_attempts constant int := 5;
  v_lock_minutes constant int := 15;
begin
  if p_action_type in ('correction', 'void') and auth.uid() is not null
     and not coalesce(public.exento_clave_fondos_v1(p_business_id), false)
     and not coalesce(public.clippr_mi_permiso(p_business_id, 'caja_cobro'), false) then
    raise exception 'No tenés permiso para hacer este cambio en Caja.';
  end if;

  select * into v_row
  from public.caja_authorization_codes
  where business_id = p_business_id and action_type = p_action_type
  for update;

  -- Sin contraseña configurada la protección está desactivada: no se pide nada.
  if not found then
    return;
  end if;

  if v_row.locked_until is not null and v_row.locked_until > now() then
    raise exception 'Demasiados intentos fallidos. Probá de nuevo en unos minutos.';
  end if;

  if p_password is null or extensions.crypt(p_password, v_row.password_hash) is distinct from v_row.password_hash then
    update public.caja_authorization_codes
      set failed_attempts = failed_attempts + 1,
          locked_until = case
            when failed_attempts + 1 >= v_max_attempts then now() + make_interval(mins => v_lock_minutes)
            else locked_until
          end
      where id = v_row.id;
    raise exception 'Clave de autorización incorrecta';
  end if;

  update public.caja_authorization_codes
    set failed_attempts = 0, locked_until = null
    where id = v_row.id;
end;
$function$;

notify pgrst, 'reload schema';
