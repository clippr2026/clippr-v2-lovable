import { describe, expect, it } from "vitest";
import { resumenMovimientosDia } from "./resumen-movimientos-dia";
import { computeExpectedCashAndDigital } from "./caja-cierre";

const pago = (total: number, method: string, extra: object = {}) => ({ id: crypto.randomUUID(), status: "cobrado", total, method, tip_amount: 0, ...extra });
const conSena = (total: number, sena: number, method: string) =>
  pago(total, method, { splits: [{ method: "sena", amount: sena }, { method, amount: total - sena }] });
const medio = (r: ReturnType<typeof resumenMovimientosDia>, m: string) => r.medios.find((g) => g.method === m);

// Caso real del 26/12/2026: el resumen decía $246.000 / $210.000 y la caja $206.000 (antes del adelanto) / $159.000.
const DIA = [
  ...Array.from({ length: 6 }, () => pago(22000, "cash")).map((p, i) => (i === 5 ? { ...p, tip_amount: 4000 } : p)),
  pago(25000, "cash", { tip_amount: 5000 }),
  conSena(80000, 40000, "cash"),
  pago(24000, "transfer"),
  conSena(80000, 40000, "transfer"),
  conSena(22000, 11000, "transfer"),
  pago(27000, "transfer", { tip_amount: 3000 }),
  pago(27000, "transfer"),
  pago(27000, "transfer"),
  pago(25000, "transfer", { status: "pendiente" }),
];

describe("resumenMovimientosDia", () => {
  it("la seña de otro día no se cuenta de nuevo ni pasa al medio del saldo", () => {
    const r = resumenMovimientosDia({ pagos: DIA, cobros: [], movimientos: [] });
    expect(medio(r, "cash")).toMatchObject({ total: 206000, count: 8 });
    expect(medio(r, "transfer")).toMatchObject({ total: 159000, count: 6 });
    expect(r).toMatchObject({ total: 365000, propinas: 12000 });
  });

  it("coincide con el efectivo y el dinero digital de la caja, también con señas y cobros del día", () => {
    const cobros = [{ amount: 10000, method: "cash", payment_id: "x" }];
    const movimientos = [
      { type: "ingreso" as const, amount: 40000, method: "cuenta", deposit_id: "d1" },
      { type: "retiro" as const, amount: 5000, method: "efectivo", deposit_id: "d2" },
    ];
    const r = resumenMovimientosDia({ pagos: DIA, cobros, movimientos });
    const caja = computeExpectedCashAndDigital({ payments: DIA, collections: cobros, cashMovements: movimientos, expenses: [], advances: [] });
    expect(medio(r, "cash")?.total).toBe(caja.cashExpected);
    expect(medio(r, "transfer")?.total).toBe(caja.digitalExpected);
  });

  it("un pago con varios medios se reparte y los movimientos a mano o anulados no suman", () => {
    const r = resumenMovimientosDia({
      pagos: [
        pago(30000, "cash", { splits: [{ method: "cash", amount: 10000 }, { method: "transfer", amount: 20000 }] }),
        pago(9000, "cash", { status: "anulado" }),
      ],
      cobros: [],
      movimientos: [{ type: "ingreso", amount: 50000, method: "efectivo", deposit_id: null }],
    });
    expect(medio(r, "cash")?.total).toBe(10000);
    expect(medio(r, "transfer")?.total).toBe(20000);
    expect(r.total).toBe(30000);
  });
});
