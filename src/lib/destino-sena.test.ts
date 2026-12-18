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
  it("caja abierta: día anterior u hoy", () => {
    expect(destinoSena({ fecha: "2026-12-07", hoy: "2026-12-18", cerrada: false }).texto).toBe(
      "Seña del 07/12: al aprobarla, el ingreso se registrará en la caja de ese día, no en la de hoy.",
    );
    expect(destinoSena({ fecha: "2026-12-18", hoy: "2026-12-18", cerrada: false }).texto).toBe(
      "Seña del 18/12: al aprobarla, el ingreso se registrará en la caja de hoy.",
    );
  });
  it("caja cerrada: movimiento posterior al cierre", () => {
    const d = destinoSena({ fecha: "2026-12-07", hoy: "2026-12-18", cerrada: true });
    expect(d.alerta).toBe(true);
    expect(d.texto).toBe("Seña del 07/12: la caja de ese día ya está cerrada. Al aprobarla, se registrará como movimiento posterior al cierre.");
    expect(destinoSena({ fecha: "2026-12-18", hoy: "2026-12-18", cerrada: true }).texto).toContain("la caja de hoy ya está cerrada");
  });
});
