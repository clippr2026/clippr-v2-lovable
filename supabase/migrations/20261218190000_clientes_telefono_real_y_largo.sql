-- Clientes: teléfono real y con largo válido en todas las altas y cambios.
-- * Trigger de clients: además del número de relleno, rechaza teléfonos con menos de 8 o más de 15 números
--   (solo al crear o al cambiar el teléfono; las fichas existentes no se tocan).
-- * clientes_registrar_v1 (local, agenda, caja) y create_public_booking_public_v6 (reserva online) piden el número real
--   ANTES de buscar la ficha, aunque el cliente se reconozca por correo; fidelizacion_inscribir responde 'telefono'.
-- Vale para todo negocio y sucursal. Revertir: reaplicar 20261218150000 y 20261218170000.
create or replace function public._clientes_telefono_real()
returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if nullif(btrim(coalesce(new.phone, '')), '') is not null and (tg_op = 'INSERT' or new.phone is distinct from old.phone) then
    if length(regexp_replace(new.phone, '\D', '', 'g')) not between 8 and 15 then
      raise exception 'El teléfono tiene que tener entre 8 y 15 números.' using errcode = 'P0001';
    end if;
    if public._telefono_de_relleno(new.phone) then
      raise exception 'Ingresá un número de teléfono real (no se aceptan números como 1111111111 o 12345678).' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $f$;

CREATE OR REPLACE FUNCTION public.clientes_registrar_v1(p_business uuid, p_branch uuid, p_nombre text, p_telefono text, p_email text DEFAULT NULL::text, p_nacimiento date DEFAULT NULL::date, p_notas text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_nombre text;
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
    return jsonb_build_object('id', v_id, 'existente', true, 'full_name', v_nombre);
  end if;
  insert into public.clients (business_id, branch_id, full_name, phone, email, birth_date, notes)
  values (p_business, p_branch, nullif(btrim(coalesce(p_nombre, '')), ''), nullif(btrim(coalesce(p_telefono, '')), ''),
          case when btrim(coalesce(p_email, '')) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then btrim(p_email) end,
          p_nacimiento, nullif(btrim(coalesce(p_notas, '')), ''))
  returning clients.id into v_id;
  return jsonb_build_object('id', v_id, 'existente', false, 'full_name', nullif(btrim(coalesce(p_nombre, '')), ''));
end $function$;

CREATE OR REPLACE FUNCTION public.create_public_booking_public_v6(p_business_id uuid, p_service_ids text, p_employee_id uuid, p_starts_at timestamp with time zone, p_client_name text, p_client_phone text, p_client_email text, p_client_birth_date date, p_notes text, p_acquisition_source text DEFAULT NULL::text, p_acquisition_source_custom text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid, p_promotion_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_service_id uuid;
  v_service_ids uuid[];
  v_service_names text[] := '{}';
  v_total_price numeric := 0;
  v_total_duration int := 0;
  v_resolved record;
  v_client_id uuid;
  v_ends_at timestamptz;
  v_conflict_id uuid;
  v_appointment_id uuid;
  v_phone text := nullif(trim(coalesce(p_client_phone, '')), '');
  v_phone_digits text := regexp_replace(coalesce(p_client_phone, ''), '\D', '', 'g');
  v_email text := nullif(lower(trim(coalesce(p_client_email, ''))), '');
  v_name text := nullif(trim(coalesce(p_client_name, '')), '');
  v_has_employee boolean := false;
  v_matched_by_phone boolean := false;
  v_closed boolean := false;
  v_employee_visibility_map jsonb;
  v_employee_online boolean;
  -- Promoción (resuelta y validada del lado del servidor).
  v_promo jsonb;
  v_promo_valid boolean := false;
  v_discount_type text;
  v_discount_value numeric;
  v_service_category text;
  v_service_applies boolean;
  v_service_price numeric;
  v_any_discount boolean := false;
  v_client_key_phone text;
  v_client_key_email text;
  v_per_client_limit int;
  v_per_client_used int;
  v_business_tz text;
  v_local_ts timestamp;
begin
  if p_business_id is null then
    raise exception 'Falta el negocio para crear la reserva.' using errcode = 'P0001';
  end if;

  if p_employee_id is null then
    raise exception 'Falta seleccionar un profesional.' using errcode = 'P0001';
  end if;

  if v_name is null then
    raise exception 'Ingresá el nombre del cliente.' using errcode = 'P0001';
  end if;

  if v_phone is null then
    raise exception 'Ingresá el teléfono del cliente.' using errcode = 'P0001';
  end if;

  -- Datos de contacto reales: teléfono con 8 a 15 números y correo (si se carga) con "@".
  -- Evita clientes con datos de relleno ("H", ".") que después no se pueden reconocer.
  if length(v_phone_digits) < 8 or length(v_phone_digits) > 15 or v_phone ~ '[A-Za-zÁ-ÿ]' then
    raise exception 'Ingresá un teléfono válido (solo números, de 8 a 15 dígitos).' using errcode = 'P0001';
  end if;
  -- Número de relleno (1111111111, 12345678): se pide el real, aunque el cliente se reconozca por correo.
  if public._telefono_de_relleno(v_phone) then
    raise exception 'Ingresá un número de teléfono real (no se aceptan números como 1111111111 o 12345678).' using errcode = 'P0001';
  end if;

  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Ingresá un correo válido (con @).' using errcode = 'P0001';
  end if;

  -- Largo y forma de los datos de texto: sin esto entraban nombres de miles de caracteres.
  if length(v_name) > 100 or v_name !~ '[[:alpha:]]{2}' then
    raise exception 'Ingresá tu nombre y apellido reales (hasta 100 caracteres).' using errcode = 'P0001';
  end if;

  if v_email is not null and length(v_email) > 254 then
    raise exception 'Ingresá un correo válido (con @).' using errcode = 'P0001';
  end if;

  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'La nota es demasiado larga (máximo 1000 caracteres).' using errcode = 'P0001';
  end if;

  select array_agg(trim(x)::uuid)
    into v_service_ids
  from unnest(string_to_array(coalesce(p_service_ids, ''), ',')) as x
  where trim(x) <> '';

  if v_service_ids is null or array_length(v_service_ids, 1) is null then
    raise exception 'Elegí al menos un servicio.' using errcode = 'P0001';
  end if;

  -- Cierre de sucursal/negocio — sin cambios respecto a v5.
  select exists(
    select 1
    from public.public_booking_closures c
    where c.business_id = p_business_id
      and c.branch_id is not distinct from p_branch_id
      and p_starts_at::date between c.start_date and c.end_date
  ) into v_closed;

  if v_closed then
    raise exception 'El negocio está cerrado en esa fecha. Elegí otro día.' using errcode = 'P0001';
  end if;

  -- Día u horario cerrado del profesional o del negocio (la página pudo quedar abierta
  -- desde antes de que se cerrara ese día: se vuelve a revisar al guardar).
  if public._reserva_fuera_de_horario(p_business_id, p_employee_id, p_starts_at) then
    raise exception 'Ese horario ya no está disponible. Elegí otro día u horario.' using errcode = 'P0001';
  end if;

  -- Validación de sucursal del profesional — sin cambios respecto a v5.
  select exists(
    select 1
    from public.public_booking_employees e
    where e.id = p_employee_id
      and e.business_id = p_business_id
      and coalesce(e.is_active, true) = true
      and (p_branch_id is null or e.branch_id is null or e.branch_id = p_branch_id)
  ) into v_has_employee;

  if not coalesce(v_has_employee, false) then
    raise exception 'El profesional seleccionado no está disponible.' using errcode = 'P0001';
  end if;

  -- "Acepta reservas en línea" — sin cambios respecto a v5.
  select coalesce(
           jsonb_extract_path(bs.schedule, '_publicVisibility', 'employees'),
           jsonb_extract_path(bs.schedule, '_employeeOnline'),
           '{}'::jsonb
         )
    into v_employee_visibility_map
  from public.business_settings bs
  where bs.business_id = p_business_id;

  v_employee_online := coalesce(
    jsonb_extract_path_text(v_employee_visibility_map, p_employee_id::text)::boolean,
    true
  );

  if not v_employee_online then
    raise exception 'El profesional seleccionado no acepta reservas en línea.' using errcode = 'P0001';
  end if;

  -- Resuelve y valida la promoción (si se mandó una) contra branch_settings
  -- — misma fuente que Configuración → Promociones y el editor. Cualquier
  -- chequeo que no pase deja v_promo_valid en false y la reserva sigue
  -- igual, sin el descuento (nunca bloquea el turno por esto).
  if p_promotion_id is not null and p_branch_id is not null then
    select elem
      into v_promo
    from public.branch_settings bs,
         jsonb_array_elements(coalesce(bs.schedule -> '_promotions', '[]'::jsonb)) elem
    where bs.business_id = p_business_id
      and bs.branch_id = p_branch_id
      and elem ->> 'id' = p_promotion_id::text
    limit 1;

    if v_promo is not null then
      v_promo_valid := coalesce((v_promo ->> 'active')::boolean, false);
    end if;

    -- Cupo total.
    if v_promo_valid and (v_promo ->> 'maxUsesTotal') is not null then
      if coalesce((v_promo ->> 'usageCount')::int, 0) >= (v_promo ->> 'maxUsesTotal')::int then
        v_promo_valid := false;
      end if;
    end if;

    -- Vigencia: fecha/día/hora — solo si hasVigencia está activado (igual
    -- criterio que isPromotionCurrentlyValid en service-pricing.ts).
    -- Siempre en el huso horario del negocio (businesses.timezone) — la
    -- sesión de Postgres corre en UTC, y comparar día/hora en UTC
    -- desalinearía el límite varias horas respecto a lo que ve el cliente.
    if v_promo_valid and coalesce((v_promo ->> 'hasVigencia')::boolean, false) then
      select coalesce(b.timezone, 'America/Argentina/Buenos_Aires')
        into v_business_tz
      from public.businesses b
      where b.id = p_business_id;

      v_local_ts := p_starts_at at time zone coalesce(v_business_tz, 'America/Argentina/Buenos_Aires');

      if nullif(v_promo ->> 'startDate', '') is not null
         and v_local_ts < (v_promo ->> 'startDate')::date
      then
        v_promo_valid := false;
      end if;
      if v_promo_valid
         and nullif(v_promo ->> 'endDate', '') is not null
         and v_local_ts::date > (v_promo ->> 'endDate')::date
      then
        v_promo_valid := false;
      end if;
      if v_promo_valid then
        declare
          v_day_key text := (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from v_local_ts)::int + 1];
          v_day jsonb := v_promo -> 'days' -> v_day_key;
          v_hhmm text := to_char(v_local_ts, 'HH24:MI');
        begin
          if v_day is null or coalesce((v_day ->> 'enabled')::boolean, false) = false then
            v_promo_valid := false;
          elsif nullif(v_day ->> 'start', '') is not null and nullif(v_day ->> 'end', '') is not null then
            if v_hhmm < (v_day ->> 'start') or v_hhmm > (v_day ->> 'end') then
              v_promo_valid := false;
            end if;
          end if;
        end;
      end if;
    end if;

    -- Claves de cliente (igual formato que normalizeClientKeys en
    -- service-pricing.ts) — se calculan siempre que haya promo, no solo si
    -- hay límite por cliente configurado, para que usedByClient quede
    -- completo igual si más adelante se agrega un límite.
    if v_promo is not null then
      v_client_key_phone := case when v_phone_digits <> '' then 'phone:' || v_phone_digits else null end;
      v_client_key_email := case when v_email is not null then 'email:' || v_email else null end;
    end if;

    -- Límite por cliente.
    if v_promo_valid then
      v_per_client_limit := (v_promo ->> 'maxUsesPerClient')::int;
      if v_per_client_limit is not null then
        v_per_client_used := greatest(
          coalesce((v_promo -> 'usedByClient' ->> coalesce(v_client_key_phone, '')), '0')::int,
          coalesce((v_promo -> 'usedByClient' ->> coalesce(v_client_key_email, '')), '0')::int
        );
        if v_per_client_used >= v_per_client_limit then
          v_promo_valid := false;
        end if;
      end if;
    end if;

    if v_promo_valid then
      v_discount_type := v_promo ->> 'discountType';
      v_discount_value := coalesce((v_promo ->> 'discountValue')::numeric, 0);
    end if;
  end if;

  -- Precio/duración/"ofrece este servicio" — una sola fuente de verdad
  -- (resolve_employee_service_pricing), nunca más reimplementado acá.
  foreach v_service_id in array v_service_ids loop
    select * into v_resolved
    from public.resolve_employee_service_pricing(p_business_id, p_employee_id, v_service_id, p_branch_id);

    if v_resolved.service_name is null then
      raise exception 'El servicio seleccionado no existe, está desactivado o no pertenece a este negocio.' using errcode = 'P0001';
    end if;

    if not coalesce(v_resolved.enabled, true) then
      raise exception 'El profesional seleccionado no ofrece uno de los servicios elegidos.' using errcode = 'P0001';
    end if;

    v_service_names := array_append(v_service_names, v_resolved.service_name);
    v_service_price := coalesce(v_resolved.price, 0);

    -- Aplicabilidad por servicio/categoría + profesional — mismo criterio
    -- que isPromotionApplicable en service-pricing.ts.
    v_service_applies := false;
    if v_promo_valid then
      select p.category into v_service_category
      from public.price_catalog p
      where p.id = v_service_id;

      v_service_applies :=
        (v_promo -> 'serviceIds' ? v_service_id::text)
        or (v_service_category is not null and (v_promo -> 'categoryNames' ? v_service_category));

      if v_service_applies and not (v_promo -> 'employeeIds' ? p_employee_id::text) then
        v_service_applies := false;
      end if;
    end if;

    -- IMPORTANTE: appointments.service_price SIEMPRE guarda el precio de
    -- LISTA completo, nunca el ya descontado por la promo — exactamente la
    -- misma convención que usa el resto de la app (Agenda interna, Caja):
    -- el descuento de la promo se calcula UNA sola vez, recién al mostrar
    -- el turno o al cobrarlo, a partir de promotion_snapshot. Si acá se
    -- guardara el precio ya descontado, esas pantallas volverían a
    -- restarle el descuento una segunda vez (precio final equivocado).
    if v_service_applies then
      v_any_discount := true;
    end if;

    v_total_price := v_total_price + v_service_price;
    v_total_duration := v_total_duration + greatest(coalesce(v_resolved.duration_min, 30), 1);
  end loop;

  if v_total_duration <= 0 then
    v_total_duration := 30;
  end if;

  v_ends_at := p_starts_at + make_interval(mins => v_total_duration);

  select a.id
    into v_conflict_id
  from public.appointments a
  where a.business_id = p_business_id
    and a.employee_id = p_employee_id
    and coalesce(a.status, 'pending') not in ('cancelled', 'canceled', 'no_show')
    and a.starts_at < v_ends_at
    and coalesce(a.ends_at, a.starts_at + make_interval(mins => coalesce(a.duration_min, v_total_duration, 30))) > p_starts_at
  limit 1;

  if v_conflict_id is not null then
    raise exception 'Ese horario ya no está disponible. Elegí otro turno.' using errcode = 'P0001';
  end if;

  -- Identificación de cliente — sin cambios respecto a v5.
  -- Dos reservas simultáneas con el mismo teléfono esperan su turno (no duplican la ficha).
  if v_phone is not null then
    perform public._bloquear_alta_cliente(p_business_id, v_phone);
  end if;
  if v_email is not null then
    select c.id
      into v_client_id
    from public.clients c
    where c.business_id = p_business_id
      and lower(coalesce(c.email, '')) = v_email
    order by c.created_at asc nulls last
    limit 1;
  end if;

  if v_client_id is null and v_phone is not null then
    select c.id
      into v_client_id
    from public.clients c
    where c.business_id = p_business_id
      -- mismo número aunque esté escrito distinto (+54, 9 o 0 de adelante)
      and public._telefono_clave(c.phone) = public._telefono_clave(v_phone)
      and length(public._telefono_clave(v_phone)) >= 8
    order by c.created_at asc nulls last
    limit 1;
    v_matched_by_phone := v_client_id is not null;
  end if;

  if v_client_id is null then
    insert into public.clients (
      business_id,
      branch_id,
      full_name,
      phone,
      email,
      birth_date,
      notes,
      origen,
      acquisition_source,
      acquisition_source_custom,
      acquisition_captured_at
    )
    values (
      p_business_id,
      p_branch_id,
      v_name,
      v_phone,
      v_email,
      p_client_birth_date,
      null, -- las notas de la ficha quedan vacías para escribir a mano; el detalle del pedido queda en el turno
      'online',
      p_acquisition_source,
      p_acquisition_source_custom,
      case
        when p_acquisition_source is not null then now()
        else null
      end
    )
    returning id into v_client_id;
  else
    update public.clients
      set
        -- El nombre de una ficha con nombre real no se pisa; solo se completa si está vacío o es un dato de relleno
        -- (una palabra sin 2 letras seguidas, como "." o "M").
        full_name = case
          when btrim(coalesce(full_name, '')) = ''
               or exists (select 1 from unnest(regexp_split_to_array(btrim(full_name), '\s+')) w where w !~ '[[:alpha:]]{2}')
          then v_name
          else full_name
        end,
        phone = v_phone,
        -- El correo se completa si la ficha no tiene; y si el cliente se reconoció por TELÉFONO con un correo distinto,
        -- pasa a ser el último escrito (así los avisos de 1 día y 2 horas antes le llegan donde hoy lee).
        email = case
          when nullif(email, '') is null then v_email
          when v_matched_by_phone and v_email is not null and lower(email) <> v_email then v_email
          else email
        end,
        birth_date = coalesce(birth_date, p_client_birth_date),
        origen = 'online',
        acquisition_source = case
          when acquisition_source is null
               and p_acquisition_source is not null
          then p_acquisition_source
          else acquisition_source
        end,
        acquisition_source_custom = case
          when acquisition_source is null
               and p_acquisition_source is not null
          then p_acquisition_source_custom
          else acquisition_source_custom
        end,
        acquisition_captured_at = case
          when acquisition_source is null
               and p_acquisition_source is not null
          then now()
          else acquisition_captured_at
        end
    where id = v_client_id;
  end if;

  insert into public.appointments (
    business_id,
    branch_id,
    client_id,
    client_name,
    employee_id,
    service_name,
    service_price,
    starts_at,
    ends_at,
    duration_min,
    status,
    notes,
    created_by_name,
    created_by_role,
    promotion_id,
    promotion_snapshot,
    updated_at
  ) values (
    p_business_id,
    p_branch_id,
    v_client_id,
    v_name,
    p_employee_id,
    array_to_string(v_service_names, ' + '),
    v_total_price,
    p_starts_at,
    v_ends_at,
    v_total_duration,
    'pending',
    nullif(p_notes, ''),
    'Reserva online',
    'public',
    case when v_any_discount then p_promotion_id else null end,
    case when v_any_discount then jsonb_build_object(
      'name', v_promo ->> 'name',
      'discountType', v_discount_type,
      'discountValue', v_promo ->> 'discountValue'
    ) else null end,
    now()
  ) returning id into v_appointment_id;

  -- Incremento de uso de la promo — atómico, en el mismo paso que crea el
  -- turno (reemplaza el incrementPromotionUsage desde el cliente, que para
  -- un visitante anónimo siempre fallaba por RLS en branch_settings).
  if v_any_discount then
    update public.branch_settings bs
    set schedule = jsonb_set(
      bs.schedule,
      '{_promotions}',
      (
        select jsonb_agg(
          case
            when elem ->> 'id' = p_promotion_id::text then
              elem
              || jsonb_build_object('usageCount', coalesce((elem ->> 'usageCount')::int, 0) + 1)
              || jsonb_build_object(
                   'usedByClient',
                   coalesce(elem -> 'usedByClient', '{}'::jsonb)
                   || coalesce((
                     select jsonb_object_agg(k, coalesce((elem -> 'usedByClient' ->> k)::int, 0) + 1)
                     from unnest(array_remove(array[v_client_key_phone, v_client_key_email], null)) as k
                   ), '{}'::jsonb)
                 )
            else elem
          end
        )
        from jsonb_array_elements(bs.schedule -> '_promotions') elem
      )
    )
    where bs.business_id = p_business_id
      and bs.branch_id = p_branch_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'appointment_id', v_appointment_id,
    'client_id', v_client_id,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'duration_min', v_total_duration,
    'service_name', array_to_string(v_service_names, ' + '),
    'service_price', v_total_price,
    'promotion_applied', v_any_discount
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.fidelizacion_inscribir(p_ticket uuid, p_nombre text, p_telefono text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_k public.fidelizacion_codigos;
  v_g public.fidelizacion_programas;
  v_rama uuid;
  v_nombre text := left(btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_c uuid;
  v_t public.fidelizacion_tarjetas;
begin
  select * into v_k from public.fidelizacion_codigos where id = p_ticket for update;
  if v_k.id is null or v_k.verificado_at is null or v_k.usado_at is not null or v_k.verificado_at < now() - interval '30 minutes' then
    return jsonb_build_object('estado', 'vencido');
  end if;
  v_rama := public._sucursal_del_negocio(v_k.business_id, v_k.branch_id);
  select * into v_g from public.fidelizacion_programas where business_id = v_k.business_id and branch_id = v_rama;
  if not coalesce(v_g.activo, false) or v_g.modalidad not in ('nuevos', 'todos') then return jsonb_build_object('estado', 'inactivo'); end if;
  if length(v_nombre) < 2 then return jsonb_build_object('estado', 'nombre'); end if;
  if v_tel <> '' and (length(v_tel) not between 8 and 15 or public._telefono_de_relleno(v_tel)) then return jsonb_build_object('estado', 'telefono'); end if;
  if v_tel <> '' then perform public._bloquear_alta_cliente(v_k.business_id, v_tel); end if;
  -- Sin fichas duplicadas: si el teléfono ya está en otra ficha, se resuelve en el local.
  if v_tel <> '' and exists (select 1 from public.clients c where c.business_id = v_k.business_id and not c.es_generico
                               and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(v_tel, 8)) then
    return jsonb_build_object('estado', 'telefono_existente');
  end if;
  select id into v_c from public.clients where business_id = v_k.business_id and not es_generico and lower(btrim(coalesce(email, ''))) = v_k.email limit 1;
  if v_c is null then
    insert into public.clients (business_id, full_name, phone, email, origen, source)
    values (v_k.business_id, v_nombre, nullif(v_tel, ''), v_k.email, 'online', 'fidelizacion') returning id into v_c;
  end if;
  update public.fidelizacion_codigos set usado_at = now() where id = v_k.id;
  insert into public.fidelizacion_tarjetas (business_id, branch_id, client_id, activada_at, origen)
  values (v_k.business_id, v_rama, v_c, now(), 'qr')
  on conflict (business_id, branch_id, client_id) do nothing;
  select * into v_t from public.fidelizacion_tarjetas where business_id = v_k.business_id and branch_id = v_rama and client_id = v_c;
  perform public._fid_encolar(v_t.id, 'activada');
  return jsonb_build_object('estado', 'tarjeta', 'token', v_t.token);
end $function$;
