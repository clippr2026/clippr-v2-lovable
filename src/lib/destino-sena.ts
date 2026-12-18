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

/** Aviso al aprobar una seña: siempre el mismo texto, con la fecha en que se envió. */
export function destinoSena({ fecha, hoy }: EstadoDia): { alerta: boolean; texto: string | null } {
  const texto =
    fecha >= hoy
      ? `Seña del ${diaCorto(fecha)}: al aprobarla, el ingreso se registrará en la caja de hoy.`
      : `Seña del ${diaCorto(fecha)}: al aprobarla, el ingreso se registrará en la caja de ese día, no en la de hoy.`;
  return { alerta: false, texto };
}
