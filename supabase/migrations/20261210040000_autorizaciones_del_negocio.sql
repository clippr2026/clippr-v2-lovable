-- Configuración → Seguridad → «Autorizaciones del negocio».
-- · Cada autorización (corregir cobros, anular ventas, usar fondos del negocio) se habilita o no con su propia
--   contraseña: la existencia de la fila en caja_authorization_codes ES el interruptor. Sin fila = protección
--   desactivada (queda así por defecto en los negocios nuevos). Las filas ya cargadas siguen vigentes.
-- · Antes, sin contraseña configurada, corregir/anular daba error; ahora se permite (protección desactivada).
-- · Nuevo tipo 'fondos' (usar fondos del negocio) y registro de actividad de esta sección, sin guardar contraseñas.
-- Para revertir: volver a crear _verify_caja_authorization_password / set_caja_authorization_password como estaban
-- (definiciones previas guardadas en el respaldo) y borrar las funciones y la tabla nuevas.

create table if not exists public.autorizaciones_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid,
  kind text not null check (kind in ('uso_fondos', 'proteccion_activada', 'proteccion_desactivada', 'contrasena_cambiada')),
  action_type text,
  concept text,
  amount numeric,
  performed_by uuid,
  performed_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists autorizaciones_log_business_idx on public.autorizaciones_log (business_id, created_at desc);
alter table public.autorizaciones_log enable row level security;
drop policy if exists autorizaciones_log_select on public.autorizaciones_log;
create policy autorizaciones_log_select on public.autorizaciones_log for select to authenticated
  using (business_id = (select p.business_id from public.profiles p where p.id = auth.uid()));
revoke all on public.autorizaciones_log from anon, authenticated;
grant select on public.autorizaciones_log to authenticated;

alter table public.caja_authorization_codes drop constraint if exists caja_authorization_codes_action_type_check;
alter table public.caja_authorization_codes add constraint caja_authorization_codes_action_type_check check (action_type in ('correction', 'void', 'fondos'));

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
    raise exception 'Contraseña de autorización incorrecta';
  end if;

  update public.caja_authorization_codes
    set failed_attempts = 0, locked_until = null
    where id = v_row.id;
end;
$function$;

create or replace function public._autorizacion_actor()
 returns table(business_id uuid, role text, nombre text)
 language sql stable security definer set search_path to 'public'
as $$
  select p.business_id, p.role, coalesce(nullif(trim(e.full_name), ''), nullif(trim(p.full_name), ''), 'Usuario')
    from public.profiles p left join public.employees e on e.id = p.employee_id
   where p.id = auth.uid()
$$;
revoke all on function public._autorizacion_actor() from public, anon, authenticated;

create or replace function public.set_caja_authorization_password(p_business_id uuid, p_action_type text, p_new_password text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_role text;
  v_caller_business uuid;
  v_nombre text;
  v_existia boolean;
begin
  if p_action_type not in ('correction', 'void', 'fondos') then
    raise exception 'Tipo de acción inválido';
  end if;

  if p_new_password is null or length(trim(p_new_password)) < 4 then
    raise exception 'La contraseña debe tener al menos 4 caracteres';
  end if;

  select a.business_id, a.role, a.nombre into v_caller_business, v_role, v_nombre from public._autorizacion_actor() a;

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  if v_role not in ('owner', 'admin_general', 'socio') then
    raise exception 'Solo el propietario o un socio puede configurar esta contraseña';
  end if;

  select exists(select 1 from public.caja_authorization_codes where business_id = p_business_id and action_type = p_action_type) into v_existia;

  insert into public.caja_authorization_codes (
    business_id, action_type, password_hash, failed_attempts, locked_until, updated_at, updated_by
  ) values (
    p_business_id, p_action_type, extensions.crypt(p_new_password, extensions.gen_salt('bf')),
    0, null, now(), auth.uid()
  )
  on conflict (business_id, action_type) do update
    set password_hash = excluded.password_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now(),
        updated_by = auth.uid();

  insert into public.autorizaciones_log (business_id, kind, action_type, performed_by, performed_by_name)
  values (p_business_id, case when v_existia then 'contrasena_cambiada' else 'proteccion_activada' end, p_action_type, auth.uid(), v_nombre);
end;
$function$;

create or replace function public.disable_caja_authorization(p_business_id uuid, p_action_type text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_role text;
  v_caller_business uuid;
  v_nombre text;
begin
  if p_action_type not in ('correction', 'void', 'fondos') then
    raise exception 'Tipo de acción inválido';
  end if;
  select a.business_id, a.role, a.nombre into v_caller_business, v_role, v_nombre from public._autorizacion_actor() a;
  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;
  if v_role not in ('owner', 'admin_general', 'socio') then
    raise exception 'Solo el propietario o un socio puede desactivar esta protección';
  end if;
  delete from public.caja_authorization_codes where business_id = p_business_id and action_type = p_action_type;
  if found then
    insert into public.autorizaciones_log (business_id, kind, action_type, performed_by, performed_by_name)
    values (p_business_id, 'proteccion_desactivada', p_action_type, auth.uid(), v_nombre);
  end if;
end;
$function$;

-- Se llama ANTES de registrar un gasto, adelanto, liquidación u otro pago con origen «Fondos del negocio».
-- Con la protección habilitada exige la contraseña (valida acá, antes de tocar saldos); siempre deja el registro.
create or replace function public.usar_fondos_negocio_v1(p_business_id uuid, p_password text, p_concept text, p_amount numeric, p_branch uuid default null)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_caller_business uuid;
  v_nombre text;
begin
  select a.business_id, a.nombre into v_caller_business, v_nombre from public._autorizacion_actor() a;
  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;
  perform public._verify_caja_authorization_password(p_business_id, 'fondos', p_password);
  insert into public.autorizaciones_log (business_id, branch_id, kind, action_type, concept, amount, performed_by, performed_by_name)
  values (p_business_id, p_branch, 'uso_fondos', 'fondos', left(coalesce(nullif(trim(p_concept), ''), 'Pago con fondos del negocio'), 120), p_amount, auth.uid(), v_nombre);
end;
$function$;

revoke all on function public.disable_caja_authorization(uuid, text), public.usar_fondos_negocio_v1(uuid, text, text, numeric, uuid) from public, anon;
grant execute on function public.disable_caja_authorization(uuid, text), public.usar_fondos_negocio_v1(uuid, text, text, numeric, uuid) to authenticated;

-- «Revertir aprobación de seña» usa esta variante de la verificación: sin contraseña configurada también es protección desactivada.
create or replace function public._caja_autorizacion_check_v1(p_business_id uuid, p_action_type text, p_password text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_row public.caja_authorization_codes;
begin
  select * into v_row from public.caja_authorization_codes
  where business_id = p_business_id and action_type = p_action_type
  for update;
  if not found then
    return 'ok';
  end if;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return 'bloqueada';
  end if;
  if p_password is null or extensions.crypt(p_password, v_row.password_hash) is distinct from v_row.password_hash then
    update public.caja_authorization_codes
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + make_interval(mins => 15) else locked_until end
     where id = v_row.id;
    return 'incorrecta';
  end if;
  update public.caja_authorization_codes set failed_attempts = 0, locked_until = null where id = v_row.id;
  return 'ok';
end;
$function$;
