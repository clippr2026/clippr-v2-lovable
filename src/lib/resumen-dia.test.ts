import { describe, expect, it } from "vitest";
import { resumenDelDia } from "./resumen-dia";

const venta = (extra: Record<string, unknown> = {}) => ({
  kind: "venta",
  commission: { sale_id: "a", pending_amount: 9000, sale: { tip_amount: 0 }, ...extra },
});

describe("resumenDelDia", () => {
  it("suma comisiones y propinas de los servicios", () => {
    const r = resumenDelDia([venta(), venta({ sale_id: "b", pending_amount: 8550, sale: { tip_amount: 2900 } })]);
    expect(r).toEqual({ servicios: 2, cobros: 0, movimientos: 0, total: 20450 });
  });
  it("no suma ventas anuladas ni adelantos", () => {
    const r = resumenDelDia([venta({ __anulada: true }), { kind: "adelanto" }]);
    expect(r).toEqual({ servicios: 0, cobros: 0, movimientos: 2, total: 0 });
  });
  it("cuenta aparte los cobros de pendientes, solo con lo habilitado", () => {
    const r = resumenDelDia([venta({ __recovered: true, pending_amount: 4110, sale: { tip_amount: 500 } })]);
    expect(r).toEqual({ servicios: 0, cobros: 1, movimientos: 0, total: 4110 });
  });
  it("no duplica la propina de una fila solo de propina", () => {
    const r = resumenDelDia([venta({ __soloPropina: true, pending_amount: 700, sale: { tip_amount: 700 } })]);
    expect(r.total).toBe(700);
  });
});
