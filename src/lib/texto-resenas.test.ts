import { describe, expect, it } from "vitest";
import { textoCantidad, textoPromedio } from "./texto-resenas";

describe("texto de reseñas", () => {
  it("muestra el promedio con coma y la cantidad en singular o plural", () => {
    expect(textoPromedio(5)).toBe("5,0");
    expect(textoPromedio(4.666)).toBe("4,7");
    expect(textoCantidad(1)).toBe("1 reseña");
    expect(textoCantidad(25)).toBe("25 reseñas");
  });
});
