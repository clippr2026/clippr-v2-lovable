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
  const cuando = (h: number) =>
    conLimite(h) ? `hasta ${plazoReservas(h)} antes` : `en cualquier momento antes de su inicio`;
  const lineas = ["• La seña se descuenta del valor total del servicio."];
  const iguales = (conLimite(minCancel) ? minCancel : 0) === (conLimite(minReschedule) ? minReschedule : 0);
  if (iguales) {
    lineas.push(`• Podés cancelar o reprogramar ${cuando(minCancel)}.`);
  } else {
    lineas.push(`• Podés cancelar ${cuando(minCancel)}.`);
    lineas.push(`• Podés reprogramar ${cuando(minReschedule)}.`);
  }
  // Si cancela tarde o no asiste, el negocio decide en cada turno si la retiene o la devuelve.
  lineas.push(
    conLimite(minCancel)
      ? "• Si cancelás fuera del plazo o no asistís, el negocio puede retener la seña."
      : "• Si no asistís, el negocio puede retener la seña.",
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

/** Condiciones adicionales que escribe el negocio: una por renglón, sin viñetas ni renglones vacíos. */
export function condicionesAdicionales(texto: unknown): string[] {
  return (typeof texto === "string" ? texto : "")
    .split("\n")
    .map((l) => l.replace(/^[\s•*\-–]+/, "").trim())
    .filter(Boolean);
}

// Lo que ya resuelven las reglas automáticas: señas, devoluciones, cancelar, reprogramar o faltar.
const TEMA_DINERO = /(^|[^a-z])senas?([^a-z]|$)|reembols|devoluci|devolv|devuelv/;
const TEMA_TURNO = /cancel|reprogram|cambi\w* (de|el|tu) turno|no (asist|veni|vien)|inasist|ausen|falta(s|r)([^a-z]|$)/;
// La llegada tarde no la cubre ninguna regla automática: «si llegás 15 minutos tarde, el turno se cancela» vale.
const LLEGADA_TARDE = /tarde|tardanza|toleranc|demora|retras/;

/** Ese renglón habla de algo que ya definen las reglas automáticas y podría contradecirlas. */
export function pisaReglaAutomatica(linea: string): boolean {
  const l = linea.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (TEMA_DINERO.test(l)) return true;
  if (!TEMA_TURNO.test(l)) return false;
  return !LLEGADA_TARDE.test(l) || /reprogram|(^|[^a-z])(hs?|horas?|dias?)([^a-z]|$)/.test(l);
}

/** Primer renglón de las condiciones que pisa una regla automática (null = están bien). */
export const condicionEnConflicto = (texto: string): string | null => condicionesAdicionales(texto).find(pisaReglaAutomatica) ?? null;

/** En el mensaje se puede nombrar la seña o la cancelación, pero no fijar otro plazo, importe o porcentaje. */
export const mensajeEnConflicto = (texto: string): string | null =>
  condicionesAdicionales(mensajeAdicionalSena(texto)).find((l) => /\d/.test(l) && pisaReglaAutomatica(l)) ?? null;
