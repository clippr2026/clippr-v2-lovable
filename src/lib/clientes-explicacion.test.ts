import { expect, it } from "vitest";
import { GRUPOS_CLIENTE, esFidelizado } from "@/components/clientes/grupo-cliente";
import { pasosClasificacion, textoRegreso } from "./clientes-explicacion";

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

it("total fidelizados: suma las seis frecuencias, sin en riesgo ni perdidos", () => {
  expect(GRUPOS_CLIENTE.map((g) => g.key).filter(esFidelizado)).toEqual(["semanal", "quincenal", "tres_semanas", "mensual", "mas_un_mes", "dos_meses"]);
});

it("sin clientes o mientras carga no inventa números", () => {
  expect(ej("nuevo", null, {})).toBeNull();
  expect(ej("nuevo", 0, {})).toBeNull();
  expect(pasosClasificacion(null, {})).toHaveLength(13);
});

it("nuevos que volvieron: porcentaje solo con casos suficientes y sucursal con 60 días de uso", () => {
  const base = { nuevos: 281, evaluables: 162, volvieron: 41, en_plazo: 119, desde: "2026-11-10" };
  expect(textoRegreso(base, "2026-12-26")).toEqual({ valor: "25%", detalle: "41 de 162 · 119 todavía en plazo" });
  expect(textoRegreso({ ...base, evaluables: 4, volvieron: 2 }, "2026-12-26").valor).toBe("—");
  expect(textoRegreso({ nuevos: 0, evaluables: 0, volvieron: 0, en_plazo: 0, desde: "2027-02-10" }, "2026-12-26").detalle).toBe(
    "Se empieza a medir el 10/02/2027",
  );
  // Hay nuevos, pero ninguno cumplió los 60 días: dice desde cuándo hay resultado.
  const sinCumplir = { nuevos: 255, evaluables: 0, volvieron: 0, en_plazo: 255, desde: "2026-11-10" };
  expect(textoRegreso(sinCumplir, "2026-12-27")).toEqual({ valor: "—", detalle: "255 en plazo para volver · Primer resultado desde el 09/01/2027" });
  expect(textoRegreso(sinCumplir, "2027-01-09").detalle).toBe("Todavía hay pocos casos · 255 todavía en plazo");
});
