import { describe, expect, it } from "vitest";
import { esRecepcion, nombreAcceso, NOMBRE_ROL, OPCIONES_INVITACION, puestoDe } from "./puestos";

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

describe("invitar en un paso", () => {
  it("ofrece cuatro opciones, sin el dueño", () => {
    expect(OPCIONES_INVITACION.map((o) => o.nombre)).toEqual(["Socio", "Encargado", "Recepcionista", "Profesional"]);
    expect(OPCIONES_INVITACION.map((o) => o.rol)).toEqual(["socio", "admin_local", "admin_local", "profesional"]);
  });
  it("cada opción se muestra con su nombre", () => {
    for (const o of OPCIONES_INVITACION) expect(nombreAcceso(o.rol, o.puesto)).toBe(o.nombre);
    expect(nombreAcceso("admin_local", null)).toBe("Administrador");
    expect(nombreAcceso("socio", "encargado")).toBe("Socio");
  });
});
