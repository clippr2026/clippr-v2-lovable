import { describe, expect, it } from "vitest";
import { estadoDeHistorial, ordenarCanales, profesionalHabitual, textoUltimaVisita, textoVisitas } from "./clientes-vista";

describe("textos de Clientes", () => {
  it("última visita en singular y plural", () => {
    const t = (f: string) => textoUltimaVisita(f, "2026-11-29");
    expect([t("2026-11-29"), t("2026-11-28"), t("2026-11-26"), t("2026-11-22"), t("2026-10-26"), t("2026-08-29")]).toEqual(["hoy", "ayer", "hace 3 días", "hace 1 sem.", "hace 1 mes", "hace 3 meses"]);
    expect(textoUltimaVisita(null, "2026-11-29")).toBeNull();
    expect([textoVisitas(1), textoVisitas(2)]).toEqual(["1 visita", "2 visitas"]);
  });
  it("profesional habitual, preferido o ninguno", () => {
    expect(profesionalHabitual({ tipo: "vip", empleados: ["a"] }, "b")).toBe("a");
    expect(profesionalHabitual({ tipo: "cualquiera", empleados: ["a", "c"] }, "b")).toBe("b");
    expect(profesionalHabitual({ tipo: "distintos", empleados: ["a", "c"] })).toBeNull();
    expect(profesionalHabitual(undefined)).toBeNull();
  });
  it("el estado del cobro manda sobre el del turno", () => {
    expect(estadoDeHistorial("charged", "cobrado").texto).toBe("Cobrado");
    expect(estadoDeHistorial("charged", "pendiente").tono).toBe("naranja");
    expect(estadoDeHistorial(null, "parcial").tono).toBe("amarillo");
    expect(estadoDeHistorial("charged", "anulado").tono).toBe("rojo");
    expect(estadoDeHistorial("cancelled", null).texto).toBe("Cancelado");
  });
  it("canales: orden, participación y «Sin dato» al final", () => {
    const c = [
      { id: "sin_dato", nombre: "Sin dato", clientes: 50, valor: 900 },
      { id: "google", nombre: "Google", clientes: 10, valor: 800 },
      { id: "instagram", nombre: "Instagram", clientes: 40, valor: 300 },
    ];
    expect(ordenarCanales(c, "clientes").map((x) => x.id)).toEqual(["instagram", "google", "sin_dato"]);
    expect(ordenarCanales(c, "valor").map((x) => x.id)).toEqual(["google", "instagram", "sin_dato"]);
    expect(ordenarCanales(c, "clientes")[0].parte).toBeCloseTo(0.4);
  });
});

it("pagos de una deuda: en orden y sin los que se deshicieron", async () => {
  const { pagosDeDeuda } = await import("./clientes-vista");
  expect(
    pagosDeDeuda([
      { amount: 25000, method: "cash", collected_at: "2026-12-31T12:00:00Z", reverses_id: null, reversed_at: null },
      { amount: 10000, method: "transfer", collected_at: "2026-12-19T12:00:00Z", reverses_id: null, reversed_at: null },
      { amount: 5000, method: "cash", collected_at: "2026-12-20T12:00:00Z", reverses_id: null, reversed_at: "2026-12-21T12:00:00Z" },
      { amount: -5000, method: "cash", collected_at: "2026-12-21T12:00:00Z", reverses_id: "x", reversed_at: null },
    ]).map((p) => [p.monto, p.medio]),
  ).toEqual([[10000, "transfer"], [25000, "cash"]]);
  expect(pagosDeDeuda(undefined)).toEqual([]);
});
