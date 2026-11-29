// Simulador de precios del Asesor IA. Separa lo que SE CALCULA (ingresos, comisiones y ganancia sobre una base de ventas
// y las comisiones configuradas) de lo que se ESTIMA (el riesgo: Clippr no sabe cuántos clientes se van a perder).
// El resultado, la pérdida de ventas y el punto de equilibrio usan la MISMA base.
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
}: {
  servicio: ResolvableService;
  ventas: VentaCobrada[];
  aumento: number;
  overrides: EmployeeServiceOverrideMap;
  comisiones: EmployeeCommissionMap | null;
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
      const comision = (cobrado: number, tope: number | null) => {
        if (!id) return 0;
        const c = computeCommissionAmount([{ amount: cobrado, qty: 1, serviceId: servicio.id, effectivePrice: tope }], id, comisiones, {});
        return c.pctAmount + c.fixedAmount * parteDeLista;
      };
      return {
        ventas: v.ventas,
        precioActual: v.cobrado,
        precioNuevo: v.cobrado * sube,
        comisionActual: comision(v.cobrado, antes.commissionCapPrice),
        comisionNueva: comision(v.cobrado * sube, despues.commissionCapPrice),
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

/** Ventas que se pueden perder al mes sin ganar menos que hoy (sobre la ganancia después de comisiones). */
export function puntoEquilibrio(grupos: GrupoVentas[]): number {
  const total = grupos.reduce((s, g) => s + g.ventas, 0);
  let k = 0;
  while (k < total && proyectar(grupos, k + 1).difGanancia >= 0) k += 1;
  return k;
}

export type NivelRiesgo = "Sin aumento" | "Sin datos suficientes" | "Bajo" | "Medio" | "Alto";

/** Con menos ventas que esto en el período no se estima un nivel de riesgo. */
export const VENTAS_MINIMAS_RIESGO = 10;

/** Riesgo orientativo según el tamaño del aumento y las señales de demanda y de rechazo al precio. */
export function estimarRiesgo(i: {
  aumento: number;
  pctAumento: number;
  ventas: number;
  /** Ocupación atendida de los profesionales que hacen este servicio (0-100), null si no se sabe. */
  ocupacionAtendida: number | null;
  /** Clientes que se fueron por el precio en el período. */
  seFueronPorPrecio: number;
}): { riesgo: NivelRiesgo; factores: string[] } {
  if (i.aumento <= 0) return { riesgo: "Sin aumento", factores: [] };
  const factores: string[] = [];
  let pts = i.pctAumento <= 5 ? 0 : i.pctAumento <= 10 ? 1 : i.pctAumento <= 15 ? 2 : i.pctAumento <= 20 ? 3 : i.pctAumento <= 30 ? 4 : 6;
  factores.push(`aumento de ${i.pctAumento.toFixed(1).replace(".", ",")}%`);
  if (i.seFueronPorPrecio >= 1) {
    pts += i.seFueronPorPrecio >= 3 ? 2 : 1;
    factores.push(`${i.seFueronPorPrecio === 1 ? "1 cliente se fue" : `${i.seFueronPorPrecio} clientes se fueron`} por el precio`);
  }
  if (i.ocupacionAtendida != null) {
    if (i.ocupacionAtendida >= 70) {
      pts -= 1;
      factores.push(`demanda alta: quienes lo hacen están al ${i.ocupacionAtendida}%`);
    } else if (i.ocupacionAtendida < 40) {
      pts += 1;
      factores.push(`quienes lo hacen tienen lugar (${i.ocupacionAtendida}%)`);
    } else {
      factores.push(`quienes lo hacen están al ${i.ocupacionAtendida}%`);
    }
  }
  if (i.ventas < VENTAS_MINIMAS_RIESGO) return { riesgo: "Sin datos suficientes", factores };
  let riesgo: NivelRiesgo = pts <= 1 ? "Bajo" : pts <= 3 ? "Medio" : "Alto";
  // Un cliente que ya se fue por el precio es una señal real: nunca queda en riesgo bajo.
  if (i.seFueronPorPrecio >= 1 && riesgo === "Bajo") riesgo = "Medio";
  return { riesgo, factores };
}

/** Texto de la recomendación, sin presentar la estimación como una certeza. */
export function recomendacion(i: { servicio: string; ventas: number; aumento: number; pctAumento: number; riesgo: NivelRiesgo; equilibrio: number }): string {
  if (i.ventas <= 0) return `No hay ventas de ${i.servicio} en los últimos 30 días: todavía no se puede estimar.`;
  if (i.aumento <= 0) return "Elegí un aumento para ver cuánto podrías ganar.";
  const margen =
    i.equilibrio > 0
      ? `no ganás menos que hoy mientras no se pierdan más de ${i.equilibrio} ${i.equilibrio === 1 ? "venta" : "ventas"} al mes`
      : "con una sola venta menos ya ganarías menos que hoy";
  if (i.riesgo === "Sin datos suficientes") {
    return `Hay solo ${i.ventas} ${i.ventas === 1 ? "venta" : "ventas"} en el período, poco para estimar cómo responderán los clientes. Según la cuenta, ${margen}. Revisalo después de un mes.`;
  }
  if (i.riesgo === "Alto") return `Un aumento de ${i.pctAumento.toFixed(0)}% de una vez es grande. Conviene uno menor o en dos etapas; ${margen}.`;
  return `Con ${i.ventas} ventas al mes, ${margen}.${i.riesgo === "Medio" ? " Subilo y controlá las ventas durante un mes." : ""}`;
}
