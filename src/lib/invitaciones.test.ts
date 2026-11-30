import { describe, expect, it } from "vitest";
import { codigoDeTexto, enlaceInvitacion, errorInvitacion, limpiarCodigo, mostrarCodigo, tiempoRestante } from "./invitaciones";

describe("invitaciones", () => {
  it("arma el enlace y el código", () => {
    expect(enlaceInvitacion("https://myclippr.com", "ABCDE23456")).toBe("https://myclippr.com/unirme?c=ABCDE23456");
    expect(mostrarCodigo("ABCDE23456")).toBe("ABCDE-23456");
    expect(limpiarCodigo(" abcde-23456 ")).toBe("ABCDE23456");
  });
  it("lee el código de un enlace o de lo escrito", () => {
    expect(codigoDeTexto("https://myclippr.com/unirme?c=ABCDE23456")).toBe("ABCDE23456");
    expect(codigoDeTexto("Sumate: https://myclippr.com/unirme?c=abcde23456 (30 minutos)")).toBe("ABCDE23456");
    expect(codigoDeTexto("abcde-23456")).toBe("ABCDE23456");
    expect(codigoDeTexto("https://otro.com/pago")).toBeNull();
    expect(codigoDeTexto("ABC")).toBeNull();
  });
  it("cuenta el tiempo que queda", () => {
    const ahora = Date.parse("2026-01-01T10:00:00Z");
    expect(tiempoRestante("2026-01-01T10:29:05Z", ahora)).toBe("29:05");
    expect(tiempoRestante("2026-01-01T10:00:00Z", ahora)).toBeNull();
  });
  it("traduce los errores de la base", () => {
    expect(errorInvitacion("ERROR: ya_sos_parte")).toContain("ya es parte");
    expect(errorInvitacion("otra cosa")).toContain("Probá de nuevo");
  });
});
