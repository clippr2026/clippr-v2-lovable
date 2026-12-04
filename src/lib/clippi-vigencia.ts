// Cuánto dura la conversación guardada en el dispositivo:
// · hablando solo con Clippi: 30 minutos sin actividad, contados desde que se leyó la última respuesta
//   (si se sigue conversando, vuelve a contar);
// · con mensajes sin leer: no se borra;
// · derivada a soporte: se conserva hasta que la consulta se resuelva; ya resuelta, 24 horas después
//   de leer la última respuesta.

const HORA = 60 * 60 * 1000;
export const DURA_CLIPPI_MS = 30 * 60 * 1000;
export const DURA_RESUELTA_MS = 24 * HORA;

export type ChatGuardado<M> = {
  /** Último mensaje. */
  fecha: number;
  mensajes: M[];
  /** Esperando que conteste soporte. */
  esperando?: boolean;
  /** Cuándo se vio la conversación completa por última vez (chat abierto). */
  leida?: number;
  /** Llegó una respuesta con el chat cerrado. */
  sinLeer?: boolean;
  /** La consulta con soporte ya se resolvió (cerrada). */
  resuelta?: boolean;
};

/** Si la conversación pasó a soporte humano. */
export const chatDerivado = (chat: ChatGuardado<{ de: string; texto?: string }>) =>
  Boolean(chat.esperando) || chat.mensajes.some((m) => m.de === "asesor" || (m.de === "clippi" && m.texto === DERIVADO));

export function chatVigente(chat: ChatGuardado<{ de: string; texto?: string }>, ahora: number): boolean {
  if (chat.sinLeer) return true;
  const desde = Math.max(chat.fecha, chat.leida ?? 0);
  if (chatDerivado(chat)) return !chat.resuelta || ahora - desde < DURA_RESUELTA_MS;
  return ahora - desde < DURA_CLIPPI_MS;
}

/** Lo que dice Clippi al derivar la consulta. */
export const DERIVADO = "Listo, le pasé tu consulta a un asesor.";

/**
 * Si el chat está derivado a un asesor: la consulta sigue sin cerrar y la conversación lo muestra
 * (dice que se derivó o ya hay una respuesta). Sin conversación guardada, alcanza con que esté sin
 * contestar. Una consulta que el chat no muestra no calla a Clippi.
 */
export function consultaVisible(
  consulta: { estado: string; sin_leer: number } | null,
  mensajes: { de: string; texto?: string }[],
): boolean {
  if (!consulta || consulta.estado === "cerrada") return false;
  if (consulta.sin_leer > 0) return true;
  if (mensajes.length === 0) return consulta.estado === "abierta";
  return mensajes.some((m) => m.de === "asesor" || (m.de === "clippi" && m.texto === DERIVADO));
}
