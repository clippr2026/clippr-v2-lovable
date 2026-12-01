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
  /** null: no se pudo saber si ese día hubo movimientos de caja. */
  conActividad: boolean | null;
};

export function destinoSena({ fecha, hoy, cerrada, conActividad }: EstadoDia, dia: string): { alerta: boolean; texto: string } {
  const esHoy = fecha >= hoy;
  const nombre = esHoy ? "de hoy" : `del ${dia}`;
  if (cerrada)
    return {
      alerta: true,
      texto: `La caja ${nombre} ya está cerrada. Si aprobás, la seña queda como ajuste posterior al cierre de ese día: el cierre no cambia y no pasa a otra caja.`,
    };
  if (esHoy) return { alerta: false, texto: "Si aprobás, la seña entra en la caja de hoy." };
  if (conActividad === true) return { alerta: false, texto: `La caja ${nombre} no está cerrada. Si aprobás, la seña entra en esa caja.` };
  if (conActividad === false)
    return {
      alerta: true,
      texto: `El ${dia} no hubo movimientos de caja. Si aprobás, la seña queda como movimiento fuera de jornada de ese día: no pasa a otra caja.`,
    };
  return { alerta: false, texto: `Si aprobás, la seña se registra con fecha ${nombre}.` };
}
