import { describe, expect, it } from "vitest";
import { elegirComision, faltaCompletar, opcionComision, resumenProfesional, type ProfesionalDelServicio } from "./resumen-servicio";

const base: ProfesionalDelServicio = { offers: true, generates: true, ownPrice: false, ownComm: false, commMode: "percent", commValue: "" };

describe("resumen del profesional en un servicio", () => {
  it("muestra precio y comisión que le corresponden", () => {
    expect(resumenProfesional(base, "45%")).toBe("Precio general · Comisión 45%");
    expect(resumenProfesional({ ...base, ownPrice: true, generates: false }, "45%")).toBe("Precio personalizado · Sin comisión");
    expect(resumenProfesional({ ...base, ownComm: true, commMode: "fixed", commValue: "5000" }, "45%")).toBe("Precio general · Comisión $5.000");
  });

  it("avisa si falta la comisión o si no hace el servicio", () => {
    expect(resumenProfesional(base, "")).toBe("Precio general · Comisión sin cargar");
    expect(resumenProfesional({ ...base, offers: false }, "45%")).toBe("No lo hace");
  });

  it("cada configuración guardada se lee en una sola opción y elegirla de nuevo no cambia nada", () => {
    const casos = [
      [base, "servicio"],
      [{ ...base, ownComm: true, commValue: "50" }, "percent"],
      [{ ...base, ownComm: true, commMode: "fixed" as const, commValue: "5000" }, "fixed"],
      [{ ...base, generates: false }, "ninguna"],
    ] as const;
    for (const [d, o] of casos) {
      expect(opcionComision(d)).toBe(o);
      expect({ ...d, ...elegirComision(d, o) }).toEqual(d);
    }
  });

  it("un porcentaje no pasa a ser un importe y lo personalizado no queda vacío", () => {
    const pct = { ...base, ownComm: true, commValue: "50", price: "", effPrice: "" };
    expect(elegirComision(pct, "fixed")).toMatchObject({ commMode: "fixed", commValue: "" });
    expect(faltaCompletar(pct)).toBeNull();
    expect(faltaCompletar({ ...pct, commValue: "" })).toBe("el porcentaje de la comisión");
    expect(faltaCompletar({ ...pct, commValue: "150" })).toContain("100%");
    expect(faltaCompletar({ ...pct, ownPrice: true })).toBe("el precio personalizado");
    expect(faltaCompletar({ ...pct, commValue: "", offers: false })).toBeNull();
  });
});
