import { describe, expect, it } from "vitest";
import { mismaConfig } from "./price-catalog-section";

// Salir de Servicios/Productos sin cambios no debe escribir, tampoco en una sucursal o un negocio nuevos.
describe("mismaConfig (guardar solo si cambió)", () => {
  it("un apartado vacío vale lo mismo que uno que no existe (sucursal o negocio nuevos)", () => {
    const guardada = { _publicSiteStatus: { maintenance: true } };
    const pantalla = {
      _publicSiteStatus: { maintenance: true },
      _catalogImages: {},
      _catalogImagePositions: {},
      _serviceDescriptions: {},
      _publicVisibility: { services: {} },
      _categories: { service: [] },
      _bookingProducts: { config: {}, recommended: [] },
    };
    expect(mismaConfig(guardada, pantalla)).toBe(true);
    const { _publicSiteStatus: _x, ...soloVacios } = pantalla;
    expect(mismaConfig({}, soloVacios)).toBe(true);
    // La página en mantenimiento es un dato real: no es igual a una configuración vacía.
    expect(mismaConfig({}, pantalla)).toBe(false);
  });

  it("un cambio real se sigue guardando", () => {
    expect(mismaConfig({ _catalogImages: { a: "x.jpg" } }, { _catalogImages: {} })).toBe(false);
    expect(mismaConfig({}, { _categories: { service: ["Cortes"] } })).toBe(false);
    expect(mismaConfig({ _serviceDescriptions: { a: "uno" } }, { _serviceDescriptions: { a: "dos" } })).toBe(false);
  });

  it("el orden de las claves no importa", () => {
    expect(mismaConfig({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
  });
});
