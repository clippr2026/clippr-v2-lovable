import { describe, expect, it } from "vitest";
import { condicionesSena, mensajeAdicionalSena, DEFAULT_SENAS_MESSAGE } from "./senas-default-message";

describe("Condiciones de la seña según Reglas de reservas", () => {
  it("usa los plazos configurados (no un número fijo)", () => {
    const t = condicionesSena(2, 2);
    expect(t).toContain("hasta 2 horas antes");
    expect(t).toContain("menos de 2 horas");
    expect(t).not.toContain("3 horas");
  });
  it("separa cancelar y reprogramar si los plazos difieren", () => {
    const t = condicionesSena(24, 2);
    expect(t).toContain("cancelar tu turno hasta 24 horas antes");
    expect(t).toContain("reprogramarlo hasta 2 horas antes");
  });
  it("el texto por defecto de antes no se repite como mensaje adicional", () => {
    expect(mensajeAdicionalSena(DEFAULT_SENAS_MESSAGE)).toBe("");
    expect(mensajeAdicionalSena("¡Gracias!")).toBe("¡Gracias!");
  });
  it("las condiciones copiadas en el mensaje se sacan y lo personalizado se conserva", () => {
    const viejo = `${condicionesSena(2, 2)}\n\nTraé tu DNI.\n¡Te esperamos!`;
    expect(mensajeAdicionalSena(viejo)).toBe("Traé tu DNI.\n¡Te esperamos!");
    expect(mensajeAdicionalSena(condicionesSena(2, 2))).toBe("");
    expect(mensajeAdicionalSena("Llegá 5 minutos antes.")).toBe("Llegá 5 minutos antes.");
  });
  it("retención según la política real y plazo cero", () => {
    expect(condicionesSena(2, 2)).toContain("el negocio puede retener la seña");
    expect(condicionesSena(0, 0)).toContain("hasta el horario del turno");
    expect(condicionesSena(0, 0)).toContain("Si no asistís al turno");
  });
});
