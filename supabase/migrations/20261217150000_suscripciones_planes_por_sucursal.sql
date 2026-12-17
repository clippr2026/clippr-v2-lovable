-- Suscripciones: planes por sucursal según integrantes.
-- Cada sucursal activa paga el plan que corresponde a sus integrantes activos (el dueño cuenta en todas):
--   Individual (1) · Equipo (hasta 3) · Negocio (sin límite). Precios y límites en la configuración comercial
--   (con vigencia, editable desde el Panel Clippr). Un precio especial vigente reemplaza el precio de cada sucursal.
-- El negocio tiene un solo vencimiento: un pago mensual cubre todas sus sucursales. Una sucursal creada después
-- del último pago no paga nada hasta el vencimiento siguiente; desde ahí entra en el total. Vale para todo negocio.

alter table public.clippr_config_comercial
  add column precio_individual numeric(12,2) not null default 9900 check (precio_individual >= 0),
  add column precio_equipo numeric(12,2) not null default 19900 check (precio_equipo >= 0),
  add column precio_negocio numeric(12,2) not null default 34900 check (precio_negocio >= 0),
  add column max_individual int not null default 1 check (max_individual >= 1),
  add column max_equipo int not null default 3 check (max_equipo >= 1);

-- Integrantes activos de una sucursal: el dueño más el equipo activo asignado a ella
-- (quien no tiene sucursal asignada cuenta en la principal).
create or replace function public._sucursal_integrantes(p_branch uuid)
returns int language sql stable security definer set search_path = public as $$
  select 1 + count(distinct coalesce(tm.auth_user_id::text, lower(tm.email), tm.id::text))::int
    from branches br
    join businesses b on b.id = br.business_id
    join team_members tm on tm.business_id = br.business_id
   where br.id = p_branch
     and lower(coalesce(tm.status, 'active')) = 'active'
     and tm.auth_user_id is distinct from b.owner_id
     and coalesce(tm.role, '') <> 'owner'
     and (tm.branch_id = br.id or (tm.branch_id is null and coalesce(br.is_principal, false)))
$$;
revoke all on function public._sucursal_integrantes(uuid) from public, anon, authenticated;

create or replace function public._suscripcion_estado(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg clippr_config_comercial;
  v_b businesses;
  v_tz text;
  v_hoy date;
  v_suc int;
  v_ext int;
  v_prueba_hasta date;
  v_pagado_hasta date;
  v_ultimo_pago timestamptz;
  v_vence date;
  v_gracia_hasta date;
  v_especial numeric;
  v_detalle jsonb;
  v_bruto numeric;
  v_desc numeric := 0;
  v_estado text;
  v_ultimo jsonb;
begin
  select * into v_b from businesses where id = p_business;
  if not found then return null; end if;
  v_cfg := _config_comercial_vigente();
  v_tz := coalesce(nullif(v_b.timezone, ''), 'America/Argentina/Buenos_Aires');
  v_hoy := (now() at time zone v_tz)::date;

  select coalesce(sum(c.valor), 0)::int into v_ext from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'extension_prueba' and c.baja_at is null;
  v_prueba_hasta := (v_b.created_at at time zone v_tz)::date + v_cfg.dias_prueba + v_ext - 1;
  select max(periodo_hasta), max(created_at) into v_pagado_hasta, v_ultimo_pago
    from suscripcion_cobros where business_id = p_business and estado = 'aprobado';
  v_vence := greatest(v_prueba_hasta, coalesce(v_pagado_hasta, v_prueba_hasta));
  v_gracia_hasta := v_vence + v_cfg.dias_gracia;

  select c.valor into v_especial from negocio_condiciones c
   where c.business_id = p_business and c.tipo = 'precio_especial'
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;

  -- Plan y precio de cada sucursal activa según sus integrantes.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'nombre', s.name, 'principal', s.principal, 'integrantes', s.n, 'plan', s.plan,
           'precio', coalesce(v_especial, case s.plan when 'individual' then v_cfg.precio_individual
                                                    when 'equipo' then v_cfg.precio_equipo else v_cfg.precio_negocio end),
           'nueva', v_pagado_hasta is not null and s.created_at > v_ultimo_pago)
           order by s.principal desc, s.created_at), '[]'::jsonb)
    into v_detalle
    from (select br.id, br.name, br.created_at, coalesce(br.is_principal, false) as principal, x.n,
                 case when x.n <= v_cfg.max_individual then 'individual'
                      when x.n <= v_cfg.max_equipo then 'equipo' else 'negocio' end as plan
            from branches br, lateral (select public._sucursal_integrantes(br.id) as n) x
           where br.business_id = p_business and coalesce(br.is_active, true)) s;

  if jsonb_array_length(v_detalle) = 0 then
    v_detalle := jsonb_build_array(jsonb_build_object('id', null, 'nombre', 'Sucursal principal', 'principal', true,
                   'integrantes', 1, 'plan', 'individual', 'precio', coalesce(v_especial, v_cfg.precio_individual), 'nueva', false));
  end if;
  v_suc := jsonb_array_length(v_detalle);
  -- Lo que entra en el próximo pago: todas las sucursales (las nuevas no pagan hasta el vencimiento, que es justo cuando se paga).
  select coalesce(sum((d->>'precio')::numeric), 0) into v_bruto from jsonb_array_elements(v_detalle) d;

  select case when c.tipo = 'descuento_pct' then round(v_bruto * least(c.valor, 100) / 100, 2) else least(c.valor, v_bruto) end
    into v_desc
    from negocio_condiciones c
   where c.business_id = p_business and c.tipo in ('descuento_pct', 'descuento_monto')
     and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)
   order by c.created_at desc limit 1;
  v_desc := coalesce(v_desc, 0);

  if exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'suspension'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'suspendida';
  elsif exists (select 1 from negocio_condiciones c where c.business_id = p_business and c.tipo = 'sin_cargo'
               and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy)) then
    v_estado := 'sin_cargo';
  elsif v_hoy <= v_vence then
    v_estado := case when v_pagado_hasta is not null and v_pagado_hasta >= v_hoy then 'activa' else 'prueba' end;
  elsif v_hoy <= v_gracia_hasta then
    v_estado := 'gracia';
  else
    v_estado := 'solo_lectura';
  end if;

  select jsonb_build_object('fecha', c.created_at, 'monto', c.monto, 'medio', c.medio, 'hasta', c.periodo_hasta)
    into v_ultimo from suscripcion_cobros c
   where c.business_id = p_business and c.estado = 'aprobado' order by c.created_at desc limit 1;

  return jsonb_build_object(
    'estado', v_estado,
    'hoy', v_hoy,
    'sucursales', v_suc,
    'detalle', v_detalle,
    'precio_especial', v_especial,
    'planes', jsonb_build_object(
      'individual', jsonb_build_object('precio', v_cfg.precio_individual, 'max', v_cfg.max_individual),
      'equipo', jsonb_build_object('precio', v_cfg.precio_equipo, 'max', v_cfg.max_equipo),
      'negocio', jsonb_build_object('precio', v_cfg.precio_negocio, 'max', null)),
    'bruto', v_bruto,
    'descuento', v_desc,
    'monto_mensual', greatest(v_bruto - v_desc, 0),
    'prueba_hasta', v_prueba_hasta,
    'pagado_hasta', v_pagado_hasta,
    'vence', v_vence,
    'gracia_hasta', v_gracia_hasta,
    'dias_restantes', v_vence - v_hoy,
    'dias_prueba', v_cfg.dias_prueba,
    'dias_gracia', v_cfg.dias_gracia,
    'ultimo_cobro', v_ultimo);
end $$;
revoke all on function public._suscripcion_estado(uuid) from public, anon, authenticated;

-- Configuración comercial: precios y límites de los planes (nueva versión con vigencia; copia lo demás de la vigente).
create or replace function public.admin_config_planes_v1(
  p_individual numeric, p_equipo numeric, p_negocio numeric, p_max_individual int, p_max_equipo int,
  p_dias_prueba int, p_dias_gracia int, p_vigente_desde date, p_motivo text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_cfg clippr_config_comercial;
begin
  if not public.es_dueno_clippr() then raise exception 'sin_permiso'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'motivo_obligatorio'; end if;
  if least(p_individual, p_equipo, p_negocio) < 0 or p_max_individual < 1 or p_max_equipo < p_max_individual then
    raise exception 'config_invalida';
  end if;
  v_cfg := _config_comercial_vigente();
  insert into clippr_config_comercial (precio_sucursal, dias_prueba, dias_gracia, vigente_desde, motivo, creado_por,
         precio_individual, precio_equipo, precio_negocio, max_individual, max_equipo)
  values (v_cfg.precio_sucursal, p_dias_prueba, p_dias_gracia, coalesce(p_vigente_desde, current_date), btrim(p_motivo), auth.uid(),
          p_individual, p_equipo, p_negocio, p_max_individual, p_max_equipo)
  returning id into v_id;
  insert into suscripcion_historial (business_id, accion, detalle, motivo, admin_id)
  values (null, 'config_comercial', jsonb_build_object('individual', p_individual, 'equipo', p_equipo, 'negocio', p_negocio,
          'max_individual', p_max_individual, 'max_equipo', p_max_equipo, 'dias_prueba', p_dias_prueba, 'dias_gracia', p_dias_gracia,
          'vigente_desde', coalesce(p_vigente_desde, current_date)), btrim(p_motivo), auth.uid());
  perform public.refrescar_bloqueos_todos();
  return v_id;
end $$;
revoke all on function public.admin_config_planes_v1(numeric, numeric, numeric, int, int, int, int, date, text) from public, anon;
grant execute on function public.admin_config_planes_v1(numeric, numeric, numeric, int, int, int, int, date, text) to authenticated;

-- La función vieja de precio único deja de usarse.
revoke all on function public.admin_config_comercial_v1(numeric, int, int, date, text) from authenticated;
