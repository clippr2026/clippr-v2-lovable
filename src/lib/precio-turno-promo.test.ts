import { describe, expect, it } from "vitest";
import { precioTurnoConPromo } from "./service-pricing";

describe("Precio del turno con su promo (base de la seña y del cobro)", () => {
  it("Promo UADE fija: $21.900 − $2.900 = $19.000", () => {
    expect(precioTurnoConPromo({ service_price: 21900, promotion_id: "x", promotion_snapshot: { name: "Promo UADE", discountType: "fixed", discountValue: "2900" } })).toBe(19000);
  });
  it("porcentaje", () => {
    expect(precioTurnoConPromo({ service_price: 20000, promotion_id: "x", promotion_snapshot: { discountType: "percent", discountValue: 10 } })).toBe(18000);
  });
  it("sin promo, el precio de lista", () => {
    expect(precioTurnoConPromo({ service_price: 21900, promotion_id: null, promotion_snapshot: { discountType: "fixed", discountValue: "2900" } })).toBe(21900);
    expect(precioTurnoConPromo({ service_price: "25000" })).toBe(25000);
  });
});
