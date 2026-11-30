import { describe, expect, it } from "vitest";
import { resumenProfesional, type ProfesionalDelServicio } from "./resumen-servicio";

const base: ProfesionalDelServicio = { offers: true, generates: true, ownPrice: false, ownComm: false, commMode: "percent", commValue: "" };

describe("resumen del profesional en un servicio", () => {
  it("muestra precio y comisión que le corresponden", () => {
    expect(resumenProfesional(base, "45%")).toBe("Precio general · Comisión 45%");
    expect(resumenProfesional({ ...base, ownPrice: true, generates: false }, "45%")).toBe("Precio propio · Sin comisión");
    expect(resumenProfesional({ ...base, ownComm: true, commMode: "fixed", commValue: "5000" }, "45%")).toBe("Precio general · Comisión $5000");
  });

  it("avisa si falta la comisión o si no hace el servicio", () => {
    expect(resumenProfesional(base, "")).toBe("Precio general · Comisión sin cargar");
    expect(resumenProfesional({ ...base, offers: false }, "45%")).toBe("No lo hace");
  });
});
