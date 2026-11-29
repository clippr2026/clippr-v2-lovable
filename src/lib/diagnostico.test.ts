import { describe, expect, it } from "vitest";
import { ocupacionDelPeriodo, type OcupacionJornada } from "./ocupacion";
import { resumirNoAtendidos } from "./clientes-no-atendidos-resumen";
import { horarioHabitual, parseCapacityContext } from "./agenda-capacity";

const j = (employeeId: string, dateKey: string, agendado: number, atendido: number, trabajado = true): OcupacionJornada => ({
  employeeId, dateKey, disponible: 480, agendado, atendido, trabajado,
});

describe("ocupación del mes", () => {
  // 2/11/2026 es lunes; 3/11 martes.
  const r = ocupacionDelPeriodo([j("a", "2026-11-02", 240, 480), j("b", "2026-11-02", 0, 0, false), j("a", "2026-11-03", 120, 960)]);
  it("solo cuenta las jornadas trabajadas", () => {
    expect(r.disponible).toBe(960);
  });
  it("la general y la de cada día salen de las mismas jornadas, con tope por jornada", () => {
    expect([r.agendada, r.atendida]).toEqual([38, 100]);
    expect(r.porDia).toEqual([{ dow: 1, agendada: 50, atendida: 100 }, { dow: 2, agendada: 25, atendida: 100 }]);
    expect(r.porProfesional).toEqual({ a: 100 });
  });
  it("sin jornadas no inventa porcentajes", () => {
    expect(ocupacionDelPeriodo([]).atendida).toBeNull();
  });
});

describe("clientes que se fueron", () => {
  const f = (occurred_at: string, preferencia: "cualquiera" | "especifico" | "precio" | null, requested_employee_id: string | null = null) => ({ occurred_at, preferencia, requested_employee_id });
  const r = resumirNoAtendidos(
    [f("2026-11-02T14:00:00Z", null), f("2026-11-03T15:00:00Z", "cualquiera"), f("2026-11-04T16:00:00Z", "especifico", "a"), f("2026-11-05T17:00:00Z", "precio"), f("2026-11-07T18:00:00Z", "cualquiera")],
    20000,
  );
  const suma = (l: Array<{ n: number }>) => l.reduce((s, x) => s + x.n, 0);
  it("motivos y desgloses suman el total, sin recortar", () => {
    expect(r.sinDisponibilidad + r.profesionalNoDisponible + r.porPrecio).toBe(r.total);
    expect(suma(r.porDia)).toBe(5);
    expect(suma(r.porHora)).toBe(5);
    expect(r.porDia).toHaveLength(5);
  });
  it("horario de Buenos Aires e importe estimado con el ticket", () => {
    expect(r.porHora[0].nombre).toBe("11 a 12 h");
    expect(r.noConcretado).toBe(100000);
  });
});

describe("horario habitual", () => {
  const dia = { enabled: true, start: "11:00", end: "20:00" };
  const ctx = parseCapacityContext({
    mon: dia, tue: dia, wed: dia, thu: dia, fri: dia, sat: dia, sun: { ...dia, enabled: false },
    _employeeSpecialDates: { a: { "2026-11-21": { enabled: true, start: "10:00", end: "19:00" } } },
  });
  it("una apertura puntual más temprano no agrega la hora ni el día", () => {
    const h = horarioHabitual(ctx, ["a"]);
    expect(h.horas).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(h.dias).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
