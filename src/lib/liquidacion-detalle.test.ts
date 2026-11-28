import { describe, expect, it } from "vitest";
import { clasificarServiciosLiquidados, desgloseLiquidacion } from "./liquidacion-detalle";

const suma = (l: Array<{ importe: number }>) => l.reduce((s, x) => s + x.importe, 0);

describe("desgloseLiquidacion", () => {
  it("muestra la puntualidad y explica el total completo", () => {
    const l = desgloseLiquidacion({
      new_commissions: 676523,
      new_tips: 2390,
      advances: 502000,
      presentismo_adjustment: 39100,
      total_to_settle: 137813,
    });
    expect(l.map((x) => x.clave)).toEqual(["comisiones", "propinas", "adelantos", "puntualidad"]);
    expect(suma(l)).toBe(137813);
  });
  it("incluye los adelantos que pasan a la próxima y los que vienen de la anterior", () => {
    const primera = desgloseLiquidacion({ new_commissions: 100, advances: 150, advance_balance_carried: 50, total_to_settle: 0 });
    expect(suma(primera)).toBe(0);
    const segunda = desgloseLiquidacion({ new_commissions: 200, total_to_settle: 150 }, 50);
    expect(segunda.map((x) => x.clave)).toEqual(["comisiones", "adelantos_anteriores"]);
  });
  it("nunca esconde una diferencia", () => {
    const l = desgloseLiquidacion({ new_commissions: 100, total_to_settle: 80 });
    expect(l.at(-1)).toEqual({ clave: "diferencia", etiqueta: "Diferencia sin detallar", importe: -20 });
  });
});

describe("clasificarServiciosLiquidados", () => {
  const venta = (sale_id: string, status = "cobrado") => ({ id: sale_id, sale_id, created_at: "2026-11-10T10:00:00Z", sale: { status } });
  it("separa lo liquidado de lo sin cobrar, anulado o sin comisión", () => {
    const r = clasificarServiciosLiquidados({
      ventas: [venta("a"), venta("b", "pendiente"), venta("c", "anulado"), venta("d"), venta("e")],
      comisiones: [
        { sale_id: "a", amount: 9000, status: "paid" },
        { sale_id: "c", amount: 9000, status: "voided" },
        { sale_id: "d", amount: 0, status: "paid" },
      ],
      propinas: [{ sale_id: "e", amount: 500 }],
      cobros: [],
    });
    expect(r.incluidas.map((v) => v.sale_id)).toEqual(["a", "e"]);
    expect(r.incluidas[1].__soloPropina).toBe(true);
    expect(r.otras.map((o) => o.motivo)).toEqual(["Sin cobrar al liquidar", "Venta anulada", "Sin comisión"]);
  });
  it("agrega cada cobro de pendiente como su propia fila", () => {
    const r = clasificarServiciosLiquidados({
      ventas: [venta("a")],
      comisiones: [],
      propinas: [],
      cobros: [{ id: "1", sale_id: "a", amount: 4000, collected_at: "2026-11-12T10:00:00Z" }],
    });
    expect(r.incluidas).toHaveLength(1);
    expect(r.incluidas[0]).toMatchObject({ __recovered: true, amount: 4000 });
    expect(r.otras).toHaveLength(0);
  });
});
