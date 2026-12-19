import { describe, expect, it } from "vitest";
import { mesesDe, nombreDeMes, nombreVisible, observacionDelUsuario, porSemana, tituloDeSemana, totalDelCierre, totalesDeAdelantos } from "./cierre-historial";

describe("historial de cierres", () => {
  it("meses y semanas", () => {
    expect(mesesDe(["2026-11-28", "2026-10-31", "2026-11-01"])).toEqual(["2026-11", "2026-10"]);
    expect(nombreDeMes("2026-11")).toBe("Noviembre 2026");
    expect(tituloDeSemana("2026-11-28")).toBe("Semana del 23 al 29 de noviembre");
    expect(tituloDeSemana("2026-12-01")).toBe("Semana del 30 de noviembre al 6 de diciembre");
    const g = porSemana(["2026-11-28", "2026-11-24", "2026-11-21"], (f) => f);
    expect(g.map((x) => x.filas.length)).toEqual([2, 1]);
  });
  it("total del cierre: contado más cuenta, y nada si falta el contado", () => {
    expect(totalDelCierre({ efectivo_contado: 113500, dinero_cuenta_real: 354000 })).toBe(467500);
    expect(totalDelCierre({ efectivo_contado: 10, dinero_cuenta_real: null, dinero_cuenta_esperado: 5 })).toBe(15);
    expect(totalDelCierre({ efectivo_contado: null, dinero_cuenta_real: 354000 })).toBeNull();
  });
  it("oculta solo las observaciones automáticas", () => {
    expect(observacionDelUsuario("Cierre manual del 2026-11-28, acotado a ese día.")).toBeNull();
    expect(observacionDelUsuario("Histórico regularizado: cierre del 2026-09-01 registrado retroactivamente el 2026-10-01 …")).toBeNull();
    expect(observacionDelUsuario("Sobra 41.000")).toBe("Sobra 41.000");
  });
  it("muestra el nombre y no el correo", () => {
    expect(nombreVisible("alan@x.com", { "alan@x.com": "Alan" })).toBe("Alan");
    expect(nombreVisible("otro@x.com", {})).toBe("otro");
    expect(nombreVisible("Recepcionista", {})).toBe("Recepcionista");
    expect(nombreVisible("alan", { "alan@x.com": "Alan" })).toBe("Alan");
    expect(nombreVisible("alan", { "alan@x.com": "Alan", "alan@y.com": "Otro" })).toBe("alan");
  });
  it("los adelantos externos no cuentan como caja", () => {
    expect(totalesDeAdelantos([{ monto: 21000, origen: "caja" }, { monto: 3500, origen: "externo" }, { monto: 100, origen: null }])).toEqual({
      total: 24600,
      caja: 21100,
      externo: 3500,
    });
  });
});
