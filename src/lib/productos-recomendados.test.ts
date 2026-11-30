import { describe, expect, it } from "vitest";
import { recomendadosDeSucursal, type FilaProductoPublico } from "./productos-recomendados";

const fila = (id: string, extra: Partial<FilaProductoPublico> = {}): FilaProductoPublico => ({
  id,
  branch_id: "a",
  name: id,
  price: "1000.00",
  offer: null,
  description: null,
  sort_order: null,
  ...extra,
});

describe("recomendadosDeSucursal", () => {
  it("muestra solo los de la sucursal elegida o sin sucursal", () => {
    const filas = [fila("uno"), fila("dos", { branch_id: "b" }), fila("tres", { branch_id: null })];
    expect(recomendadosDeSucursal(filas, {}, "a").map((p) => p.id)).toEqual(["tres", "uno"]);
  });

  it("respeta el orden guardado y corta en tres", () => {
    const schedule = { _bookingProducts: { recommended: [{ id: "d" }, { id: "b" }] } };
    const filas = ["a", "b", "c", "d"].map((id) => fila(id));
    expect(recomendadosDeSucursal(filas, schedule, "a").map((p) => p.id)).toEqual(["d", "b", "a"]);
  });

  it("completa precio, oferta, imagen y descripción", () => {
    const schedule = { _catalogImages: { a: "foto.webp" }, _catalogImagePositions: { a: "10% 20%" } };
    const [p] = recomendadosDeSucursal([fila("a", { offer: "15", description: "Mate" })], schedule, "a");
    expect(p).toEqual({ id: "a", name: "a", price: 1000, offer: "15", image: "foto.webp", image_position: "10% 20%", description: "Mate" });
  });
});
