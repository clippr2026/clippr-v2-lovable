import { describe, expect, it } from "vitest";
import { inicioDeSemana, ordenarPorFecha, rangoDeSemana } from "./semanas-movimientos";

describe("semanas de los movimientos", () => {
  it("la semana va de lunes a domingo", () => {
    expect(inicioDeSemana("2026-11-23")).toBe("2026-11-23");
    expect(inicioDeSemana("2026-11-29")).toBe("2026-11-23");
    expect(inicioDeSemana("2026-11-22")).toBe("2026-11-16");
    expect(rangoDeSemana("2026-11-27")).toBe("Semana del 23/11 al 29/11");
  });
  it("cruza de mes", () => {
    expect(rangoDeSemana("2026-12-02")).toBe("Semana del 30/11 al 06/12");
  });
  it("ordena por el instante real, aunque el texto venga en distintos husos", () => {
    const r = ordenarPorFecha([
      { id: "a", at: "2026-11-27T23:30:00-03:00" },
      { id: "sin", at: null },
      { id: "b", at: "2026-11-28T01:00:00+00:00" },
      { id: "c", at: "2026-11-28T12:00:00Z" },
    ]);
    expect(r.map((x) => x.id)).toEqual(["c", "a", "b", "sin"]);
  });
});
