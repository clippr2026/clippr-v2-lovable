// Cobro de deudas desde «Pendiente de cobro»: cómo se agrupan, cómo se reparte un pago entre varias y qué medios
// se ofrecen. Funciones puras.

export type DeudaAbierta = {
  id: string;
  client_id?: string | null;
  client_name: string | null;
  created_at: string;
  total: number | null;
  collected_amount: number | null;
};

export const saldoAbierto = (d: Pick<DeudaAbierta, "total" | "collected_amount">) =>
  Math.max(0, Math.round((Number(d.total ?? 0) - Number(d.collected_amount ?? 0)) * 100) / 100);

const masAntiguaPrimero = <T extends DeudaAbierta>(a: T, b: T) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime();

/** Una entrada por cliente, con sus deudas de la más antigua a la más reciente. Sin ficha ni nombre, cada una va sola. */
export function deudasPorCliente<T extends DeudaAbierta>(deudas: T[]) {
  const grupos = new Map<string, { clave: string; nombre: string; saldo: number; deudas: T[] }>();
  for (const d of [...deudas].sort(masAntiguaPrimero)) {
    if (saldoAbierto(d) <= 0) continue;
    const nombre = (d.client_name ?? "").trim();
    const clave = d.client_id ?? (nombre ? `nombre:${nombre.toLowerCase()}` : `venta:${d.id}`);
    const g = grupos.get(clave) ?? { clave, nombre: nombre || "Cliente sin nombre", saldo: 0, deudas: [] as T[] };
    g.saldo += saldoAbierto(d);
    g.deudas.push(d);
    grupos.set(clave, g);
  }
  return [...grupos.values()].sort((a, b) => b.saldo - a.saldo);
}

/** Reparte un importe entre varias deudas, completando primero las más antiguas. Nunca supera el saldo de ninguna. */
export function repartirPago<T extends DeudaAbierta>(deudas: T[], importe: number) {
  let resta = Math.max(0, importe);
  return [...deudas].sort(masAntiguaPrimero).map((deuda) => {
    const saldo = saldoAbierto(deuda);
    const paga = Math.min(saldo, resta);
    resta = Math.max(0, Math.round((resta - paga) * 100) / 100);
    return { deuda, saldo, paga, queda: Math.round((saldo - paga) * 100) / 100 };
  });
}

// Medios configurados en la caja (business_settings.schedule._caja.methods). Sin configuración, valen todos.
const CLAVE_MEDIO: Record<string, string> = { cash: "efectivo", transfer: "transferencia", debit: "tarjeta", credit: "tarjeta", qr: "mp" };

export function mediosHabilitados<M extends { id: string }>(medios: ReadonlyArray<M>, configurados: unknown): M[] {
  const c = configurados && typeof configurados === "object" ? (configurados as Record<string, unknown>) : null;
  const activos = medios.filter((m) => !c || c[CLAVE_MEDIO[m.id] ?? m.id] !== false);
  return activos.length > 0 ? activos : [...medios];
}

/** Transferencia por defecto; si está deshabilitada, el primero disponible. */
export const medioInicial = <M extends { id: string }>(medios: M[]) => (medios.find((m) => m.id === "transfer") ?? medios[0]).id;
