import { describe, expect, it } from "vitest";
import { escribirAlquiler, escribirPago, leerAlquiler, leerPago, porResponder, solicitudesPorAviso, type Pago, type Solicitud } from "./bolsa";

describe("Bolsa de trabajo", () => {
  it("el pago de un empleo se guarda y se vuelve a leer igual, y entra en 40 letras", () => {
    const casos: [Pago, string | null][] = [
      [{ modo: "comision", comision: "50", sueldo: "" }, "Comisión del 50%"],
      [{ modo: "comision", comision: "", sueldo: "" }, "Comisión"],
      [{ modo: "sueldo", comision: "", sueldo: "600000" }, "Sueldo fijo de $600.000"],
      [{ modo: "mixto", comision: "30", sueldo: "600000" }, "Sueldo $600.000 + comisión 30%"],
      [{ modo: "mixto", comision: "", sueldo: "" }, "Sueldo + comisión"],
      [{ modo: "mixto", comision: "100", sueldo: "999999999" }, "Sueldo $999.999.999 + comisión 100%"],
      [{ modo: "convenir", comision: "", sueldo: "" }, "Pago a convenir"],
      [{ modo: "", comision: "", sueldo: "" }, null],
    ];
    for (const [pago, texto] of casos) {
      expect(escribirPago(pago)).toBe(texto);
      expect((texto ?? "").length).toBeLessThanOrEqual(40);
      expect(leerPago(texto)).toEqual(pago);
    }
  });
  it("no arrastra montos de otra modalidad", () => {
    expect(escribirPago({ modo: "convenir", comision: "50", sueldo: "1" })).toBe("Pago a convenir");
    expect(escribirPago({ modo: "comision", comision: "50", sueldo: "100" })).toBe("Comisión del 50%");
  });
  it("precio del alquiler con su período", () => {
    for (const p of ["dia", "semana", "mes"] as const) expect(leerAlquiler(escribirAlquiler("150000", p))).toEqual({ price: "150000", period: p });
    expect(escribirAlquiler("150000", "dia")).toBe("$150.000 por día");
    expect(escribirAlquiler("", "mes")).toBeNull();
  });
  it("cuenta por aviso solo lo recibido", () => {
    const s = (x: Partial<Solicitud>) => ({ aviso_id: "a", direccion: "recibida", estado: "pendiente", ...x }) as Solicitud;
    const l = [s({}), s({ estado: "aceptada" }), s({ estado: "rechazada" }), s({ estado: "bloqueada" }), s({ direccion: "enviada", aviso_id: null }), s({ aviso_id: "b" })];
    expect(solicitudesPorAviso(l)).toEqual({ a: { total: 3, pendientes: 1 }, b: { total: 1, pendientes: 1 } });
    expect(porResponder(l)).toBe(2);
  });
});
