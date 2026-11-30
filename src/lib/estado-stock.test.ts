import { describe, expect, it } from "vitest";
import { estadoStock } from "./estado-stock";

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
