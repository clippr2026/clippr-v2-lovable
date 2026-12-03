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
  // El rol Propietario está protegido: no se asigna a nadie ni se le quita al propietario.
  if (rolNuevo === "admin_general" && objetivo?.role !== "admin_general") return "El rol Propietario no se puede asignar.";
  if (objetivo?.role === "admin_general" && rolNuevo && rolNuevo !== "admin_general") return "El rol del propietario no se puede cambiar.";
  if (nivel === "propietario") return null;
  if (objetivo && (objetivo.esDueno || objetivo.role === "admin_general")) return "Solo el propietario puede modificar al propietario.";
  // Nadie (salvo el propietario) puede cambiar su propio rol ni sus permisos.
  if (objetivo?.esUnoMismo) return "No podés cambiar tu propio rol ni tus permisos.";
  if (objetivo?.role === "socio" || rolNuevo === "socio") return "Solo el propietario puede asignar o modificar el rol Socio.";
  // Nadie da permisos que no tiene.
  const extra = Object.entries(permisosNuevos ?? {}).some(
    ([clave, valor]) => valor === true && clave !== "panel_profesionales" && permisosPropios?.[clave] !== true,
  );
  if (extra) return "No podés dar permisos que no tenés.";
  if (nivel === "socio") return null;
  // Administrador: solo gestiona profesionales.
  if (objetivo && objetivo.role !== "profesional") return "Solo el propietario o un socio pueden modificar a esa persona.";
  if (rolNuevo && rolNuevo !== "profesional") return "Solo el propietario o un socio pueden asignar ese rol.";
  return null;
}

/**
 * La suscripción es exclusiva del propietario. El rol Profesional no tiene permisos administrativos:
 * solo Mi Panel (las tareas administrativas son de Socio, Encargado o Recepcionista).
 */
export function permisosSegunRol(rol: string, permisos: Record<string, unknown>): Record<string, unknown> {
  if (rol === "profesional") {
    return { ...Object.fromEntries(Object.keys(permisos).map((k) => [k, false])), panel_profesionales: true };
  }
  return rol === "admin_general" ? permisos : { ...permisos, plan_facturacion: false };
}

/**
 * Solo se puede definir la contraseña de una cuenta creada por este mismo negocio, que no tenga
 * otros accesos ni sea dueña de un negocio.
 */
export function puedeCambiarClave(cuenta: { negocioDeAlta?: unknown; otrosAccesos: number; negociosPropios: number }, negocio: string): boolean {
  return cuenta.negocioDeAlta === negocio && cuenta.otrosAccesos === 0 && cuenta.negociosPropios === 0;
}
