import { PLANES, type PlanClave, type Suscripcion } from "@/lib/suscripcion-admin";

/** «Sucursal Recoleta» → «Recoleta». «Sucursal 2» queda igual: sin la palabra no se entendería. */
export function nombreCortoSucursal(nombre: string): string {
  const n = nombre.trim();
  const corto = n.replace(/^sucursal\s+/i, "").trim();
  return corto && !/^\d+$/.test(corto) ? corto : n;
}

const igualar = (s: string) => nombreCortoSucursal(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");

/** ¿Ya hay otra sucursal (activa o archivada) con ese nombre? */
export const nombreSucursalRepetido = (nombre: string, sucursales: Array<{ id: string; name: string }>, propia?: string) =>
  sucursales.some((b) => b.id !== propia && igualar(b.name) === igualar(nombre));

/** Nombre a guardar: si no se tocó lo que se ve (el nombre corto), queda el que ya estaba. */
export const nombreAGuardar = (escrito: string, guardado: string) => (escrito.trim() === nombreCortoSucursal(guardado) ? guardado : escrito.trim());

/**
 * Qué suma a la suscripción una sucursal nueva. Mismo criterio que el servidor (_sucursal_plan_inicial): usa un lugar
 * reservado libre si lo hay; si no, arranca con el Plan Individual y después se elige.
 */
export function costoSucursalNueva(sus: Suscripcion): { importe: number; titulo: string; detalle: string } {
  if (sus.estado === "sin_cargo") return { importe: 0, titulo: "Sin costo adicional", detalle: "Tu suscripción está bonificada." };
  const libres = sus.detalle.filter((d) => d.reservado).map((d) => d.plan);
  const libre = (["negocio", "equipo", "individual"] as PlanClave[]).find((p) => libres.includes(p));
  if (libre) return { importe: 0, titulo: "Sin costo adicional", detalle: `Usa el lugar del Plan ${PLANES[libre]} que ya tenés contratado.` };
  const importe = sus.precio_especial ?? sus.planes.individual.precio;
  return {
    importe,
    titulo: `Desde $${Math.round(importe).toLocaleString("es-AR")} más por mes`,
    detalle: `${sus.estado === "prueba" ? "Se empieza a pagar cuando termine tu prueba." : "Se suma a tu próximo pago."} Al agregarla elegís el plan.${sus.descuento > 0 ? " Es el precio antes de tu descuento." : ""}`,
  };
}
