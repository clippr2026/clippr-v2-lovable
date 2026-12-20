import { supabase } from "@/integrations/supabase/client";

// Mi Panel → Estadísticas. Los números salen de la función del servidor `estadisticas_profesional` (ver la migración
// 20261203050000): el profesional nunca recibe datos de otros, solo los suyos y el promedio de su sucursal.

export type Periodo = "este_mes" | "mes_anterior" | "ultimos_3" | "ultimos_6" | "personalizado";
export const PERIODOS: Array<{ id: Periodo; label: string }> = [
  { id: "este_mes", label: "Este mes" },
  { id: "mes_anterior", label: "Mes anterior" },
  { id: "ultimos_3", label: "Últimos 3 meses" },
  { id: "ultimos_6", label: "Últimos 6 meses" },
  { id: "personalizado", label: "Personalizado" },
];

/** Mínimo de casos para mostrar un porcentaje; con menos se muestra «Sin datos suficientes». */
export const MINIMO_CASOS = 5;
/** Días que se le dan a un cliente nuevo para volver antes de contarlo en la retención. */
export const DIAS_PARA_VOLVER = 21;

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function rangoDePeriodo(
  p: Exclude<Periodo, "personalizado">,
  hoy: Date,
): { desde: string; hasta: string } {
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  if (p === "este_mes") return { desde: iso(new Date(y, m, 1)), hasta: iso(new Date(y, m + 1, 0)) };
  if (p === "mes_anterior")
    return { desde: iso(new Date(y, m - 1, 1)), hasta: iso(new Date(y, m, 0)) };
  const meses = p === "ultimos_3" ? 3 : 6;
  return { desde: iso(new Date(y, m - (meses - 1), 1)), hasta: iso(new Date(y, m + 1, 0)) };
}

const MESES_TEXTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «1 al 20 dic»: las fechas que abarca el período, sin pasar de hoy. */
export function textoDelRango(desde: string, hasta: string, hoy: Date): string {
  const tope = iso(hoy);
  const fin = hasta > tope && desde <= tope ? tope : hasta;
  const [y1, m1, d1] = desde.split("-").map(Number);
  const [y2, m2, d2] = fin.split("-").map(Number);
  const a = `${d1} ${MESES_TEXTO[m1 - 1]}`;
  const b = `${d2} ${MESES_TEXTO[m2 - 1]}`;
  if (desde === fin) return a;
  if (y1 !== y2) return `${a} ${y1} al ${b} ${y2}`;
  return m1 === m2 ? `${d1} al ${b}` : `${a} al ${b}`;
}

/** Porcentaje redondeado, o null si no hay casos suficientes (nunca un 0% engañoso). */
export function porcentaje(parte: number, total: number, minimo = MINIMO_CASOS): number | null {
  if (!(total >= minimo) || total <= 0) return null;
  return Math.round((100 * Math.max(0, parte)) / total);
}

export type MetricasPropias = {
  turnos: number;
  clientes: number;
  nuevos: number;
  recientes: number;
  evaluables: number;
  volvieron_negocio: number;
  volvieron_propio: number;
  una: number;
  dos: number;
  tres_mas: number;
  cancelados: number;
  no_asistieron: number;
  min_disponible: number;
  min_agendado: number;
  min_atendido: number;
};

export type Estadisticas = {
  propio: MetricasPropias;
  equipo: {
    profesionales: number;
    ocupacion: number | null;
    retencion_propia: number | null;
    recurrentes: number | null;
    inasistencias: number | null;
  } | null;
  evolucion: Array<{
    mes: string;
    turnos: number;
    nuevos: number;
    min_disponible: number;
    min_atendido: number;
    evaluables: number;
    volvieron_propio: number;
  }>;
  /** Jornadas trabajadas (con servicios atendidos o fichaje); la puntualidad solo si el profesional ficha. */
  asistencia: {
    jornadas_trabajadas?: number;
    fichaje?: boolean;
    jornadas_fichadas?: number;
    /** Formato anterior (solo fichajes). */
    jornadas?: number;
    a_horario?: number;
    tardanzas?: number;
    minutos_tarde?: number;
  } | null;
};

export async function cargarEstadisticas(
  empleado: string,
  desde: string,
  hasta: string,
): Promise<Estadisticas> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )("estadisticas_profesional", { p_employee: empleado, p_desde: desde, p_hasta: hasta });
  if (error) throw new Error(error.message);
  return data as Estadisticas;
}

/** Indicadores propios derivados, con el mismo criterio que el promedio del equipo. */
export function indicadores(p: MetricasPropias) {
  const conVisitas = p.una + p.dos + p.tres_mas;
  return {
    ocupacionAgendada:
      p.min_disponible > 0
        ? Math.min(100, Math.round((100 * p.min_agendado) / p.min_disponible))
        : null,
    ocupacionAtendida:
      p.min_disponible > 0
        ? Math.min(100, Math.round((100 * p.min_atendido) / p.min_disponible))
        : null,
    retencionNegocio: porcentaje(p.volvieron_negocio, p.evaluables),
    retencionPropia: porcentaje(p.volvieron_propio, p.evaluables),
    recurrentes: porcentaje(p.dos + p.tres_mas, conVisitas),
    recurrentesCantidad: p.dos + p.tres_mas,
    inasistencias: porcentaje(p.no_asistieron, p.turnos + p.no_asistieron),
  };
}

/** Turnos mínimos para que un mes inicial cuente como actividad real (un mes de prueba con 1 turno no arranca el gráfico). */
export const MINIMO_TURNOS_MES = 10;

/** Evolución desde el primer mes con actividad real; si ninguno llega al mínimo, desde el primero con algún turno. */
export function evolucionConDatos<T extends { turnos: number }>(meses: T[]): T[] {
  let primero = meses.findIndex((m) => m.turnos >= MINIMO_TURNOS_MES);
  if (primero < 0) primero = meses.findIndex((m) => m.turnos > 0);
  return primero < 0 ? [] : meses.slice(primero);
}

/** Horas enteras de la ocupación. «Sin atender» sale de las otras dos ya redondeadas, para que siempre sumen igual. */
export function horasOcupacion(p: Pick<MetricasPropias, "min_disponible" | "min_atendido">) {
  const disponibles = Math.round(p.min_disponible / 60);
  const atendidas = Math.round(Math.min(p.min_atendido, p.min_disponible) / 60);
  return { disponibles, atendidas, sinAtender: disponibles - atendidas };
}

/** Mes «YYYY-MM» que todavía no terminó. */
export function mesEnCurso(mes: string, hoy = new Date()): boolean {
  return mes === `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
}

/** Ocupación (%) de un mes, o null si no hubo jornadas terminadas. */
export const ocupacionMes = (m: { min_disponible: number; min_atendido: number }) =>
  m.min_disponible > 0
    ? Math.min(100, Math.round((100 * m.min_atendido) / m.min_disponible))
    : null;

/** Resumen en frases: solo lo que los datos permiten afirmar. Lo que no tiene casos suficientes no se dice. */
export function resumenEnFrases(
  p: MetricasPropias,
  dias: number | null,
  equipo: Estadisticas["equipo"],
): string[] {
  if (p.turnos <= 0) return [];
  const n = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;
  const ind = indicadores(p);
  const frases = [
    `Atendiste ${n(p.turnos, "turno", "turnos")} y ${n(p.clientes, "cliente", "clientes")}${
      dias ? ` en ${n(dias, "día", "días")} de trabajo` : ""
    }.`,
  ];
  const partes = [
    ind.recurrentesCantidad > 0
      ? n(ind.recurrentesCantidad, "cliente ya volvió con vos", "clientes ya volvieron con vos")
      : "",
    p.nuevos > 0 ? n(p.nuevos, "vino por primera vez", "vinieron por primera vez") : "",
  ].filter(Boolean);
  if (partes.length) frases.push(`${partes.join(" y ")}.`);
  if (ind.ocupacionAtendida !== null) {
    const grupo =
      equipo?.ocupacion != null ? `; el promedio del equipo es ${Math.round(equipo.ocupacion)}%` : "";
    frases.push(`Ocupaste cerca del ${ind.ocupacionAtendida}% de tus horas${grupo}.`);
  }
  return frases;
}
