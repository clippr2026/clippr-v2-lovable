import { describe, expect, it } from "vitest";
import { computeMonthlyPerformance, truncateRawToDay, type MonthlyRawData } from "./monthly-performance";

const venta = (id: string, extra: Record<string, unknown> = {}) => ({
  id, total: 20000, amount: 20000, tip_amount: 0, status: "cobrado", method: "transfer", payment_method: "transfer",
  splits: null, employee_id: "a", client_id: null, client_name: id, created_at: "2026-10-30T15:00:00Z", ...extra,
});
const base = (x: Partial<MonthlyRawData>): MonthlyRawData => ({
  payments: [], collections: [], expenses: [], commissions: [], attendance: [], consumos: [], employees: [], ...x,
});
const cobro = (id: string, payment_id: string, amount: number, collected_at: string, v?: any) => ({ id, payment_id, amount, method: "transfer", collected_at, venta: v });

describe("ingresos efectivamente cobrados", () => {
  it("una venta pendiente no suma a la facturación ni resta su comisión", () => {
    const p = computeMonthlyPerformance("2026-10", base({
      payments: [venta("p", { status: "pendiente" })],
      commissions: [{ sale_id: "p", professional_id: "a", amount: 9000 }],
    }));
    expect(p.facturacion).toBe(0);
    expect(p.comisiones).toBe(0);
    expect(p.ganancia).toBe(0);
    expect(p.pendienteDeCobro).toBe(20000);
    expect(p.ventas).toBe(1);
  });

  it("cobrada el mes siguiente: no suma en el mes de la venta y sí en el del cobro", () => {
    const v = venta("p", { payment_collections: [{ id: "c" }] });
    const octubre = computeMonthlyPerformance("2026-10", base({ payments: [v] }));
    expect(octubre.facturacion).toBe(0);
    const noviembre = computeMonthlyPerformance("2026-11", base({
      collectionsMes: [cobro("c", "p", 20000, "2026-11-01T15:00:00Z", v)],
      commissionEvents: [{ amount: 9000, collected_at: "2026-11-01T15:00:00Z", sale_id: "p", professional_id: "a", sale_status: "cobrado" }],
    }));
    expect(noviembre.facturacion).toBe(20000);
    expect(noviembre.comisiones).toBe(9000);
    expect(noviembre.ganancia).toBe(11000);
    expect(noviembre.profesionales[0].facturacion).toBe(20000);
    expect(noviembre.metodos).toEqual([{ key: "transfer", monto: 20000 }]);
  });

  it("pagos parciales: cada uno en su fecha, y al recortar el mes solo los de esos días", () => {
    const v = venta("p", { status: "parcial", created_at: "2026-11-02T15:00:00Z" });
    const raw = base({
      payments: [v],
      collectionsMes: [cobro("1", "p", 5000, "2026-11-02T15:00:00Z", v), cobro("2", "p", 7000, "2026-11-20T15:00:00Z", v)],
    });
    expect(computeMonthlyPerformance("2026-11", raw).facturacion).toBe(12000);
    expect(computeMonthlyPerformance("2026-11", truncateRawToDay(raw, 10)).facturacion).toBe(5000);
  });

  it("no duplica: seña por su lado y el resto de la venta sin la seña", () => {
    const p = computeMonthlyPerformance("2026-11", base({
      payments: [venta("p", { created_at: "2026-11-05T15:00:00Z", splits: [{ method: "sena", amount: 8000 }, { method: "transfer", amount: 12000 }] })],
      senas: [{ id: "s", type: "ingreso", amount: 8000, method: "cuenta", created_at: "2026-11-01T15:00:00Z" }],
    }));
    expect(p.facturacion).toBe(20000);
    expect(p.metodos).toEqual([{ key: "transfer", monto: 20000 }]);
  });

  it("una venta anulada no suma aunque tenga un pago registrado, y una seña devuelta resta", () => {
    const v = venta("x", { status: "anulado" });
    const p = computeMonthlyPerformance("2026-11", base({
      collectionsMes: [cobro("c", "x", 20000, "2026-11-20T15:00:00Z", v)],
      senas: [{ id: "s", type: "ingreso", amount: 8000, method: "cuenta", created_at: "2026-11-01T15:00:00Z" }],
      expenses: [{ id: "e", amount: 8000, type: "ocasional", funds_source: "caja", date: "2026-11-03", deposit_id: "d" }],
    }));
    expect(p.facturacion).toBe(0);
    expect(p.gastosTotal).toBe(0);
  });
});
