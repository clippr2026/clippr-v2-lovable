import { describe, expect, it } from "vitest";
import { calcularFinanzas } from "./finanzas";
import { PASOS_POR_TARJETA, pasosFinanzas } from "./finanzas-explicacion";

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
const guia = (cambios: Partial<typeof entrada> = {}) => {
  const e = { ...entrada, ...cambios };
  const pasos = pasosFinanzas({ calculo: calcularFinanzas(e), meses: e.reservaMeses });
  return Object.fromEntries(pasos.map((p) => [p.clave, p]));
};
const filas = (p: { desglose?: Array<{ etiqueta: string; valor: string }> }) =>
  p.desglose?.map((f) => `${f.etiqueta}: ${f.valor}`);

describe("guía de Finanzas", () => {
  it("el retiro recomendado muestra solo su cálculo", () => {
    const g = guia();
    expect(filas(g.retirar)).toEqual([
      "Fondos del negocio: $3.923.329",
      "Pagos pendientes: −$1.592.768",
      "Reserva objetivo (1 mes): −$2.692.768",
      "Retiro recomendado: $0",
    ]);
    expect(g.retirar.desglose?.map((f) => f.tono)).toEqual([
      undefined,
      "neg",
      "reserva",
      undefined,
    ]);
    expect(g.retirar.nota).toBe("Te faltan $362.207 para completar tu objetivo.");
    expect(g.retirar.texto).toBe("");
    expect(g.retirar.formula?.map((f) => f.texto)).toEqual([
      "Fondos del negocio",
      "− Pagos pendientes",
      "− Reserva objetivo",
      "= Retiro recomendado",
    ]);
  });
  it("con excedente, fondos − pagos pendientes − reserva objetivo = retiro recomendado, en verde", () => {
    const g = guia({ gastosFijosMensuales: 1_000_000 });
    expect(filas(g.retirar)?.slice(2)).toEqual([
      "Reserva objetivo (1 mes): −$1.000.000",
      "Retiro recomendado: $1.330.561",
    ]);
    expect(g.retirar.desglose?.[3].tono).toBe("pos");
    expect(g.retirar.nota).toBe("Podés retirarlo sin afectar tu reserva.");
  });
  it("sin pagos pendientes muestra $0 sin signo", () => {
    expect(guia({ fijosPendientes: 0 }).retirar.desglose?.[1]).toEqual({
      etiqueta: "Pagos pendientes",
      valor: "$0",
    });
  });
  it("si lo pendiente supera los fondos lo dice", () => {
    expect(guia({ fijosPendientes: 5_000_000 }).retirar.nota).toBe(
      "Priorizá los pagos pendientes antes de retirar dinero.",
    );
  });
  it("las demás tarjetas explican sin repetir importes", () => {
    const g = guia();
    for (const k of ["fondos", "pendiente", "movimientos"]) expect(g[k].desglose).toBeUndefined();
    expect(filas(g.reserva)).toEqual([
      "Menos de 1 mes: Vulnerable",
      "De 1 a menos de 3 meses: En construcción",
      "De 3 a menos de 6 meses: Saludable",
      "6 meses o más: Sólida",
    ]);
    expect(g.reserva.desglose?.find((f) => f.fuerte)?.valor).toBe("Vulnerable");
    expect(g.reserva.desglose?.map((f) => f.tono)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(g.reserva.desglose?.map((f) => f.punto)).toEqual([
      "bg-rose-500",
      "bg-[#f5b301]",
      "bg-[#4ade80]",
      "bg-green-700",
    ]);
    expect(JSON.stringify(Object.values(g))).not.toContain("Te queda libre");
  });
  it("una sola explicación por tarjeta", () => {
    expect(Object.values(PASOS_POR_TARJETA).every((c) => c.length === 1)).toBe(true);
    expect([...Object.values(PASOS_POR_TARJETA).flat()].sort()).toEqual(Object.keys(guia()).sort());
  });
  it("sin gastos fijos no inventa el cálculo", () => {
    const g = guia({ gastosFijosMensuales: null });
    expect(g.retirar.desglose).toBeUndefined();
    expect(g.retirar.nota).toBeUndefined();
  });
});
