// Simulador de precios del Asesor IA: ingresos, comisiones y ganancia sobre una base de ventas cobradas y las comisiones
// configuradas. El resultado y la pérdida de ventas usan la MISMA base.
import type { CommissionRule } from "@/lib/commission-rule";
import {
  computeCommissionAmount,
  computeStandardEffectivePrice,
  resolveServicePricing,
  type EmployeeCommissionMap,
  type EmployeeServiceOverrideMap,
  type ResolvableService,
} from "@/lib/service-pricing";

/** Ventas del período iguales entre sí: mismo profesional, mismo importe cobrado y misma parte en efectivo (0 a 1). */
export type VentaCobrada = { profesionalId: string | null; cobrado: number; ventas: number; efectivo?: number; /** El profesional tiene las comisiones apagadas en su ficha. */ sinComision?: boolean };

export const DIAS_BASE = 30;

/** Los últimos 30 días completos, sin contar hoy: del 2 al 31 de diciembre si hoy es 1 de enero. `hoy`: "2027-01-01". */
export function periodoBase(hoy: string) {
  const dia = (n: number) => new Date(Date.parse(`${hoy}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  return { desde: dia(DIAS_BASE), hasta: dia(1), hoy };
}

type Pago = { id: string; total?: number | null; adjustment_of_payment_id?: string | null };
/** Cada venta una sola vez: la corrección de un cobro cambia el importe de su venta, no es otra venta. */
export function sinCorrecciones<T extends Pago>(pagos: T[]): T[] {
  const extra = new Map<string, number>();
  for (const p of pagos) if (p.adjustment_of_payment_id) extra.set(p.adjustment_of_payment_id, (extra.get(p.adjustment_of_payment_id) ?? 0) + Number(p.total ?? 0));
  return pagos.filter((p) => !p.adjustment_of_payment_id).map((p) => (extra.has(p.id) ? { ...p, total: Number(p.total ?? 0) + extra.get(p.id)! } : p));
}

/** Qué parte de la venta se pagó en efectivo (0 a 1). La seña ya pagada no define el precio: se mira el resto. */
export function parteEnEfectivo(venta: { payment_method?: string | null; method?: string | null; splits?: unknown }): number {
  const partes = (Array.isArray(venta.splits) ? (venta.splits as any[]) : []).filter((s) => s && s.method !== "sena" && Number(s.amount ?? 0) > 0);
  const total = partes.reduce((a, s) => a + Number(s.amount), 0);
  if (total > 0) return partes.filter((s) => s.method === "cash").reduce((a, s) => a + Number(s.amount), 0) / total;
  return (venta.payment_method ?? venta.method) === "cash" ? 1 : 0;
}

/** Esas ventas con lo cobrado y la comisión por venta, antes y después del aumento. */
export type GrupoVentas = {
  ventas: number;
  precioActual: number;
  precioNuevo: number;
  comisionActual: number;
  comisionNueva: number;
};

/**
 * Cuánto se cobró por cada unidad de servicio de una venta: los importes de las líneas se llevan en proporción al total
 * cobrado (así quedan aplicados los descuentos, las promos y el precio en efectivo).
 */
export function unidadesCobradas(venta: { total?: number | null; items?: unknown; service_name?: string | null }) {
  const total = Number(venta.total ?? 0);
  const items = Array.isArray(venta.items) ? (venta.items as any[]).filter((it) => it && typeof it === "object") : [];
  if (items.length === 0) return [{ nombre: String(venta.service_name ?? ""), cantidad: 1, cobrado: total }];
  const suma = items.reduce((s, it) => s + Math.max(0, Number(it.amount ?? 0)), 0);
  return items
    .filter((it) => !it.is_catalog)
    .map((it) => {
      const cantidad = Number(it.qty ?? 1) > 0 ? Number(it.qty ?? 1) : 1;
      const linea = suma > 0 ? (Math.max(0, Number(it.amount ?? 0)) * total) / suma : total / items.length;
      return { nombre: String(it.name ?? ""), cantidad, cobrado: linea / cantidad };
    });
}

/**
 * Arma la base de la simulación de un servicio a partir de lo COBRADO. Cada aumento se suma al precio de lista o en
 * efectivo de cada profesional (propio o del catálogo) y lo cobrado sube en el mismo porcentaje que el precio con que se
 * pagó, así se mantienen los descuentos de siempre. Sin `aumentoEfectivo`, el precio en efectivo sube en la misma
 * proporción que el de lista. La comisión es la configurada por servicio y profesional, con el tope del precio en efectivo.
 */
export function gruposDeVentas({
  servicio,
  ventas,
  aumento,
  aumentoEfectivo,
  overrides,
  comisiones,
  regla,
}: {
  servicio: ResolvableService;
  ventas: VentaCobrada[];
  aumento: number;
  aumentoEfectivo?: number;
  overrides: EmployeeServiceOverrideMap;
  comisiones: EmployeeCommissionMap | null;
  regla?: CommissionRule;
}): GrupoVentas[] {
  const efectivoDe = (precio: number) => computeStandardEffectivePrice(precio, servicio.cash_discount) ?? 0;
  const lista = Number(servicio.price ?? 0);
  const subeEfectivo = aumentoEfectivo ?? efectivoDe(lista + aumento) - efectivoDe(lista);
  return ventas
    .filter((v) => v.ventas > 0)
    .map((v) => {
      const id = v.profesionalId;
      const antes = resolveServicePricing(servicio, id, overrides);
      // Con precio propio (de lista o en efectivo), el aumento se suma a ese precio.
      const efAntes = antes.commissionCapPrice;
      const efDespues = efAntes == null ? null : efAntes + subeEfectivo;
      const listaDespues = antes.price + aumento;
      const e = efAntes ? Math.min(1, Math.max(0, v.efectivo ?? 0)) : 0;
      const factor = (nuevo: number, viejo: number | null) => (viejo && viejo > 0 ? nuevo / viejo : 1);
      const sube = 1 + (1 - e) * (factor(listaDespues, antes.price) - 1) + e * (factor(efDespues ?? 0, efAntes) - 1);
      // Un monto fijo se paga entero al precio con que se cobró y en proporción cuando la venta tuvo un descuento.
      const precio = (1 - e) * antes.price + e * (efAntes ?? 0);
      const parteDelPrecio = precio > 0 ? Math.min(1, v.cobrado / precio) : 1;
      const comision = (cobrado: number, tope: number | null, deLista: number) => {
        if (!id || v.sinComision) return 0;
        const c = computeCommissionAmount([{ amount: cobrado, qty: 1, serviceId: servicio.id, effectivePrice: tope, listPrice: deLista }], id, comisiones, {}, regla);
        return c.pctAmount + c.fixedAmount * parteDelPrecio;
      };
      return {
        ventas: v.ventas,
        precioActual: v.cobrado,
        precioNuevo: v.cobrado * sube,
        comisionActual: comision(v.cobrado, efAntes, antes.price),
        comisionNueva: comision(v.cobrado * sube, efDespues, listaDespues),
      };
    });
}

export type Proyeccion = {
  ventasActuales: number;
  ventasProyectadas: number;
  ingresosActuales: number;
  ingresosProyectados: number;
  comisionesActuales: number;
  comisionesProyectadas: number;
  /** Ingresos menos comisiones. No descuenta otros costos. */
  gananciaActual: number;
  gananciaProyectada: number;
  difIngresos: number;
  difComisiones: number;
  difGanancia: number;
};

/** Proyección mensual contra no subir el precio. Las ventas perdidas se descuentan en proporción entre profesionales. */
export function proyectar(grupos: GrupoVentas[], perdidas = 0): Proyeccion {
  const suma = (f: (g: GrupoVentas) => number) => grupos.reduce((s, g) => s + g.ventas * f(g), 0);
  const ventas = grupos.reduce((s, g) => s + g.ventas, 0);
  const quedan = Math.max(0, ventas - Math.max(0, perdidas));
  const parte = ventas > 0 ? quedan / ventas : 0;
  const ingresosActuales = Math.round(suma((g) => g.precioActual));
  const comisionesActuales = Math.round(suma((g) => g.comisionActual));
  const ingresosProyectados = Math.round(suma((g) => g.precioNuevo) * parte);
  const comisionesProyectadas = Math.round(suma((g) => g.comisionNueva) * parte);
  const gananciaActual = ingresosActuales - comisionesActuales;
  const gananciaProyectada = ingresosProyectados - comisionesProyectadas;
  return {
    ventasActuales: ventas,
    ventasProyectadas: quedan,
    ingresosActuales,
    ingresosProyectados,
    comisionesActuales,
    comisionesProyectadas,
    gananciaActual,
    gananciaProyectada,
    difIngresos: ingresosProyectados - ingresosActuales,
    difComisiones: comisionesProyectadas - comisionesActuales,
    difGanancia: gananciaProyectada - gananciaActual,
  };
}

/** Ventas que se pueden perder al mes sin ganar menos que antes (sobre la ganancia después de comisiones). */
export function puntoEquilibrio(grupos: GrupoVentas[]): number {
  const total = grupos.reduce((s, g) => s + g.ventas, 0);
  let k = 0;
  while (k < total && proyectar(grupos, k + 1).difGanancia >= 0) k += 1;
  return k;
}
