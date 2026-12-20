import { describe, expect, it } from "vitest";
import { calcularFinanzas } from "./finanzas";
import { PASOS_POR_TARJETA, pasosFinanzas, type DatosGuiaFinanzas } from "./finanzas-explicacion";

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
  return Object.fromEntries(pasos.map((p) => [p.clave, p.ejemplo]));
};

describe("guía de Finanzas", () => {
  it("usa las mismas cuentas que la pantalla", () => {
    const g = guia();
    expect(g.retirar).toBe(
      "$3.923.329 menos $1.592.768 pendientes son $2.330.561. Tu reserva necesita $2.692.768, así que por ahora no hay para retirar.",
    );
    expect(g.fondos).toBe("$824.100 en efectivo más $3.099.229 en el banco son $3.923.329.");
    expect(g.pendiente).toBe("debés $1.592.768 de gastos fijos.");
    expect(g.cobertura).toBe(
      "tus gastos son $2.692.768 por mes y te alcanza para 0,9 meses: Vulnerable.",
    );
    expect(g.objetivo).toBe("tu objetivo es 1 mes, $2.692.768. Te faltan $362.207.");
  });
  it("con excedente dice cuánto se puede retirar", () => {
    const g = guia({ gastosFijosMensuales: 1_000_000 });
    expect(g.retirar).toContain("podés retirar $1.330.561");
    expect(g.reserva).toBe("te quedan $2.330.561 libres y tu reserva es de $1.000.000.");
    expect(g.objetivo).toContain("Ya lo alcanzaste");
  });
  it("suma todas las obligaciones", () => {
    expect(
      guia({ comisionesPendientes: 100, fijosPendientes: 200, otrosPendientes: 50 }).pendiente,
    ).toBe(
      "debés $200 de gastos fijos, $100 de profesionales y $50 de otros gastos. En total, $350.",
    );
  });
  it("avisa el gasto vencido solo si lo hay", () => {
    const gasto = { nombre: "Luz", importe: 162_138, vencido: true };
    expect(guia({}, { primerGasto: gasto }).gasto).toContain("Luz figura vencido por $162.138.");
    expect(guia({}, { primerGasto: { ...gasto, vencido: false } }).gasto).toBeNull();
  });
  it("cada tarjeta tiene sus pasos y todos existen", () => {
    const claves = pasosFinanzas({
      calculo: calcularFinanzas(entrada),
      meses: 1,
      profesionales: 0,
      gastos: 0,
      primerGasto: null,
    }).map((p) => p.clave);
    const agrupadas = Object.values(PASOS_POR_TARJETA).flat();
    expect([...agrupadas].sort()).toEqual([...claves].sort());
  });
  it("explica el último movimiento como se ve", () => {
    expect(
      guia(
        {},
        {
          ultimoMovimiento: {
            titulo: "Expensas",
            importe: "−$792.594",
            quien: "Maximiliano Carli",
          },
        },
      ).movimientos,
    ).toBe("el último es «Expensas» por −$792.594, registrado por Maximiliano Carli.");
    expect(guia({}, { ultimoMovimiento: null }).movimientos).toBeNull();
  });
  it("sin datos no inventa ejemplos", () => {
    const g = guia({ gastosFijosMensuales: null, fijosPendientes: 0 });
    expect([g.retirar, g.pendiente, g.gasto, g.reserva, g.cobertura, g.objetivo]).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
  it("si las obligaciones superan los fondos lo dice", () => {
    expect(guia({ fijosPendientes: 5_000_000 }).retirar).toBe(
      "tenés $3.923.329 y debés $5.000.000. Por ahora no hay para retirar.",
    );
  });
});
