// Invitaciones al equipo (funciones *_team_invitation de la base).

export type EstadoInvitacion = "pending" | "awaiting" | "accepted" | "cancelled" | "rejected" | "expired";

export const ESTADO_INVITACION: Record<EstadoInvitacion, string> = {
  pending: "Invitación pendiente",
  awaiting: "Pendiente de aprobación",
  accepted: "Incorporado",
  expired: "Invitación vencida",
  cancelled: "Invitación cancelada",
  rejected: "Invitación rechazada",
};

export const enlaceInvitacion = (origen: string, codigo: string) => `${origen}/unirme?c=${codigo}`;

export const limpiarCodigo = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);

export const mostrarCodigo = (codigo: string) => (codigo.length === 10 ? `${codigo.slice(0, 5)}-${codigo.slice(5)}` : codigo);

// Los códigos usan 10 letras y números sin los que se confunden (I, O, 0, 1).
const CODIGO = /^[A-HJ-NP-Z2-9]{10}$/;

/**
 * Código dentro de lo que se escribió, pegó o escaneó: un enlace de invitación o el código suelto
 * (admite guion y espacios). Un texto cualquiera no se recorta para convertirlo en código.
 */
export function codigoDeTexto(texto: string): string | null {
  const enlace = /unirme\?(?:[^\s#]*&)?c=([A-Za-z0-9-]+)/.exec(texto);
  const limpio = (enlace ? enlace[1] : texto.trim()).toUpperCase().replace(/[\s-]/g, "");
  return CODIGO.test(limpio) ? limpio : null;
}

// La invitación abierta se recuerda mientras la persona se registra o inicia sesión.
const CLAVE = "clippr:invitacion";
const DURACION = 24 * 60 * 60 * 1000;
type Almacen = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const almacen = (): Almacen | null => (typeof window === "undefined" ? null : window.localStorage);

export function recordarInvitacion(codigo: string, a: Almacen | null = almacen(), ahora = Date.now()) {
  try {
    a?.setItem(CLAVE, JSON.stringify({ codigo, desde: ahora }));
  } catch {
    /* sin almacenamiento */
  }
}

export function olvidarInvitacion(a: Almacen | null = almacen()) {
  try {
    a?.removeItem("clippr:invitacion-aceptar");
    a?.removeItem(CLAVE);
  } catch {
    /* sin almacenamiento */
  }
}

export function invitacionRecordada(a: Almacen | null = almacen(), ahora = Date.now()): string | null {
  try {
    const dato = JSON.parse(a?.getItem(CLAVE) ?? "null") as { codigo?: string; desde?: number } | null;
    return dato?.codigo && CODIGO.test(dato.codigo) && ahora - (dato.desde ?? 0) < DURACION ? dato.codigo : null;
  } catch {
    return null;
  }
}

// Quien entra o se registra desde la invitación ya decidió aceptarla: se envía sola al volver.
const CLAVE_ACEPTAR = "clippr:invitacion-aceptar";

export function marcarParaAceptar(codigo: string, a: Almacen | null = almacen()) {
  try {
    a?.setItem(CLAVE_ACEPTAR, codigo);
  } catch {
    /* sin almacenamiento */
  }
}

/** El código guardado en la cuenta al registrarse sirve aunque el correo se confirme en otro navegador. */
export function codigoDeCuenta(metadata: unknown): string | null {
  const valor = (metadata as { invitacion?: unknown } | null | undefined)?.invitacion;
  return typeof valor === "string" ? codigoDeTexto(valor) : null;
}

export function debeAceptarSola(codigo: string, metadata: unknown, a: Almacen | null = almacen()): boolean {
  try {
    return a?.getItem(CLAVE_ACEPTAR) === codigo || codigoDeCuenta(metadata) === codigo;
  } catch {
    return codigoDeCuenta(metadata) === codigo;
  }
}

/** "29:05"; null cuando ya venció. */
export function tiempoRestante(vence: string, ahora = Date.now()): string | null {
  const segundos = Math.ceil((new Date(vence).getTime() - ahora) / 1000);
  if (!(segundos > 0)) return null;
  return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;
}

const ERRORES: Record<string, string> = {
  sin_permiso: "No tenés permiso para esta invitación.",
  rol_no_permitido: "Solo el propietario o un socio pueden dar ese rol.",
  permisos_no_permitidos: "No podés dar permisos que no tenés.",
  invitacion_no_disponible: "La invitación venció, se canceló o ya se usó. Pedí una nueva.",
  ya_sos_parte: "Esa cuenta ya es parte del equipo.",
  ya_en_otro_negocio: "Esa cuenta ya trabaja en otro negocio de Clippr. Por ahora cada cuenta puede estar en uno solo.",
  profesional_con_cuenta: "Ese profesional ya tiene una cuenta vinculada.",
  no_autenticado: "Iniciá sesión para aceptar la invitación.",
};

export function errorInvitacion(mensaje: string | null | undefined): string {
  const clave = Object.keys(ERRORES).find((k) => (mensaje ?? "").includes(k));
  return clave ? ERRORES[clave] : "No se pudo completar. Probá de nuevo.";
}
