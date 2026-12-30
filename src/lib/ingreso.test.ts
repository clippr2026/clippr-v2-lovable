import { describe, expect, it } from "vitest";
import { mostrarIngreso } from "./ingreso";

const base = { guardada: false, cargando: true, conSesion: false, demorado: false };
describe("pantalla de ingreso", () => {
  it("sin sesión guardada pide la contraseña enseguida", () => expect(mostrarIngreso(base)).toBe(true));
  it("no la pide mientras recupera la sesión ni mientras abre el panel", () => {
    expect(mostrarIngreso({ ...base, guardada: true })).toBe(false);
    expect(mostrarIngreso({ ...base, guardada: true, cargando: false, conSesion: true })).toBe(false);
    expect(mostrarIngreso({ ...base, guardada: null })).toBe(false);
  });
  it("la pide si la sesión guardada ya no sirve o si tarda demasiado", () => {
    expect(mostrarIngreso({ ...base, guardada: true, cargando: false })).toBe(true);
    expect(mostrarIngreso({ ...base, guardada: true, demorado: true })).toBe(true);
  });
});
