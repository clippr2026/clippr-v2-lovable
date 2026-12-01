import { describe, expect, it } from "vitest";
import { enlacePerfil } from "./enlace-perfil";

describe("enlace al perfil", () => {
  it("abre la reserva en ese profesional y su sucursal", () => {
    expect(enlacePerfil("https://myclippr.com", "auro-stylo", "p1", "s1")).toBe("https://myclippr.com/reservar/auro-stylo?perfil=p1&sucursal=s1");
    expect(enlacePerfil("https://myclippr.com", "auro-stylo", "p1")).toBe("https://myclippr.com/reservar/auro-stylo?perfil=p1");
  });
});
