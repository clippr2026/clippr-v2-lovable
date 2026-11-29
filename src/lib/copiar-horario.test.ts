import { describe, expect, it } from "vitest";
import { copiarHorario } from "./copiar-horario";

const dia = (name: string, extra = {}) => ({ name, open: "11:00", close: "20:00", breakStart: "", breakEnd: "", enabled: true, ...extra });

describe("copiarHorario", () => {
  const dias = [
    dia("Lunes", { open: "10:00", close: "18:00", breakStart: "13:00", breakEnd: "14:00" }),
    dia("Martes"),
    dia("Domingo", { enabled: false }),
  ];

  it("copia horario y descanso solo a los días elegidos y los deja abiertos", () => {
    const r = copiarHorario(dias, 0, [2]);
    expect(r[2]).toEqual({ name: "Domingo", open: "10:00", close: "18:00", breakStart: "13:00", breakEnd: "14:00", enabled: true });
    expect(r[1]).toBe(dias[1]);
    expect(r[0]).toBe(dias[0]);
  });

  it("copiar un día sin descanso quita el descanso del destino", () => {
    expect(copiarHorario(dias, 1, [0])[0]).toMatchObject({ open: "11:00", close: "20:00", breakStart: "", breakEnd: "" });
  });
});
