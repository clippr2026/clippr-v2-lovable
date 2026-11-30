import { describe, expect, it } from "vitest";
import { MIS_FILTROS, filtrarMisResenas, type MiResena } from "./mis-resenas";

const r = (id: string, actual: boolean, rating: number, review_date: string) =>
  ({ id, current_business: actual, rating, review_date, status: "published" }) as MiResena;

describe("mis reseñas", () => {
  const lista = [r("a", true, 5, "2026-11-20"), r("b", false, 3, "2026-02-01")];
  const ids = (f: Partial<typeof MIS_FILTROS>) => filtrarMisResenas(lista, { ...MIS_FILTROS, ...f }, "2026-11-30").map((x) => x.id);

  it("separa el negocio actual de los anteriores", () => {
    expect(ids({})).toEqual(["a", "b"]);
    expect(ids({ negocio: "actual" })).toEqual(["a"]);
    expect(ids({ negocio: "anteriores" })).toEqual(["b"]);
  });

  it("filtra por estrellas y período", () => {
    expect(ids({ estrellas: 3 })).toEqual(["b"]);
    expect(ids({ periodo: "30" })).toEqual(["a"]);
  });
});
