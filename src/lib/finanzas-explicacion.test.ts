import { describe, expect, it } from "vitest";
import { calcularFinanzas } from "./finanzas";
import { PASOS_POR_TARJETA, pasosFinanzas, type DatosGuiaFinanzas } from "./finanzas-explicacion";

// Los importes de Monserrat del 20/12.
const entrada = {
  efectivo: 824_100,
  banco: 3_099_229,
  reservaMeses: 1,
  gastosFijosMensuales: 2_692_768 as number | null,
  comisionesPendientes: 0,
  fijosPendientes: 1_592_768,
  otrosPendientes: 0,
};
const guia = (cambios: Partial<typeof entrada> = {}, d: Partial<DatosGuiaFinanzas> = {}) => {
  const e = { ...entrada, ...cambios };
  const pasos = pasosFinanzas({
    calculo: calcularFinanzas(e),
    meses: e.reservaMeses,
    profesionales: e.comisionesPendientes,
    gastos: e.fijosPendientes,
    primerGasto: null,
    ...d,
  });
  return Object.fromEntries(pasos.map((p) => [p.clave, p]));
};
const filas = (p: { desglose?: Array<{ etiqueta: string; valor: string }> }) =>
  p.desglose?.map((f) => `${f.etiqueta}: ${f.valor}`);

describe("guía de Finanzas", () => {
  it("desglosa el retiro recomendado como lo pidió el dueño", () => {
    const g = guia();
    expect(filas(g.retirar)).toEqual([
      "Fondos del negocio: $3.923.329",
      "Pagos pendientes: −$1.592.768",
      "Reserva acumulada: $2.330.561",
      "Objetivo (1 mes): $2.692.768",
    ]);
    expect(g.retirar.progreso).toMatchObject({
      izquierda: "86% alcanzado",
      derecha: "Faltan $362.207",
    });
    expect(g.retirar.resultado).toEqual({
      etiqueta: "Retiro recomendado",
      valor: "$0",
      nota: "Completá tu reserva antes de retirar dinero.",
    });
  });
  it("con excedente, fondos − pagos pendientes − reserva = retiro recomendado", () => {
    const g = guia({ gastosFijosMensuales: 1_000_000 });
    expect(filas(g.retirar)).toEqual([
      "Fondos del negocio: $3.923.329",
      "Pagos pendientes: −$1.592.768",
      "Reserva (1 mes): −$1.000.000",
    ]);
    expect(g.retirar.resultado?.valor).toBe("$1.330.561");
    expect(g.retirar.progreso).toBeUndefined();
    expect(filas(g.reserva)).toContain("Pasa al retiro recomendado: −$1.330.561");
    expect(filas(g.objetivo)).toContain("Objetivo: Alcanzado");
  });
  it("si lo pendiente supera los fondos lo dice", () => {
    expect(guia({ fijosPendientes: 5_000_000 }).retirar.resultado?.nota).toBe(
      "Priorizá los pagos pendientes antes de retirar dinero.",
    );
  });
  it("desglosa fondos, obligaciones, cobertura y objetivo", () => {
    const g = guia({ comisionesPendientes: 100, fijosPendientes: 200, otrosPendientes: 50 });
    expect(filas(g.pendiente)).toEqual([
      "Gastos fijos: $200",
      "Profesionales: $100",
      "Otros gastos: $50",
      "Total pendiente: $350",
    ]);
    const h = guia();
    expect(filas(h.fondos)).toEqual([
      "Efectivo: $824.100",
      "Fondos bancarios: $3.099.229",
      "Fondos del negocio: $3.923.329",
    ]);
    expect(filas(h.cobertura)).toEqual([
      "Te queda libre: $2.330.561",
      "Gastos mensuales: $2.692.768",
      "Cobertura: 0,9 meses",
      "Estado: Vulnerable",
    ]);
    expect(filas(h.objetivo)).toEqual([
      "Gastos mensuales: $2.692.768",
      "Meses elegidos: × 1",
      "Objetivo de reserva: $2.692.768",
      "Reserva acumulada: $2.330.561",
      "Faltan para completar tu reserva: $362.207",
    ]);
  });
  it("cada tarjeta tiene sus pasos y todos existen", () => {
    const claves = Object.keys(guia());
    expect([...Object.values(PASOS_POR_TARJETA).flat()].sort()).toEqual([...claves].sort());
  });
  it("muestra el gasto vencido y el último movimiento reales", () => {
    const g = guia(
      {},
      {
        primerGasto: { nombre: "Luz", importe: 162_138, vencido: true },
        ultimoMovimiento: { titulo: "Expensas", importe: "−$792.594", quien: "Maximiliano Carli" },
      },
    );
    expect(filas(g.gasto)).toEqual(["Luz (vencido): $162.138"]);
    expect(filas(g.movimientos)).toEqual([
      "Último movimiento: Expensas",
      "Importe: −$792.594",
      "Registrado por: Maximiliano Carli",
    ]);
    expect(
      guia({}, { primerGasto: { nombre: "Luz", importe: 1, vencido: false } }).gasto.desglose,
    ).toBeUndefined();
  });
  it("sin datos no inventa importes", () => {
    const g = guia({ gastosFijosMensuales: null, fijosPendientes: 0 });
    expect(
      [g.retirar, g.pendiente, g.reserva, g.cobertura, g.objetivo].map((p) => p.desglose),
    ).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(g.retirar.resultado).toBeUndefined();
  });
});
