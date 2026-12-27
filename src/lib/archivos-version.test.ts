import { describe, expect, it } from "vitest";
import { archivosDeLaApp, esErrorDeArchivo, recargasRecientes } from "./archivos-version";

describe("archivos de una versión anterior", () => {
  it("reconoce los mensajes de Safari, Chrome y Firefox", () => {
    for (const m of [
      "Importing a module script failed.",
      "'text/html' is not a valid JavaScript MIME type.",
      "Failed to fetch dynamically imported module: https://x/assets/login-1.js",
      "error loading dynamically imported module",
      "Unable to preload CSS for /assets/a.css",
    ]) expect(esErrorDeArchivo(new Error(m))).toBe(true);
    expect(esErrorDeArchivo(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(esErrorDeArchivo(null)).toBe(false);
  });
  it("cuenta solo las recargas del último minuto y entiende el formato anterior", () => {
    expect(recargasRecientes(null, 100_000)).toEqual([]);
    expect(recargasRecientes("30000,90000", 100_000)).toEqual([90_000]);
    expect(recargasRecientes("95000", 100_000)).toEqual([95_000]);
  });
  it("vuelve a bajar solo archivos propios, sin repetir", () => {
    expect(archivosDeLaApp(["https://a.com/assets/x.js", "https://a.com/assets/x.js", "https://a.com/login", "https://b.com/assets/y.js"], "https://a.com")).toEqual(["https://a.com/assets/x.js"]);
  });
});
