import { describe, expect, it } from "vitest";
import {
  evolucionConDatos,
  horasOcupacion,
  indicadores,
  porcentaje,
  rangoDePeriodo,
  resumenEnFrases,
  textoDelRango,
  type MetricasPropias,
} from "./estadisticas";

const base: MetricasPropias = {
  turnos: 0,
  clientes: 0,
  nuevos: 0,
  recientes: 0,
  evaluables: 0,
  volvieron_negocio: 0,
  volvieron_propio: 0,
  una: 0,
  dos: 0,
  tres_mas: 0,
  cancelados: 0,
  no_asistieron: 0,
  min_disponible: 0,
  min_agendado: 0,
  min_atendido: 0,
};

describe("estadísticas del profesional", () => {
  it("períodos", () => {
    const hoy = new Date(2026, 11, 3);
    expect(rangoDePeriodo("este_mes", hoy)).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
    expect(rangoDePeriodo("mes_anterior", hoy)).toEqual({
      desde: "2026-11-01",
      hasta: "2026-11-30",
    });
    expect(rangoDePeriodo("ultimos_3", hoy)).toEqual({ desde: "2026-10-01", hasta: "2026-12-31" });
    expect(rangoDePeriodo("ultimos_6", new Date(2026, 1, 10))).toEqual({
      desde: "2025-09-01",
      hasta: "2026-02-28",
    });
  });

  it("sin casos suficientes no hay porcentaje (nunca un 0% engañoso)", () => {
    expect(porcentaje(0, 0)).toBeNull();
    expect(porcentaje(1, 4)).toBeNull();
    expect(porcentaje(2, 5)).toBe(40);
  });

  it("indicadores", () => {
    const i = indicadores({
      ...base,
      turnos: 95,
      no_asistieron: 5,
      evaluables: 10,
      volvieron_negocio: 6,
      volvieron_propio: 4,
      una: 6,
      dos: 2,
      tres_mas: 2,
      min_disponible: 600,
      min_agendado: 300,
      min_atendido: 720,
    });
    expect(i).toMatchObject({
      ocupacionAgendada: 50,
      ocupacionAtendida: 100,
      retencionNegocio: 60,
      retencionPropia: 40,
      recurrentes: 40,
      inasistencias: 5,
    });
    expect(indicadores(base)).toMatchObject({
      ocupacionAgendada: null,
      ocupacionAtendida: null,
      retencionNegocio: null,
      retencionPropia: null,
      recurrentes: null,
      inasistencias: null,
    });
  });

  it("la evolución arranca en el primer mes con actividad", () => {
    expect(evolucionConDatos([{ turnos: 0 }, { turnos: 3 }, { turnos: 0 }])).toEqual([
      { turnos: 3 },
      { turnos: 0 },
    ]);
    expect(evolucionConDatos([{ turnos: 0 }])).toEqual([]);
    // un mes de prueba con 1 turno no arranca el gráfico
    expect(evolucionConDatos([{ turnos: 1 }, { turnos: 76 }, { turnos: 71 }])).toEqual([
      { turnos: 76 },
      { turnos: 71 },
    ]);
  });
});

import { mesEnCurso, ocupacionMes } from "./estadisticas";
describe("evolución: mes en curso y ocupación", () => {
  it("marca solo el mes actual como en curso", () => {
    const hoy = new Date(2026, 11, 3);
    expect(mesEnCurso("2026-12", hoy)).toBe(true);
    expect(mesEnCurso("2026-11", hoy)).toBe(false);
  });
  it("sin jornadas terminadas no da 0%, da null", () => {
    expect(ocupacionMes({ min_disponible: 0, min_atendido: 0 })).toBeNull();
    expect(ocupacionMes({ min_disponible: 600, min_atendido: 420 })).toBe(70);
    expect(ocupacionMes({ min_disponible: 100, min_atendido: 300 })).toBe(100);
  });
});

it("las horas atendidas y sin atender siempre suman las disponibles", () => {
  expect(horasOcupacion({ min_disponible: 4620, min_atendido: 3570 })).toEqual({ disponibles: 77, atendidas: 60, sinAtender: 17 });
  expect(horasOcupacion({ min_disponible: 600, min_atendido: 900 }).sinAtender).toBe(0);
});

it("texto de las fechas del período", () => {
  const hoy = new Date(2026, 11, 20);
  expect(textoDelRango("2026-12-01", "2026-12-31", hoy)).toBe("1 al 20 dic");
  expect(textoDelRango("2026-11-01", "2026-11-30", hoy)).toBe("1 al 30 nov");
  expect(textoDelRango("2026-10-01", "2026-12-31", hoy)).toBe("1 oct al 20 dic");
  expect(textoDelRango("2025-09-01", "2026-02-28", hoy)).toBe("1 sep 2025 al 28 feb 2026");
  expect(textoDelRango("2026-12-20", "2026-12-31", hoy)).toBe("20 dic");
});

it("resumen en frases: solo lo que se puede afirmar", () => {
  const equipo = {
    profesionales: 5,
    ocupacion: 60,
    retencion_propia: null,
    recurrentes: 55,
    inasistencias: 3,
  };
  const p = {
    ...base,
    turnos: 58,
    clientes: 43,
    nuevos: 9,
    una: 13,
    dos: 5,
    tres_mas: 25,
    min_disponible: 4620,
    min_atendido: 3570,
  };
  expect(resumenEnFrases(p, 15, equipo)).toEqual([
    "Atendiste 58 turnos y 43 clientes en 15 días de trabajo.",
    "30 clientes ya volvieron con vos y 9 vinieron por primera vez.",
    "Ocupaste cerca del 77% de tus horas; el promedio del equipo es 60%.",
  ]);
  expect(resumenEnFrases({ ...base, turnos: 1, clientes: 1, nuevos: 1, una: 1 }, null, null)).toEqual([
    "Atendiste 1 turno y 1 cliente.",
    "1 vino por primera vez.",
  ]);
  expect(resumenEnFrases(base, 0, equipo)).toEqual([]);
});
