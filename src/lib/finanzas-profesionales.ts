// Cuánto se les debe hoy a los profesionales, con la misma cuenta que arma Liquidaciones (prepare_settlement_run):
// saldo anterior + comisiones y propinas cobradas + adicionales − adelantos − descuentos. Nunca menos de $0 por persona.

type Num = number | string | null | undefined;
const n = (v: Num) => Number(v ?? 0) || 0;

export type DatosDeudaProfesional = {
  /** Última liquidación, si hay. */
  ultima: { total_to_settle: Num; amount_paid: Num; advance_balance_carried: Num; prepared_at: string } | null;
  /** Comisiones y propinas sin liquidar de ventas comunes, con la fecha y el estado de la venta. */
  ganado: Array<{ importe: Num; vendidoEl: string; estado: string | null; cobradaEnPartes: boolean }>;
  /** Comisiones y propinas de ventas que quedaron pendientes: cuentan cuando entra cada cobro. */
  cobrosPosteriores: Array<{ importe: Num; cobradoEl: string }>;
  adelantos: Array<{ importe: Num; fecha: string }>;
  /** Presentismo sin absorber: positivo descuenta, negativo suma. */
  presentismo: Array<{ importe: Num; fecha: string }>;
  /** Correcciones por ventas anuladas o restablecidas, en orden de creación. */
  correcciones: Array<{ importe: Num; tipo: "credito" | "deduccion"; creadaEl: string }>;
  /** Parte del profesional en señas retenidas por inasistencia. */
  senasRetenidas: Num[];
};

export function deudaConProfesional(d: DatosDeudaProfesional, ahora: Date = new Date()): number {
  const tope = ahora.getTime();
  const desde = d.ultima ? Date.parse(d.ultima.prepared_at) : -Infinity;
  const enPeriodo = (f: string) => Date.parse(f) > desde && Date.parse(f) <= tope;
  const suma = (xs: Num[]) => xs.reduce<number>((s, x) => s + n(x), 0);
  const deAnterior = d.ultima
    ? Math.max(0, n(d.ultima.total_to_settle) - n(d.ultima.amount_paid)) - n(d.ultima.advance_balance_carried)
    : 0;
  const ganado = suma(
    d.ganado
      .filter((g) => !g.cobradaEnPartes && g.estado !== "pendiente" && g.estado !== "parcial" && enPeriodo(g.vendidoEl))
      .map((g) => g.importe),
  );
  const posteriores = suma(d.cobrosPosteriores.filter((c) => enPeriodo(c.cobradoEl)).map((c) => c.importe));
  const adelantos = suma(d.adelantos.filter((a) => Date.parse(a.fecha) <= tope).map((a) => a.importe));
  const diaDesde = d.ultima?.prepared_at.slice(0, 10) ?? "";
  const presentismo = suma(d.presentismo.filter((p) => p.fecha > diaDesde).map((p) => p.importe));
  const creditos = suma(d.correcciones.filter((c) => c.tipo === "credito").map((c) => c.importe));
  let disponible =
    deAnterior + ganado + posteriores + creditos + suma(d.senasRetenidas) - adelantos - presentismo;
  // Cada descuento entra completo o espera a la próxima liquidación, en orden.
  for (const c of d.correcciones.filter((x) => x.tipo === "deduccion")) {
    if (n(c.importe) > disponible) break;
    disponible -= n(c.importe);
  }
  return Math.max(0, disponible);
}
