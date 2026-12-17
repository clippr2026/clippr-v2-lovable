-- Mi suscripción: historial de pagos del negocio (cobros registrados y comprobantes en revisión o rechazados).
-- Mismo permiso que antes (dueño del negocio); vale para todo negocio.
create or replace function public.mi_suscripcion_pago_v1(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._es_propietario_negocio(p_business) then raise exception 'sin_permiso'; end if;
  return jsonb_build_object(
    'transferencia', (select jsonb_build_object('titular', t.titular, 'cuit', t.cuit, 'banco', t.banco, 'cbu', t.cbu,
                        'alias', t.alias, 'instrucciones', t.instrucciones,
                        'cargados', coalesce(nullif(btrim(t.cbu), ''), nullif(btrim(t.alias), '')) is not null)
                      from clippr_datos_transferencia t),
    'aviso', (select jsonb_build_object('id', a.id, 'monto', a.monto, 'meses', a.meses, 'referencia', a.referencia, 'fecha', a.created_at)
                from suscripcion_avisos_pago a where a.business_id = p_business and a.estado = 'pendiente'),
    'rechazo', (select jsonb_build_object('fecha', a.resuelto_at, 'motivo', a.motivo, 'monto', a.monto)
                  from suscripcion_avisos_pago a
                 where a.business_id = p_business and a.estado = 'rechazado'
                   and not exists (select 1 from suscripcion_avisos_pago o where o.business_id = p_business
                                     and o.estado in ('pendiente', 'registrado') and o.id <> a.id and o.created_at >= a.created_at)
                 order by a.resuelto_at desc limit 1),
    'pagos', coalesce((select jsonb_agg(x order by x->>'fecha' desc) from (
        select jsonb_build_object('id', c.id, 'fecha', c.created_at, 'monto', c.monto, 'meses', c.meses, 'medio', c.medio,
                 'estado', c.estado, 'desde', c.periodo_desde, 'hasta', c.periodo_hasta, 'motivo', c.anulado_motivo,
                 'comprobante', (select a.comprobante_path from suscripcion_avisos_pago a where a.cobro_id = c.id limit 1)) x
          from suscripcion_cobros c where c.business_id = p_business
        union all
        select jsonb_build_object('id', a.id, 'fecha', a.created_at, 'monto', a.monto, 'meses', a.meses, 'medio', 'transferencia',
                 'estado', case a.estado when 'pendiente' then 'en_revision' else 'rechazado' end,
                 'desde', null, 'hasta', null, 'motivo', a.motivo, 'comprobante', a.comprobante_path)
          from suscripcion_avisos_pago a where a.business_id = p_business and a.estado in ('pendiente', 'rechazado')
      ) s), '[]'::jsonb));
end $$;
