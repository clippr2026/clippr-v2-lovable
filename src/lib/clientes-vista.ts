// Textos y cuentas de presentación de la sección Clientes. No clasifican ni modifican datos.

const dia = (clave: string) => Date.UTC(Number(clave.slice(0, 4)), Number(clave.slice(5, 7)) - 1, Number(clave.slice(8, 10))) / 86_400_000;

/** «hoy», «ayer», «hace 3 días», «hace 1 sem.», «hace 1 mes», «hace 3 meses». */
export function textoHace(dias: number): string {
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  if (dias < 7) return `hace ${dias} días`;
  if (dias < 30) return `hace ${Math.round(dias / 7)} sem.`;
  const meses = Math.round(dias / 30);
  return `hace ${meses} ${meses === 1 ? "mes" : "meses"}`;
}

/** Última visita a partir de la fecha ("2026-11-27") de la misma base que las clasificaciones. */
export function textoUltimaVisita(fecha: string | null | undefined, hoy: string): string | null {
  if (!fecha) return null;
  return textoHace(Math.round(dia(hoy) - dia(fecha.slice(0, 10))));
}

export const textoVisitas = (n: number) => `${n} ${n === 1 ? "visita" : "visitas"}`;

/**
 * Profesional habitual de un cliente: el de sus atenciones cuando es uno claro; si no, el que tenga registrado como
 * preferido. Sin ninguno de los dos, null («Sin preferencia»).
 */
export function profesionalHabitual(
  info: { tipo: string; empleados: string[] } | undefined,
  preferido?: string | null,
): string | null {
  if (info && (info.tipo === "vip" || info.tipo === "dos" || info.tipo === "uno")) return info.empleados[0] ?? preferido ?? null;
  return preferido ?? null;
}

/** Una venta anulada o reembolsada no cuenta como visita, atención ni gasto (igual que en la base de datos). */
export const ventaVigente = (v: { status?: string | null }) => v.status !== "anulado" && v.status !== "reembolsado";

export type TonoCobro = "verde" | "amarillo" | "naranja" | "rojo" | "azul" | "violeta" | "gris";

/** Estado del cobro de una venta para el historial: una deuda perdonada se distingue de una pendiente. */
export const estadoDeCobro = (v: { status?: string | null; debt_cancelled_at?: string | null }): string | null =>
  v.debt_cancelled_at && (v.status === "pendiente" || v.status === "parcial") ? "deuda_cancelada" : (v.status ?? null);

/** Estado visible de un turno o de una venta del historial; si hay cobro, manda el estado del cobro. */
export function estadoDeHistorial(turno: string | null, cobro: string | null | undefined): { texto: string; tono: TonoCobro } {
  if (cobro === "anulado") return { texto: "Anulado", tono: "rojo" };
  if (cobro === "reembolsado") return { texto: "Reembolsado", tono: "rojo" };
  if (cobro === "deuda_cancelada") return { texto: "Deuda perdonada", tono: "gris" };
  if (cobro === "parcial") return { texto: "Pago parcial", tono: "amarillo" };
  if (cobro === "pendiente") return { texto: "Pendiente de cobro", tono: "naranja" };
  if (turno == null || turno === "charged") return { texto: "Cobrado", tono: "verde" };
  const porTurno: Record<string, { texto: string; tono: TonoCobro }> = {
    pending: { texto: "Reservado", tono: "azul" },
    confirmed: { texto: "Confirmado", tono: "violeta" },
    completed: { texto: "Confirmado", tono: "violeta" },
    cancelled: { texto: "Cancelado", tono: "gris" },
    no_show: { texto: "No asistió", tono: "rojo" },
    blocked: { texto: "Bloqueado", tono: "gris" },
  };
  return porTurno[turno] ?? { texto: turno, tono: "gris" };
}

export type CanalResumen = { id: string; nombre: string; clientes: number; valor: number };

/** Canales ordenados por clientes o por importe, con su participación sobre el total; «Sin dato» siempre al final. */
export function ordenarCanales(canales: CanalResumen[], orden: "clientes" | "valor") {
  const total = canales.reduce((s, c) => s + c[orden], 0);
  return [...canales]
    .sort((a, b) => Number(a.id === "sin_dato") - Number(b.id === "sin_dato") || b[orden] - a[orden] || a.nombre.localeCompare(b.nombre))
    .map((c) => ({ ...c, parte: total > 0 ? c[orden] / total : 0 }));
}

export type PagoDeDeuda = { fecha: string; monto: number; medio: string | null };

/** Los pagos vigentes de una venta con deuda (sin los que se deshicieron), del más viejo al más nuevo. */
export function pagosDeDeuda(filas: unknown): PagoDeDeuda[] {
  if (!Array.isArray(filas)) return [];
  return (filas as Array<{ amount?: number | null; method?: string | null; collected_at: string; reverses_id?: string | null; reversed_at?: string | null }>)
    .filter((f) => f && !f.reverses_id && !f.reversed_at && Number(f.amount ?? 0) > 0)
    .map((f) => ({ fecha: f.collected_at, monto: Number(f.amount), medio: f.method ?? null }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}
