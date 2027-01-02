import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { comisionEstimada } from "./embajador";

describe("simulador de Recomendá y ganá", () => {
  it("calcula igual que el servidor: sobre el importe sin IVA", () => {
    expect(comisionEstimada(1, 34900, 10, 21)).toBe(2884.3);
    expect(comisionEstimada(5, 34900, 10, 0)).toBe(17450);
    expect(comisionEstimada(5, 34900, 20, 21)).toBe(28842.98);
  });
});
