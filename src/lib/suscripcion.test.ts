import { describe, expect, it } from "vitest";
import { estadoSuscripcion, importeMensual, prorrateo } from "./suscripcion";

const d = (s: string) => new Date(s);

describe("suscripción", () => {
  it("prueba de 30 días desde el alta del negocio", () => {
    const e = estadoSuscripcion(d("2026-12-01T12:00:00Z"), d("2026-12-03T12:00:00Z"));
    expect(e).toMatchObject({ tipo: "prueba", diasRestantes: 28 });
  });

  it("prueba vencida al pasar los 30 días", () => {
    expect(estadoSuscripcion(d("2026-10-01T12:00:00Z"), d("2026-12-03T12:00:00Z")).tipo).toBe("prueba_vencida");
  });

  it("con suscripción paga usa sus datos reales", () => {
    const pagada = { profesionales: 3, sucursales: 1, renovacion: d("2027-01-10T00:00:00Z"), cancelada: false };
    expect(estadoSuscripcion(d("2026-01-01T00:00:00Z"), d("2026-12-03T00:00:00Z"), pagada).tipo).toBe("activa");
    expect(estadoSuscripcion(d("2026-01-01T00:00:00Z"), d("2026-12-03T00:00:00Z"), { ...pagada, cancelada: true }).tipo).toBe("cancelada");
  });

  it("importe: base con 1 profesional y 1 sucursal, más adicionales", () => {
    expect(importeMensual(1, 1).total).toBe(10000);
    expect(importeMensual(6, 1).total).toBe(10000 + 5 * 3500);
    expect(importeMensual(2, 2).total).toBe(10000 + 3500 + 8000);
    expect(importeMensual(0, 0).total).toBe(10000);
  });

  it("prorrateo: solo se paga hoy la diferencia al ampliar, por los días que faltan", () => {
    const ahora = d("2026-12-03T00:00:00Z");
    const renovacion = d("2026-12-18T00:00:00Z");
    expect(prorrateo({ profesionales: 1, sucursales: 1 }, { profesionales: 3, sucursales: 1 }, renovacion, ahora)).toEqual({ dias: 15, hoy: 3500 });
    expect(prorrateo({ profesionales: 3, sucursales: 1 }, { profesionales: 1, sucursales: 1 }, renovacion, ahora).hoy).toBe(0);
  });
});
