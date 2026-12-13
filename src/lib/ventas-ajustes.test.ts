import { describe, expect, it } from "vitest";
import { plegarAjustes } from "./ventas-ajustes";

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
