import { describe, expect, it } from "vitest";
import { calcularFinanzas, construirMovimientos, estadoReserva, textoMeses, filtrarMovimientos, finDeMes, gastosFijosMensuales, gastosFijosPendientes, retirosPorSocio, simularRetiro, type LibroRow } from "./finanzas";

const base = { efectivo: 500_000, banco: 1_500_000, reservaMeses: 3, gastosFijosMensuales: 100_000 as number | null, comisionesPendientes: 0, fijosPendientes: 0, otrosPendientes: 0 };

describe("calcularFinanzas", () => {
  it("el ejemplo del pedido: 1.600.000 con 1.500.000 pendientes y objetivo de 1.500.000", () => {
    const c = calcularFinanzas({ ...base, efectivo: 1_600_000, banco: 0, reservaMeses: 1, gastosFijosMensuales: 1_500_000, fijosPendientes: 1_500_000 });
    expect(c).toMatchObject({ reservaAcumulada: 100_000, reservaObjetivo: 1_500_000, faltaReserva: 1_400_000, disponibleRetirar: 0, estadoReserva: "vulnerable" });
  });
  it("la reserva llega hasta el objetivo y el excedente queda disponible, sin contarse dos veces", () => {
    const c = calcularFinanzas({ ...base, comisionesPendientes: 400_000 });
    expect(c).toMatchObject({ libre: 1_600_000, reservaAcumulada: 300_000, disponibleRetirar: 1_300_000, faltaReserva: 0, progresoReserva: 1 });
    expect(c.obligaciones + c.reservaAcumulada + c.disponibleRetirar).toBe(c.total);
  });
  it("el estado sale de la cobertura, no del objetivo", () => {
    const c = calcularFinanzas({ ...base, efectivo: 100_000, banco: 0, reservaMeses: 1 });
    expect(c).toMatchObject({ progresoReserva: 1, mesesCubiertos: 1, estadoReserva: "en_construccion" });
    expect(calcularFinanzas({ ...base, reservaMeses: 1 }).mesesCubiertos).toBe(20);
  });
  it("si las obligaciones superan los fondos no hay reserva ni retiro", () => {
    const c = calcularFinanzas({ ...base, comisionesPendientes: 2_500_000 });
    expect(c).toMatchObject({ reservaAcumulada: 0, disponibleRetirar: 0, semaforo: "alerta" });
  });
  it("sin gastos fijos no hay datos suficientes ni retiro sugerido", () => {
    const c = calcularFinanzas({ ...base, gastosFijosMensuales: null });
    expect(c).toMatchObject({ faltanGastosFijos: true, mesesCubiertos: null, estadoReserva: null, disponibleRetirar: 0 });
    expect(simularRetiro(c, 500_000).superaDisponible).toBe(false);
  });
  it("no redondea los importes", () => {
    expect(calcularFinanzas({ ...base, efectivo: 300_999.5, banco: 0 }).disponibleRetirar).toBeCloseTo(999.5);
  });
  it("simula el retiro y avisa si toca la reserva", () => {
    const s = simularRetiro(calcularFinanzas(base), 1_800_000);
    expect(s).toMatchObject({ totalDespues: 200_000, superaDisponible: true, reservaDespues: 200_000, mesesReservaDespues: 2, excede: 100_000 });
  });
  it("clasifica en los límites exactos y el texto nunca aparenta un estado mejor", () => {
    expect([0, 0.99, 1, 2.99, 3, 5.99, 6, 12].map(estadoReserva)).toEqual(["vulnerable", "vulnerable", "en_construccion", "en_construccion", "saludable", "saludable", "solida", "solida"]);
    expect([0.8655, 0.97, 1, 2.99, 6].map(textoMeses)).toEqual(["0,9 meses", "0,9 meses", "1 mes", "2,9 meses", "6 meses"]);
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
        { active: true, next_due: "2026-12-20", frequency: "mensual" as const, amount: 1 },
        { active: true, next_due: "2027-01-05", frequency: "mensual" as const, amount: 2 },
        { active: true, next_due: "2026-11-01", frequency: "mensual" as const, amount: 3 },
      ],
      "2026-12-07",
    );
    expect(r.map((x) => x.amount)).toEqual([1, 3]);
    // El de noviembre debe noviembre y diciembre.
    expect(r.map((x) => [x.cuotas, x.pendiente])).toEqual([[1, 1], [2, 6]]);
  });
  it("cuenta todas las cuotas impagas hasta fin de mes", () => {
    const cuotas = (next_due: string, frequency: "semanal" | "quincenal" | "mensual" | "bimestral" | "anual") =>
      gastosFijosPendientes([{ active: true, amount: 10, next_due, frequency }], "2026-12-20").map((x) => x.pendiente);
    expect(cuotas("2026-12-04", "semanal")).toEqual([40]); // 4, 11, 18 y 25
    expect(cuotas("2026-12-10", "quincenal")).toEqual([20]);
    expect(cuotas("2026-10-31", "mensual")).toEqual([30]); // 31/10, 30/11 y 31/12
    expect(cuotas("2026-12-10", "bimestral")).toEqual([10]);
    expect(cuotas("2026-12-31", "anual")).toEqual([10]);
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
