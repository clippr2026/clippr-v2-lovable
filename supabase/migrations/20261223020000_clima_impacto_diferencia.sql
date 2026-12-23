-- «Por clima»: además del porcentaje contra lo habitual, cuánto se facturó y
-- cuántos servicios se hicieron de más o de menos en esas mismas horas
-- (dif_facturacion, dif_servicios, horas_ref). Solo reemplaza la función de
-- lectura; no toca tablas ni datos.

create or replace function public.clima_impacto_v1(p_business uuid, p_branch uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.user_is_business_member(p_business) or not public._clima_puede(p_business, 'asesor_ia') then return null; end if;
  if p_branch is not null and not public.user_can_access_branch(p_business, p_branch) then return null; end if;

  with base as (
    select f.* from public.clima_franjas f
    where f.business_id = p_business and f.fecha between p_desde and p_hasta and f.excluida is null
      and (p_branch is null and public.user_can_access_branch(p_business, f.branch_id) or f.branch_id = p_branch)
      and f.capacidad_min > 0
  ),
  -- Lo habitual para cada hora: mismo día de la semana y misma hora en las 4 semanas
  -- antes y después (sin contar ese día ni días excluidos).
  con_ref as (
    select b.*, r.ag, r.re, r.fac, r.serv, r.n
    from base b
    left join lateral (
      select avg(x.agendado_min / nullif(x.capacidad_min, 0)) ag, avg(x.realizado_min / nullif(x.capacidad_min, 0)) re,
             avg(x.facturacion * 60.0 / x.minutos_abierto) fac, avg(x.servicios::numeric) serv, count(*) n
      from public.clima_franjas x
      where x.branch_id = b.branch_id and x.dow = b.dow and x.hora_local = b.hora_local and x.excluida is null
        and x.capacidad_min > 0 and x.fecha <> b.fecha and x.fecha between b.fecha - 28 and b.fecha + 28
    ) r on true
  ),
  grupos as (
    select 'clima' eje, c.condicion clave, c.* from con_ref c where c.condicion_calidad = 'observado' and c.condicion is not null and c.condicion <> 'otra'
    union all
    select 'temp', case when c.temp < 15 then 'menos_15' when c.temp < 22 then '15_22' when c.temp < 28 then '22_28' else 'mas_28' end, c.*
    from con_ref c where c.temp is not null
  ),
  res as (
    select eje, clave,
      count(*) horas, count(distinct (branch_id, fecha)) dias,
      sum(agendado_min) / nullif(sum(capacidad_min), 0) ocup_agendada,
      sum(realizado_min) / nullif(sum(capacidad_min), 0) ocup_real,
      sum(servicios) servicios,
      sum(servicios)::numeric / count(*) servicios_hora,
      sum(cancelaciones) cancelaciones,
      sum(cancelaciones)::numeric / nullif(sum(turnos) + sum(cancelaciones), 0) tasa_cancelacion,
      sum(inasistencias) inasistencias,
      sum(inasistencias)::numeric / nullif(sum(turnos), 0) tasa_inasistencia,
      sum(mismo_dia) mismo_dia,
      sum(mismo_dia)::numeric / nullif(sum(turnos) + sum(cancelaciones), 0) tasa_mismo_dia,
      sum(facturacion) / nullif(sum(minutos_abierto) / 60.0, 0) facturacion_hora,
      -- Variación contra lo habitual (solo horas con referencia).
      sum(agendado_min) filter (where n >= 2) / nullif(sum(ag * capacidad_min) filter (where n >= 2), 0) - 1 var_ocupacion,
      sum(facturacion * 60.0 / minutos_abierto) filter (where n >= 2) / nullif(sum(fac) filter (where n >= 2), 0) - 1 var_facturacion,
      sum(servicios) filter (where n >= 2) / nullif(sum(serv) filter (where n >= 2), 0) - 1 var_servicios,
      -- Diferencia contra lo habitual en las mismas horas: plata y servicios de más o de menos.
      sum(facturacion - fac * minutos_abierto / 60.0) filter (where n >= 2) dif_facturacion,
      sum(servicios - serv) filter (where n >= 2) dif_servicios,
      count(*) filter (where n >= 2) horas_ref
    from grupos group by eje, clave
  )
  select jsonb_build_object(
    'grupos', coalesce((select jsonb_agg(jsonb_build_object(
        'eje', eje, 'clave', clave, 'horas', horas, 'dias', dias, 'suficiente', horas >= 12 and dias >= 3,
        'ocup_agendada', round(ocup_agendada, 4), 'ocup_real', round(ocup_real, 4),
        'servicios', servicios, 'servicios_hora', round(servicios_hora, 3),
        'cancelaciones', cancelaciones, 'tasa_cancelacion', round(tasa_cancelacion, 4),
        'inasistencias', inasistencias, 'tasa_inasistencia', round(tasa_inasistencia, 4),
        'mismo_dia', mismo_dia, 'tasa_mismo_dia', round(tasa_mismo_dia, 4),
        'facturacion_hora', round(facturacion_hora), 'var_ocupacion', round(var_ocupacion, 4),
        'var_facturacion', round(var_facturacion, 4), 'var_servicios', round(var_servicios, 4),
        'dif_facturacion', round(dif_facturacion), 'dif_servicios', round(dif_servicios, 1), 'horas_ref', horas_ref)) from res), '[]'::jsonb),
    'calidad', (select jsonb_build_object(
        'horas', count(*),
        'observadas', count(*) filter (where condicion_calidad = 'observado'),
        'estimadas', count(*) filter (where condicion_calidad = 'estimado'),
        'sin_dato', count(*) filter (where condicion_calidad = 'sin_dato'),
        'desde', min(fecha), 'hasta', max(fecha)) from base),
    'calculado', (select max(calculado) from base)
  ) into v;
  return v;
end $$;
revoke all on function public.clima_impacto_v1(uuid, uuid, date, date) from public, anon;
grant execute on function public.clima_impacto_v1(uuid, uuid, date, date) to authenticated;
