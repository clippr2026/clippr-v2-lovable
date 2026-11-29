import { describe, expect, it } from "vitest";
import { destinoArrastre, moverElemento } from "./reordenar";

describe("reordenar", () => {
  const lista = ["a", "b", "c", "d"];

  it("mueve un elemento hacia abajo o hacia arriba corriendo al resto", () => {
    expect(moverElemento(lista, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moverElemento(lista, 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("no cambia nada si la posición no se mueve o no existe", () => {
    expect(moverElemento(lista, 1, 1)).toBe(lista);
    expect(moverElemento(lista, 0, 4)).toBe(lista);
    expect(moverElemento(lista, -1, 0)).toBe(lista);
  });

  it("calcula el destino según cuánto se arrastró, sin salirse de la lista", () => {
    expect(destinoArrastre(1, 20, 70, 4)).toBe(1);
    expect(destinoArrastre(1, 40, 70, 4)).toBe(2);
    expect(destinoArrastre(2, -150, 70, 4)).toBe(0);
    expect(destinoArrastre(2, 999, 70, 4)).toBe(3);
  });
});
