import { describe, expect, it } from "vitest";
import { cambioElServicio, cobroDelTurno } from "./cobro-del-turno";

const venta = (items: unknown, total: number, status = "cobrado") => ({ status, service_name: null, total, items });

describe("cobroDelTurno", () => {
  it("muestra el servicio y el importe cobrados aunque se haya reservado otro", () => {
    const c = cobroDelTurno([venta([{ name: "Corte en cabello corto", qty: 1, is_catalog: false }], 22000)]);
    expect(c).toEqual({ servicios: ["Corte en cabello corto"], productos: [], total: 22000 });
    expect(cambioElServicio("Arreglo de barba", c)).toBe(true);
  });
  it("separa los productos y no los toma como cambio de servicio", () => {
    const c = cobroDelTurno([venta([{ name: "Corte" }, { name: "Monster", qty: 2, is_catalog: true }], 31000)]);
    expect(c?.productos).toEqual(["Monster ×2"]);
    expect(cambioElServicio("corte ", c)).toBe(false);
  });
  it("reconoce varios servicios reservados juntos, en cualquier orden", () => {
    const c = cobroDelTurno([venta([{ name: "Global + Corte" }, { name: "Barba" }], 90000)]);
    expect(cambioElServicio("Barba + Global + Corte", c)).toBe(false);
  });
  it("ignora las ventas anuladas o reembolsadas", () => {
    expect(cobroDelTurno([venta([{ name: "Corte" }], 100, "anulado"), venta([], 5, "reembolsado")])).toBeNull();
    expect(cambioElServicio("Corte", null)).toBe(false);
  });
});
