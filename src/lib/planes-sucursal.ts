import type { PlanClave, Suscripcion } from "@/lib/suscripcion-admin";

export const ORDEN_PLANES: PlanClave[] = ["individual", "equipo", "negocio"];
export type Asignacion = Record<string, PlanClave>;

/** Lugares que ocupa una sucursal: integrantes activos + invitaciones sin aceptar (mismo criterio que el servidor). */
export const lugaresOcupados = (d: { integrantes: number; invitados?: number }) => d.integrantes + (d.invitados ?? 0);

export const entraEnPlan = (sus: Suscripcion, plan: PlanClave, ocupados: number) => {
  const max = sus.planes[plan].max;
  return max == null || ocupados <= max;
};

export const precioPlan = (sus: Suscripcion, plan: PlanClave) => sus.precio_especial ?? sus.planes[plan].precio;

/**
 * Cuántos planes de cada tipo quedan contratados: los de las sucursales más los lugares reservados que ya existían. Una
 * sucursal que se cambia de plan se lleva su lugar, y si llega a un plan con un lugar reservado libre, lo usa.
 */
export function cuposDePlanes(cupos: Record<PlanClave, number>, inicial: Asignacion, actual: Asignacion, quitados: Partial<Record<PlanClave, number>> = {}) {
  const contar = (a: Asignacion, p: PlanClave) => Object.values(a).filter((x) => x === p).length;
  return Object.fromEntries(
    ORDEN_PLANES.map((p) => {
      const salieron = Object.keys(inicial).filter((id) => inicial[id] === p && actual[id] !== p).length;
      return [p, Math.max(contar(actual, p), cupos[p] - salieron - (quitados[p] ?? 0))];
    }),
  ) as Record<PlanClave, number>;
}

/** Subtotal, descuento y total con los planes elegidos: mismo cálculo que el servidor (_suscripcion_estado). */
export function totalPlanes(sus: Suscripcion, cupos: Record<PlanClave, number>) {
  const subtotal = ORDEN_PLANES.reduce((t, p) => t + cupos[p] * precioPlan(sus, p), 0);
  if (sus.estado === "sin_cargo") return { subtotal, descuento: subtotal, total: 0 };
  const descuento =
    sus.descuento_pct != null ? Math.round(subtotal * sus.descuento_pct) / 100 : sus.descuento_monto != null ? Math.min(sus.descuento_monto, subtotal) : 0;
  return { subtotal, descuento, total: Math.max(0, subtotal - descuento) };
}

/** Desde cuándo rige un cambio de plan: los lugares cambian al confirmar; el importe, en el próximo pago. */
export function vigenciaCambio(sus: Suscripcion, fecha: (iso: string) => string): string {
  if (sus.estado === "sin_cargo")
    return sus.bonificada_hasta
      ? `El plan cambia al confirmar. Empezás a pagarlo cuando termine tu bonificación, el ${fecha(sus.bonificada_hasta)}.`
      : "El plan cambia al confirmar. No pagás nada mientras tu suscripción esté bonificada.";
  if (sus.estado === "prueba") return `El plan cambia al confirmar. Empezás a pagarlo cuando termine tu prueba, el ${fecha(sus.vence)}.`;
  if (sus.estado === "activa") return `El plan cambia al confirmar. El nuevo importe se paga desde tu próximo vencimiento, el ${fecha(sus.vence)}.`;
  return "El plan cambia al confirmar y el nuevo importe se aplica al pago que tenés pendiente.";
}
