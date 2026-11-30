import { describe, expect, it } from "vitest";
import { avisosDeResenas, tituloResena } from "./aviso-resena";

const r = (id: string, rating = 5) => ({ id, client_name: "Ana", rating, comment: null, created_at: "2026-11-30T10:00:00Z" });

describe("aviso de reseña nueva", () => {
  it("dice cuántas estrellas fueron", () => {
    expect(tituloResena(5)).toBe("Recibiste una nueva reseña de 5 estrellas");
    expect(tituloResena(1)).toBe("Recibiste una nueva reseña de 1 estrella");
  });

  it("lleva al negocio o a Mis reseñas, sin repetir la misma", () => {
    const avisos = avisosDeResenas([r("a")], [r("a"), r("b", 2)]);
    expect(avisos.map((x) => [x.id, x.to, x.search.resena])).toEqual([
      ["resena-a", "/settings", "a"],
      ["resena-b", "/professionals", "b"],
    ]);
  });
});
