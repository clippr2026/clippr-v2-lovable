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
  expect(ej(pasosClientes(p, medible), "retencion")).toContain(
    "tus 7 clientes nuevos todavía están dentro de los 21 días",
  );
  expect(
    ej(
      pasosClientes({ ...p, nuevos: 17, evaluables: 10, volvieron_propio: 1 }, medible),
      "retencion",
    ),
  ).toBe(
    "10 clientes nuevos ya cumplieron los 21 días y 1 volvió con vos. Eso representa un 10%. Otros 7 todavía están en plazo.",
  );
  expect(
    ej(pasosClientes({ ...p, nuevos: 4, recientes: 1, evaluables: 3 }, medible), "retencion"),
  ).toBe(
    "3 clientes nuevos ya cumplieron los 21 días y ninguno volvió con vos. El porcentaje se calcula a partir de 5. Otro todavía está en plazo.",
  );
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
