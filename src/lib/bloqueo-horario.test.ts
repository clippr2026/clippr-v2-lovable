import { describe, expect, it } from "vitest";
import { mensajeErrorBloqueo } from "./bloqueo-horario";

describe("mensajeErrorBloqueo", () => {
  it("avisa cuando el horario ya estaba bloqueado u ocupado", () => {
    expect(mensajeErrorBloqueo({ code: "23P01", message: "conflicting key value violates exclusion constraint" })).toContain("ya está bloqueado");
    expect(mensajeErrorBloqueo({ message: "appointments_no_overlap" })).toContain("ya está bloqueado");
  });
  it("usa el mensaje general para cualquier otro error", () => {
    expect(mensajeErrorBloqueo({ code: "42501", message: "permission denied" })).toBe("No se pudo bloquear el horario. Probá de nuevo.");
    expect(mensajeErrorBloqueo(null)).toBe("No se pudo bloquear el horario. Probá de nuevo.");
  });
});
