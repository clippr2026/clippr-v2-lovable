-- Mi suscripción: agrega datos que la pantalla necesita mostrar (hasta cuándo dura la bonificación o el descuento, y las
-- invitaciones sin aceptar de cada sucursal, que ya ocupaban lugar en el plan). No cambia ningún estado, precio ni vencimiento.
create or replace function public._suscripcion_estado(p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_reservas jsonb;
  v_desc_tipo text;
  v_desc_valor numeric;
  v_desc_hasta date;
  v_bonif_hasta date;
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

  -- Plan de cada sucursal activa: el elegido por el negocio (sucursal_planes); si no hay, el que corresponde por integrantes.
  -- Lugares reservados: planes contratados de más (negocio_planes_cupos) que esperan una sucursal nueva; se pagan igual.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'nombre', s.name, 'principal', s.principal, 'integrantes', s.n,
           'invitados', greatest(public._sucursal_integrantes_ocupados(s.id) - s.n, 0), 'plan', s.plan,
           'precio', coalesce(v_especial, case s.plan when 'individual' then v_cfg.precio_individual
                                                    when 'equipo' then v_cfg.precio_equipo else v_cfg.precio_negocio end),
           'nueva', v_pagado_hasta is not null and s.created_at > v_ultimo_pago,
           'reservado', false,
           'excede', s.n > case s.plan when 'individual' then v_cfg.max_individual when 'equipo' then v_cfg.max_equipo else 2147483647 end)
           order by s.principal desc, s.created_at), '[]'::jsonb)
    into v_detalle
    from (select br.id, br.name, br.created_at, coalesce(br.is_principal, false) as principal, x.n,
                 coalesce(sp.plan, case when x.n <= v_cfg.max_individual then 'individual'
                                        when x.n <= v_cfg.max_equipo then 'equipo' else 'negocio' end) as plan
            from branches br
            left join sucursal_planes sp on sp.branch_id = br.id,
            lateral (select public._sucursal_integrantes(br.id) as n) x
           where br.business_id = p_business and coalesce(br.is_active, true)) s;

  select coalesce(jsonb_agg(jsonb_build_object('id', null, 'nombre', 'Lugar reservado', 'principal', false, 'integrantes', 0,
           'plan', r.plan, 'precio', coalesce(v_especial, case r.plan when 'individual' then v_cfg.precio_individual
                                                    when 'equipo' then v_cfg.precio_equipo else v_cfg.precio_negocio end),
           'nueva', false, 'reservado', true, 'excede', false)), '[]'::jsonb)
    into v_reservas
    from (select p.plan, greatest(coalesce(case p.plan when 'individual' then c.individual when 'equipo' then c.equipo else c.negocio end, 0)
                   - (select count(*) from jsonb_array_elements(v_detalle) d where d->>'plan' = p.plan), 0) as libres
            from (values ('negocio'), ('equipo'), ('individual')) p(plan)
            left join negocio_planes_cupos c on c.business_id = p_business) r,
         generate_series(1, r.libres) g;

  if jsonb_array_length(v_detalle) = 0 then
    v_detalle := jsonb_build_array(jsonb_build_object('id', null, 'nombre', 'Sucursal principal', 'principal', true,
                   'integrantes', 1, 'plan', 'individual', 'precio', coalesce(v_especial, v_cfg.precio_individual), 'nueva', false,
                   'reservado', false, 'excede', false));
  end if;
  v_detalle := v_detalle || v_reservas;
  v_suc := (select count(*) from jsonb_array_elements(v_detalle) d where not (d->>'reservado')::boolean)::int;
  -- Lo que entra en el próximo pago: todas las sucursales (las nuevas no pagan hasta el vencimiento, que es justo cuando se paga).
  select coalesce(sum((d->>'precio')::numeric), 0) into v_bruto from jsonb_array_elements(v_detalle) d;

  select case when c.tipo = 'descuento_pct' then round(v_bruto * least(c.valor, 100) / 100, 2) else least(c.valor, v_bruto) end,
         c.tipo, c.valor, c.hasta
    into v_desc, v_desc_tipo, v_desc_valor, v_desc_hasta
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
    -- Hasta cuándo dura la bonificación (sin fecha si alguna vigente no la tiene).
    select case when bool_or(c.hasta is null) then null else max(c.hasta) end into v_bonif_hasta from negocio_condiciones c
     where c.business_id = p_business and c.tipo = 'sin_cargo' and c.baja_at is null and c.desde <= v_hoy and (c.hasta is null or c.hasta >= v_hoy);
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
    'cupos', (select jsonb_build_object('individual', count(*) filter (where d->>'plan' = 'individual'),
                                        'equipo', count(*) filter (where d->>'plan' = 'equipo'),
                                        'negocio', count(*) filter (where d->>'plan' = 'negocio'))
                from jsonb_array_elements(v_detalle) d),
    'bruto', v_bruto,
    'descuento', v_desc,
    'descuento_pct', case when v_desc_tipo = 'descuento_pct' then least(v_desc_valor, 100) end,
    'descuento_monto', case when v_desc_tipo = 'descuento_monto' then v_desc_valor end,
    'descuento_hasta', v_desc_hasta,
    'bonificada_hasta', v_bonif_hasta,
    'monto_mensual', greatest(v_bruto - v_desc, 0),
    'prueba_hasta', v_prueba_hasta,
    'pagado_hasta', v_pagado_hasta,
    'vence', v_vence,
    'gracia_hasta', v_gracia_hasta,
    'dias_restantes', v_vence - v_hoy,
    'dias_prueba', v_cfg.dias_prueba,
    'dias_gracia', v_cfg.dias_gracia,
    'ultimo_cobro', v_ultimo);
end $function$;
