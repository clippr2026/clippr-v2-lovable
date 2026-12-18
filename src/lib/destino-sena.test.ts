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
  const hoy = "2026-12-18";
  it("los cuatro casos, con la fecha real", () => {
    expect(destinoSena({ fecha: hoy, hoy, cerrada: false }).texto).toBeNull();
    expect(destinoSena({ fecha: "2026-12-17", hoy, cerrada: false }).texto).toBe(
      "La seña se envió el 17/12. Al aprobarla, el ingreso quedará registrado en esa fecha.",
    );
    expect(destinoSena({ fecha: hoy, hoy, cerrada: true }).texto).toBe("Caja cerrada: se agregará una extensión por este cobro.");
    const d = destinoSena({ fecha: "2026-12-17", hoy, cerrada: true });
    expect(d.alerta).toBe(true);
    expect(d.texto).toBe("Caja del 17/12 cerrada: la seña se envió en esa fecha. Al aprobarla, se agregará una extensión por este cobro.");
  });
});
