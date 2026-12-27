import { expect, it } from "vitest";
import { pasosClientes, pasosEvolucion, pasosRendimiento } from "./estadisticas-explicacion";

const p = {
  turnos: 58,
  clientes: 43,
  nuevos: 7,
  recientes: 7,
  evaluables: 0,
  volvieron_negocio: 0,
  volvieron_propio: 0,
  una: 13,
  dos: 5,
  tres_mas: 25,
  cancelados: 7,
  no_asistieron: 1,
  min_disponible: 4620,
  min_agendado: 3690,
  min_atendido: 3570,
};
const ej = (ps: Array<{ clave: string; ejemplo?: string | null }>, c: string) =>
  ps.find((x) => x.clave === c)?.ejemplo;
const medible = { midenNuevos: true, desdeNuevos: null };

it("ejemplos con los números reales", () => {
  expect(ej(pasosClientes(p, medible), "recurrentes")).toBe(
    "de 43 clientes que atendiste, 30 ya habían venido con vos. Eso representa un 70%.",
  );
  expect(ej(pasosClientes(p, medible), "nuevos")).toBe(
    "de 43 clientes que atendiste, 7 vinieron por primera vez.",
  );
  const regreso = { nuevos: 17, evaluables: 10, volvieron: 1, en_plazo: 7, desde: "2026-11-10" };
  expect(ej(pasosClientes(p, medible, regreso), "retencion")).toBe(
    "de 10 clientes nuevos, 1 volvió con vos.",
  );
  expect(ej(pasosClientes(p, medible, { ...regreso, evaluables: 0, volvieron: 0 }), "retencion")).toBeNull();
  expect(ej(pasosRendimiento(p, 15), "inasistencias")).toBe(
    "en 1 turno el cliente no se presentó.",
  );
});

it("sin datos no inventa un ejemplo", () => {
  expect(ej(pasosClientes(p, { midenNuevos: false, desdeNuevos: "10 feb" }), "nuevos")).toBeNull();
  expect(
    ej(pasosClientes(p, { midenNuevos: false, desdeNuevos: "10 feb" }), "retencion"),
  ).toBeNull();
  expect(ej(pasosRendimiento({ ...p, min_disponible: 0 }, null), "ocupacion")).toBeNull();
  expect(ej(pasosEvolucion([]), "meses")).toBeNull();
});
