// Regla de «Cálculo de comisiones» (Configuración → Cálculo de comisiones).
// Define SOBRE QUÉ importe se calcula la comisión de un profesional. No toca montos fijos,
// pagos parciales, propinas ni liquidaciones ya hechas: solo la base del porcentaje de cada ítem.
// Guardada en business_settings.schedule._commissionRule. Sin configurar = comportamiento de siempre.

export type CommissionBase = "efectivo" | "lista" | "abonado";

export type CommissionRule = {
  /** efectivo: tope = precio en efectivo. lista: precio de lista, sin importar cómo pague. abonado: lo que pagó el cliente. */
  base: CommissionBase;
  /** true: si el cliente abona menos (descuento/promoción) la comisión baja con lo abonado. */
  descuentos: boolean;
};

export const DEFAULT_COMMISSION_RULE: CommissionRule = { base: "efectivo", descuentos: true };

export function normalizeCommissionRule(raw: unknown): CommissionRule {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    base: r.base === "abonado" ? "abonado" : r.base === "lista" ? "lista" : "efectivo",
    descuentos: r.descuentos === false ? false : true,
  };
}

/** Base de comisión de UNA línea (qty ya multiplicada): bruto, descuento atribuido y tope de precio efectivo. */
export function commissionBaseForRule(
  rule: CommissionRule,
  grossLine: number,
  discountLine: number,
  capLine: number | null,
  listLine: number | null = null,
): number {
  const gross = Math.max(0, grossLine);
  if (rule.base === "lista") {
    const lista = listLine != null && listLine > 0 ? listLine : gross;
    return rule.descuentos ? Math.max(0, lista - Math.max(0, discountLine)) : lista;
  }
  const neto = Math.max(0, gross - Math.max(0, discountLine));
  const cap = capLine != null && capLine > 0 ? capLine : null;
  if (rule.base === "abonado") return rule.descuentos ? neto : gross;
  if (rule.descuentos) return cap != null ? Math.min(cap, neto) : neto;
  return cap != null ? cap : gross;
}

/** Ejemplo de las explicaciones: efectivo $22.000, lista $24.000, promoción que deja el precio en $19.000, comisión 45%. */
export const COMMISSION_EXAMPLE = { efectivo: 22000, lista: 24000, descuento: 5000, pct: 45 };

export type EjemploComision = { enEfectivo: number; enCredito: number; conPromo: number };

/** Comisión del ejemplo con una regla: los importes salen de la misma cuenta que usa Caja. */
export function ejemploComision(rule: CommissionRule): EjemploComision {
  const { efectivo, lista, descuento, pct } = COMMISSION_EXAMPLE;
  const calc = (gross: number, disc: number) =>
    Math.round((commissionBaseForRule(rule, gross, disc, efectivo, lista) * pct) / 100);
  return { enEfectivo: calc(efectivo, 0), enCredito: calc(lista, 0), conPromo: calc(lista, descuento) };
}
