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
});
