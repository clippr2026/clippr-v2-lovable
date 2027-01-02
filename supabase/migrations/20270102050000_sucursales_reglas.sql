-- Reglas de sucursales, también en la base (valen para cualquier pantalla o
-- versión vieja de la app que haya quedado abierta).
--  * La principal no se archiva ni se elimina.
--  * La principal no cambia mientras haya una: la configuración de la principal
--    (horarios, precios, comisiones, página pública) vive en business_settings y
--    businesses, y la de las demás en branch_settings. Cambiar solo la marca le
--    pondría a una sucursal la configuración de la otra.
--  * Siempre queda una sucursal activa.
-- No alcanza a las funciones del servidor ni a los datos existentes.

create or replace function public._sucursal_hay_otra(p_business uuid, p_branch uuid, p_principal boolean)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.branches b
    where b.business_id = p_business and b.id <> p_branch
      and case when p_principal then b.is_principal else coalesce(b.is_active, true) end);
$$;
revoke all on function public._sucursal_hay_otra(uuid, uuid, boolean) from public, anon;
grant execute on function public._sucursal_hay_otra(uuid, uuid, boolean) to authenticated;

create or replace function public._sucursal_reglas()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.is_principal then
      raise exception 'La sucursal principal no se puede eliminar.' using errcode = 'P0001', hint = 'sucursal_principal';
    end if;
    return old;
  end if;
  if old.is_principal and not new.is_principal then
    raise exception 'Siempre tiene que haber una sucursal principal.' using errcode = 'P0001', hint = 'sucursal_principal';
  end if;
  if new.is_principal and not old.is_principal and public._sucursal_hay_otra(new.business_id, new.id, true) then
    raise exception 'Por ahora no se puede cambiar la sucursal principal.' using errcode = 'P0001', hint = 'sucursal_principal';
  end if;
  if coalesce(old.is_active, true) and not coalesce(new.is_active, true) then
    if new.is_principal then
      raise exception 'La sucursal principal no se puede archivar.' using errcode = 'P0001', hint = 'sucursal_principal';
    end if;
    if not public._sucursal_hay_otra(new.business_id, new.id, false) then
      raise exception 'Tiene que quedar al menos una sucursal activa.' using errcode = 'P0001', hint = 'sucursal_unica';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists sucursal_reglas on public.branches;
create trigger sucursal_reglas before update of is_principal, is_active or delete on public.branches
  for each row execute function public._sucursal_reglas();
