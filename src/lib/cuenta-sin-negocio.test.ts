import { describe, expect, it } from "vitest";
import { PANTALLAS_DE_NEGOCIO, rutaSinNegocio } from "./cuenta-sin-negocio";
import { RUTAS_APP } from "./enlaces-publicos";

describe("cuenta sin negocio", () => {
  it("con perfil profesional vuelve a su panel; sin perfil, a «Sin acceso»", () => {
    expect(rutaSinNegocio({ tiene_perfil: true })).toBe("/bienvenida");
    expect(rutaSinNegocio({ tiene_perfil: false })).toBe("/sin-acceso");
    expect(rutaSinNegocio(null)).toBe("/sin-acceso");
  });
  it("«Unirme» y «Mi perfil» siguen disponibles sin negocio", () => {
    for (const ruta of ["/unirme", "/mi-perfil", "/bienvenida", "/sin-acceso"]) expect(PANTALLAS_DE_NEGOCIO).not.toContain(ruta);
    for (const ruta of PANTALLAS_DE_NEGOCIO.filter((r) => r !== "/" && r !== "/login")) expect(RUTAS_APP, ruta).toContain(ruta.slice(1));
  });
});
