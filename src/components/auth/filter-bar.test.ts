import { describe, expect, it } from "vitest";
import { periodoDePrecio } from "./filter-bar";

describe("filtro de dinero de Alquileres", () => {
  it("lee el período del texto del precio", () => {
    expect(periodoDePrecio("$150.000 por mes")).toBe("mes");
    expect(periodoDePrecio("$40.000 por semana")).toBe("semana");
    expect(periodoDePrecio("$8.000 por día")).toBe("dia");
    expect(periodoDePrecio("$8.000 por dia")).toBe("dia");
    expect(periodoDePrecio("$150.000")).toBeNull();
    expect(periodoDePrecio(null)).toBeNull();
  });
});
