import { describe, expect, it } from "vitest";
import { sugerenciaCorreo } from "./contacto-valido";

describe("sugerenciaCorreo", () => {
  it("corrige errores de tipeo comunes en el dominio", () => {
    expect(sugerenciaCorreo("alangmelgar@hotmail.con")).toBe("alangmelgar@hotmail.com");
    expect(sugerenciaCorreo("ana@gmial.com")).toBe("ana@gmail.com");
    expect(sugerenciaCorreo("ana@gmail.co")).toBe("ana@gmail.com");
    expect(sugerenciaCorreo("ana@yahoo.com.ra")).toBe("ana@yahoo.com.ar");
  });
  it("no sugiere nada si el correo está bien o es de otro dominio", () => {
    expect(sugerenciaCorreo("ana@gmail.com")).toBeNull();
    expect(sugerenciaCorreo("ana@miempresa.com.ar")).toBeNull();
    expect(sugerenciaCorreo("ana@empresa.co")).toBeNull();
    expect(sugerenciaCorreo("sin-arroba")).toBeNull();
  });
});
