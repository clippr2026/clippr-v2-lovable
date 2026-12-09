import { describe, expect, it } from "vitest";
import { construirMovimientos, filtrarMovimientos, type LibroRow } from "./finanzas";

const fila = (o: Partial<LibroRow>): LibroRow => ({
  id: "x", kind: "retiro_personal", account: "efectivo", delta: -1000, origin: "fondos", payment_method: null,
  partner_id: "p1", group_id: null, reverses_id: null, note: null, at: "2026-12-07T15:00:00Z", usuario: "Alan", ...o,
});

describe("anulaciones en su categoría", () => {
  it("la anulación de un retiro se clasifica como retiro y el original queda anulado", () => {
    const libro = [fila({ id: "a" }), fila({ id: "b", delta: 1000, reverses_id: "a", at: "2026-12-07T16:00:00Z" })];
    const movs = construirMovimientos([], [], libro);
    const anulacion = movs.find((m) => m.tipo === "anulacion")!;
    expect(anulacion.tipoOriginal).toBe("retiro_personal");
    expect(movs.find((m) => m.libroId === "a")!.anulado).toBe(true);
    const retiros = filtrarMovimientos(movs, { tipo: "retiros" }, (iso) => iso.slice(0, 10));
    expect(retiros).toHaveLength(2);
    expect(filtrarMovimientos(movs, { tipo: "ingresos" }, (iso) => iso.slice(0, 10))).toHaveLength(0);
  });

  it("el profesional de una liquidación o adelanto viaja con el movimiento", () => {
    const movs = construirMovimientos([], [{ id: "s1", tipo: "adelanto", at: "2026-12-07T15:00:00Z", concepto: "Adelanto a profesional", amount: 1200, cuenta: "efectivo", usuario: "Recepcionista", profesional: "Sofía" }], []);
    expect(movs[0].profesional).toBe("Sofía");
  });
});
