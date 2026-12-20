import { describe, expect, it } from "vitest";
import { calcularFinanzas, construirMovimientos, explicarRetiro, filtrarMovimientos, finDeMes, gastosFijosMensuales, gastosFijosPendientes, retirosPorSocio, simularRetiro, type LibroRow } from "./finanzas";

const base = { efectivo: 500_000, banco: 1_500_000, reservaSeparada: 0, reservaMeses: 3, gastosFijosMensuales: null, comisionesPendientes: 0, fijosPendientes: 0, otrosPendientes: 0 };
const $ = (n: number) => `$${n}`;

describe("calcularFinanzas", () => {
  it("el ejemplo del pedido: 2.000.000 con 1.000.000 de comisiones", () => {
    const c = calcularFinanzas({ ...base, comisionesPendientes: 1_000_000, gastosFijosMensuales: 0 });
    expect(c.total).toBe(2_000_000);
    expect(c.retiroRecomendado).toBe(1_000_000);
    expect(c.faltanGastosFijos).toBe(true);
  });
  it("la reserva no se separa: es lo acumulado después de las obligaciones", () => {
    const c = calcularFinanzas({ ...base, gastosFijosMensuales: 100_000, reservaSeparada: 600_000, comisionesPendientes: 400_000 });
    expect(c.reservaSeparada).toBe(1_600_000);
    expect(c.reservaRetenida).toBe(300_000);
    expect(c.mesesCubiertos).toBe(16);
    expect(c.retiroExacto).toBe(1_300_000);
  });
  it("retiene los meses que eligió el negocio y recomienda entre 3 y 5", () => {
    const c = calcularFinanzas({ ...base, gastosFijosMensuales: 100_000, reservaMeses: 1 });
    expect(c.reservaRetenida).toBe(100_000);
    expect(c.retiroRecomendado).toBe(1_900_000);
    expect([c.reservaRecomendadaDesde, c.reservaRecomendadaHasta]).toEqual([300_000, 500_000]);
    expect(simularRetiro(c, 1_900_000).mesesReservaDespues).toBe(1);
    expect(calcularFinanzas({ ...base, gastosFijosMensuales: 3_000_000, reservaMeses: 1 }).motivos[0]).toContain("reserva de 1 mes.");
  });
  it("con 3 meses elegidos retiene 3 meses", () => {
    const c = calcularFinanzas({ ...base, gastosFijosMensuales: 100_000 });
    expect(c.reservaRetenida).toBe(300_000);
    expect(c.retiroRecomendado).toBe(1_700_000);
  });
  it("no recomienda retirar si las obligaciones superan los fondos", () => {
    const c = calcularFinanzas({ ...base, comisionesPendientes: 2_500_000 });
    expect(c.retiroRecomendado).toBe(0);
    expect(c.semaforo).toBe("alerta");
    expect(explicarRetiro(c, $).titulo).toMatch(/no se recomienda/);
  });
  it("redondea hacia abajo a miles y nunca da negativo", () => {
    expect(calcularFinanzas({ ...base, efectivo: 10_999, banco: 0 }).retiroRecomendado).toBe(10_000);
    expect(calcularFinanzas({ ...base, efectivo: -5, banco: 0 }).retiroRecomendado).toBe(0);
  });
  it("simula el retiro y avisa si supera lo recomendado", () => {
    const c = calcularFinanzas({ ...base, gastosFijosMensuales: 100_000 });
    const s = simularRetiro(c, 1_800_000);
    expect(s.totalDespues).toBe(200_000);
    expect(s.superaRecomendado).toBe(true);
    expect(s.reservaDespues).toBe(200_000);
  });
});

describe("gastos fijos", () => {
  it("normaliza por mes", () => {
    expect(
      gastosFijosMensuales([
        { amount: 100_000, frequency: "mensual", active: true },
        { amount: 120_000, frequency: "anual", active: true },
        { amount: 999, frequency: "mensual", active: false },
      ]),
    ).toBe(110_000);
  });
  it("pendientes: vencen este mes o antes", () => {
    expect(finDeMes("2026-12-07")).toBe("2026-12-31");
    const r = gastosFijosPendientes(
      [
        { active: true, next_due: "2026-12-20", amount: 1 },
        { active: true, next_due: "2027-01-05", amount: 2 },
        { active: true, next_due: "2026-11-01", amount: 3 },
      ],
      "2026-12-07",
    );
    expect(r.map((x) => x.amount)).toEqual([1, 3]);
  });
});

describe("movimientos", () => {
  const fila = (o: Partial<LibroRow> & Pick<LibroRow, "id" | "kind" | "account" | "delta" | "at">): LibroRow => ({
    origin: null,
    payment_method: null,
    partner_id: null,
    group_id: null,
    reverses_id: null,
    note: null,
    usuario: null,
    ...o,
  });
  const libro: LibroRow[] = [
    fila({ id: "a", kind: "saldo_inicial", account: "efectivo", delta: 100, at: "2026-12-01T10:00:00Z" }),
    fila({ id: "b", kind: "traspaso", account: "efectivo", delta: -40, group_id: "g", at: "2026-12-02T10:00:00Z" }),
    fila({ id: "c", kind: "traspaso", account: "banco", delta: 40, group_id: "g", at: "2026-12-02T10:00:00Z" }),
    fila({ id: "d", kind: "retiro_personal", account: "efectivo", delta: -10, origin: "caja", partner_id: "p1", at: "2026-12-03T10:00:00Z" }),
    fila({ id: "e", kind: "retiro_personal", account: "banco", delta: -5, origin: "fondos", partner_id: "p1", at: "2026-12-04T10:00:00Z" }),
  ];
  const jornadas = [{ id: "j1", fecha: "2026-12-02", at: "2026-12-02T23:00:00Z", efectivo: 30, banco: 70, total_cobrado: 120, total_gastos: 20 }];
  const salidas = [{ id: "x", tipo: "gasto" as const, at: "2026-12-05T10:00:00Z", concepto: "Alquiler", fijo: true, amount: 50, cuenta: "banco" as const }];

  it("acumula día tras día y el traspaso no cambia el total", () => {
    const m = construirMovimientos(jornadas, salidas, libro);
    const t = m.find((x) => x.tipo === "traspaso")!;
    expect(t.saldoAntes).toBe(t.saldoDespues);
    const ultimo = m[m.length - 1];
    // 100 inicial + 100 jornada − 5 retiro desde fondos − 50 alquiler (el retiro de la caja ya está en la jornada)
    expect(ultimo.saldoDespues).toBe(145);
    expect(ultimo.efectivoDespues).toBe(90);
    expect(ultimo.bancoDespues).toBe(55);
  });
  it("el retiro desde la caja es informativo", () => {
    const r = construirMovimientos(jornadas, salidas, libro).find((x) => x.libroId === "d")!;
    expect(r.informativo).toBe(true);
    expect(r.saldoAntes).toBe(r.saldoDespues);
  });
  it("una anulación revierte y marca el original", () => {
    const conAnul = [...libro, fila({ id: "f", kind: "retiro_personal", account: "banco", delta: 5, origin: "fondos", partner_id: "p1", reverses_id: "e", at: "2026-12-06T10:00:00Z" })];
    const m = construirMovimientos(jornadas, salidas, conAnul);
    expect(m.find((x) => x.libroId === "e")!.anulado).toBe(true);
    expect(m[m.length - 1].saldoDespues).toBe(150);
    expect(retirosPorSocio(conAnul).get("p1")).toBe(10);
  });
  it("filtra por tipo, cuenta y fecha", () => {
    const m = construirMovimientos(jornadas, salidas, libro);
    const dia = (iso: string) => iso.slice(0, 10);
    expect(filtrarMovimientos(m, { tipo: "retiros" }, dia).length).toBe(2);
    expect(filtrarMovimientos(m, { cuenta: "banco", tipo: "gastos" }, dia).length).toBe(1);
    expect(filtrarMovimientos(m, { desde: "2026-12-05" }, dia).length).toBe(1);
  });
});

import { resumirPeriodo } from "./finanzas";
describe("resumirPeriodo", () => {
  it("separa ingresos, gastos, liquidaciones, retiros y aportes, sin contar anulados", () => {
    const f = (o: Partial<import("./finanzas").Movimiento> & { id: string; tipo: import("./finanzas").TipoMovimiento }) =>
      ({ at: "2026-12-05T10:00:00Z", concepto: "x", dEfectivo: 0, dBanco: 0, informativo: false, partnerId: null, usuario: null, origen: null, anulable: false, anulado: false, saldoAntes: 0, saldoDespues: 0, efectivoDespues: 0, bancoDespues: 0, ...o }) as import("./finanzas").Movimiento;
    const r = resumirPeriodo(
      [
        f({ id: "1", tipo: "jornada", dEfectivo: 30, dBanco: 70 }),
        f({ id: "2", tipo: "gasto_fijo", dBanco: -50 }),
        f({ id: "3", tipo: "gasto", dEfectivo: -5 }),
        f({ id: "4", tipo: "liquidacion", dBanco: -20 }),
        f({ id: "5", tipo: "retiro_personal", dEfectivo: -10 }),
        f({ id: "6", tipo: "retiro_personal", dEfectivo: -99, anulado: true }),
        f({ id: "7", tipo: "aporte", dBanco: 40 }),
        f({ id: "8", tipo: "jornada", dEfectivo: 999, at: "2026-11-01T00:00:00Z" }),
      ],
      "2026-12-01T00:00:00Z",
    );
    expect(r).toEqual({ ingresosNetos: 100, gastosFijos: 50, gastosOperativos: 5, liquidaciones: 20, retirosPersonales: 10, aportes: 40 });
  });
});

import { conPuntos } from "@/components/finanzas/finanzas-ui";
import { aNumero } from "@/components/finanzas/finanzas-ui";
describe("importes con puntos de mil", () => {
  it("muestra 900.000 y se lee como 900000", () => {
    expect(conPuntos("900000")).toBe("900.000");
    expect(conPuntos("1234567,5")).toBe("1.234.567,5");
    expect(conPuntos("")).toBe("");
    expect(aNumero("900000")).toBe(900000);
    expect(aNumero("1234,5")).toBe(1234.5);
  });
});
