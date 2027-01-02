import { expect, it } from "vitest";
import { alquilerCorto, coincide, filtrosActivos, horarioCorto, lugarDe, oficiosDe, opcionesDe, pagoCorto, pasaAlquiler, pasaEmpleo, pasaProfesional, periodoDePrecio, SIN_FILTROS } from "./bolsa-publica";

it("acorta el pago, el precio y el horario sin perder datos", () => {
  expect(pagoCorto("Comisión del 50%")).toBe("Comisión 50%");
  expect(pagoCorto("Sueldo $600.000 + comisión 30%")).toBe("Sueldo $600.000 + comisión 30%");
  expect(alquilerCorto("$8.000 por día")).toBe("$8.000 / día");
  expect(alquilerCorto("$150.000")).toBe("$150.000");
  expect(horarioCorto("De lunes a sábado de 11 a 20hs")).toBe("Lun a sáb · 11 a 20 hs");
  expect(horarioCorto("Lunes a viernes")).toBe("Lun a vie");
  expect(horarioCorto("Sábados y domingos")).toBe("Sáb y dom");
  expect(horarioCorto("Horario a convenir")).toBe("Horario a convenir");
  expect(horarioCorto(null)).toBe("");
});

it("nombra la sucursal solo si hace falta", () => {
  expect(lugarDe("Auro", "Sucursal Monserrat", "Calle 1")).toBe("Auro · Monserrat");
  expect(lugarDe("Auro Recoleta", "Recoleta", "Calle 1")).toBe("Auro Recoleta");
  expect(lugarDe("Auro", null, "Calle 1")).toBe("Auro · Calle 1");
  expect(lugarDe("Auro", null, null)).toBe("Auro");
});

it("lee el período del texto del precio", () => {
  expect(periodoDePrecio("$40.000 por semana")).toBe("semana");
  expect(periodoDePrecio("$8.000 por dia")).toBe("dia");
  expect(periodoDePrecio("$150.000")).toBeNull();
  expect(periodoDePrecio(null)).toBeNull();
});

it("busca sin acentos ni mayúsculas, en cualquier orden", () => {
  expect(coincide("stylo BARBERO", ["Busco barbero", "Auro Stylo"])).toBe(true);
  expect(coincide("", ["x"])).toBe(true);
  expect(coincide("colorista", ["Busco barbero"])).toBe(false);
});

it("filtra cada categoría por lo suyo", () => {
  const e = { title: "Busco barbero", description: null, price: "Comisión del 50%" };
  expect(pasaEmpleo(e, { ...SIN_FILTROS, especialidad: "Barbería", pago: "comision" })).toBe(true);
  expect(pasaEmpleo(e, { ...SIN_FILTROS, pago: "sueldo" })).toBe(false);
  expect(pasaAlquiler({ price: "$150.000 por mes" }, { ...SIN_FILTROS, precioMax: "150000", periodo: "mes" })).toBe(true);
  expect(pasaAlquiler({ price: "$150.000 por mes" }, { ...SIN_FILTROS, precioMax: "100000" })).toBe(false);
  expect(pasaAlquiler({ price: null }, { ...SIN_FILTROS, precioMax: "100000" })).toBe(false);
  expect(pasaProfesional({ specialties: ["Degradé"], experience_since: "2015-01-01" }, { ...SIN_FILTROS, especialidad: "degrade", experiencia: 5 })).toBe(true);
  expect(pasaProfesional({ specialties: null, experience_since: null }, { ...SIN_FILTROS, experiencia: 1 })).toBe(false);
});

it("cuenta solo los filtros de la categoría y no repite especialidades", () => {
  const f = { ...SIN_FILTROS, km: 5, pago: "sueldo" as const, periodo: "mes" as const };
  expect([filtrosActivos(f, "empleos"), filtrosActivos(f, "alquileres"), filtrosActivos(f, "profesionales"), filtrosActivos(f, null)]).toEqual([2, 2, 1, 1]);
  expect(opcionesDe([["Color", "barba"], null, ["Barba", "color"]])).toEqual(["barba", "Color"]);
  expect(oficiosDe("Busco barbero y manicura")).toEqual(["Barbería", "Uñas"]);
  expect(oficiosDe("Especialista en Uñas")).toEqual(["Uñas"]);
  expect(oficiosDe("Busco personal", "buenas condiciones, algunas tardes")).toEqual([]);
});
