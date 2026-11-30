import { describe, expect, it } from "vitest";
import { esRecepcion, NOMBRE_ROL, puestoDe } from "./puestos";

describe("puestos", () => {
  it("usa el puesto guardado", () => {
    expect(puestoDe({ role: "admin_local", job_title: "encargado" })).toBe("encargado");
    expect(esRecepcion({ role: "admin_local", job_title: "recepcionista" })).toBe(true);
  });
  it("reconoce a la recepción cargada con el rol anterior", () => {
    expect(esRecepcion({ role: "recepcionista" })).toBe(true);
    expect(puestoDe({ role: "admin_local" })).toBeNull();
    expect(puestoDe({ role: "socio", job_title: "otro" })).toBeNull();
  });
  it("muestra los cuatro roles", () => {
    expect([...new Set(Object.values(NOMBRE_ROL))]).toEqual(["Propietario", "Socio", "Administrador", "Profesional"]);
  });
});
