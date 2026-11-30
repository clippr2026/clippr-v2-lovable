import { describe, expect, it } from "vitest";
import { atiende, esPerfilApagado, perfilAnterior, personaConCorreo } from "./atiende-clientes";

const ana = { auth_user_id: "u1", employee_id: null, email: "Ana@x.test" };
const fichas = [
  { id: "f1", user_id: "u1", is_active: false },
  { id: "f2", user_id: null, is_active: false },
];

describe("atiende clientes", () => {
  it("está encendido solo con un perfil vinculado que existe", () => {
    expect(atiende(ana, fichas)).toBe(false);
    expect(atiende({ ...ana, employee_id: "f1" }, fichas)).toBe(true);
    expect(atiende({ ...ana, employee_id: "borrado" }, fichas)).toBe(false);
  });
  it("recupera el perfil anterior y no lo muestra aparte", () => {
    expect(perfilAnterior(ana, fichas, [ana])?.id).toBe("f1");
    expect(esPerfilApagado(fichas[0], [ana])).toBe(true);
    expect(esPerfilApagado(fichas[1], [ana])).toBe(false);
    expect(esPerfilApagado({ ...fichas[0], is_active: true }, [ana])).toBe(false);
  });
  it("detecta a quien ya está en el equipo", () => {
    expect(personaConCorreo([ana], " ana@x.test ")).toBe(ana);
    expect(personaConCorreo([ana], "")).toBeNull();
  });
});
