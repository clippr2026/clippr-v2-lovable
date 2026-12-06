import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeCommissionAmount } from "./service-pricing";
import {
  DEFAULT_COMMISSION_RULE,
  commissionExample,
  normalizeCommissionRule,
  type CommissionRule,
} from "./commission-rule";

const readSrc = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
const comisiones = { emp: { svc: { enabled: true, mode: "percent", value: "50" } } } as never;
const calc = (rule: CommissionRule | undefined, amount: number, discount: number) =>
  computeCommissionAmount(
    [{ amount, qty: 1, serviceId: "svc", effectivePrice: 20000, listPrice: 21900, discountAmount: discount }],
    "emp",
    comisiones,
    {},
    rule,
  ).pctAmount;

describe("Cálculo de comisiones: regla configurable", () => {
  it("por defecto (sin configurar) es precio en efectivo con descuentos activados, igual que siempre", () => {
    expect(DEFAULT_COMMISSION_RULE).toEqual({ base: "efectivo", descuentos: true });
    expect(normalizeCommissionRule(undefined)).toEqual(DEFAULT_COMMISSION_RULE);
    expect(normalizeCommissionRule({ base: "otra", descuentos: "x" })).toEqual(DEFAULT_COMMISSION_RULE);
    expect(calc(undefined, 21900, 0)).toBe(10000);
    expect(calc(undefined, 21900, 2900)).toBe(9500);
  });

  it("precio en efectivo: lista nunca sube la comisión; descuento activado la baja", () => {
    const r: CommissionRule = { base: "efectivo", descuentos: true };
    expect([calc(r, 20000, 0), calc(r, 21900, 0), calc(r, 21900, 2900)]).toEqual([10000, 10000, 9500]);
  });

  it("precio en efectivo con descuentos desactivados: la base no se reduce", () => {
    const r: CommissionRule = { base: "efectivo", descuentos: false };
    expect([calc(r, 20000, 0), calc(r, 21900, 0), calc(r, 21900, 2900)]).toEqual([10000, 10000, 10000]);
  });

  it("precio abonado: la comisión sigue lo que pagó el cliente (lista incluida)", () => {
    const r: CommissionRule = { base: "abonado", descuentos: true };
    expect([calc(r, 20000, 0), calc(r, 21900, 0), calc(r, 21900, 2900)]).toEqual([10000, 10950, 9500]);
  });

  it("precio abonado con descuentos desactivados: se mantiene el importe sin reducir", () => {
    const r: CommissionRule = { base: "abonado", descuentos: false };
    expect(calc(r, 21900, 2900)).toBe(10950);
  });

  it("los montos fijos no dependen de la regla", () => {
    const fijo = { emp: { svc: { enabled: true, mode: "fixed", value: "3000" } } } as never;
    const a = computeCommissionAmount([{ amount: 21900, serviceId: "svc", effectivePrice: 20000 }], "emp", fijo, {}, { base: "abonado", descuentos: false });
    expect(a.fixedAmount).toBe(3000);
    expect(a.pctAmount).toBe(0);
  });

  it("el ejemplo del panel usa la misma regla y muestra 10.000 / 10.000 / 9.500 por defecto", () => {
    expect(commissionExample(DEFAULT_COMMISSION_RULE).map((f) => [f.precio, f.comision])).toEqual([
      [20000, 10000],
      [21900, 10000],
      [19000, 9500],
    ]);
    expect(commissionExample({ base: "abonado", descuentos: true }).map((f) => f.comision)).toEqual([10000, 10950, 9500]);
  });
});

describe("Cálculo de comisiones: precio de lista", () => {
  it("siempre sobre la lista, sin importar cómo pague; el descuento la baja o no según el interruptor", () => {
    const on: CommissionRule = { base: "lista", descuentos: true };
    const off: CommissionRule = { base: "lista", descuentos: false };
    expect([calc(on, 20000, 0), calc(on, 21900, 0), calc(on, 21900, 2900)]).toEqual([10950, 10950, 9500]);
    expect(calc(off, 21900, 2900)).toBe(10950);
    expect(commissionExample(on).map((f) => f.comision)).toEqual([10950, 10950, 9500]);
    expect(normalizeCommissionRule({ base: "lista" }).base).toBe("lista");
  });
});

describe("Cálculo de comisiones: un descuento nunca sube la comisión", () => {
  it("base efectivo (predeterminada), lista $21.900: abonado 21.900/21.000/20.000/19.000/17.000", () => {
    const r = DEFAULT_COMMISSION_RULE;
    const com = (abonado: number) => calc(r, 21900, 21900 - abonado);
    expect([21900, 21000, 20000, 19000, 17000].map(com)).toEqual([10000, 10000, 10000, 9500, 8500]);
  });
});

describe("Cálculo de comisiones: conexión", () => {
  it("el cobro, la corrección, la caja y el simulador usan la regla guardada", () => {
    expect(readSrc("src/components/cash-register/register-payment.ts").match(/input\.commissionRule \?\? DEFAULT_COMMISSION_RULE/g)?.length).toBe(2);
    expect(readSrc("src/routes/cash-register.tsx")).toContain("correctCtx.commissionRule");
    expect(readSrc("src/routes/cash-register.tsx").match(/commissionRule: data\.commissionRule/g)?.length).toBe(3);
    expect(readSrc("src/components/cash-register/use-caja-data.ts")).toContain("normalizeCommissionRule(bsSchedule._commissionRule)");
    expect(readSrc("src/lib/simulador-precios.ts")).toContain("comisiones, {}, regla");
  });
});

describe("Explicación guiada de comisiones", () => {
  it("los 5 pasos salen de la misma lógica y dan los importes esperados", async () => {
    const { pasosExplicacionComision } = await import("./commission-rule");
    const p = pasosExplicacionComision();
    expect(p).toHaveLength(5);
    const c = (n: number) => p[n].filas.map((f) => f.comision);
    expect(c(0)).toEqual([10000, 10000]);
    expect(c(1)).toEqual([10950, 10950]);
    expect(c(2)).toEqual([10000, 10950]);
    expect(c(3)).toEqual([10000, 10000, 9500]);
    expect(c(4)).toEqual([10000, 10000, 10000]);
    expect(p[4].titulo).toBe("Descuentos desactivados");
    expect(p[4].objetivo).toBe("tour-descuentos");
    expect(p[3].filas[2].precio).toBe(19000);
  });
});
