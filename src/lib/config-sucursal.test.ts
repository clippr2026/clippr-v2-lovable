import { describe, expect, it } from "vitest";
import { fusionarConfigSucursal, sucursalSecundaria } from "./config-sucursal";

describe("configuración por sucursal", () => {
  it("la principal usa la del negocio", () => {
    const br = [{ id: "a", is_principal: true }, { id: "b", is_principal: false }];
    expect(sucursalSecundaria(br, "a")).toBeNull();
    expect(sucursalSecundaria(br, "b")).toBe("b");
    expect(sucursalSecundaria(br, null)).toBeNull();
  });

  it("una secundaria no hereda la configuración del negocio, solo lo de cada profesional", () => {
    const negocio = { _branding: { name: "Monserrat" }, _categories: { service: ["Cortes"] }, _employeeSchedules: { e1: { mon: 1 } }, _publicVisibility: { employees: { e1: false }, services: { s1: true } } };
    const sucursal = { _publicSiteStatus: { maintenance: true } };
    const f = fusionarConfigSucursal(negocio, sucursal);
    expect(f._branding).toBeUndefined();
    expect(f._categories).toBeUndefined();
    expect(f._publicSiteStatus).toEqual({ maintenance: true });
    expect(f._employeeSchedules).toEqual({ e1: { mon: 1 } });
    expect(f._publicVisibility).toEqual({ employees: { e1: false } });
  });
});

describe("guardar donde se leyó", () => {
  it("rechaza escribir en una sucursal lo leído de otra", async () => {
    const { guardarConfig } = await import("./config-sucursal");
    const r = await guardarConfig("negocio-1", null, { __origen_config: "sucursal-b", _x: 1 });
    expect(r.error?.message).toMatch(/Cambiaste de sucursal/);
  });
});

describe("identidad comercial", async () => {
  const { identidadSucursal } = await import("./config-sucursal");
  const principal = { name: "Auro Stylo", avatar_url: "logo.png", cover_url: "portada.png" };
  it("la principal usa la del negocio", () => {
    expect(identidadSucursal(principal, null, false)).toMatchObject({ nombre: "Auro Stylo", logo: "logo.png", portada: "portada.png" });
  });
  it("una sucursal nueva usa nombre y logo del principal, con portada propia (vacía)", () => {
    expect(identidadSucursal(principal, {}, true)).toMatchObject({ nombre: "Auro Stylo", logo: "logo.png", portada: null, usaNombre: true, usaLogo: true });
  });
  it("con los switches apagados usa los suyos", () => {
    const b = { usa_nombre_principal: false, usa_logo_principal: false, name: "Barbería Norte", avatar_url: "norte.png", cover_url: "c.png" };
    expect(identidadSucursal(principal, b, true)).toMatchObject({ nombre: "Barbería Norte", logo: "norte.png", portada: "c.png" });
  });
});
