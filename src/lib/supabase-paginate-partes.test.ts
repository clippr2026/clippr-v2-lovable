import { describe, expect, it } from "vitest";
import { leerPorIds, leerTodo } from "@/lib/supabase-paginate";

// Una base que, como la real, nunca devuelve más de 1.000 filas por pedido.
const base = (total: number) => {
  const filas = Array.from({ length: total }, (_, i) => ({ id: i }));
  return () => ({ range: async (a: number, b: number) => ({ data: filas.slice(a, Math.min(b + 1, a + 1000)), error: null }) });
};

describe("Lecturas de más de 1.000 filas", () => {
  it.each([0, 640, 1000, 1001, 2350])("trae las %i filas, sin repetir", async (n) => {
    const { data } = await leerTodo(base(n));
    expect(new Set(data!.map((f: any) => f.id)).size).toBe(n);
    expect(data).toHaveLength(n);
  });
  it("si una parte falla devuelve el error original, nunca una lista a medias", async () => {
    const error = { code: "42703", message: "no existe la columna" };
    const r = await leerTodo(() => ({ range: async (a: number) => (a === 0 ? { data: Array(1000).fill({}), error: null } : { data: null, error }) }));
    expect(r).toEqual({ data: null, error });
  });
  it("por ids: los pide en tandas y junta todo", async () => {
    const ids = Array.from({ length: 1250 }, (_, i) => `v${i}`);
    const tandas: number[] = [];
    const r = await leerPorIds(ids, async (t) => (tandas.push(t.length), { data: t.map((id) => ({ id })), error: null }));
    expect(tandas).toEqual([300, 300, 300, 300, 50]);
    expect(r.data!.map((f: any) => f.id)).toEqual(ids);
  });
});
