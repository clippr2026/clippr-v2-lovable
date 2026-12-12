// Gastos: tipo (Fijo / Variable / Ocasional) y origen del dinero.
//   · "caja"  — Caja del día: sale del efectivo o del dinero en cuenta y entra en el cierre.
//   · "otros" — Otros fondos: el gasto se registra y cuenta una vez en reportes, pero no
//               baja Efectivo del día / Dinero en cuenta del día ni entra en el cierre.
// funds_source null = gasto histórico o de una app anterior: se trata como "caja".
export type ExpenseFundsSource = "caja" | "otros";
export type ExpenseKind = "fijo" | "variable" | "ocasional";

export const EXPENSE_KINDS: { value: ExpenseKind; label: string; hint: string }[] = [
  { value: "fijo", label: "Fijo", hint: "Se repite: alquiler, internet, sueldos" },
  { value: "variable", label: "Variable", hint: "Cambia con la actividad: insumos, mercadería" },
  { value: "ocasional", label: "Ocasional", hint: "De vez en cuando: reparaciones, equipamiento" },
];

export function expenseAffectsCaja(source: string | null | undefined): boolean {
  return source !== "otros";
}

export function expenseOriginLabel(source: string | null | undefined): string {
  return source === "otros" ? "No descontado de caja" : source === "caja" ? "Descontado de caja" : "Descontado de caja (anterior)";
}

// Tipo legible. Gastos históricos: se muestra su categoría vieja (Alquiler, Insumos…)
// sin reclasificarla.
export function expenseKindLabel(type: string | null | undefined, category?: string | null): string {
  const kind = EXPENSE_KINDS.find((k) => k.value === type);
  if (kind) return kind.label;
  const legacy = (category || type || "").trim();
  return legacy ? legacy.charAt(0).toUpperCase() + legacy.slice(1) : "—";
}

// Gastos fijos pagados desde Fondos del negocio (Finanzas): quedan solo en Finanzas e informes, nunca entre los
// egresos ni los movimientos de Caja, ni en el total de gastos del cierre. Caja recibe solo sus ids (sin detalle).
// Si la consulta falla, se devuelve vacío y Caja se ve como antes.
export async function idsGastosDeFondos(
  businessId: string,
  branchId: string | null,
  desde: string,
  hasta: string,
): Promise<Set<string>> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.rpc("caja_gastos_de_fondos_v1" as any, {
    p_business: businessId,
    p_branch: branchId,
    p_desde: desde,
    p_hasta: hasta,
  });
  if (error || !Array.isArray(data)) return new Set();
  return new Set((data as unknown[]).map((x) => String(typeof x === "object" && x ? Object.values(x)[0] : x)));
}
