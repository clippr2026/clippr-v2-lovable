import { describe, expect, it } from "vitest";
import { resumenCondiciones, resumenDescuento, resumenProfesionales, resumenVigencia } from "./resumen-promo";

describe("Editar promoción: una línea por apartado", () => {
  it("descuento", () => {
    expect(resumenDescuento({ kind: "fixed", value: "3000", groupSize: "" })).toBe("Individual · $3.000 de descuento");
    expect(resumenDescuento({ kind: "percent", value: "20", groupSize: "2" })).toBe("Grupos de 2 · 20% de descuento");
    expect(resumenDescuento({ kind: "final", value: "25000", groupSize: "" })).toBe("Individual · Precio final $25.000");
    expect(resumenDescuento({ kind: "percent", value: "", groupSize: "" })).toBe("Individual · Falta el importe");
  });
  it("vigencia y días", () => {
    const base = { hasVigencia: false, startDate: "", endDate: "", daysSpecial: false };
    expect(resumenVigencia(base, [0, 1])).toBe("Sin vencimiento · Todos los días disponibles");
    expect(resumenVigencia({ ...base, hasVigencia: true, startDate: "2027-01-01", endDate: "2027-01-31", daysSpecial: true }, [0, 1, 2])).toBe("Del 01/01/2027 al 31/01/2027 · De lunes a miércoles");
    expect(resumenVigencia({ ...base, hasVigencia: true, endDate: "2027-01-31", daysSpecial: true }, [1])).toBe("Hasta el 31/01/2027 · Solo los martes");
    expect(resumenVigencia({ ...base, daysSpecial: true }, [])).toBe("Sin vencimiento · Sin días elegidos");
  });
  it("profesionales: sin ninguno, nadie puede usarla", () => {
    expect(resumenProfesionales(5, 5)).toBe("5 profesionales seleccionados");
    expect(resumenProfesionales(1, 5)).toBe("1 profesional seleccionado");
    expect(resumenProfesionales(3, 5)).toBe("3 de 5 profesionales");
    expect(resumenProfesionales(0, 5)).toBe("Sin profesionales: nadie puede usarla");
  });
  it("condiciones", () => {
    const base = { requiresCode: false, code: "", useMaxTotal: false, maxTotal: "", useMaxPerClient: false, maxPerClient: "" };
    expect(resumenCondiciones(base)).toBe("Sin código · Sin límites");
    expect(resumenCondiciones({ ...base, requiresCode: true, code: "UADE", useMaxTotal: true, maxTotal: "100", useMaxPerClient: true, maxPerClient: "1" })).toBe("Código UADE · Hasta 100 usos · 1 uso por cliente");
  });
});
