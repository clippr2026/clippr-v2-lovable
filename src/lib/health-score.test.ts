import { describe, expect, it } from "vitest";
import {
  computeHabitualRetention,
  computeHealthScore,
  pointsHabituales,
  pointsNuevos,
  pointsOcupacion,
  pointsRentabilidad,
  type HealthInput,
} from "./health-score";

const base: HealthInput = {
  periodoLabel: "Noviembre 2026",
  periodoCerrado: false,
  hayActividad: true,
  facturacion: 6_000_000,
  gastos: 800_000,
  pagoProfesionales: 3_100_000,
  ganancia: 2_100_000,
  margen: 35,
  minutosAtendidos: 800,
  minutosDisponibles: 1_000,
  ocupacionAgendada: 60,
  turnosCancelados: 10,
  turnosNoAsistio: 5,
  nuevosElegibles: 100,
  nuevosVolvieron: 70,
  nuevosDesde: "2026-08-01",
  habituales: 100,
  habitualesAlDia: 85,
};
const get = (s: ReturnType<typeof computeHealthScore>, k: string) => s.indicators.find((x) => x.key === k)!;

describe("puntaje de salud — escalas", () => {
  it("rentabilidad: 0 con 0% o menos, 25 con 20% y 45 con 35% o más, gradual entre medio", () => {
    expect(pointsRentabilidad(-10)).toBe(0);
    expect(pointsRentabilidad(0)).toBe(0);
    expect(pointsRentabilidad(10)).toBeCloseTo(12.5);
    expect(pointsRentabilidad(20)).toBeCloseTo(25);
    expect(pointsRentabilidad(27.5)).toBeCloseTo(35);
    expect(pointsRentabilidad(35)).toBeCloseTo(45);
    expect(pointsRentabilidad(60)).toBeCloseTo(45);
  });
  it("nuevos que vuelven: 0 con 20%, 10 con 45%, 20 con 70% o más", () => {
    expect(pointsNuevos(10)).toBe(0);
    expect(pointsNuevos(45)).toBeCloseTo(10);
    expect(pointsNuevos(70)).toBeCloseTo(20);
    expect(pointsNuevos(95)).toBeCloseTo(20);
  });
  it("habituales al día: 0 con 40%, 5 con 62,5%, 10 con 85% o más", () => {
    expect(pointsHabituales(30)).toBe(0);
    expect(pointsHabituales(62.5)).toBeCloseTo(5);
    expect(pointsHabituales(85)).toBeCloseTo(10);
  });
  it("ocupación: 0 con 20%, 15 con 50%, 25 con 80% o más", () => {
    expect(pointsOcupacion(10)).toBe(0);
    expect(pointsOcupacion(35)).toBeCloseTo(7.5);
    expect(pointsOcupacion(50)).toBeCloseTo(15);
    expect(pointsOcupacion(65)).toBeCloseTo(20);
    expect(pointsOcupacion(80)).toBeCloseTo(25);
    expect(pointsOcupacion(100)).toBeCloseTo(25);
  });
});

describe("puntaje de salud — total", () => {
  it("con todos los máximos suma exactamente 100", () => {
    const s = computeHealthScore(base);
    expect(get(s, "rentabilidad").pts).toBe(45);
    expect(get(s, "retencion").pts).toBe(30);
    expect(get(s, "ocupacion").pts).toBe(25);
    expect(s.total).toBe(100);
    expect(s.available).toBe(100);
    expect(s.partial).toBe(false);
  });
  it("el total es la suma de los puntos que se ven en las tarjetas (sin desajuste por redondeo)", () => {
    const s = computeHealthScore({ ...base, margen: 22.4, nuevosVolvieron: 53, habitualesAlDia: 71, minutosAtendidos: 533 });
    const visibles = s.indicators.reduce((acc, x) => acc + (x.pts ?? 0), 0);
    expect(s.total).toBe(visibles);
    for (const x of s.indicators) expect(Number.isInteger(x.pts)).toBe(true);
  });
  it("un negocio sin resultados da 0", () => {
    const s = computeHealthScore({ ...base, margen: -5, ganancia: -300_000, minutosAtendidos: 0, nuevosVolvieron: 0, habitualesAlDia: 0 });
    expect(s.total).toBe(0);
  });
  it("sin actividad no hay puntaje", () => {
    const s = computeHealthScore({ ...base, hayActividad: false });
    expect(s.total).toBeNull();
    expect(s.scaled).toBeNull();
  });
  it("período cerrado con pérdida operativa pide atención; el período en curso no", () => {
    expect(computeHealthScore({ ...base, periodoCerrado: true, margen: -3, ganancia: -100_000 }).requiereAtencion).toBe(true);
    expect(computeHealthScore({ ...base, periodoCerrado: false, margen: -3, ganancia: -100_000 }).requiereAtencion).toBe(false);
    expect(computeHealthScore({ ...base, periodoCerrado: true }).requiereAtencion).toBe(false);
  });
});

describe("puntaje de salud — resultado parcial", () => {
  it("si faltan datos de los nuevos, el tramo no suma ni resta y se informa cuántos puntos se evaluaron", () => {
    const s = computeHealthScore({ ...base, nuevosElegibles: 4, nuevosVolvieron: 1 });
    expect(get(s, "retencion").state).toBe("parcial");
    expect(get(s, "retencion").evaluable).toBe(10);
    expect(get(s, "retencion").pts).toBe(10);
    expect(s.available).toBe(80);
    expect(s.partial).toBe(true);
    expect(s.total).toBe(80);
    expect(s.scaled).toBe(100);
  });
  it("sin horarios cargados la ocupación queda sin evaluar", () => {
    const s = computeHealthScore({ ...base, minutosDisponibles: 0 });
    expect(get(s, "ocupacion").state).toBe("insuficiente");
    expect(get(s, "ocupacion").pts).toBeNull();
    expect(s.available).toBe(75);
  });
  it("con muy pocos puntos evaluables no da puntaje", () => {
    const s = computeHealthScore({ ...base, facturacion: 0, margen: null, ganancia: null, minutosDisponibles: 0, nuevosElegibles: 2, habituales: 2 });
    expect(s.total).toBeNull();
  });
  it("cada indicador informa período, datos usados y el máximo", () => {
    const s = computeHealthScore({ ...base, margen: 12, ganancia: 700_000, minutosAtendidos: 400 });
    for (const x of s.indicators) {
      expect(x.period.length).toBeGreaterThan(0);
      expect(x.datos.length).toBeGreaterThan(0);
    }
    expect(get(s, "rentabilidad").escala).toBe("45 puntos con 35% de margen o más.");
    expect(get(s, "ocupacion").escala).toBe("25 puntos con 80% de ocupación atendida o más (la agendada no suma puntos).");
    expect(get(s, "retencion").escala).toMatch(/20 puntos con 70% o más.*10 puntos con 85% o más/);
    expect(get(s, "ocupacion").datos.join(" ")).toMatch(/Horas atendidas: 7.*Horas disponibles en jornadas trabajadas: 17/);
    expect(get(s, "ocupacion").datos.join(" ")).toMatch(/Cancelaciones: 10/);
  });
});

describe("retención", () => {
  it("habituales: 3 visitas o más; al día si no figuran como Perdidos", () => {
    const r = computeHabitualRetention([
      { visits: 5, grupo: "quincenal" },
      { visits: 8, grupo: "perdido" },
      { visits: 3, grupo: "mensual" },
      { visits: 2, grupo: "perdido" },
      { visits: 1, grupo: "nuevo" },
    ]);
    expect(r).toEqual({ habituales: 3, alDia: 2 });
  });
});

describe("habituales al día", () => {
  it("en riesgo y perdidos no cuentan como al día", () => {
    const c = (grupo: string, visits = 4) => ({ visits, grupo });
    expect(computeHabitualRetention([c("semanal"), c("mensual"), c("en_riesgo"), c("perdido"), c("semanal", 2)])).toEqual({ habituales: 4, alDia: 2 });
  });
});

describe("puntaje de salud — la explicación coincide con el puntaje", () => {
  const datos = (x: Partial<HealthInput>) => get(computeHealthScore({ ...base, ...x }), "retencion");
  it("con 84% de habituales no dice que alcanzó el máximo", () => {
    const r = datos({ habitualesAlDia: 84 });
    expect(r.datos[1]).toContain("(84%) → 9,8 de 10 puntos");
    expect(datos({}).datos[1]).toContain("(85%) → 10 de 10 puntos");
  });
  it("suma las dos partes sin redondear y redondea una sola vez", () => {
    // 7 de 19 = 6,74 puntos; 84% = 9,78 puntos; juntos, 16,52.
    expect(datos({ nuevosElegibles: 19, nuevosVolvieron: 7, habitualesAlDia: 84 }).pts).toBe(17);
  });
  it("avisa cuando todavía hay pocos clientes nuevos evaluados", () => {
    expect(datos({ nuevosElegibles: 19, nuevosVolvieron: 7 }).datos[0]).toContain("Todavía son pocos");
    expect(datos({}).datos[0]).not.toContain("Todavía son pocos");
  });
});
