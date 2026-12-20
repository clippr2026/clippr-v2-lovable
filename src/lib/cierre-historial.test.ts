import { describe, expect, it } from "vitest";
import { datosDelCierreReabierto, mesesDe, nombreDeMes, nombreVisible, observacionDelUsuario, porSemana, tituloDeSemana, totalDelCierre, totalesDeAdelantos } from "./cierre-historial";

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

describe("volver a cerrar una caja reabierta", () => {
  const cierre = (efectivo_esperado?: number) => ({ tipo: "cierre", efectivo_esperado });
  const reabierta = { tipo: "reapertura" };
  const esperado = (cashExpected: number, digitalExpected = 0) => ({ cashExpected, digitalExpected });
  it("cerró con 150.000 y se sumaron 20.000: viene 170.000", () => {
    expect(datosDelCierreReabierto({ efectivo_contado: 150000, eventos: [cierre(150000), reabierta] }, esperado(170000))?.contado).toBe("170.000");
  });
  it("mantiene el faltante anotado, suma lo digital y trae la nota", () => {
    const fila = { efectivo_contado: 151000, dinero_cuenta_real: "419200", dinero_cuenta_esperado: "419200", observacion: "falta 4mil ef", eventos: [cierre(155000), reabierta] };
    expect(datosDelCierreReabierto(fila, esperado(155000, 443200))).toEqual({ contado: "151.000", saldoReal: "443.200", observacion: "falta 4mil ef" });
  });
  it("si después salió plata, resta; con dos reaperturas usa el último cierre", () => {
    expect(datosDelCierreReabierto({ efectivo_contado: 170000, eventos: [cierre(150000), reabierta, cierre(170000), reabierta] }, esperado(160000))?.contado).toBe("160.000");
  });
  it("un cierre viejo sin el esperado guardado trae lo contado, y sin contado queda vacío", () => {
    expect(datosDelCierreReabierto({ efectivo_contado: 0, dinero_cuenta_real: null, eventos: [cierre(), reabierta] }, esperado(9000, 5000))).toEqual({ contado: "0", saldoReal: "", observacion: "" });
  });
  it("si nunca se cerró o ya está cerrada, no completa nada", () => {
    expect(datosDelCierreReabierto(null, esperado(1))).toBeNull();
    expect(datosDelCierreReabierto({ efectivo_contado: 1, eventos: [cierre(1)] }, esperado(1))).toBeNull();
    expect(datosDelCierreReabierto({ efectivo_contado: 1, eventos: [cierre(1), reabierta, cierre(1)] }, esperado(1))).toBeNull();
  });
});
