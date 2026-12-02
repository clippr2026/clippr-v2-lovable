// Puesto de trabajo: es informativo, no define permisos (eso lo hace el rol de acceso).
export const PUESTOS = [
  { id: "profesional", nombre: "Profesional" },
  { id: "encargado", nombre: "Encargado" },
  { id: "recepcionista", nombre: "Recepcionista" },
] as const;

export type Puesto = (typeof PUESTOS)[number]["id"];

type Acceso = { role?: string | null; job_title?: string | null } | null | undefined;

/** Puesto guardado. Los accesos anteriores con rol "recepcionista" cuentan como ese puesto. */
export function puestoDe(acceso: Acceso): Puesto | null {
  const guardado = PUESTOS.find((p) => p.id === acceso?.job_title)?.id;
  return guardado ?? (acceso?.role === "recepcionista" ? "recepcionista" : null);
}

export const esRecepcion = (acceso: Acceso) => puestoDe(acceso) === "recepcionista";

/**
 * Quienes pueden «Registrar su jornada» con su propio usuario (no tienen ficha de profesional): encargados y
 * recepcionistas. Propietario y socios no fichan; los profesionales fichan con su ficha.
 */
export const fichaConUsuario = (acceso: Acceso) => {
  if (!acceso || acceso.role === "profesional" || acceso.role === "admin_general" || acceso.role === "owner" || acceso.role === "socio") return false;
  const puesto = puestoDe(acceso);
  return puesto === "recepcionista" || puesto === "encargado";
};

export const nombrePuesto = (puesto: Puesto | null) => PUESTOS.find((p) => p.id === puesto)?.nombre ?? null;

// Nombres de los roles de acceso. Los identificadores internos no cambian.
export const NOMBRE_ROL: Record<string, string> = {
  owner: "Propietario",
  admin_general: "Propietario",
  socio: "Socio",
  admin_local: "Administrador",
  recepcionista: "Administrador",
  profesional: "Profesional",
};

/** Un solo nombre para mostrar: el puesto de quien administra (Encargado, Recepcionista) o el rol. */
export function nombreAcceso(role: string | null | undefined, jobTitle?: string | null): string | null {
  const puesto = puestoDe({ role, job_title: jobTitle });
  if ((role === "admin_local" || role === "recepcionista") && puesto && puesto !== "profesional") return nombrePuesto(puesto);
  return role ? (NOMBRE_ROL[role] ?? null) : null;
}

// Opciones de «Invitar al equipo»: cada una define de una vez el rol de acceso y el puesto.
export const OPCIONES_INVITACION = [
  { id: "socio", nombre: "Socio", rol: "socio", puesto: null, detalle: "Acceso completo, excepto suscripción." },
  { id: "encargado", nombre: "Encargado", rol: "admin_local", puesto: "encargado", detalle: "Gestiona el negocio según los permisos asignados." },
  { id: "recepcionista", nombre: "Recepcionista", rol: "admin_local", puesto: "recepcionista", detalle: "Gestiona agenda, clientes y caja según permisos." },
  { id: "profesional", nombre: "Profesional", rol: "profesional", puesto: "profesional", detalle: "Gestiona sus turnos, atenciones, comisiones y reseñas." },
] as const;

export type OpcionInvitacion = (typeof OPCIONES_INVITACION)[number];
