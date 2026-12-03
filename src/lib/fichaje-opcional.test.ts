import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sinFichajeDe } from "./fichaje-opcional";

describe("Fichaje obligatorio por profesional", () => {
  it("por defecto todos fichan; solo quedan exentos los marcados", () => {
    expect([...sinFichajeDe({})]).toEqual([]);
    expect([...sinFichajeDe({ _employeeSinFichaje: { a: true, b: false } })]).toEqual(["a"]);
    expect([...sinFichajeDe(null)]).toEqual([]);
  });
  it("el cobro, los pendientes de fichaje y el presentismo respetan la exención", () => {
    expect(readFileSync("src/lib/fichaje-cobro-gate.ts", "utf8")).toMatch(/getSinFichaje\(businessId\)\)\.has\(employeeId\)\) return;/);
    expect(readFileSync("src/lib/fichaje.ts", "utf8")).toMatch(/if \(!s && sinFichaje\.has\(e\.id\)\) continue;/);
    expect(readFileSync("src/lib/presentismo.ts", "utf8")).toMatch(/!sinFichaje\.has\(String\(r\.employee_id\)\)/);
  });
});
