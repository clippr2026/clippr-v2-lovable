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
  it("siempre el mismo texto, con la fecha en que se envió", () => {
    const texto = "La seña se envió el 17/12. Al aprobarla, el ingreso quedará registrado en esa fecha.";
    for (const cerrada of [false, true]) {
      expect(destinoSena({ fecha: "2026-12-17", hoy: "2026-12-18", cerrada }).texto).toBe(texto);
      expect(destinoSena({ fecha: "2026-12-17", hoy: "2026-12-17", cerrada }).texto).toBe(texto);
    }
  });
});
