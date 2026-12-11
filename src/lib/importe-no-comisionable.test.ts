import { describe, expect, it } from "vitest";
import { computeCommissionAmount, type EmployeeCommissionMap } from "@/lib/service-pricing";

const mapa = (pct: string, nc: number, propia?: string): EmployeeCommissionMap => ({
  "*": { s1: { enabled: true, mode: "percent", value: pct, noComisionable: nc } },
  ...(propia ? { e1: { s1: { enabled: true, mode: "percent", value: propia } } } : {}),
});
const item = { amount: 24000, qty: 1, serviceId: "s1", effectivePrice: 24000, listPrice: 26500, discountAmount: 0 };

describe("importe no comisionable", () => {
  it("resta antes del porcentaje (base 23.000 al 40% = 9.200)", () => {
    expect(computeCommissionAmount([item], "e1", mapa("40", 1000), {}).pctAmount).toBe(9200);
  });
  it("aplica igual con comisión propia de otro porcentaje", () => {
    expect(computeCommissionAmount([item], "e1", mapa("40", 1000, "50"), {}).pctAmount).toBe(11500);
    expect(computeCommissionAmount([item], "e1", mapa("40", 1000, "45"), {}).pctAmount).toBe(10350);
  });
  it("nunca deja la base negativa y no toca montos fijos", () => {
    expect(computeCommissionAmount([{ ...item, amount: 500, effectivePrice: 500 }], "e1", mapa("40", 1000), {}).pctAmount).toBe(0);
    const fijo: EmployeeCommissionMap = { "*": { s1: { enabled: true, mode: "fixed", value: "3000", noComisionable: 1000 } } };
    expect(computeCommissionAmount([item], "e1", fijo, {}).fixedAmount).toBe(3000);
  });
  it("sin importe configurado todo queda igual", () => {
    expect(computeCommissionAmount([item], "e1", mapa("40", 0), {}).pctAmount).toBe(9600);
  });
  it("se resta igual con el precio viejo y con el nuevo", () => {
    const m: EmployeeCommissionMap = {
      "*": { s1: { enabled: true, mode: "percent", value: "50", noComisionable: 2000, previous: { value: "45", listPrice: 21900 } } },
    };
    const viejo = { amount: 20000, qty: 1, serviceId: "s1", effectivePrice: 20000, listPrice: 21900, discountAmount: 0 };
    const nuevo = { amount: 22000, qty: 1, serviceId: "s1", effectivePrice: 22000, listPrice: 23900, discountAmount: 0 };
    expect(computeCommissionAmount([viejo], "e1", m, {}).pctAmount).toBe(8100);
    expect(computeCommissionAmount([nuevo], "e1", m, {}).pctAmount).toBe(10000);
  });
  it("con promo: primero la base con el descuento, después el importe no comisionable", () => {
    const m: EmployeeCommissionMap = { "*": { s1: { enabled: true, mode: "percent", value: "50", noComisionable: 2000 } } };
    // Lista 23.900, efectivo 22.000, el cliente paga 21.000 con la promo (descuento 2.900 sobre la lista).
    const promo = { amount: 23900, qty: 1, serviceId: "s1", effectivePrice: 22000, listPrice: 23900, discountAmount: 2900 };
    expect(computeCommissionAmount([promo], "e1", m, {}).pctAmount).toBe(9500);
  });
});
