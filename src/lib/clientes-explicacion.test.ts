import { expect, it } from "vitest";
import { pasosClasificacion } from "./clientes-explicacion";

const ej = (clave: string, total: number | null, counts: Record<string, number>) =>
  pasosClasificacion(total, counts).find((p) => p.clave === clave)?.ejemplo;

it("explica cada grupo con los números de la sucursal", () => {
  expect(ej("semanal", 880, { semanal: 13 })).toBe(
    "de 880 clientes registrados, 13 vienen con ese ritmo.",
  );
  expect(ej("nuevo", 1200, { nuevo: 1 })).toBe("de 1.200 clientes registrados, 1 es nuevo.");
  expect(ej("sin_visitas", 880, { sin_visitas: 84 })).toBe(
    "de 880 clientes registrados, 84 no vinieron ni tienen turno.",
  );
});

it("sin clientes o mientras carga no inventa números", () => {
  expect(ej("nuevo", null, {})).toBeNull();
  expect(ej("nuevo", 0, {})).toBeNull();
  expect(pasosClasificacion(null, {})).toHaveLength(10);
});
