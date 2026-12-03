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
  const lineas = ["• La seña se descuenta del valor total del servicio."];
  if (minCancel === minReschedule) {
    lineas.push(`• Podés cancelar o reprogramar tu turno hasta ${plazo(minCancel)} antes sin perder la seña.`);
  } else {
    lineas.push(`• Podés cancelar tu turno hasta ${plazo(minCancel)} antes sin perder la seña.`);
    lineas.push(`• Podés reprogramarlo hasta ${plazo(minReschedule)} antes.`);
  }
  lineas.push(`• Si cancelás con menos de ${plazo(minCancel)} de anticipación o no asistís al turno, la seña no es reembolsable.`);
  return lineas.join("\n");
}

/** Mensaje adicional del negocio (vacío si es el texto por defecto de antes, que ya está cubierto por las condiciones). */
export function mensajeAdicionalSena(message: string | null | undefined): string {
  const m = (message ?? "").trim();
  return !m || m === DEFAULT_SENAS_MESSAGE.trim() ? "" : m;
}
