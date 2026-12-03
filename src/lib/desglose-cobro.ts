// Desglose del cobro de una venta: seña, pagos al finalizar (uno o varios medios), cobros parciales y saldo.
// Solo arma lo que se muestra: no cambia cómo cuenta la caja (la seña entra el día que se acredita y
// el resto el día que se cobra; ver register-payment.ts → applyDepositToSplits).

export type SenaDelTurno = { monto: number; metodo: string | null; fecha: string | null; depositId: string | null; conComprobante: boolean };
export type CobroParcial = { id: string; monto: number; metodo: string | null; fecha: string; comprobante: string | null; reversa?: string | null };

export type FilaCobro = {
  key: string;
  tipo: "sena" | "pago" | "reversa";
  titulo: string;
  metodo: string | null;
  fecha: string | null;
  monto: number;
  comprobante: string | null;
  depositId?: string | null;
  senaConComprobante?: boolean;
};

export type DesgloseCobro = { filas: FilaCobro[]; totalAbonado: number; saldo: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function armarDesgloseCobro(v: {
  total: number;
  propina: number;
  estado: string;
  metodo: string;
  splits: Array<{ method?: string | null; amount?: number | string | null; receipt_path?: string | null }> | null;
  comprobante: string | null;
  cobradoEn: string;
  cobradoHastaAhora: number;
  sena: SenaDelTurno | null;
  cobros: CobroParcial[] | null;
}): DesgloseCobro {
  const filas: FilaCobro[] = [];
  const conSaldo = v.estado === "pendiente" || v.estado === "parcial";
  const filaSena = (monto: number): FilaCobro => ({
    key: "sena",
    tipo: "sena",
    titulo: "Seña abonada",
    metodo: v.sena?.metodo ?? null,
    fecha: v.sena?.fecha ?? null,
    monto: r2(monto),
    comprobante: null,
    depositId: v.sena?.depositId ?? null,
    senaConComprobante: v.sena?.conComprobante ?? false,
  });

  if (conSaldo) {
    const cobros = v.cobros ?? [];
    const sumaCobros = r2(cobros.reduce((s, c) => s + c.monto, 0));
    // La seña está dentro de lo cobrado (sin renglón propio en los cobros): se muestra solo si de verdad se acreditó.
    const senaAcreditada = r2(Math.max(0, v.cobradoHastaAhora - sumaCobros));
    const montoSena = v.sena ? Math.min(v.sena.monto, v.total) : 0;
    if (montoSena > 0 && senaAcreditada >= montoSena - 0.5) filas.push(filaSena(montoSena));
    for (const c of cobros) {
      filas.push({
        key: c.id,
        tipo: c.monto < 0 ? "reversa" : "pago",
        titulo: c.monto < 0 ? "Reversión de cobro" : "Pago",
        metodo: c.metodo,
        fecha: c.fecha,
        monto: r2(c.monto),
        comprobante: c.comprobante,
      });
    }
    const totalAbonado = r2(Math.max(0, v.cobradoHastaAhora));
    return { filas, totalAbonado, saldo: r2(Math.max(0, v.total - totalAbonado)) };
  }

  const splits = (v.splits ?? []).filter((s) => s.method && Number(s.amount) > 0);
  const montoSena = r2(splits.filter((s) => s.method === "sena").reduce((s, x) => s + Number(x.amount), 0));
  const pagos = splits.filter((s) => s.method !== "sena");
  if (montoSena > 0) filas.push(filaSena(montoSena));
  const tituloPago = montoSena > 0 ? "Pago al finalizar el servicio" : "Pago";
  if (pagos.length > 0) {
    for (const [i, s] of pagos.entries()) {
      filas.push({
        key: `p${i}`,
        tipo: "pago",
        titulo: pagos.length === 1 ? tituloPago : `${tituloPago} (${i + 1} de ${pagos.length})`,
        metodo: s.method ?? null,
        fecha: v.cobradoEn,
        monto: r2(Number(s.amount)),
        comprobante: s.receipt_path ?? null,
      });
    }
  } else if (splits.length === 0) {
    const monto = r2(v.total + v.propina);
    if (monto > 0) filas.push({ key: "p0", tipo: "pago", titulo: tituloPago, metodo: v.metodo, fecha: v.cobradoEn, monto, comprobante: v.comprobante });
  }
  const totalAbonado = r2(filas.reduce((s, f) => s + f.monto, 0));
  return { filas, totalAbonado, saldo: r2(Math.max(0, v.total + v.propina - totalAbonado)) };
}
