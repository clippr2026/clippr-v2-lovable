import { describe, expect, it } from "vitest";
import { avisoTurnoCaido, decisionLista } from "./sena-al-cancelar";

describe("seña por revisar al cancelar el turno", () => {
  it("rechazar o dejar para después no piden importe", () => {
    expect(decisionLista({ tipo: "rechazar" })).toBe(true);
    expect(decisionLista({ tipo: "despues" })).toBe(true);
  });
  it("aceptarla exige el importe y, para devolver desde la caja, el medio", () => {
    expect(decisionLista({ tipo: "retener", importe: 0 })).toBe(false);
    expect(decisionLista({ tipo: "retener", importe: 40000 })).toBe(true);
    const devolucion = { motivo: "x", origen: "caja" as const, medio: null };
    expect(decisionLista({ tipo: "devolver", importe: 40000, devolucion })).toBe(false);
    expect(decisionLista({ tipo: "devolver", importe: 40000, devolucion: { ...devolucion, medio: "cuenta" } })).toBe(true);
    expect(decisionLista({ tipo: "devolver", importe: 40000, devolucion: { ...devolucion, origen: "otros" } })).toBe(true);
  });
  it("el aviso aparece solo si el turno ya no sigue en pie", () => {
    expect(avisoTurnoCaido("cancelled")).toBe("Turno cancelado");
    expect(avisoTurnoCaido("no_show")).toBe("No asistió");
    expect(avisoTurnoCaido("confirmed")).toBeNull();
  });
});
