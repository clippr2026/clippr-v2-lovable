import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { deEstado, situacion, type NuevoRetorno } from "./retorno-lista";

const c = (o: Partial<NuevoRetorno>): NuevoRetorno => ({
  client_id: o.nombre ?? "x", nombre: "x", telefono: null, primera_visita: "2026-11-11", volvio_el: null, proximo_turno: null, estado: "no_volvio", ...o,
});

it("primero los que siguen sin volver ni tener turno, del más viejo al más nuevo", () => {
  const lista = [
    c({ nombre: "turno", proximo_turno: "2027-01-02T13:00:00Z" }),
    c({ nombre: "nuevo", primera_visita: "2026-11-14" }),
    c({ nombre: "viejo" }),
    c({ nombre: "otro", estado: "volvio" }),
  ];
  expect(deEstado(lista, "no_volvio").map((x) => x.nombre)).toEqual(["viejo", "nuevo", "turno"]);
});

it("avisa si ya volvió o tiene turno, con el día de Argentina", () => {
  expect(situacion(c({ volvio_el: "2027-01-05", proximo_turno: "2027-01-10T01:00:00Z" }))).toEqual([
    "Primera visita: 11/11",
    "Volvió después del plazo: 5/1",
    "Tiene turno: 9/1",
  ]);
});

it("el listado usa las mismas reglas que el porcentaje", () => {
  const reglas = (archivo: string) => {
    const sql = readFileSync(`supabase/migrations/${archivo}`, "utf8");
    const desde = sql.indexOf("  with tz as (");
    return sql.slice(desde, sql.indexOf("  n as (", desde));
  };
  const detalle = reglas("20261231010000_clientes_regreso_detalle.sql");
  expect(detalle.length).toBeGreaterThan(500);
  expect(detalle).toBe(reglas("20261227080000_retorno_45_dias.sql"));
});
