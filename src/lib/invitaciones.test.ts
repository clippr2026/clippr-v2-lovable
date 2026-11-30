import { describe, expect, it } from "vitest";
import { codigoDeCuenta, debeAceptarSola, marcarParaAceptar, codigoDeTexto, enlaceInvitacion, errorInvitacion, invitacionRecordada, olvidarInvitacion, recordarInvitacion, limpiarCodigo, mostrarCodigo, tiempoRestante } from "./invitaciones";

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
  it("no convierte un texto pegado en un código", () => {
    expect(codigoDeTexto("Adaptar también la sección «Unirme»")).toBeNull();
    expect(codigoDeTexto("Adaptartambien")).toBeNull();
    expect(codigoDeTexto("ABCDE 23456")).toBe("ABCDE23456");
  });
  it("envía sola la solicitud a quien vino a aceptarla", () => {
    const datos = new Map<string, string>();
    const a = { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v), removeItem: (k: string) => void datos.delete(k) };
    expect(debeAceptarSola("ABCDE23456", {}, a)).toBe(false);
    expect(debeAceptarSola("ABCDE23456", { invitacion: "ABCDE23456" }, a)).toBe(true);
    expect(codigoDeCuenta({ invitacion: "cualquier cosa" })).toBeNull();
    marcarParaAceptar("ABCDE23456", a);
    expect(debeAceptarSola("ABCDE23456", {}, a)).toBe(true);
    olvidarInvitacion(a);
    expect(debeAceptarSola("ABCDE23456", {}, a)).toBe(false);
  });
  it("recuerda la invitación durante el registro", () => {
    const datos = new Map<string, string>();
    const a = { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v), removeItem: (k: string) => void datos.delete(k) };
    recordarInvitacion("ABCDE23456", a, 1000);
    expect(invitacionRecordada(a, 2000)).toBe("ABCDE23456");
    expect(invitacionRecordada(a, 1000 + 25 * 3600 * 1000)).toBeNull();
    olvidarInvitacion(a);
    expect(invitacionRecordada(a, 2000)).toBeNull();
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
