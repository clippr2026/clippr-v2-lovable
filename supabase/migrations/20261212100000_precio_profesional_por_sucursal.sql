-- resolve_employee_service_pricing: los precios/duración propios de cada profesional se leen de la sucursal indicada.
-- Para la principal no cambia nada; si la sucursal secundaria no tiene dato propio, cae al del negocio (como hasta ahora).
CREATE OR REPLACE FUNCTION public.resolve_employee_service_pricing(p_business_id uuid, p_employee_id uuid, p_service_id uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(service_name text, price numeric, duration_min integer, enabled boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_name text;
  v_price numeric;
  v_duration int;
  v_employee_overrides jsonb;
  v_override_cfg jsonb;
  v_enabled boolean;
  v_override_price numeric;
  v_override_duration int;
begin
  select s.name, coalesce(s.price, 0), coalesce(s.duration_min, 30)
    into v_name, v_price, v_duration
  from public.price_catalog s
  where s.id = p_service_id
    and s.business_id = p_business_id
    and coalesce(s.active, true) = true
    and (p_branch_id is null or s.branch_id is null or s.branch_id = p_branch_id)
  limit 1;

  if v_name is null then
    return;
  end if;

  -- Cada sucursal tiene sus propios precios por profesional: la secundaria usa branch_settings; la principal, business_settings.
  select coalesce(
           (select bs.schedule -> '_employeeServiceOverrides' -> p_employee_id::text
              from public.branch_settings bs
             where bs.business_id = p_business_id and bs.branch_id = p_branch_id
               and p_branch_id is distinct from public._sucursal_principal(p_business_id)),
           (select b2.schedule -> '_employeeServiceOverrides' -> p_employee_id::text
              from public.business_settings b2
             where b2.business_id = p_business_id))
    into v_employee_overrides;

  v_override_cfg := v_employee_overrides -> p_service_id::text;

  -- "Ofrece este servicio" (Configuración → Equipo) — sin configuración
  -- guardada = lo ofrece, igual criterio que isServiceOfferedByEmployee en
  -- service-pricing.ts (solo un enabled:false explícito lo saca).
  v_enabled := coalesce((v_override_cfg ->> 'enabled')::boolean, true);

  -- Precio propio del profesional: useStandardPrice explícitamente false +
  -- valor numérico propio > 0 — mismo criterio que resolveServicePricing.
  if v_override_cfg is not null
     and (v_override_cfg ->> 'useStandardPrice') = 'false'
     and (v_override_cfg ->> 'price') ~ '^[0-9]+(\.[0-9]+)?$'
  then
    v_override_price := (v_override_cfg ->> 'price')::numeric;
    if v_override_price is not null and v_override_price > 0 then
      v_price := v_override_price;
    end if;
  end if;

  -- Duración propia del profesional: mismo criterio — esto es lo que
  -- create_public_booking_public_v5 dejó de hacer, causa real del bug de
  -- "turnos de 40 min para profesionales configurados en 60".
  if v_override_cfg is not null
     and (v_override_cfg ->> 'useStandardDuration') = 'false'
     and (v_override_cfg ->> 'duration_min') ~ '^[0-9]+$'
  then
    v_override_duration := (v_override_cfg ->> 'duration_min')::int;
    if v_override_duration is not null and v_override_duration > 0 then
      v_duration := v_override_duration;
    end if;
  end if;

  return query select v_name, v_price, v_duration, v_enabled;
end;
$function$;
