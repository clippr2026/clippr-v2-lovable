import { describe, expect, it } from "vitest";
import { cuposDePlanes, entraEnPlan, lugaresOcupados, totalPlanes, vigenciaCambio } from "./planes-sucursal";
import type { Suscripcion } from "./suscripcion-admin";

const sus = (x: Partial<Suscripcion> = {}) =>
  ({
    estado: "activa", precio_especial: null, vence: "2027-02-10", bonificada_hasta: null,
    planes: { individual: { precio: 9900, max: 1 }, equipo: { precio: 19900, max: 3 }, negocio: { precio: 34900, max: null } },
    ...x,
  }) as Suscripcion;

describe("planes por sucursal", () => {
  it("una invitación sin aceptar también ocupa lugar", () => {
    expect(entraEnPlan(sus(), "equipo", lugaresOcupados({ integrantes: 3 }))).toBe(true);
    expect(entraEnPlan(sus(), "equipo", lugaresOcupados({ integrantes: 3, invitados: 1 }))).toBe(false);
    expect(entraEnPlan(sus(), "negocio", 40)).toBe(true);
  });

  it("cambiar de plan y volver deja todo como estaba, con o sin lugares reservados", () => {
    const ini = { a: "negocio", b: "equipo" } as const;
    const cupos = { individual: 1, equipo: 1, negocio: 1 };
    expect(cuposDePlanes(cupos, ini, ini)).toEqual(cupos);
    expect(cuposDePlanes(cupos, ini, { a: "negocio", b: "negocio" })).toEqual({ individual: 1, equipo: 0, negocio: 2 });
    expect(cuposDePlanes(cupos, ini, { a: "negocio", b: "individual" })).toEqual({ individual: 1, equipo: 0, negocio: 1 });
    expect(cuposDePlanes(cupos, ini, ini, { individual: 1 })).toEqual({ individual: 0, equipo: 1, negocio: 1 });
  });

  it("calcula bonificación y descuentos sobre los planes elegidos", () => {
    const c = { individual: 0, equipo: 0, negocio: 2 };
    expect(totalPlanes(sus({ estado: "sin_cargo" }), c)).toEqual({ subtotal: 69800, descuento: 69800, total: 0 });
    expect(totalPlanes(sus({ descuento_pct: 10 }), c)).toEqual({ subtotal: 69800, descuento: 6980, total: 62820 });
    expect(totalPlanes(sus({ descuento_monto: 90000 }), c).total).toBe(0);
    expect(totalPlanes(sus(), c)).toEqual({ subtotal: 69800, descuento: 0, total: 69800 });
  });

  it("explica desde cuándo rige el cambio según el estado", () => {
    const f = (s: string) => s;
    expect(vigenciaCambio(sus(), f)).toContain("próximo vencimiento, el 2027-02-10");
    expect(vigenciaCambio(sus({ estado: "sin_cargo" }), f)).toContain("No pagás nada");
    expect(vigenciaCambio(sus({ estado: "gracia" }), f)).toContain("pendiente");
  });
});
