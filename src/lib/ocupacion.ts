// Ocupación del local en dos medidas, con el mismo cálculo en la Agenda y en el Asesor IA:
//   · Ocupación agendada: tiempo ocupado por reservas sobre el horario disponible.
//   · Ocupación atendida: tiempo de los servicios atendidos y cobrados (con turno o por orden de llegada) sobre el
//     horario disponible.
// El tope de 100% se aplica por profesional y por día ANTES de sumar el local: lo que un profesional atiende de más
// no tapa los huecos de otro.

export type OcupacionProfesionalDia = {
  /** Tiempo disponible ese día (horario sin descansos ni bloqueos), en minutos. */
  disponible: number;
  /** Tiempo reservado ese día, en minutos. */
  agendado: number;
  /** Tiempo de servicios atendidos y cobrados ese día, en minutos. */
  atendido: number;
};

export type OcupacionLocal = {
  /** 0-100, o null si no hay horario disponible. */
  agendada: number | null;
  atendida: number | null;
  disponible: number;
  /** Minutos reservados y atendidos, ya con el tope por profesional y día. */
  minutosAgendados: number;
  minutosAtendidos: number;
};

export function ocupacionLocal(filas: OcupacionProfesionalDia[]): OcupacionLocal {
  let disponible = 0;
  let agendado = 0;
  let atendido = 0;
  for (const f of filas) {
    const d = Math.max(0, f.disponible);
    if (d <= 0) continue;
    disponible += d;
    agendado += Math.min(Math.max(0, f.agendado), d);
    atendido += Math.min(Math.max(0, f.atendido), d);
  }
  if (disponible <= 0) return { agendada: null, atendida: null, disponible: 0, minutosAgendados: 0, minutosAtendidos: 0 };
  return {
    agendada: Math.min(100, Math.round((agendado / disponible) * 100)),
    atendida: Math.min(100, Math.round((atendido / disponible) * 100)),
    disponible,
    minutosAgendados: agendado,
    minutosAtendidos: atendido,
  };
}

export type OcupacionJornada = OcupacionProfesionalDia & {
  employeeId: string;
  /** "2026-11-19" */
  dateKey: string;
  /** El profesional trabajó ese día: fichó, atendió o tuvo turnos. Los días que no trabajó no cuentan como disponibles. */
  trabajado: boolean;
};

export type OcupacionPeriodo = OcupacionLocal & {
  /** Promedio de cada día de la semana (0 = domingo), solo con jornadas trabajadas. */
  porDia: Array<{ dow: number; agendada: number; atendida: number }>;
  porProfesional: Record<string, number>;
};

/**
 * Ocupación de un período: la general, la de cada día de la semana y la de cada profesional salen de las MISMAS jornadas
 * (profesional × día), con el mismo tope por jornada que la Agenda. Así las cifras coinciden entre sí.
 */
export function ocupacionDelPeriodo(jornadas: OcupacionJornada[]): OcupacionPeriodo {
  const trabajadas = jornadas.filter((j) => j.trabajado && j.disponible > 0);
  const porDia: OcupacionPeriodo["porDia"] = [];
  for (let dow = 0; dow < 7; dow += 1) {
    const r = ocupacionLocal(trabajadas.filter((j) => new Date(`${j.dateKey}T12:00:00`).getDay() === dow));
    if (r.agendada != null && r.atendida != null) porDia.push({ dow, agendada: r.agendada, atendida: r.atendida });
  }
  const porProfesional: Record<string, number> = {};
  for (const id of new Set(trabajadas.map((j) => j.employeeId))) {
    porProfesional[id] = ocupacionLocal(trabajadas.filter((j) => j.employeeId === id)).atendida ?? 0;
  }
  return { ...ocupacionLocal(trabajadas), porDia, porProfesional };
}

/** Diferencia de la ocupación atendida entre dos períodos, en puntos porcentuales. null si alguno no se puede medir. */
export function variacionOcupacion(actual: OcupacionLocal | null, anterior: OcupacionLocal | null): number | null {
  if (!actual || !anterior || actual.disponible <= 0 || anterior.disponible <= 0) return null;
  return (100 * actual.minutosAtendidos) / actual.disponible - (100 * anterior.minutosAtendidos) / anterior.disponible;
}

// Las mismas explicaciones en la Agenda, el Asesor IA y Clippi.
export const OCUPACION_AGENDADA_TEXTO = "Agendada: porcentaje de los horarios disponibles que fueron reservados.";
export const OCUPACION_ATENDIDA_TEXTO =
  "Atendida: porcentaje de los horarios disponibles que se utilizaron para atender clientes, con turno o por orden de llegada.";
