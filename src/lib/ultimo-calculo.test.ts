import { afterEach, describe, expect, it, vi } from "vitest";
import { guardarUltimo, leerUltimo } from "./ultimo-calculo";

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("último cálculo guardado", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it("devuelve lo guardado con la misma clave y vence a los 7 días", () => {
    vi.stubGlobal("localStorage", memoria());
    vi.useFakeTimers();
    guardarUltimo("u1|b1|2026-12", { facturacion: 10 });
    expect(leerUltimo("u1|b1|2026-12")).toEqual({ facturacion: 10 });
    expect(leerUltimo("u2|b1|2026-12")).toBeUndefined();
    vi.advanceTimersByTime(8 * 24 * 3600 * 1000);
    expect(leerUltimo("u1|b1|2026-12")).toBeUndefined();
  });
  it("sin almacenamiento no rompe", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => guardarUltimo("x", 1)).not.toThrow();
    expect(leerUltimo("x")).toBeUndefined();
  });
});
