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
  const base = { fecha: "2026-11-30", hoy: "2026-12-01", cerrada: false, conActividad: true as boolean | null };
  it("caja cerrada: lo dice y no promete otra caja", () => {
    const d = destinoSena({ ...base, cerrada: true }, "lunes 30/11");
    expect(d.alerta).toBe(true);
    expect(d.texto).toContain("La caja del lunes 30/11 ya está cerrada");
    expect(d.texto).toContain("ajuste posterior");
  });
  it("hoy, día sin cerrar y día sin caja", () => {
    expect(destinoSena({ ...base, fecha: "2026-12-01" }, "x").texto).toContain("caja de hoy");
    expect(destinoSena(base, "lunes 30/11").texto).toContain("entra en esa caja");
    expect(destinoSena({ ...base, conActividad: false }, "lunes 30/11").texto).toContain("fuera de jornada");
    expect(destinoSena({ ...base, conActividad: null }, "lunes 30/11").texto).toContain("con fecha del lunes 30/11");
  });
});
