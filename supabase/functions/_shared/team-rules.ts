// Quién puede administrar a quién en el equipo. Lo usa la función invite-team-member (servidor).

export type Nivel = "propietario" | "socio" | "administrador" | "ninguno";

export const ROLES_ASIGNABLES = ["admin_general", "socio", "admin_local", "recepcionista", "profesional"];
export const PUESTOS = ["profesional", "encargado", "recepcionista"];

const REVOCADOS = ["suspended", "deleted", "removed", "inactive", "blocked"];

type Fila = { role?: string | null; status?: string | null; permissions?: Record<string, unknown> | null } | null | undefined;

export function nivelDe(esDueno: boolean, fila: Fila): Nivel {
  if (esDueno) return "propietario";
  if (!fila || REVOCADOS.includes(String(fila.status ?? "active").toLowerCase())) return "ninguno";
  if (fila.role === "admin_general") return "propietario";
  if (fila.role === "socio") return "socio";
  if (fila.role !== "profesional" && fila.permissions?.equipo === true) return "administrador";
  return "ninguno";
}

export type Pedido = {
  nivel: Nivel;
  // Persona sobre la que se actúa (null al crear).
  objetivo: { role: string | null; esDueno: boolean; esUnoMismo: boolean } | null;
  rolNuevo?: string | null;
  permisosNuevos?: Record<string, unknown> | null;
  permisosPropios?: Record<string, unknown> | null;
};

/** Devuelve el motivo del rechazo, o null si está permitido. */
export function motivoRechazo({ nivel, objetivo, rolNuevo, permisosNuevos, permisosPropios }: Pedido): string | null {
  if (nivel === "ninguno") return "No tenés permisos para administrar el equipo.";
  if (rolNuevo && !ROLES_ASIGNABLES.includes(rolNuevo)) return "Ese rol no existe.";
  if (nivel === "propietario") return null;
  if (objetivo && (objetivo.esDueno || objetivo.role === "admin_general")) return "Solo el propietario puede modificar al propietario.";
  if (rolNuevo === "admin_general") return "Solo el propietario puede asignar ese rol.";
  if (nivel === "socio") return null;
  // Administrador: solo gestiona profesionales y no puede dar permisos que no tiene.
  if (objetivo && objetivo.role !== "profesional") return "Solo el propietario o un socio pueden modificar a esa persona.";
  if (objetivo?.esUnoMismo) return "No podés cambiar tu propio acceso.";
  if (rolNuevo && rolNuevo !== "profesional") return "Solo el propietario o un socio pueden asignar ese rol.";
  const extra = Object.entries(permisosNuevos ?? {}).some(
    ([clave, valor]) => valor === true && clave !== "panel_profesionales" && permisosPropios?.[clave] !== true,
  );
  return extra ? "No podés dar permisos que no tenés." : null;
}

/** La suscripción es exclusiva del propietario. */
export function permisosSegunRol(rol: string, permisos: Record<string, unknown>): Record<string, unknown> {
  return rol === "admin_general" ? permisos : { ...permisos, plan_facturacion: false };
}

/**
 * Solo se puede definir la contraseña de una cuenta creada por este mismo negocio, que no tenga
 * otros accesos ni sea dueña de un negocio.
 */
export function puedeCambiarClave(cuenta: { negocioDeAlta?: unknown; otrosAccesos: number; negociosPropios: number }, negocio: string): boolean {
  return cuenta.negocioDeAlta === negocio && cuenta.otrosAccesos === 0 && cuenta.negociosPropios === 0;
}
