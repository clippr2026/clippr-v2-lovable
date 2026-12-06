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

/** Ejemplo del panel: precio efectivo $20.000, lista $21.900, lista con $2.900 de descuento, comisión 50%. */
export const COMMISSION_EXAMPLE = { efectivo: 20000, lista: 21900, descuento: 2900, pct: 50 };

export function commissionExample(rule: CommissionRule) {
  const { efectivo, lista, descuento, pct } = COMMISSION_EXAMPLE;
  const calc = (gross: number, disc: number) =>
    Math.round((commissionBaseForRule(rule, gross, disc, efectivo, lista) * pct) / 100);
  return [
    { label: "Precio efectivo", precio: efectivo, comision: calc(efectivo, 0) },
    { label: "Precio lista", precio: lista, comision: calc(lista, 0) },
    { label: "Precio con descuento", precio: lista - descuento, comision: calc(lista, descuento) },
  ];
}

export type PasoComision = {
  /** id del bloque de la pantalla que se resalta. */
  objetivo: string;
  titulo: string;
  frase: string;
  filas: Array<{ medio: string; precio: number; comision: number }>;
  nota?: string;
};

/** Tour guiado de 5 pasos: los importes salen de commissionBaseForRule, igual que el simulador. */
export function pasosExplicacionComision(): PasoComision[] {
  const { efectivo, lista, descuento, pct } = COMMISSION_EXAMPLE;
  const fila = (rule: CommissionRule, medio: string, gross: number, disc = 0) => ({
    medio,
    precio: gross - disc,
    comision: Math.round((commissionBaseForRule(rule, gross, disc, efectivo, lista) * pct) / 100),
  });
  const filas = (rule: CommissionRule) => [fila(rule, "Efectivo", efectivo), fila(rule, "Transferencia", lista)];
  const r = (base: CommissionBase, descuentos = true): CommissionRule => ({ base, descuentos });
  return [
    { objetivo: "tour-efectivo", titulo: "Precio en efectivo", frase: "La comisión se calcula sobre el precio en efectivo, sin importar cómo pague el cliente.", filas: filas(r("efectivo")) },
    { objetivo: "tour-lista", titulo: "Precio de lista", frase: "La comisión se calcula sobre el precio de lista, sin importar cómo pague el cliente.", filas: filas(r("lista")) },
    { objetivo: "tour-abonado", titulo: "Precio efectivo o lista", frase: "La comisión depende del medio de pago elegido.", filas: filas(r("abonado")) },
    {
      objetivo: "tour-descuentos",
      titulo: "Descuentos activados",
      frase: "Si el cliente paga menos, la comisión puede bajar según el importe abonado.",
      filas: [...filas(r("efectivo")), fila(r("efectivo"), "Con descuento", lista, descuento)],
      nota: "Ejemplo con base en efectivo.",
    },
    {
      objetivo: "tour-descuentos",
      titulo: "Descuentos desactivados",
      frase: "Los descuentos no reducen la comisión del profesional.",
      filas: [...filas(r("efectivo", false)), fila(r("efectivo", false), "Con descuento", lista, descuento)],
      nota: "Ejemplo con base en efectivo.",
    },
  ];
}
