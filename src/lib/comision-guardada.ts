// Con qué reglas y precios se calculó la comisión de cada ítem al cobrar. Se guarda dentro de payments.items[].comision
// para que «Corregir cobro» recalcule con lo que regía ese día y no con la configuración de hoy.
import { normalizeCommissionRule, type CommissionRule } from "@/lib/commission-rule";
import { comisionAplicada, comisionDeVenta, computeCommissionAmount, importeNoComisionable, type CommissionableItem, type EmployeeCommissionMap } from "@/lib/service-pricing";

export type ComisionGuardada = {
  profesional: string;
  base: CommissionRule["base"];
  descuentos: boolean;
  /** Precios por unidad de esa venta. */
  lista: number;
  efectivo: number;
  /** Tope de la base (precio en efectivo del servicio); null = sin tope. */
  tope: number | null;
  /** null = ese ítem no generaba comisión. */
  modo: "percent" | "fixed" | null;
  valor: number;
  noComisionable: number;
};

export function guardarComision(
  item: CommissionableItem & { cashPrice?: number | null },
  profesional: string,
  mapa: EmployeeCommissionMap | null | undefined,
  regla: CommissionRule,
): ComisionGuardada {
  const c = comisionAplicada(item, profesional, mapa);
  const lista = Number(item.commissionListPrice ?? item.listPrice ?? item.amount) || 0;
  return {
    profesional,
    base: regla.base,
    descuentos: regla.descuentos,
    lista,
    efectivo: Number(item.cashPrice ?? lista) || 0,
    tope: item.effectivePrice != null && Number(item.effectivePrice) > 0 ? Number(item.effectivePrice) : null,
    modo: c?.mode ?? null,
    valor: c?.value ?? 0,
    noComisionable: importeNoComisionable(item.serviceId, mapa),
  };
}

export type DatosCorreccion = {
  items: Array<{
    id: string | null;
    qty: number;
    savedUnit: number;
    listUnit: number | null;
    cashUnit: number | null;
    cap: number | null;
    isCatalog: boolean;
  }>;
  commissionsMap: EmployeeCommissionMap | null;
  commissionRule: CommissionRule;
  /** true: todo sale de lo guardado en el cobro. false: cobro anterior a esto, se usa la configuración de hoy. */
  delCobro: boolean;
};

/** Lo guardado en el cobro, listo para recalcular. null si falta en algún ítem o si la venta cambió de profesional. */
export function datosDelCobro(items: unknown, profesional: string | null | undefined): DatosCorreccion | null {
  const filas = (Array.isArray(items) ? items : []) as Array<{ id?: string | null; amount?: number; qty?: number; is_catalog?: boolean; comision?: ComisionGuardada }>;
  if (!profesional || filas.length === 0 || filas.some((f) => !f?.comision || f.comision.profesional !== profesional)) return null;
  const propias: EmployeeCommissionMap[string] = {};
  const delServicio: EmployeeCommissionMap[string] = {};
  for (const { id, comision: c } of filas) {
    if (!id || !c) continue;
    if (c.modo) propias[id] = { enabled: true, mode: c.modo, value: String(c.valor) };
    if (c.noComisionable > 0) delServicio[id] = { mode: "percent", value: "", noComisionable: c.noComisionable };
  }
  return {
    items: filas.map((f) => {
      const qty = Number(f.qty ?? 1) || 1;
      const c = f.comision!;
      return { id: f.id ?? null, qty, savedUnit: Number(f.amount ?? 0) / qty, listUnit: c.lista, cashUnit: c.efectivo, cap: c.tope, isCatalog: Boolean(f.is_catalog) };
    }),
    commissionsMap: { [profesional]: propias, "*": delServicio },
    commissionRule: normalizeCommissionRule(filas[0].comision),
    delCobro: true,
  };
}

/**
 * Comisión de una venta corregida. `monto` es el importe antes del descuento que muestra «Corregir cobro»: los precios de
 * los ítems siempre suman eso. En una segunda corrección los ítems conservan el precio del cobro original, así que se
 * toma el del medio de pago actual y, si tampoco coincide, se ajustan en proporción.
 */
export function comisionCorregida(
  datos: DatosCorreccion,
  profesional: string | null,
  { monto, descuento, enEfectivo, mismoMedio }: { monto: number; descuento: number; enEfectivo: boolean; mismoMedio: boolean },
): number {
  type Item = DatosCorreccion["items"][number];
  const delMedio = (it: Item) => (enEfectivo ? it.cashUnit : it.listUnit) ?? it.savedUnit;
  const suma = (precio: (it: Item) => number) => datos.items.reduce((s, it) => s + precio(it) * it.qty, 0);
  const coincide = (precio: (it: Item) => number) => Math.abs(suma(precio) - monto) < 1;
  const cobrado = (it: Item) => it.savedUnit;
  const precio = mismoMedio && (coincide(cobrado) || !coincide(delMedio)) ? cobrado : delMedio;
  const bruto = suma(precio);
  const ajuste = bruto > 0 && !coincide(precio) ? monto / bruto : 1;
  const lineas = datos.items.map((it) => {
    const amount = precio(it) * ajuste;
    return {
      amount,
      qty: it.qty,
      serviceId: it.id,
      effectivePrice: it.isCatalog ? null : it.cap,
      listPrice: it.listUnit,
      // El descuento se reparte entre los ítems según su peso.
      discountAmount: monto > 0 ? (descuento * amount * it.qty) / monto : 0,
      isCatalog: it.isCatalog,
    };
  });
  return comisionDeVenta(computeCommissionAmount(lineas, profesional, datos.commissionsMap, {}, datos.commissionRule), monto - descuento);
}
