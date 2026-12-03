import { describe, expect, it } from "vitest";
import { ESTILOS_TARJETA, conEstilo, estiloDeDiseno, estiloTarjeta } from "./fidelizacion-disenos";
import { PROGRAMA_INICIAL } from "./fidelizacion";

describe("diseños de la tarjeta", () => {
  it("cada diseño se identifica solo por color y fondo (lo que guarda la base)", () => {
    const claves = ESTILOS_TARJETA.map((e) => `${e.color.toLowerCase()}|${e.fondo}`);
    expect(new Set(claves).size).toBe(claves.length);
    for (const e of ESTILOS_TARJETA) expect(estiloDeDiseno(conEstilo({ logo: true }, e))?.id).toBe(e.id);
  });
  it("elegir un diseño conserva logo, nombre y frase", () => {
    const d = conEstilo({ logo: false, nombre: "Auro", lema: "Hola" }, ESTILOS_TARJETA[1]);
    expect(d).toMatchObject({ logo: false, nombre: "Auro", lema: "Hola", color: ESTILOS_TARJETA[1].color, fondo: ESTILOS_TARJETA[1].fondo });
  });
  it("las tarjetas con un color propio siguen viéndose con ese color", () => {
    expect(estiloDeDiseno({ color: "#dc2626", fondo: "oscuro" })).toBeNull();
    expect(estiloTarjeta({ color: "#dc2626", fondo: "oscuro" }).lleno.fondo).toBe("#dc2626");
  });
  it("el programa nuevo arranca con un diseño de la lista", () => {
    expect(estiloDeDiseno(PROGRAMA_INICIAL.diseno)?.id).toBe("grafito");
  });
});
