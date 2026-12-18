// Dónde queda registrada una seña al aprobarla: misma regla que usa la base (_deposit_cash_movements).

export type CierreDelDia = { estado?: string | null; eventos?: unknown } | null | undefined;

/** ¿La caja de ese día está cerrada? Manda el último evento de cierre o reapertura; sin eventos, el estado. */
export function cajaCerrada(cierre: CierreDelDia): boolean {
  if (!cierre) return false;
  const eventos = Array.isArray(cierre.eventos) ? (cierre.eventos as { tipo?: string }[]) : [];
  const ultimo = [...eventos].reverse().find((e) => e?.tipo === "cierre" || e?.tipo === "reapertura");
  if (ultimo) return ultimo.tipo === "cierre";
  return String(cierre.estado ?? "").toLowerCase() === "cerrada";
}

export type EstadoDia = {
  /** Fecha con la que entra el dinero (AAAA-MM-DD) y la de hoy. */
  fecha: string;
  hoy: string;
  cerrada: boolean;
};

/** «17/12» a partir de AAAA-MM-DD. */
export function diaCorto(fecha: string): string {
  const [, m, d] = fecha.split("-");
  return `${d}/${m}`;
}

/**
 * Aviso al aprobar una seña. Caja cerrada: la base la registra sola como extensión de ese cierre
 * (caja_ajustes_posteriores), sin tocar el cierre original ni duplicar el ingreso.
 * Seña de hoy con la caja abierta: sin aviso (texto null).
 */
export function destinoSena({ fecha, hoy, cerrada }: EstadoDia): { alerta: boolean; texto: string | null } {
  const esHoy = fecha >= hoy;
  const dia = diaCorto(fecha);
  if (esHoy && !cerrada) return { alerta: false, texto: null };
  if (!esHoy && !cerrada)
    return { alerta: false, texto: `La seña se envió el ${dia}. Al aprobarla, el ingreso quedará registrado en esa fecha.` };
  if (esHoy) return { alerta: true, texto: "Caja cerrada: se agregará una extensión por este cobro." };
  return {
    alerta: true,
    texto: `Caja del ${dia} cerrada: la seña se envió en esa fecha. Al aprobarla, se agregará una extensión por este cobro.`,
  };
}
