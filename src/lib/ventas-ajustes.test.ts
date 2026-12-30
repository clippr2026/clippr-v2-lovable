import { describe, expect, it } from "vitest";
import { plegarAjustes, sumarCorreccionesAlCobro, unirCorreccionesDelCierre } from "./ventas-ajustes";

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

describe("unirCorreccionesDelCierre", () => {
  const cobros = [
    { id: "p1", ajuste_de: null, metodo: "transfer", monto: 27000, propina: 0 },
    { id: "a1", ajuste_de: "v1", metodo: "transfer", monto: 5000, propina: 0 },
  ];
  const cobranzas = [
    { venta_id: "v1", metodo: "transfer", monto: 20000 },
    { venta_id: "v2", metodo: "transfer", monto: 25000 },
  ];
  const suma = (r: { cobros: { monto: number }[]; cobranzas: { monto: number }[] }) =>
    [...r.cobros, ...r.cobranzas].reduce((t, x) => t + x.monto, 0);

  it("suma la corrección a su cobro de deuda sin cambiar el total ni las filas originales", () => {
    const r = unirCorreccionesDelCierre(cobros, cobranzas);
    expect(r.cobros.map((c) => c.id)).toEqual(["p1"]);
    expect(r.cobranzas.map((c) => c.monto)).toEqual([25000, 25000]);
    expect(suma(r)).toBe(suma({ cobros, cobranzas }));
    expect(cobranzas[0].monto).toBe(20000);
  });

  it("sin su cobro ese día, o con otro medio, la corrección queda como fila propia", () => {
    expect(unirCorreccionesDelCierre(cobros, [cobranzas[1]]).cobros).toHaveLength(2);
    expect(unirCorreccionesDelCierre(cobros, [{ ...cobranzas[0], metodo: "cash" }]).cobros).toHaveLength(2);
  });
});
