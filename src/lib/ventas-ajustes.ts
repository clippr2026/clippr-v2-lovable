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
