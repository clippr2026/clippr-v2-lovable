import { describe, expect, it } from "vitest";
import { cajaCerrada, destinoSena } from "./destino-sena";

describe("caja de un día", () => {
  it("manda el último cierre o reapertura", () => {
    expect(cajaCerrada({ estado: "cerrada" })).toBe(true);
    expect(cajaCerrada({ estado: "cerrada", eventos: [{ tipo: "cierre" }, { tipo: "reapertura" }] })).toBe(false);
    expect(cajaCerrada({ estado: "abierta", eventos: [{ tipo: "reapertura" }, { tipo: "cierre" }] })).toBe(true);
    expect(cajaCerrada(null)).toBe(false);
  });
});

describe("destino de la seña", () => {
  it("día anterior u hoy, con la caja abierta o cerrada", () => {
    for (const cerrada of [false, true]) {
      expect(destinoSena({ fecha: "2026-12-07", hoy: "2026-12-18", cerrada }).texto).toBe(
        "Seña del 07/12: al aprobarla, el ingreso se registrará en la caja de ese día, no en la de hoy.",
      );
      expect(destinoSena({ fecha: "2026-12-18", hoy: "2026-12-18", cerrada }).texto).toBe(
        "Seña del 18/12: al aprobarla, el ingreso se registrará en la caja de hoy.",
      );
    }
  });
});
