-- Agenda: si el cliente elegido no tiene un teléfono real (vacío, de relleno como 1111111111, o con menos de 8 o más de
-- 15 números), se pide el número real al agendar y se guarda en su ficha. Vale para todo negocio, sucursal y rol que
-- pueda agendar; el profesional no ve el teléfono del cliente, solo sabe que falta.
-- Revertir: drop de las 3 funciones.
create or replace function public._telefono_invalido(p text)
returns boolean language sql immutable set search_path to 'public' as $f$
  select nullif(btrim(coalesce(p, '')), '') is null
      or length(regexp_replace(p, '\D', '', 'g')) not between 8 and 15
      or public._telefono_de_relleno(p)
$f$;

create or replace function public.clientes_telefono_falta_v1(p_business uuid, p_client uuid)
returns boolean language sql stable security definer set search_path to 'public' as $f$
  select public._telefono_invalido(c.phone)
  from public.clients c
  where c.id = p_client and c.business_id = p_business and not coalesce(c.es_generico, false)
    and public._clientes_acceso(p_business) is not null
$f$;

create or replace function public.clientes_completar_telefono_v1(p_business uuid, p_client uuid, p_telefono text)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare v_c public.clients;
begin
  select * into v_c from public.clients where id = p_client and business_id = p_business;
  if v_c.id is null then raise exception 'Cliente no encontrado.' using errcode = 'P0001'; end if;
  if not public._clientes_puede_registrar(p_business, v_c.branch_id) then
    raise exception 'Tu rol no tiene permiso para cargar el teléfono del cliente.' using errcode = 'P0001';
  end if;
  -- Solo completa: un teléfono real ya guardado no se cambia desde acá.
  if not public._telefono_invalido(v_c.phone) then return; end if;
  if public._telefono_invalido(p_telefono) then
    raise exception 'Ingresá un número de teléfono real (de 8 a 15 números, no como 1111111111).' using errcode = 'P0001';
  end if;
  perform public._bloquear_alta_cliente(p_business, p_telefono);
  if exists (select 1 from public.clientes_por_telefono_v1(p_business, p_telefono, p_client)) then
    raise exception 'Ese teléfono ya está en otra ficha del negocio. Buscá al cliente por ese número.' using errcode = 'P0001';
  end if;
  update public.clients set phone = btrim(p_telefono) where id = p_client;
end $f$;

revoke all on function public._telefono_invalido(text) from public, anon;
revoke all on function public.clientes_telefono_falta_v1(uuid, uuid) from public, anon;
revoke all on function public.clientes_completar_telefono_v1(uuid, uuid, text) from public, anon;
grant execute on function public.clientes_telefono_falta_v1(uuid, uuid) to authenticated;
grant execute on function public.clientes_completar_telefono_v1(uuid, uuid, text) to authenticated;
