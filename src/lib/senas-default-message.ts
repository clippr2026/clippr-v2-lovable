// Condiciones de la seña por defecto: se usaban al activar señas y cuando el negocio no escribió las suyas.
export const DEFAULT_SENAS_MESSAGE =
  "• La seña se descuenta del valor total del servicio.\n• Podés cancelar o reprogramar tu turno hasta 3 horas antes sin perder la seña.\n• Si cancelás con menos de 3 horas de anticipación o no asistís al turno, la seña no será reembolsable.\n\n¡Muchas gracias! Te esperamos. 🙌";

/** Plazo con el mismo nombre que en Reglas de reservas («1 hora», «12 horas», «1 día», «2 días»). */
export function plazoReservas(horas: number): string {
  if (!Number.isFinite(horas) || horas <= 0) return "Sin límite";
  if (horas % 24 === 0) {
    const d = horas / 24;
    return d === 1 ? "1 día" : `${d} días`;
  }
  return horas === 1 ? "1 hora" : `${horas} horas`;
}

const conLimite = (h: number) => Number.isFinite(h) && h > 0;

/**
 * Condiciones de la seña armadas con los plazos de Reglas de reservas. Cancelar y reprogramar son reglas
 * independientes: si coinciden van en una sola frase, si no, por separado. «Sin límite» (0) = hasta el inicio
 * del turno. Es el mismo criterio que usa la base para bloquear la página pública y sugerir retener o devolver.
 */
export function condicionesSena(minCancel: number, minReschedule: number): string {
  const cuando = (h: number, coma: boolean) =>
    conLimite(h) ? `hasta ${plazoReservas(h)} antes` : `en cualquier momento antes de su inicio${coma ? "," : ""}`;
  const lineas = ["• La seña se descuenta del valor total del servicio."];
  const iguales = (conLimite(minCancel) ? minCancel : 0) === (conLimite(minReschedule) ? minReschedule : 0);
  if (iguales) {
    lineas.push(`• Podés cancelar o reprogramar tu turno ${cuando(minCancel, true)} sin perder la seña.`);
  } else {
    lineas.push(`• Podés cancelar tu turno ${cuando(minCancel, false)} sin perder la seña.`);
    lineas.push(`• Podés reprogramar tu turno ${cuando(minReschedule, false)} sin perder la seña.`);
  }
  // Si cancela tarde o no asiste, el negocio decide en cada turno si la retiene o la devuelve.
  lineas.push(
    conLimite(minCancel)
      ? "• Si cancelás fuera del plazo permitido o no asistís al turno, el negocio puede retener la seña."
      : "• Si no asistís al turno, el negocio puede retener la seña.",
  );
  return lineas.join("\n");
}

// Líneas de condiciones que se copiaban dentro del mensaje (las arma la app sola: no se repiten).
const LINEA_CONDICION = /^[•\-*]\s*.*(seña|cancel|reprogram|reembols|anticipaci|no asist)/i;

/**
 * Mensaje adicional del negocio: solo lo personalizado. Se sacan las condiciones copiadas (ya se muestran solas)
 * y el texto por defecto de antes; cualquier otro texto se conserva tal cual.
 */
export function mensajeAdicionalSena(message: string | null | undefined): string {
  const m = (message ?? "").trim();
  if (!m || m === DEFAULT_SENAS_MESSAGE.trim()) return "";
  return m
    .split("\n")
    .filter((l) => !LINEA_CONDICION.test(l.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
