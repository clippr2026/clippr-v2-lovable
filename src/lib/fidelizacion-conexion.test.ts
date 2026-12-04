import { describe, expect, it, vi } from "vitest";

// El cliente de Supabase necesita su propio `this` en rpc: si se pierde, todas las llamadas fallan
// antes de llegar al servidor (pasó con «No se pudo cargar la fidelización»).
vi.mock("@/hooks/use-auth", () => ({ sucursalActiva: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const cliente = {
    url: "https://ejemplo",
    rpc(this: { url?: string }, fn: string, args: Record<string, unknown>) {
      if (!this?.url) throw new TypeError("rpc sin cliente");
      return Promise.resolve({ data: { fn, args }, error: null });
    },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  };
  return { supabase: cliente };
});

describe("fidelización: llamadas a la base", () => {
  it("cargarPrograma llega al servidor con el cliente bien enlazado", async () => {
    const { cargarPrograma } = await import("./fidelizacion");
    await expect(cargarPrograma("negocio-1", null)).resolves.toEqual({ fn: "fidelizacion_programa", args: { p_business: "negocio-1", p_branch: null } });
  });
  it("canjear manda la recompensa y el cobro", async () => {
    const { canjearRecompensa } = await import("./fidelizacion");
    await expect(canjearRecompensa("r1", "p1")).resolves.toEqual({ fn: "fidelizacion_canjear", args: { p_recompensa: "r1", p_payment: "p1" } });
  });
});
