// Condiciones de la seña por defecto: se usaban al activar señas y cuando el negocio no escribió las suyas.
export const DEFAULT_SENAS_MESSAGE =
  "• La seña se descuenta del valor total del servicio.\n• Podés cancelar o reprogramar tu turno hasta 3 horas antes sin perder la seña.\n• Si cancelás con menos de 3 horas de anticipación o no asistís al turno, la seña no será reembolsable.\n\n¡Muchas gracias! Te esperamos. 🙌";

function plazo(horas: number): string {
  if (!Number.isFinite(horas) || horas <= 0) return "el momento del turno";
  if (horas % 24 === 0) {
    const d = horas / 24;
    return d === 1 ? "24 horas" : `${d} días`;
  }
  return horas === 1 ? "1 hora" : `${horas} horas`;
}

/**
 * Condiciones de la seña armadas con los plazos de Reglas de reservas (cancelar y reprogramar), así el mensaje
 * al cliente nunca contradice lo que la página permite.
 */
export function condicionesSena(minCancel: number, minReschedule: number): string {
  const hasta = (h: number) => (Number.isFinite(h) && h > 0 ? `hasta ${plazo(h)} antes` : "hasta el horario del turno");
  const lineas = ["• La seña se descuenta del valor total del servicio."];
  if (minCancel === minReschedule) {
    lineas.push(`• Podés cancelar o reprogramar tu turno ${hasta(minCancel)} sin perder la seña.`);
  } else {
    lineas.push(`• Podés cancelar tu turno ${hasta(minCancel)} sin perder la seña.`);
    lineas.push(`• Podés reprogramarlo ${hasta(minReschedule)}.`);
  }
  // Política real: si cancela tarde o no asiste, el negocio decide en cada turno si la retiene o la devuelve.
  lineas.push(
    Number.isFinite(minCancel) && minCancel > 0
      ? `• Si cancelás con menos de ${plazo(minCancel)} de anticipación o no asistís al turno, el negocio puede retener la seña.`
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
