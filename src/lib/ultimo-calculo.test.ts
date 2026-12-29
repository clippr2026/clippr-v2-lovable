import { afterEach, describe, expect, it, vi } from "vitest";
import { borrarUltimos, guardarUltimo, leerUltimo } from "./ultimo-calculo";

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
  it("al cerrar sesión borra solo lo guardado por los cálculos", () => {
    const datos: Record<string, string> = {};
    Object.defineProperties(datos, {
      getItem: { value: (k: string) => datos[k] ?? null },
      setItem: { value: (k: string, v: string) => void (datos[k] = v) },
      removeItem: { value: (k: string) => void delete datos[k] },
    });
    vi.stubGlobal("localStorage", datos);
    guardarUltimo("u1|b1", 1);
    guardarUltimo("u2|b1", 2);
    datos.clippr_theme = "dark";
    borrarUltimos();
    expect(Object.keys(datos)).toEqual(["clippr_theme"]);
  });
  it("sin almacenamiento no rompe", () => {
    expect(() => borrarUltimos()).not.toThrow();
    vi.stubGlobal("localStorage", undefined);
    expect(() => guardarUltimo("x", 1)).not.toThrow();
    expect(leerUltimo("x")).toBeUndefined();
  });
});
