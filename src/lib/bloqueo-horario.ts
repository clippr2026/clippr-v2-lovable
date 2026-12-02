/** La base rechaza un turno o bloqueo que se solapa con otro del mismo profesional (restricción de exclusión). */
export const esSolapado = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === "23P01" || /appointments_no_overlap|exclusion|overlap/i.test(error.message ?? ""));

/** Mensaje al fallar un bloqueo de horario: si ya estaba bloqueado u ocupado, lo dice. */
export function mensajeErrorBloqueo(error: { code?: string; message?: string } | null | undefined): string {
  return esSolapado(error)
    ? "Ese horario ya está bloqueado o tiene un turno. Elegí otras horas o quitá el bloqueo anterior."
    : "No se pudo bloquear el horario. Probá de nuevo.";
}
