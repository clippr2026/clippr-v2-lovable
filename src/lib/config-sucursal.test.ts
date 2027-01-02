import { describe, expect, it } from "vitest";
import { fusionarConfigSucursal, principalCambiada, sucursalSecundaria } from "./config-sucursal";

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

  it("una copia vieja de horarios en la sucursal (p. ej. la que fue principal) nunca le gana al negocio", () => {
    const negocio = {
      _employeeSchedules: { e1: { thu: { start: "11:00", end: "20:00" } } },
      _employeeSpecialDates: { e1: { "2026-12-24": { enabled: false } } },
      _employeeCommissions: { e1: { s1: { mode: "percent", value: "45" } } },
    };
    const sucursal = {
      _employeeSchedules: { e1: { thu: { start: "08:00", end: "20:00" } }, e2: { mon: 1 } },
      _employeeSpecialDates: { e1: { "2026-12-24": { enabled: true } } },
      _employeeAgendaAdd: { e1: true },
      _employeeCommissions: { e1: { s1: { mode: "percent", value: "50" } } },
      _employeeServiceOverrides: { e1: { s1: { price: "27000" } } },
    };
    const f = fusionarConfigSucursal(negocio, sucursal);
    expect(f._employeeSchedules).toEqual(negocio._employeeSchedules);
    expect(f._employeeSpecialDates).toEqual(negocio._employeeSpecialDates);
    expect(f._employeeAgendaAdd).toBeUndefined();
    // Precio y comisión por servicio sí son propios de cada sucursal.
    expect(f._employeeCommissions).toEqual({ e1: { s1: { mode: "percent", value: "50" } } });
    expect(f._employeeServiceOverrides).toEqual({ e1: { s1: { price: "27000" } } });
  });
});

describe("guardar donde se leyó", () => {
  it("rechaza escribir en una sucursal lo leído de otra", async () => {
    const { guardarConfig } = await import("./config-sucursal");
    const r = await guardarConfig("negocio-1", null, { __origen_config: "sucursal-b", _x: 1 });
    expect(r.error?.message).toMatch(/Cambiaste de sucursal/);
  });
  it("rechaza guardar lo que salió de una lectura fallida", async () => {
    const { guardarConfig } = await import("./config-sucursal");
    const r = await guardarConfig("negocio-1", "sucursal-b", { __origen_config: "sucursal-b", __lectura_fallida: true, _settings: { minAdvance: 60 } });
    expect(r.error?.message).toMatch(/No se pudo leer la configuración/);
  });
});

describe("identidad comercial", async () => {
  const { identidadSucursal } = await import("./config-sucursal");
  const principal = { name: "Auro Stylo", avatar_url: "logo.png", cover_url: "portada.png" };
  it("la principal usa la del negocio", () => {
    expect(identidadSucursal(principal, null, false)).toEqual({ nombre: "Auro Stylo", logo: "logo.png", portada: "portada.png" });
  });
  it("sin datos propios, una sucursal muestra nombre y logo del principal y portada vacía", () => {
    expect(identidadSucursal(principal, {}, true)).toEqual({ nombre: "Auro Stylo", logo: "logo.png", portada: null });
  });
  it("con los suyos, usa los propios", () => {
    const b = { name: "Barbería Norte", avatar_url: "norte.png", cover_url: "c.png" };
    expect(identidadSucursal(principal, b, true)).toEqual({ nombre: "Barbería Norte", logo: "norte.png", portada: "c.png" });
  });
});

describe("principalCambiada", () => {
  it("solo avisa si la configuración dice otra principal que la que conoce la app", () => {
    expect(principalCambiada({ _sucursalPrincipal: "b" }, "a")).toBe(true);
    expect(principalCambiada({ _sucursalPrincipal: "a" }, "a")).toBe(false);
    expect(principalCambiada({}, "a")).toBe(false);
    expect(principalCambiada({ _sucursalPrincipal: "b" }, null)).toBe(false);
    expect(principalCambiada(null, "a")).toBe(false);
  });
});
