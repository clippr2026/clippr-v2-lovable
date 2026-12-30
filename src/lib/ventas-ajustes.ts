/**
 * Corrección de un cobro de un día ya cerrado: queda como un registro de ajuste aparte (adjustment_of_payment_id →
 * venta original), positivo o negativo, sin tocar la venta ni el cierre. Para lo que mira al cliente (visitas,
 * última visita, servicios favoritos, gasto) el ajuste no es otra visita: se suma al importe de su venta original.
 * Un ajuste cuya venta original no está en la lista se descarta (anulada o fuera del alcance consultado).
 */
export function plegarAjustes<T extends { id: string; adjustment_of_payment_id?: string | null; total?: number | null; amount?: number | null }>(
  rows: readonly T[],
): T[] {
  const ajustes = new Map<string, number>();
  for (const r of rows) {
    if (!r.adjustment_of_payment_id) continue;
    ajustes.set(r.adjustment_of_payment_id, (ajustes.get(r.adjustment_of_payment_id) ?? 0) + Number(r.total ?? r.amount ?? 0));
  }
  const out: T[] = [];
  for (const r of rows) {
    if (r.adjustment_of_payment_id) continue;
    const extra = ajustes.get(r.id);
    out.push(extra ? { ...r, total: Number(r.total ?? r.amount ?? 0) + extra } : r);
  }
  return out;
}

/**
 * Lista de movimientos del día: si la venta corregida también se cobró hoy, la corrección se muestra dentro de ese
 * mismo cobro (una sola fila con el importe final). Es solo cómo se ve: el ajuste sigue guardado aparte y suma una vez.
 * Devuelve los ids ya incluidos. Quedan en su propia fila las correcciones sin cobro hoy, con otro medio o con propina.
 */
export function sumarCorreccionesAlCobro(
  grupos: ReadonlyMap<string, { method: string | null; total: number; collectedToDate: number; collectedTodayAmount: number }>,
  pagos: readonly {
    id: string;
    adjustment_of_payment_id?: string | null;
    status?: string | null;
    method?: string | null;
    payment_method?: string | null;
    total?: number | null;
    amount?: number | null;
    tip_amount?: number | null;
  }[],
): Set<string> {
  const incluidos = new Set<string>();
  for (const p of pagos) {
    const g = p.adjustment_of_payment_id ? grupos.get(p.adjustment_of_payment_id) : undefined;
    if (!g || g.collectedTodayAmount <= 0 || p.status !== "cobrado") continue;
    if ((p.method ?? p.payment_method ?? null) !== g.method || Number(p.tip_amount ?? 0) !== 0) continue;
    const diferencia = Number(p.total ?? p.amount ?? 0);
    g.total += diferencia;
    g.collectedToDate += diferencia;
    g.collectedTodayAmount += diferencia;
    incluidos.add(p.id);
  }
  return incluidos;
}

/**
 * Lo mismo para la lista del cierre: la corrección de una venta cuya deuda se cobró ese día se suma a su cobro de deuda
 * y deja de listarse como otro servicio. Solo para mostrar: los totales del cierre se calculan antes, con las filas originales.
 */
export function unirCorreccionesDelCierre<
  C extends { id?: string | null; ajuste_de?: unknown; metodo?: unknown; monto?: unknown; propina?: unknown },
  D extends { venta_id?: string | null; metodo?: string | null; monto?: number | null },
>(cobros: readonly C[], cobranzas: readonly D[]): { cobros: C[]; cobranzas: D[] } {
  const lista = [...cobranzas];
  const quedan = cobros.filter((c) => {
    if (!c.ajuste_de || Number(c.propina ?? 0) !== 0) return true;
    const i = lista.findIndex((d) => d.venta_id === c.ajuste_de && d.metodo === c.metodo && Number(d.monto ?? 0) > 0);
    if (i < 0) return true;
    lista[i] = { ...lista[i], monto: Number(lista[i].monto ?? 0) + Number(c.monto ?? 0) };
    return false;
  });
  return { cobros: quedan, cobranzas: lista };
}
