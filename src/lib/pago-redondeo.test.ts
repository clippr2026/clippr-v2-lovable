import { describe, expect, it } from "vitest";
import { ajustarPagosAlTotal, diferenciaEnPesos } from "./pago-redondeo";

describe("pagos con total con centavos", () => {
  it("pagar el total que se ve en pantalla no sobra ni falta", () => {
    expect(diferenciaEnPesos(230294.6, 230295)).toBe(0);
    expect(ajustarPagosAlTotal([{ amount: 230295 }], 230294.6)[0].amount).toBeCloseTo(230294.6, 6);
    expect(ajustarPagosAlTotal([{ amount: 230294 }], 230294.4)[0].amount).toBeCloseTo(230294.4, 6);
  });
  it("en varios medios, el ajuste va al último", () => {
    const r = ajustarPagosAlTotal([{ amount: 100000 }, { amount: 130295 }], 230294.6);
    expect(r[0].amount).toBe(100000);
    expect(r[1].amount).toBeCloseTo(130294.6, 6);
  });
  it("una diferencia real de pesos no se toca", () => {
    expect(diferenciaEnPesos(230294.6, 230296)).toBe(-1);
    expect(ajustarPagosAlTotal([{ amount: 230296 }], 230294.6)).toEqual([{ amount: 230296 }]);
    expect(ajustarPagosAlTotal([{ amount: 100000 }], 230294.6)).toEqual([{ amount: 100000 }]);
  });
  it("totales enteros quedan igual", () => {
    expect(ajustarPagosAlTotal([{ amount: 5000 }], 5000)).toEqual([{ amount: 5000 }]);
    expect(diferenciaEnPesos(5000, 5000)).toBe(0);
  });
});
