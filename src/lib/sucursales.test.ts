import { describe, expect, it } from "vitest";
import { costoSucursalNueva, nombreAGuardar, nombreCortoSucursal, nombreSucursalRepetido } from "./sucursales";
import type { Suscripcion } from "./suscripcion-admin";

const sus = (p: Partial<Suscripcion> = {}) =>
  ({
    estado: "activa", detalle: [], precio_especial: null, descuento: 0,
    planes: { individual: { precio: 15000, max: 1 }, equipo: { precio: 25000, max: 3 }, negocio: { precio: 40000, max: null } },
    ...p,
  }) as unknown as Suscripcion;
const lugar = (plan: string, reservado: boolean) => ({ id: null, plan, reservado }) as never;

describe("sucursales", () => {
  it("no repite la palabra «Sucursal», salvo que solo quede un número", () => {
    expect(nombreCortoSucursal("Sucursal Recoleta")).toBe("Recoleta");
    expect(nombreCortoSucursal("sucursal  Palermo")).toBe("Palermo");
    expect(nombreCortoSucursal("Sucursal 2")).toBe("Sucursal 2");
    expect(nombreCortoSucursal("Sucursal")).toBe("Sucursal");
    expect(nombreCortoSucursal("Centro")).toBe("Centro");
  });
  it("guardar sin tocar el nombre no lo cambia", () => {
    expect(nombreAGuardar("Recoleta", "Sucursal Recoleta")).toBe("Sucursal Recoleta");
    expect(nombreAGuardar("Recoleta Norte ", "Sucursal Recoleta")).toBe("Recoleta Norte");
  });
  it("reconoce nombres repetidos con o sin «Sucursal», acentos o mayúsculas", () => {
    const lista = [{ id: "a", name: "Sucursal Núñez" }];
    expect(nombreSucursalRepetido("nunez", lista)).toBe(true);
    expect(nombreSucursalRepetido("nunez", lista, "a")).toBe(false);
    expect(nombreSucursalRepetido("Palermo", lista)).toBe(false);
  });
  it("costo: bonificada, lugar reservado, precio común y precio especial", () => {
    expect(costoSucursalNueva(sus({ estado: "sin_cargo" })).importe).toBe(0);
    const r = costoSucursalNueva(sus({ detalle: [lugar("individual", true), lugar("equipo", true), lugar("negocio", false)] }));
    expect(r.importe).toBe(0);
    expect(r.detalle).toContain("Plan Equipo");
    expect(costoSucursalNueva(sus()).titulo).toBe("Desde $15.000 más por mes");
    expect(costoSucursalNueva(sus({ precio_especial: 9000 })).importe).toBe(9000);
    expect(costoSucursalNueva(sus({ estado: "prueba" })).detalle).toContain("prueba");
    expect(costoSucursalNueva(sus({ descuento: 100 })).detalle).toContain("descuento");
  });
});
