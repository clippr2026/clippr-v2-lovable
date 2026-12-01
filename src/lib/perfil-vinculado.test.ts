import { describe, expect, it } from "vitest";
import { perfilVinculado } from "./perfil-vinculado";

describe("perfil ligado a la cuenta", () => {
  it("la persona dueña conserva su perfil aunque su fila de equipo esté suspendida", () => {
    expect(perfilVinculado({ role: "admin_general", professional_id: "alan" }, false, true, null)).toBe("alan");
    expect(perfilVinculado({ role: "admin_general", professional_id: null }, false, true, "alan")).toBe("alan");
  });
  it("un acceso retirado queda sin perfil", () => {
    expect(perfilVinculado({ role: "profesional", professional_id: "x" }, false, false, "x")).toBeNull();
  });
  it("un acceso activo usa el suyo", () => {
    expect(perfilVinculado({ role: "profesional", professional_id: "x" }, true, false, "viejo")).toBe("x");
    expect(perfilVinculado({ role: "profesional", professional_id: null }, true, false, "viejo")).toBe("viejo");
    expect(perfilVinculado({ role: "admin_local", professional_id: null }, true, false, "viejo")).toBeNull();
  });
  it("sin fila de equipo vale el del perfil", () => {
    expect(perfilVinculado(null, false, true, "alan")).toBe("alan");
  });
});
