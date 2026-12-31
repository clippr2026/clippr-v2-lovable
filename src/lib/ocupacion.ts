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
  nombre?: string;
  /** El mismo día repartido por hora. */
  horas?: Array<{ hour: number; disponible: number; agendado: number; atendido: number }>;
};

export type OcupacionPeriodo = OcupacionLocal & {
  /** Promedio de cada día de la semana (0 = domingo), solo con jornadas trabajadas. */
  porDia: Array<{ dow: number; agendada: number; atendida: number }>;
  porProfesional: Record<string, number>;
  /** Fechas distintas trabajadas en el período y cuántas de cada día de la semana: cuánto respaldo tiene cada cifra. */
  diasTrabajados: number;
  diasPorSemana: number[];
  profesionales: Array<OcupacionLocal & { id: string; nombre: string }>;
  /** Semanas del mes: 1 = del 1 al 7, 2 = del 8 al 14, etc. */
  porSemana: Array<OcupacionLocal & { semana: number }>;
  /** `dias`: en cuántas fechas distintas hubo alguien trabajando a esa hora. */
  porHora: Array<OcupacionLocal & { hour: number; dias?: number }>;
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
  const agrupar = <K, T extends OcupacionProfesionalDia>(filas: T[], clave: (f: T) => K) => {
    const grupos = new Map<K, T[]>();
    for (const f of filas) grupos.set(clave(f), [...(grupos.get(clave(f)) ?? []), f]);
    return [...grupos.entries()];
  };
  const profesionales = agrupar(trabajadas, (j) => j.employeeId).map(([id, js]) => ({ id, nombre: js[0].nombre ?? "Profesional", ...ocupacionLocal(js) }));
  const porSemana = agrupar(trabajadas, (j) => Math.ceil(Number(j.dateKey.slice(8, 10)) / 7))
    .map(([semana, js]) => ({ semana, ...ocupacionLocal(js) }))
    .sort((a, b) => a.semana - b.semana);
  const porHora = agrupar(trabajadas.flatMap((j) => (j.horas ?? []).map((h) => ({ ...h, dateKey: j.dateKey }))), (h) => h.hour)
    .map(([hour, hs]) => ({ hour, dias: new Set(hs.map((h) => h.dateKey)).size, ...ocupacionLocal(hs) }))
    .sort((a, b) => a.hour - b.hour);
  const fechas = [...new Set(trabajadas.map((j) => j.dateKey))];
  const diasPorSemana = Array.from({ length: 7 }, (_, dow) => fechas.filter((f) => new Date(`${f}T12:00:00`).getDay() === dow).length);
  return { ...ocupacionLocal(trabajadas), diasTrabajados: fechas.length, diasPorSemana, porDia, porProfesional, profesionales, porSemana, porHora };
}

/** Un servicio atendido, en minutos desde las 00:00: desde el horario del turno o, sin turno, hasta la hora de la venta. */
export type ServicioAtendido = { ini: number; fin: number };

/**
 * Minutos atendidos de cada hora de una jornada. Suma lo mismo que la jornada entera (lo atendido, con tope en lo
 * disponible): cada servicio ocupa su propio horario y lo que cae fuera del horario de trabajo o encima de otro servicio
 * pasa al minuto libre más cercano.
 */
export function repartirAtendido(intervalos: ReadonlyArray<readonly [number, number]>, servicios: ServicioAtendido[]): number[] {
  const libre = new Uint8Array(1440);
  for (const [a, b] of intervalos) libre.fill(1, Math.max(0, Math.round(a)), Math.min(1440, Math.max(0, Math.round(b))));
  const porHora = new Array<number>(24).fill(0);
  const ocupar = (min: number) => {
    if (min < 0 || min >= 1440 || !libre[min]) return false;
    libre[min] = 0;
    porHora[Math.floor(min / 60)] += 1;
    return true;
  };
  const restos = servicios.map((s) => {
    const ini = Math.round(s.ini);
    const fin = Math.round(s.fin);
    let falta = Math.max(0, fin - ini);
    for (let m = Math.max(0, ini); m < Math.min(1440, fin); m += 1) if (ocupar(m)) falta -= 1;
    return { ini, fin, falta };
  });
  for (const r of restos) {
    for (let d = 0; r.falta > 0 && d < 2880; d += 1) {
      if (ocupar(r.fin + d)) r.falta -= 1;
      if (r.falta > 0 && ocupar(r.ini - 1 - d)) r.falta -= 1;
    }
  }
  return porHora;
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
