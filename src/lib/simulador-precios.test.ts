import { describe, expect, it } from "vitest";
import { gruposDeVentas, parteEnEfectivo, periodoBase, proyectar, puntoEquilibrio, sinCorrecciones, unidadesCobradas } from "./simulador-precios";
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

describe("precio en efectivo aparte del de lista", () => {
  const con = (v: { efectivo?: number; cobrado: number; profesionalId?: string }, over: { aumento?: number; aumentoEfectivo?: number; overrides?: EmployeeServiceOverrideMap } = {}) =>
    gruposDeVentas({ servicio, ventas: [{ profesionalId: "ana", ventas: 1, ...v }], aumento: 1000, overrides: {}, comisiones, ...over })[0];
  it("cada venta sube con el precio con que se pagó", () => {
    expect(con({ efectivo: 1, cobrado: 18000 }, { aumentoEfectivo: 2000 }).precioNuevo).toBeCloseTo(20000);
    expect(con({ efectivo: 0, cobrado: 20000 }, { aumentoEfectivo: 2000 }).precioNuevo).toBeCloseTo(21000);
    expect(con({ efectivo: 1, cobrado: 18000 }, { aumentoEfectivo: 0 }).precioNuevo).toBe(18000);
  });
  it("la comisión sobre el precio en efectivo sube con ese precio, también si es propio", () => {
    expect(con({ cobrado: 20000 }, { aumentoEfectivo: 2000 }).comisionNueva).toBe(8000); // 40% de 20.000
    const overrides: EmployeeServiceOverrideMap = { ana: { s: { useStandardDuration: true, duration_min: "", useStandardPrice: false, price: "30000", useStandardEffectivePrice: false, effectivePrice: "25000" } } };
    const g = con({ cobrado: 30000 }, { aumentoEfectivo: 2000, overrides });
    expect([g.comisionActual, g.comisionNueva]).toEqual([10000, 10800]); // 40% de 25.000 y de 27.000
  });
  it("la comisión fija se paga entera, también con un descuento, sin superar lo cobrado", () => {
    expect(con({ efectivo: 1, cobrado: 18000, profesionalId: "fijo" }).comisionActual).toBe(5000);
    expect(con({ efectivo: 1, cobrado: 9000, profesionalId: "fijo" }).comisionActual).toBe(5000);
    expect(con({ efectivo: 1, cobrado: 4000, profesionalId: "fijo" }).comisionActual).toBe(4000);
  });
  it("con las comisiones apagadas en su ficha no paga comisión", () => {
    const [g] = gruposDeVentas({ servicio, ventas: [{ profesionalId: "ana", cobrado: 20000, ventas: 1, sinComision: true }], aumento: 1000, overrides: {}, comisiones });
    expect([g.comisionActual, g.comisionNueva]).toEqual([0, 0]);
  });
  it("sin aumento ni pérdida, la diferencia es exactamente cero", () => {
    const ventas = [0, 0.37, 1].flatMap((efectivo) => ["ana", "fijo", "nada", null].map((profesionalId) => ({ profesionalId, efectivo, cobrado: 17333, ventas: 7 })));
    const p = proyectar(gruposDeVentas({ servicio, ventas, aumento: 0, aumentoEfectivo: 0, overrides: {}, comisiones }));
    expect([p.difIngresos, p.difComisiones, p.difGanancia]).toEqual([0, 0, 0]);
  });
});

describe("ventas del período", () => {
  it("son 30 días completos, sin hoy", () => {
    expect(periodoBase("2027-01-01")).toMatchObject({ desde: "2026-12-02", hasta: "2026-12-31" });
  });
  it("una corrección cambia el importe de su venta y no suma otra", () => {
    const r = sinCorrecciones([{ id: "a", total: 20000 }, { id: "b", total: 5000, adjustment_of_payment_id: "a" }, { id: "c", total: 10000 }]);
    expect(r.map((x) => [x.id, x.total])).toEqual([["a", 25000], ["c", 10000]]);
  });
  it("parte en efectivo, sin mirar la seña", () => {
    expect(parteEnEfectivo({ method: "cash" })).toBe(1);
    expect(parteEnEfectivo({ payment_method: "transfer", method: "cash" })).toBe(0);
    expect(parteEnEfectivo({ method: "transfer", splits: [{ method: "sena", amount: 5000 }, { method: "cash", amount: 15000 }] })).toBe(1);
    expect(parteEnEfectivo({ method: "cash", splits: [{ method: "cash", amount: 5000 }, { method: "transfer", amount: 15000 }] })).toBe(0.25);
  });
});
