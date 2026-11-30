import { describe, expect, it } from "vitest";
import { estadoStock, textoStock } from "./estado-stock";

describe("estadoStock", () => {
  it("usa los límites configurados", () => {
    expect(estadoStock(10, 5, 2)).toBe("ok");
    expect(estadoStock(5, 5, 2)).toBe("bajo");
    expect(estadoStock(2, 5, 2)).toBe("critico");
    expect(estadoStock(0, 5, 2)).toBe("agotado");
  });

  it("sin límites solo marca el agotado", () => {
    expect(estadoStock(1, 0, 0)).toBe("ok");
    expect(estadoStock(null, null, null)).toBe("agotado");
  });
});

describe("textoStock", () => {
  it("habla en unidades", () => {
    expect([textoStock(5), textoStock(1), textoStock(0), textoStock(null)]).toEqual(["5 unidades", "1 unidad", "Sin stock", "Sin stock"]);
  });
});
