import { describe, expect, it } from "vitest";
import { estimarRiesgo, gruposDeVentas, proyectar, puntoEquilibrio, recomendacion, siguientePaso, unidadesCobradas } from "./simulador-precios";
import type { EmployeeCommissionMap, EmployeeServiceOverrideMap } from "./service-pricing";

const servicio = { id: "s", price: 20000, duration_min: 45, cash_discount: 10 };
const comisiones: EmployeeCommissionMap = {
  "*": { s: { mode: "percent", value: "40" } },
  fijo: { s: { mode: "fixed", value: "5000" } },
  nada: { s: { mode: "percent", value: "", noCommission: true } },
};
const base = (porProfesional: Record<string, number>, aumento = 1000, overrides: EmployeeServiceOverrideMap = {}, cobrado = 20000) =>
  gruposDeVentas({
    servicio,
    ventas: Object.entries(porProfesional).map(([id, ventas]) => ({ profesionalId: id || null, cobrado, ventas })),
    aumento,
    overrides,
    comisiones,
  });

describe("simulador de precios: comisiones reales", () => {
  it("usa la comisión del servicio con el tope del precio en efectivo, antes y después", () => {
    const [g] = base({ ana: 10 });
    expect(g.comisionActual).toBe(7200); // 40% de 18.000
    expect(g.comisionNueva).toBe(7560); // 40% de 18.900
  });
  it("respeta monto fijo, sin comisión y ventas sin profesional", () => {
    const g = base({ fijo: 2, nada: 3, "": 1 });
    expect(g.map((x) => [x.comisionActual, x.comisionNueva])).toEqual([[5000, 5000], [0, 0], [0, 0]]);
  });
  it("con precio propio, el aumento se suma a ese precio", () => {
    const overrides: EmployeeServiceOverrideMap = { ana: { s: { useStandardDuration: true, duration_min: "", useStandardPrice: false, price: "30000" } } };
    const [g] = base({ ana: 1 }, 1500, overrides, 30000);
    expect([g.precioActual, g.precioNuevo]).toEqual([30000, 31500]);
  });
  it("parte de lo cobrado y mantiene el descuento en proporción", () => {
    const [g] = base({ ana: 1 }, 2000, {}, 17000);
    expect(g.precioActual).toBe(17000);
    expect(g.precioNuevo).toBeCloseTo(18700); // +10%, igual que la lista
    expect(g.comisionActual).toBe(6800); // por debajo del tope: 40% de lo cobrado
  });
});

describe("lo cobrado por unidad", () => {
  it("reparte el total cobrado entre las líneas y divide por la cantidad", () => {
    const u = unidadesCobradas({ total: 27000, items: [{ name: "Corte", amount: 20000, qty: 1 }, { name: "Barba", amount: 10000, qty: 2 }, { name: "Cera", amount: 0, qty: 1, is_catalog: true }] });
    expect(u.map((x) => [x.nombre, x.cantidad, x.cobrado])).toEqual([["Corte", 1, 18000], ["Barba", 2, 4500]]);
  });
  it("sin líneas, la venta entera es el servicio", () => {
    expect(unidadesCobradas({ total: 15000, service_name: "Corte" })).toEqual([{ nombre: "Corte", cantidad: 1, cobrado: 15000 }]);
  });
});

describe("proyección con una sola base", () => {
  const grupos = base({ ana: 100 });
  it("separa ingresos adicionales de ganancia adicional", () => {
    const p = proyectar(grupos);
    expect(p.difIngresos).toBe(100_000);
    expect(p.difGanancia).toBe(100_000 - 36_000);
    expect(p.gananciaActual).toBe(p.ingresosActuales - p.comisionesActuales);
  });
  it("las ventas perdidas salen de la misma base", () => {
    const p = proyectar(grupos, 5);
    expect(p.ventasProyectadas).toBe(95);
    expect(p.ingresosProyectados).toBe(95 * 21000);
    expect(p.difIngresos).toBe(95 * 21000 - 100 * 20000);
  });
  it("punto de equilibrio sobre la ganancia", () => {
    const k = puntoEquilibrio(grupos);
    expect(proyectar(grupos, k).difGanancia).toBeGreaterThanOrEqual(0);
    expect(proyectar(grupos, k + 1).difGanancia).toBeLessThan(0);
  });
  it("sin ventas no inventa nada", () => {
    expect(proyectar([]).difIngresos).toBe(0);
    expect(puntoEquilibrio([])).toBe(0);
  });
});

describe("riesgo estimado", () => {
  const r = (extra: Partial<Parameters<typeof estimarRiesgo>[0]> = {}) =>
    estimarRiesgo({ aumento: 1000, pctAumento: 4.6, ventas: 258, ocupacionAtendida: 47, seFueronPorPrecio: 0, ...extra });
  it("bajo, medio y alto", () => {
    expect(r().riesgo).toBe("Bajo");
    expect(r({ seFueronPorPrecio: 1 }).riesgo).toBe("Medio");
    expect(r({ pctAumento: 37, ocupacionAtendida: 85 }).riesgo).toBe("Alto");
  });
  it("con pocas ventas no da un nivel de riesgo", () => {
    expect(r({ ventas: 3 }).riesgo).toBe("Sin datos suficientes");
    expect(siguientePaso("Sin datos suficientes")).toContain("al menos 10 ventas");
    expect(recomendacion({ servicio: "Barba", ventas: 3, aumento: 1000, equilibrio: 0 })).toContain("una sola venta");
  });
  it("sin aumento no hay riesgo", () => {
    expect(r({ aumento: 0, pctAumento: 0, seFueronPorPrecio: 2 }).riesgo).toBe("Sin aumento");
  });
});
