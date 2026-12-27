// Resumen por medio de pago de «Movimientos del día» (Caja): lo que entró HOY y por qué medio.
// Usa el mismo reparto que el efectivo y el dinero digital de la caja (computeExpectedCashAndDigital):
//   · Pago con varios medios → cada parte va al suyo.
//   · Seña → cuenta el día en que se aprueba y en el medio en que se pagó; al cobrar el turno no se vuelve a contar.
//   · Propina → plata real: va con el medio del cobro.
// Solo arma lo que se muestra: no modifica la caja ni los cierres.
import {
  collectionPaymentIdSet,
  cuentaPorCobros,
  distributeCobroByMethod,
  isCountableCajaPayment,
  normalizeCierreMethodKey,
  receivedDistribution,
  type PaymentSplitRaw,
} from "@/lib/caja-cierre";

type Pago = {
  id?: string | null;
  status?: string | null;
  total?: number | null;
  amount?: number | null;
  tip?: number | null;
  tip_amount?: number | null;
  method?: string | null;
  payment_method?: string | null;
  splits?: PaymentSplitRaw[] | null;
  payment_collections?: unknown;
};
type Cobro = { amount?: number | null; method?: string | null; payment_id?: string | null };
type Movimiento = { type: string; amount: number | null; method?: string | null; deposit_id?: string | null };

export type ResumenMovimientosDia = {
  medios: Array<{ method: string; total: number; count: number }>;
  total: number;
  propinas: number;
};

export function resumenMovimientosDia({
  pagos,
  cobros,
  movimientos,
}: {
  pagos: Pago[];
  cobros: Cobro[];
  /** Movimientos de caja del día: solo se toman los de señas (los ingresos y retiros a mano no son ventas). */
  movimientos: Movimiento[];
}): ResumenMovimientosDia {
  const grupos = new Map<string, { method: string; total: number; count: number }>();
  const sumar = (medio: string | null | undefined, monto: number) => {
    if (monto === 0) return;
    const clave = normalizeCierreMethodKey(medio);
    const method = clave === "cuenta" ? "transfer" : clave;
    const g = grupos.get(method) ?? { method, total: 0, count: 0 };
    g.total += monto;
    g.count += 1;
    grupos.set(method, g);
  };

  let propinas = 0;
  const viaCobros = collectionPaymentIdSet(cobros);
  for (const p of pagos) {
    if (cuentaPorCobros(p, viaCobros)) continue;
    // Pendiente/parcial: su plata entra por los cobros. Anulado/reembolsado: no aportó plata.
    if (!isCountableCajaPayment(p.status)) continue;
    const medio = p.method ?? p.payment_method;
    const propina = Number(p.tip_amount ?? p.tip ?? 0);
    propinas += propina;
    const reparto = receivedDistribution(
      distributeCobroByMethod(Number(p.total ?? p.amount ?? 0), propina, medio, p.splits),
      medio,
    );
    for (const [clave, v] of Object.entries(reparto)) sumar(clave, v.monto + v.propina);
  }
  for (const c of cobros) sumar(c.method, Number(c.amount ?? 0));
  for (const m of movimientos) {
    if (m.deposit_id) sumar(m.method, (m.type === "retiro" ? -1 : 1) * Number(m.amount ?? 0));
  }

  const medios = [...grupos.values()].sort((a, b) => b.total - a.total);
  return { medios, total: medios.reduce((s, g) => s + g.total, 0), propinas };
}
