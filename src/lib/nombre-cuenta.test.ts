import { describe, expect, it } from "vitest";
import { unificarNombre } from "./nombre-cuenta";

function falso(actual: string) {
  const hechos: unknown[] = [];
  const cliente = {
    auth: {
      getUser: async () => ({ data: { user: { id: "u", user_metadata: { full_name: actual } } }, error: null }),
      updateUser: async (x: unknown) => (hechos.push(x), { error: null }),
    },
    from: (tabla: string) => ({ update: (x: unknown) => ({ eq: async () => (hechos.push([tabla, x]), { error: null }) }) }),
  };
  return { cliente: cliente as never, hechos };
}

describe("unificarNombre", () => {
  it("deja el mismo nombre en la cuenta y en el perfil", async () => {
    const { cliente, hechos } = falso("Alan Melgar");
    expect(await unificarNombre(cliente, "u", " Maicol ")).toBe(true);
    expect(hechos).toEqual([{ data: { full_name: "Maicol" } }, ["profiles", { full_name: "Maicol" }]]);
  });
  it("no escribe si ya coincide, si está vacío o si es otra cuenta", async () => {
    const { cliente, hechos } = falso("Maicol");
    await unificarNombre(cliente, "u", "Maicol");
    await unificarNombre(cliente, "u", "  ");
    await unificarNombre(cliente, "otra", "Juan");
    expect(hechos).toEqual([]);
  });
});
