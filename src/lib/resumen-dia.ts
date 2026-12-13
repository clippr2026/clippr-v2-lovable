/**
 * Resumen de un día del historial de un profesional: cuántos servicios hubo, cuántos otros movimientos
 * y cuánto generó (comisiones + propinas), con los mismos importes que muestran las filas.
 */
export function resumenDelDia(items: Array<{ kind?: string; commission?: any }>) {
  let servicios = 0;
  let cobros = 0;
  let movimientos = 0;
  let total = 0;
  const conPropina = new Set<string>();
  for (const item of items) {
    const c = item.kind === "venta" ? item.commission : null;
    if (!c) {
      movimientos += 1;
      continue;
    }
    if (c.__anulada) {
      movimientos += 1;
      continue;
    }
    // Un cobro de una venta pendiente o parcial: suma solo lo que ese cobro habilitó.
    if (c.__recovered) {
      cobros += 1;
      total += Number(c.pending_amount ?? c.amount ?? 0);
      continue;
    }
    // La corrección de un cobro de un día cerrado no es otro servicio: suma su comisión y propina como un movimiento.
    if (c.sale?.adjustment_of_payment_id) movimientos += 1;
    else servicios += 1;
    // Una fila solo de propina ya queda contada por la propina de su venta.
    if (!c.__soloPropina) total += Number(c.pending_amount ?? c.amount ?? 0);
    const venta = String(c.sale_id ?? c.sale?.id ?? c.id ?? "");
    if (!conPropina.has(venta)) {
      conPropina.add(venta);
      // Una baja de propina por corrección (registro de ajuste negativo) se descuenta como movimiento aparte
      // en la próxima liquidación: acá no resta de nuevo.
      total += Math.max(0, Number(c.sale?.tip_amount ?? 0));
    }
  }
  return { servicios, cobros, movimientos, total };
}
