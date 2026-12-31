import { describe, expect, it } from "vitest";
import { ocupacionDelPeriodo, ocupacionLocal, repartirAtendido, variacionOcupacion } from "./ocupacion";

describe("ocupación agendada y atendida", () => {
  it("8 h disponibles, 4 agendadas y 8 atendidas → 50% y 100%", () => {
    const r = ocupacionLocal([{ disponible: 480, agendado: 240, atendido: 480 }]);
    expect(r.agendada).toBe(50);
    expect(r.atendida).toBe(100);
  });
  it("atender de más no pasa de 100%", () => {
    expect(ocupacionLocal([{ disponible: 480, agendado: 600, atendido: 900 }])).toMatchObject({ agendada: 100, atendida: 100 });
  });
  it("el tope se aplica por profesional antes de sumar: lo que sobra de uno no tapa los huecos de otro", () => {
    const r = ocupacionLocal([
      { disponible: 480, agendado: 480, atendido: 960 }, // atendió el doble
      { disponible: 480, agendado: 0, atendido: 0 }, // vacío
    ]);
    expect(r.atendida).toBe(50); // sin tope por profesional daría 100%
    expect(r.agendada).toBe(50);
  });
  it("sin horario disponible no hay porcentaje", () => {
    expect(ocupacionLocal([{ disponible: 0, agendado: 30, atendido: 30 }])).toMatchObject({ agendada: null, atendida: null });
    expect(ocupacionLocal([])).toMatchObject({ agendada: null, atendida: null });
  });
  it("lo atendido sin turno cuenta aunque no haya reservas", () => {
    expect(ocupacionLocal([{ disponible: 480, agendado: 0, atendido: 240 }])).toMatchObject({ agendada: 0, atendida: 50 });
  });
});

it("variación de la ocupación en puntos, y sin dato si un período no se puede medir", () => {
  const p = (atendido: number, disponible: number) => ocupacionLocal([{ disponible, agendado: 0, atendido }]);
  expect(variacionOcupacion(p(485, 1000), p(433, 1000))).toBeCloseTo(5.2);
  expect(variacionOcupacion(p(485, 1000), p(0, 0))).toBeNull();
  expect(variacionOcupacion(null, p(1, 2))).toBeNull();
});

it("desgloses por profesional, semana y hora, solo con jornadas trabajadas", () => {
  const j = (employeeId: string, dateKey: string, atendido: number, trabajado = true) => ({
    employeeId, nombre: employeeId, dateKey, trabajado, disponible: 120, agendado: 60, atendido,
    horas: [{ hour: 11, disponible: 60, agendado: 60, atendido: Math.min(atendido, 60) }, { hour: 12, disponible: 60, agendado: 0, atendido: 0 }],
  });
  const r = ocupacionDelPeriodo([j("a", "2026-12-07", 60), j("a", "2026-12-08", 0, false), j("b", "2026-12-14", 0)]);
  expect(r.profesionales.map((p) => [p.id, p.atendida])).toEqual([["a", 50], ["b", 0]]);
  expect(r.porSemana.map((s) => [s.semana, s.atendida])).toEqual([[1, 50], [2, 0]]);
  expect(r.porHora.map((h) => [h.hour, h.atendida, h.disponible])).toEqual([[11, 50, 120], [12, 0, 120]]);
  expect(r.porHora[0].dias).toBe(2);
});

describe("lo atendido por hora suma lo mismo que la jornada", () => {
  const total = (h: number[]) => h.reduce((s, v) => s + v, 0);
  const jornada: Array<[number, number]> = [[660, 840], [900, 1200]]; // 11 a 14 y 15 a 20
  it("un servicio se reparte entre las horas que ocupó", () => {
    const h = repartirAtendido(jornada, [{ ini: 690, fin: 750 }]);
    expect([h[11], h[12]]).toEqual([30, 30]);
  });
  it("lo cobrado después del cierre o en el descanso pasa a la hora libre más cercana", () => {
    const h = repartirAtendido(jornada, [{ ini: 1230, fin: 1270 }, { ini: 845, fin: 875 }]);
    expect(h[19]).toBe(40);
    expect(h[13] + h[15]).toBe(30);
    expect(h[14]).toBe(0);
  });
  it("dos servicios encimados cuentan los dos", () => {
    expect(total(repartirAtendido(jornada, [{ ini: 660, fin: 720 }, { ini: 660, fin: 720 }]))).toBe(120);
  });
  it("nunca pasa de lo disponible", () => {
    expect(total(repartirAtendido(jornada, [{ ini: 600, fin: 1300 }]))).toBe(480);
    expect(total(repartirAtendido([], [{ ini: 600, fin: 660 }]))).toBe(0);
  });
});
