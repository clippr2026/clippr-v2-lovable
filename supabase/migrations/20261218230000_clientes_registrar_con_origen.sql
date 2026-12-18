-- Agenda (y toda alta interna de clientes): «¿Cómo nos conoció?» opcional, igual que el correo.
-- clientes_registrar_v2 = clientes_registrar_v1 + origen (id del canal de acquisition-channels.ts) y texto de «Otro».
-- En una ficha existente solo completa el origen si estaba vacío. Mismos permisos y controles de teléfono que v1.
-- Vale para todo negocio, sucursal y rol. Revertir: drop function clientes_registrar_v2 (la app vuelve a v1).
CREATE OR REPLACE FUNCTION public.clientes_registrar_v2(p_business uuid, p_branch uuid, p_nombre text, p_telefono text, p_email text DEFAULT NULL::text, p_nacimiento date DEFAULT NULL::date, p_notas text DEFAULT NULL::text, p_origen text DEFAULT NULL::text, p_origen_otro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_nombre text;
  v_origen text := nullif(left(btrim(coalesce(p_origen, '')), 40), '');
  v_otro text := case when nullif(left(btrim(coalesce(p_origen, '')), 40), '') = 'otro' then nullif(left(btrim(coalesce(p_origen_otro, '')), 80), '') end;
begin
  if p_branch is not null and not exists (select 1 from public.branches b where b.id = p_branch and b.business_id = p_business) then
    raise exception 'sucursal_invalida';
  end if;
  if not public._clientes_puede_registrar(p_business, p_branch) then
    raise exception 'sin_permiso_registrar_clientes';
  end if;
  -- Teléfono real: de 8 a 15 números y no de relleno (si no, se reconocería la ficha de otro cliente con el mismo número falso).
  if nullif(btrim(coalesce(p_telefono, '')), '') is not null then
    if length(regexp_replace(p_telefono, '\D', '', 'g')) not between 8 and 15 then
      raise exception 'El teléfono tiene que tener entre 8 y 15 números.' using errcode = 'P0001';
    end if;
    if public._telefono_de_relleno(p_telefono) then
      raise exception 'Ingresá un número de teléfono real (no se aceptan números como 1111111111 o 12345678).' using errcode = 'P0001';
    end if;
  end if;
  perform public._bloquear_alta_cliente(p_business, p_telefono);
  select x.id, x.full_name into v_id, v_nombre from public.clientes_por_telefono_v1(p_business, p_telefono) x;
  if v_id is not null then
    -- Ficha existente: «cómo nos conoció» solo se completa si estaba vacío (nunca se pisa).
    if v_origen is not null then
      update public.clients set acquisition_source = v_origen, acquisition_source_custom = v_otro, acquisition_captured_at = now()
      where id = v_id and acquisition_source is null;
    end if;
    return jsonb_build_object('id', v_id, 'existente', true, 'full_name', v_nombre);
  end if;
  insert into public.clients (business_id, branch_id, full_name, phone, email, birth_date, notes, acquisition_source, acquisition_source_custom, acquisition_captured_at)
  values (p_business, p_branch, nullif(btrim(coalesce(p_nombre, '')), ''), nullif(btrim(coalesce(p_telefono, '')), ''),
          case when btrim(coalesce(p_email, '')) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then btrim(p_email) end,
          p_nacimiento, nullif(btrim(coalesce(p_notas, '')), ''), v_origen, v_otro, case when v_origen is not null then now() end)
  returning clients.id into v_id;
  return jsonb_build_object('id', v_id, 'existente', false, 'full_name', nullif(btrim(coalesce(p_nombre, '')), ''));
end $function$;

revoke all on function public.clientes_registrar_v2(uuid, uuid, text, text, text, date, text, text, text) from public, anon;
grant execute on function public.clientes_registrar_v2(uuid, uuid, text, text, text, date, text, text, text) to authenticated;
