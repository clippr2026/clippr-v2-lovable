import { beforeEach, describe, expect, it, vi } from "vitest";

const consultas: { tabla: string; filtros: string[] }[] = [];
vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabla: string) => {
    const c = { tabla, filtros: [] as string[] };
    consultas.push(c);
    const q: any = new Proxy({}, { get: (_, k: string) => {
      if (k === "then") return (ok: (v: unknown) => void) => ok({ data: [], error: null });
      return (...a: unknown[]) => { if (k === "eq") c.filtros.push(`${a[0]}=${a[1]}`); return q; };
    } });
    return q;
  };
  return { supabase: { from: consulta, rpc: consulta } };
});
vi.mock("@/lib/caja-cierre", () => ({ findAllPendingCierres: async () => [] }));
const fichajes = vi.fn(async () => ({ pendientesDetalle: [] }));
vi.mock("@/lib/fichaje", () => ({ getTodayFichajeSummary: fichajes }));

const { cargarActividad, cargarImportantes } = await import("./notificaciones");

const ctx = { businessId: "n", branchId: "b", esDueno: false, puede: (p: string) => p === "profesionales" };

describe("campanita de un profesional", () => {
  beforeEach(() => { consultas.length = 0; fichajes.mockClear(); });

  it("tiene una sola lista con todo lo suyo y nada del equipo", async () => {
    await cargarImportantes({ ...ctx, soloDe: "yo" });
    expect([...new Set(consultas.map((c) => c.tabla))].sort()).toEqual(["appointments", "clippr_avisos", "my_reviews_detail", "professional_advances", "settlement_runs"]);
    expect(fichajes).not.toHaveBeenCalled();
  });

  it("en actividad todo sale filtrado por su perfil", async () => {
    await cargarActividad({ ...ctx, soloDe: "yo" });
    const datos = consultas;
    expect(datos.map((c) => c.tabla).sort()).toEqual(["appointments", "appointments", "clippr_avisos", "professional_advances", "settlement_runs"]);
    for (const c of datos) expect(c.filtros.join()).toMatch(/(employee_id|professional_id)=yo/);
  });

  it("sin perfil vinculado no ve lo de otras personas", async () => {
    await cargarActividad({ ...ctx, soloDe: "" });
    for (const c of consultas) expect(c.filtros.join()).toContain("00000000-0000-0000-0000-000000000000");
  });

  it("quien administra sigue viendo al equipo", async () => {
    await cargarImportantes({ ...ctx, esDueno: true, puede: () => true });
    expect(fichajes).toHaveBeenCalled();
  });
});
