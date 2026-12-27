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

it("nuevos que volvieron: de los últimos 90 días, con casos suficientes y la sucursal ya medible", () => {
  const base = { nuevos: 255, evaluables: 200, volvieron: 33, en_plazo: 55, desde: "2026-11-10" };
  expect(textoRegreso(base, "2026-12-27")).toEqual({ valor: "17%", detalle: "33 de 200 nuevos en los últimos 90 días · 55 todavía no cuentan" });
  expect(textoRegreso({ ...base, en_plazo: 0 }, "2026-12-27").detalle).toBe("33 de 200 nuevos en los últimos 90 días");
  expect(textoRegreso({ ...base, evaluables: 4, volvieron: 2 }, "2026-12-27").valor).toBe("—");
  expect(textoRegreso({ nuevos: 0, evaluables: 0, volvieron: 0, en_plazo: 0, desde: "2027-02-10" }, "2026-12-27").detalle).toBe(
    "Se empieza a medir el 10/02/2027",
  );
});
