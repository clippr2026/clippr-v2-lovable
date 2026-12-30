import { describe, expect, it } from "vitest";
import { plegarAjustes, sumarCorreccionesAlCobro } from "./ventas-ajustes";

describe("plegarAjustes", () => {
  it("suma las correcciones a su venta y no las cuenta como otra visita", () => {
    const r = plegarAjustes([
      { id: "a", total: 24000 },
      { id: "b", total: 10000 },
      { id: "x", total: -1000, adjustment_of_payment_id: "a" },
      { id: "y", total: 500, adjustment_of_payment_id: "a" },
      { id: "z", total: 300, adjustment_of_payment_id: "no-esta" },
    ]);
    expect(r.map((p) => [p.id, p.total])).toEqual([["a", 23500], ["b", 10000]]);
  });
});

describe("sumarCorreccionesAlCobro", () => {
  const grupo = () => new Map([["v1", { method: "transfer" as string | null, total: 20000, collectedToDate: 20000, collectedTodayAmount: 20000 }]]);
  const ajuste = { id: "a1", adjustment_of_payment_id: "v1", status: "cobrado", method: "transfer", total: 5000, tip_amount: 0 };

  it("la corrección de una venta cobrada hoy queda en el mismo cobro y el total del día no cambia", () => {
    const g = grupo();
    expect([...sumarCorreccionesAlCobro(g, [ajuste])]).toEqual(["a1"]);
    expect(g.get("v1")).toEqual({ method: "transfer", total: 25000, collectedToDate: 25000, collectedTodayAmount: 25000 });
  });

  it("queda aparte si la venta no se cobró hoy, cambió el medio, tiene propina o está anulada", () => {
    const casos = [
      { ...ajuste, adjustment_of_payment_id: "otra" },
      { ...ajuste, method: "cash" },
      { ...ajuste, tip_amount: 1000 },
      { ...ajuste, status: "anulado" },
    ];
    for (const c of casos) {
      const g = grupo();
      expect(sumarCorreccionesAlCobro(g, [c]).size).toBe(0);
      expect(g.get("v1")?.total).toBe(20000);
    }
  });
});
