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

  it("en importantes solo ve sus reseñas", async () => {
    await cargarImportantes({ ...ctx, soloDe: "yo" });
    expect(consultas.map((c) => c.tabla)).toEqual(["my_reviews_detail"]);
    expect(fichajes).not.toHaveBeenCalled();
  });

  it("en actividad todo sale filtrado por su perfil", async () => {
    await cargarActividad({ ...ctx, soloDe: "yo" });
    const datos = consultas.filter((c) => c.tabla !== "employees");
    expect(datos.map((c) => c.tabla).sort()).toEqual(["appointments", "appointments", "settlement_runs", "work_sessions"]);
    for (const c of datos) expect(c.filtros.join()).toMatch(/(employee_id|professional_id)=yo/);
  });

  it("sin perfil vinculado no ve lo de otras personas", async () => {
    await cargarActividad({ ...ctx, soloDe: "" });
    for (const c of consultas.filter((c) => c.tabla !== "employees")) expect(c.filtros.join()).toContain("00000000-0000-0000-0000-000000000000");
  });

  it("quien administra sigue viendo al equipo", async () => {
    await cargarImportantes({ ...ctx, esDueno: true, puede: () => true });
    expect(fichajes).toHaveBeenCalled();
  });
});
