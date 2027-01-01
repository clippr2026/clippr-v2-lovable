// Comisión del medio de pago (lo que le descuentan al NEGOCIO por cobrar con tarjeta, QR o transferencia).
// Es un costo financiero: nunca se confunde con el descuento al cliente (payments.discount)
// ni con la comisión del profesional (commission_records).

export type MedioConComision = "transfer" | "debit" | "credit" | "qr";

export const MEDIOS_CON_COMISION: MedioConComision[] = ["transfer", "debit", "credit", "qr"];

export const MEDIO_COMISION_LABEL: Record<MedioConComision, string> = {
  transfer: "Transferencia",
  debit: "Tarjeta de débito",
  credit: "Tarjeta de crédito",
  qr: "QR",
};

export type PorcentajesMedios = Partial<Record<MedioConComision, number>>;

export function esMedioConComision(m: string | null | undefined): m is MedioConComision {
  return (MEDIOS_CON_COMISION as string[]).includes(m ?? "");
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Porcentaje válido (0–100, hasta 2 decimales); vacío o inválido = 0. */
export function normalizarPorcentaje(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return 0;
  return r2(Math.min(n, 100));
}

/** Lo que se va escribiendo en el campo: hasta 100, con coma o punto y 2 decimales. Lo inválido deja lo anterior. */
export function escribirPorcentaje(escrito: string, anterior: string): string {
  const t = escrito.replace(/\./g, ",").replace(/[^\d,]/g, "");
  if (t === "") return "";
  return /^\d{0,3}(,\d{0,2})?$/.test(t) && Number(t.replace(",", ".") || 0) <= 100 ? t : anterior;
}

export function comisionDesdePorcentaje(base: number, pct: number): number {
  return r2((Math.max(0, base) * Math.max(0, pct)) / 100);
}

/** Cuando se edita el neto: la comisión real es la diferencia, nunca mayor al importe ni negativa. */
export function comisionDesdeNeto(base: number, neto: number): number {
  const n = Number.isFinite(neto) ? neto : base;
  return r2(Math.min(Math.max(base - n, 0), Math.max(base, 0)));
}

export function porcentajeReal(base: number, comision: number): number {
  return base > 0 ? r2((comision / base) * 100) : 0;
}

export type LineaComision = {
  method: MedioConComision;
  /** Importe cobrado con este medio. */
  base: number;
  /** Porcentaje configurado (el predeterminado de Configuración). */
  pctConfigurado: number;
  /** Comisión final ($), ya sea la calculada o la que resulta de editar el neto. */
  comision: number;
  /** Neto a recibir (base − comisión). */
  neto: number;
  /** El usuario modificó el neto a mano. */
  editado: boolean;
};

export function armarLinea(
  method: MedioConComision,
  base: number,
  pctConfigurado: number,
): LineaComision {
  const comision = comisionDesdePorcentaje(base, pctConfigurado);
  return {
    method,
    base: r2(base),
    pctConfigurado,
    comision,
    neto: r2(base - comision),
    editado: false,
  };
}

/** Líneas a confirmar: una por cada medio con comisión (> 0%) y con importe cobrado. */
export function lineasDeCobro(
  pagos: Array<{ method: string; amount: number }>,
  porcentajes: PorcentajesMedios,
): LineaComision[] {
  const porMedio = new Map<MedioConComision, number>();
  for (const p of pagos) {
    if (!esMedioConComision(p.method) || !(p.amount > 0)) continue;
    porMedio.set(p.method, (porMedio.get(p.method) ?? 0) + p.amount);
  }
  const out: LineaComision[] = [];
  for (const [method, base] of porMedio) {
    const pct = normalizarPorcentaje(porcentajes[method] ?? 0);
    if (pct > 0) out.push(armarLinea(method, base, pct));
  }
  return out;
}

export function conNetoEditado(l: LineaComision, neto: number): LineaComision {
  const comision = comisionDesdeNeto(l.base, neto);
  return { ...l, comision, neto: r2(l.base - comision), editado: true };
}

export type ResumenComision = {
  /** Comisión total del cobro ($). */
  feeAmount: number;
  /** Porcentaje real total sobre lo cobrado con medios con comisión. */
  feePct: number | null;
  /** Neto del cobro entero (todo lo cobrado − comisión). */
  netAmount: number;
  /** Comisión por medio (para repartir en pagos múltiples). */
  porMedio: Partial<Record<MedioConComision, { fee: number; net: number }>>;
};

/** Resume las líneas confirmadas. `totalCobrado` es todo lo cobrado (con y sin comisión). */
export function resumirComision(lineas: LineaComision[], totalCobrado: number): ResumenComision {
  const feeAmount = r2(lineas.reduce((s, l) => s + l.comision, 0));
  const baseCon = lineas.reduce((s, l) => s + l.base, 0);
  const porMedio: ResumenComision["porMedio"] = {};
  for (const l of lineas) porMedio[l.method] = { fee: l.comision, net: l.neto };
  return {
    feeAmount,
    feePct: baseCon > 0 ? porcentajeReal(baseCon, feeAmount) : null,
    netAmount: r2(totalCobrado - feeAmount),
    porMedio,
  };
}
