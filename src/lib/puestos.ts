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
