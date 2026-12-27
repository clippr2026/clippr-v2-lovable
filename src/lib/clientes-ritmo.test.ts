import { expect, it } from "vitest";
import { diasDelMotivo, precisarGrupo } from "./clientes-ritmo";

it("separa a los de más de 30 días en +1 mes (31 a 60) y +2 meses (61 o más)", () => {
  expect([30.5, 31, "42.0", 60, 60.4].map((d) => precisarGrupo("dos_meses", d))).toEqual(Array(5).fill("mas_un_mes"));
  expect([60.5, 61, "92"].map((d) => precisarGrupo("dos_meses", d))).toEqual(Array(3).fill("dos_meses"));
});

it("no toca los otros grupos ni adivina sin frecuencia", () => {
  expect(precisarGrupo("en_riesgo", 45)).toBe("en_riesgo");
  expect(precisarGrupo("mensual", 28)).toBe("mensual");
  expect(precisarGrupo("dos_meses", null)).toBe("dos_meses");
});

it("lee los días del historial de clasificación", () => {
  expect(diasDelMotivo("Volvió: cada 42 días")).toBe(42);
  expect(diasDelMotivo("Primera visita")).toBeNull();
});
