import { describe, expect, it } from "vitest";
import { condicionEnConflicto, condicionesAdicionales, condicionesSena, mensajeEnConflicto, mensajeAdicionalSena, plazoReservas, DEFAULT_SENAS_MESSAGE } from "./senas-default-message";

const L1 = "• La seña se descuenta del valor total del servicio.";

describe("Condiciones de la seña según Reglas de reservas", () => {
  it("1. cancelar y reprogramar sin límite", () => {
    expect(condicionesSena(0, 0)).toBe(
      [L1, "• Podés cancelar o reprogramar en cualquier momento antes de su inicio.", "• Si no asistís, el negocio puede retener la seña."].join("\n"),
    );
  });
  it("2. cancelar 2 h y reprogramar 4 h", () => {
    expect(condicionesSena(2, 4)).toBe(
      [
        L1,
        "• Podés cancelar hasta 2 horas antes.",
        "• Podés reprogramar hasta 4 horas antes.",
        "• Si cancelás fuera del plazo o no asistís, el negocio puede retener la seña.",
      ].join("\n"),
    );
  });
  it("3. cancelar sin límite y reprogramar 4 h", () => {
    expect(condicionesSena(0, 4)).toBe(
      [
        L1,
        "• Podés cancelar en cualquier momento antes de su inicio.",
        "• Podés reprogramar hasta 4 horas antes.",
        "• Si no asistís, el negocio puede retener la seña.",
      ].join("\n"),
    );
  });
  it("4. cancelar 2 h y reprogramar sin límite", () => {
    expect(condicionesSena(2, 0)).toBe(
      [
        L1,
        "• Podés cancelar hasta 2 horas antes.",
        "• Podés reprogramar en cualquier momento antes de su inicio.",
        "• Si cancelás fuera del plazo o no asistís, el negocio puede retener la seña.",
      ].join("\n"),
    );
  });
  it("5. cancelar y reprogramar 2 h", () => {
    expect(condicionesSena(2, 2)).toBe(
      [L1, "• Podés cancelar o reprogramar hasta 2 horas antes.", "• Si cancelás fuera del plazo o no asistís, el negocio puede retener la seña."].join("\n"),
    );
  });
  it("todas las combinaciones del selector: sin contradicciones", () => {
    const op = [0, 1, 2, 3, 4, 12, 24, 48];
    for (const c of op)
      for (const r of op) {
        const t = condicionesSena(c, r);
        expect(t).not.toMatch(/0 horas|NaN|undefined|hasta el horario/);
        if (c === r) expect(t).toContain("cancelar o reprogramar");
        else expect(t).toContain("• Podés reprogramar");
        if (c === 0) expect(t).not.toContain("fuera del plazo");
        else expect(t).toContain(`cancelar ${c === r ? "o reprogramar " : ""}hasta ${plazoReservas(c)} antes`);
      }
  });
  it("los plazos se nombran como en Reglas de reservas", () => {
    expect(plazoReservas(1)).toBe("1 hora");
    expect(plazoReservas(12)).toBe("12 horas");
    expect(plazoReservas(24)).toBe("1 día");
    expect(plazoReservas(48)).toBe("2 días");
    expect(plazoReservas(0)).toBe("Sin límite");
  });
  it("el texto por defecto de antes no se repite como mensaje adicional", () => {
    expect(mensajeAdicionalSena(DEFAULT_SENAS_MESSAGE)).toBe("");
    expect(mensajeAdicionalSena("¡Gracias!")).toBe("¡Gracias!");
  });
  it("las condiciones copiadas en el mensaje se sacan y lo personalizado se conserva", () => {
    const viejo = `${condicionesSena(2, 2)}\n\nTraé tu DNI.\n¡Te esperamos!`;
    expect(mensajeAdicionalSena(viejo)).toBe("Traé tu DNI.\n¡Te esperamos!");
    expect(mensajeAdicionalSena(condicionesSena(0, 4))).toBe("");
    expect(mensajeAdicionalSena("Llegá 5 minutos antes.")).toBe("Llegá 5 minutos antes.");
  });
});

describe("Condiciones adicionales del negocio", () => {
  it("una por renglón, sin viñetas ni vacíos", () => {
    expect(condicionesAdicionales(" • Una \n\n- Dos\nTres ")).toEqual(["Una", "Dos", "Tres"]);
    expect(condicionesAdicionales(null)).toEqual([]);
  });
  it.each([
    "La tolerancia de llegada tarde es de 10 minutos.",
    "Si llegás más de 15 minutos tarde, el turno puede cancelarse.",
    "Traé el pelo limpio y seco.",
    "Los menores tienen que venir acompañados.",
    "Llegá con 5 minutos de anticipación.",
    "No compartas tu contraseña.",
  ])("se acepta: %s", (l) => expect(condicionEnConflicto(l)).toBeNull());
  it.each([
    "Podés cancelar hasta 24 horas antes.",
    "La seña no se devuelve.",
    "La SEÑA es aparte del servicio",
    "No se puede reprogramar.",
    "Si no asistís pagás el total.",
    "Si faltás se cobra igual.",
    "Podés cancelar más tarde, hasta 1 hora antes.",
  ])("se rechaza porque pisa una regla automática: %s", (l) => expect(condicionEnConflicto(`Traé DNI.\n${l}`)).toBe(l));
  it("el mensaje puede nombrar la cancelación, pero no fijar otro plazo", () => {
    expect(mensajeEnConflicto("Si necesitás cancelar, escribinos. ¡Gracias!")).toBeNull();
    expect(mensajeEnConflicto("Cancelá 24 horas antes")).toBe("Cancelá 24 horas antes");
    expect(mensajeEnConflicto(DEFAULT_SENAS_MESSAGE)).toBeNull();
  });
});
