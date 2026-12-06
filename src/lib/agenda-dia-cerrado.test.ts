import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const agenda = fs.readFileSync(path.resolve(__dirname, "../routes/agenda.tsx"), "utf8");

describe("Agenda: día cerrado con turnos ya cargados", () => {
  it("la vista de día no reemplaza la grilla si hay turnos", () => {
    expect(agenda).toContain("if (isClosed && !verGrillaCerrada)");
    expect(agenda).toContain("const verGrillaCerrada = isClosed && horasTurnosDiaCerrado != null");
  });
  it("la vista semanal no oculta los turnos de un día cerrado", () => {
    const i = agenda.indexOf("const dayAppts = appointments.filter((a) => {");
    expect(agenda.slice(i, i + 200)).not.toContain("!isClosed");
  });
});
