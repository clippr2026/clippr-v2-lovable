// Simulador de precios del Asesor IA: ingresos, comisiones y ganancia sobre una base de ventas cobradas y las comisiones
// configuradas. El resultado y la pérdida de ventas usan la MISMA base.
import type { CommissionRule } from "@/lib/commission-rule";
import {
  computeCommissionAmount,
  resolveServicePricing,
  type EmployeeCommissionMap,
  type EmployeeServiceOverrideMap,
  type ResolvableService,
} from "@/lib/service-pricing";

/** Ventas del período iguales entre sí: mismo profesional y mismo importe cobrado por venta. */
export type VentaCobrada = { profesionalId: string | null; cobrado: number; ventas: number };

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
 * Arma la base de la simulación de un servicio a partir de lo COBRADO. El aumento se suma al precio de lista de cada
 * profesional (propio o del catálogo) y lo cobrado sube en ese mismo porcentaje, así se mantienen los descuentos de
 * siempre. La comisión es la configurada por servicio y profesional, con el tope del precio en efectivo.
 */
export function gruposDeVentas({
  servicio,
  ventas,
  aumento,
  overrides,
  comisiones,
  regla,
}: {
  servicio: ResolvableService;
  ventas: VentaCobrada[];
  aumento: number;
  overrides: EmployeeServiceOverrideMap;
  comisiones: EmployeeCommissionMap | null;
  regla?: CommissionRule;
}): GrupoVentas[] {
  const nuevo: ResolvableService = { ...servicio, price: Number(servicio.price ?? 0) + aumento };
  return ventas
    .filter((v) => v.ventas > 0)
    .map((v) => {
      const id = v.profesionalId;
      const antes = resolveServicePricing(servicio, id, overrides);
      // Si tiene precio propio, el aumento se suma a ese precio.
      const propio = id ? overrides[id]?.[servicio.id] : undefined;
      const overridesNuevos =
        id && antes.priceOverridden && propio
          ? { ...overrides, [id]: { ...overrides[id], [servicio.id]: { ...propio, price: String(antes.price + aumento) } } }
          : overrides;
      const despues = resolveServicePricing(nuevo, id, overridesNuevos);
      const sube = antes.price > 0 ? (antes.price + aumento) / antes.price : 1;
      // Un monto fijo se paga entero a precio de lista y en proporción cuando la venta se cobró con descuento.
      const parteDeLista = antes.price > 0 ? Math.min(1, v.cobrado / antes.price) : 1;
      const comision = (cobrado: number, tope: number | null, lista: number) => {
        if (!id) return 0;
        const c = computeCommissionAmount([{ amount: cobrado, qty: 1, serviceId: servicio.id, effectivePrice: tope, listPrice: lista }], id, comisiones, {}, regla);
        return c.pctAmount + c.fixedAmount * parteDeLista;
      };
      return {
        ventas: v.ventas,
        precioActual: v.cobrado,
        precioNuevo: v.cobrado * sube,
        comisionActual: comision(v.cobrado, antes.commissionCapPrice, antes.price),
        comisionNueva: comision(v.cobrado * sube, despues.commissionCapPrice, despues.price),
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
