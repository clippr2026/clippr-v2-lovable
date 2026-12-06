import { describe, expect, it } from "vitest";
import {
  comisionDesdeNeto,
  comisionDesdePorcentaje,
  conNetoEditado,
  lineasDeCobro,
  normalizarPorcentaje,
  resumirComision,
} from "./comisiones-medios";

describe("Comisión del medio de pago", () => {
  it("el ejemplo: servicio $21.900 con crédito al 6% descuenta $1.314 y deja $20.586", () => {
    const [l] = lineasDeCobro([{ method: "credit", amount: 21900 }], { credit: 6 });
    expect(l.comision).toBe(1314);
    expect(l.neto).toBe(20586);
    expect(l.editado).toBe(false);
  });

  it("efectivo, transferencia y medios en 0% no generan línea", () => {
    expect(
      lineasDeCobro(
        [
          { method: "cash", amount: 20000 },
          { method: "transfer", amount: 21900 },
        ],
        { credit: 6 },
      ),
    ).toEqual([]);
    expect(lineasDeCobro([{ method: "debit", amount: 21900 }], { debit: 0 })).toEqual([]);
  });

  it("pago múltiple: el descuento sale solo del importe pagado con cada medio", () => {
    const lineas = lineasDeCobro(
      [
        { method: "cash", amount: 10000 },
        { method: "credit", amount: 10000 },
        { method: "debit", amount: 5000 },
      ],
      { credit: 6, debit: 2 },
    );
    expect(lineas.map((l) => [l.method, l.comision])).toEqual([
      ["credit", 600],
      ["debit", 100],
    ]);
    const r = resumirComision(lineas, 25000);
    expect(r.feeAmount).toBe(700);
    expect(r.netAmount).toBe(24300);
  });

  it("editar el neto recalcula el costo real y no toca el porcentaje configurado", () => {
    const [l] = lineasDeCobro([{ method: "credit", amount: 21900 }], { credit: 6 });
    const e = conNetoEditado(l, 20500);
    expect(e.comision).toBe(1400);
    expect(e.neto).toBe(20500);
    expect(e.editado).toBe(true);
    expect(e.pctConfigurado).toBe(6);
    expect(resumirComision([e], 21900).feePct).toBeCloseTo(6.39, 2);
  });

  it("el neto nunca supera el importe ni deja una comisión negativa o mayor al importe", () => {
    expect(comisionDesdeNeto(1000, 1500)).toBe(0);
    expect(comisionDesdeNeto(1000, -50)).toBe(1000);
    expect(comisionDesdePorcentaje(1000, 2.5)).toBe(25);
  });

  it("los porcentajes se normalizan (coma decimal, rango 0–100)", () => {
    expect(normalizarPorcentaje("3,5")).toBe(3.5);
    expect(normalizarPorcentaje("150")).toBe(100);
    expect(normalizarPorcentaje("-2")).toBe(0);
    expect(normalizarPorcentaje("")).toBe(0);
  });
});

import fs from "node:fs";
import path from "node:path";
const readSrc = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");

describe("Comisión del medio de pago: conexión con Caja y Configuración", () => {
  it("el cobro pide confirmar la comisión antes de registrar y la manda a register_sale", () => {
    const caja = readSrc("src/routes/cash-register.tsx");
    expect(caja).toContain("<ComisionMedioDialog");
    expect(caja.indexOf("setFeeDialog({ lineas })")).toBeLessThan(
      caja.indexOf("setSubmitting(true);\n    let normalSaleCompleted"),
    );
    expect(caja.match(/\.\.\.feeFields,/g)?.length).toBe(3);
    const reg = readSrc("src/components/cash-register/register-payment.ts");
    expect(reg).toContain("p_fee_amount: input.feeAmount");
    expect(reg).toContain("p_settlement_status");
  });

  it("Configuración tiene «Medios de pago» y la base guarda solo débito, crédito y QR", () => {
    expect(readSrc("src/routes/settings.tsx")).toContain('active === "mediospago"');
    const sql = readSrc("supabase/migrations/20261206010000_comisiones_medios_pago.sql");
    expect(sql).toContain("check (method in ('debit', 'credit', 'qr'))");
    expect(sql).toContain("add column if not exists fee_amount numeric(12, 2) not null default 0");
  });
});

import { computeExpectedCashAndDigital } from "./caja-cierre";

describe("Comisión del medio de pago en el dinero digital esperado", () => {
  const base = { expenses: [], advances: [], cashMovements: [] };
  it("resta la comisión una sola vez y no toca el efectivo", () => {
    const e = computeExpectedCashAndDigital({
      ...base,
      payments: [
        { total: 21900, method: "credit", fee_amount: 1314 },
        { total: 10000, method: "cash" },
      ],
    });
    expect(e.digitalFromPayments).toBe(21900);
    expect(e.comisionesMedios).toBe(1314);
    expect(e.digitalExpected).toBe(20586);
    expect(e.cashExpected).toBe(10000);
  });
  it("una venta anulada no aporta ni cobro ni comisión", () => {
    const e = computeExpectedCashAndDigital({
      ...base,
      payments: [{ total: 21900, method: "credit", fee_amount: 1314, status: "anulado" }],
    });
    expect(e.comisionesMedios).toBe(0);
    expect(e.digitalExpected).toBe(0);
  });
});

describe("Comisión y señas", () => {
  it("la comisión se calcula solo sobre lo que se paga ahora, nunca sobre la seña ya recibida", () => {
    const caja = readSrc("src/routes/cash-register.tsx");
    expect(caja).toContain("Math.max(0, typedAmount - depositApplied)");
    // $21.900 con seña de $5.000 por transferencia: el 6% se aplica a $16.900
    const [l] = lineasDeCobro([{ method: "credit", amount: 21900 - 5000 }], { credit: 6 });
    expect(l.comision).toBe(1014);
  });
});

describe("Comisión en cobros de saldos pendientes", () => {
  it("cada cobro posterior lleva su comisión y la reversión la cancela", () => {
    const e = computeExpectedCashAndDigital({
      expenses: [],
      advances: [],
      cashMovements: [],
      payments: [{ id: "v1", total: 20000, method: "cash", status: "parcial", fee_amount: 0 }],
      collections: [
        { payment_id: "v1", amount: 5000, method: "credit", fee_amount: 300 },
        { payment_id: "v1", amount: 15000, method: "cash", fee_amount: 0 },
      ],
    });
    expect(e.comisionesMedios).toBe(300);
    expect(e.digitalExpected).toBe(5000 - 300);
    const rev = computeExpectedCashAndDigital({
      expenses: [],
      advances: [],
      cashMovements: [],
      payments: [{ id: "v1", total: 20000, method: "cash", status: "pendiente" }],
      collections: [
        { payment_id: "v1", amount: 5000, method: "credit", fee_amount: 300 },
        { payment_id: "v1", amount: -5000, method: "credit", fee_amount: -300 },
      ],
    });
    expect(rev.comisionesMedios).toBe(0);
    expect(rev.digitalExpected).toBe(0);
  });
});
