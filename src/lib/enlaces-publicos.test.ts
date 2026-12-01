import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enlaceNegocio, limpiarNombreDeEnlace, nombreDeEnlaceValido, puedeEnlaceCorto, RUTAS_APP, RUTAS_PUBLICAS, slugDeRutaCorta } from "./enlaces-publicos";
import { PUBLIC_PATHS } from "./color-mode";

describe("enlaces cortos", () => {
  it("cada pantalla de primer nivel está declarada, así ningún local la tapa", () => {
    const tramos = readdirSync("src/routes")
      .filter((f) => !/\.test\.|README|^__|^\$|^index\./.test(f))
      .map((f) => f.split(".")[0]);
    for (const t of tramos) expect([...RUTAS_APP, ...RUTAS_PUBLICAS, "auro-stylo"], t).toContain(t);
  });
  it("arma el enlace corto y usa el largo si choca con una pantalla", () => {
    expect(enlaceNegocio("https://myclippr.com", "auro-stylo")).toBe("https://myclippr.com/auro-stylo");
    expect(enlaceNegocio("https://myclippr.com", "agenda")).toBe("https://myclippr.com/negocio/agenda");
    expect(puedeEnlaceCorto("Con Espacios")).toBe(false);
    expect(slugDeRutaCorta("/estudio-uno/ana")).toBe("estudio-uno");
    expect(slugDeRutaCorta("/agenda")).toBeNull();
  });
  it("los locales y profesionales son páginas para clientes; la app no", () => {
    for (const r of ["/", "/estudio-uno", "/estudio-uno/ana", "/auro-stylo", "/reservar/x", "/login"]) expect(PUBLIC_PATHS.test(r), r).toBe(true);
    for (const r of ["/agenda", "/professionals", "/dashboard", "/mi-perfil", "/unirme", "/clippr"]) expect(PUBLIC_PATHS.test(r), r).toBe(false);
  });
  it("limpia el nombre elegido", () => {
    expect(limpiarNombreDeEnlace("José Pérez!")).toBe("jose-perez-");
    expect(nombreDeEnlaceValido("jose-perez")).toBe(true);
    expect(nombreDeEnlaceValido("a")).toBe(false);
    expect(nombreDeEnlaceValido("ana-")).toBe(false);
  });
});
