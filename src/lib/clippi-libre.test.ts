import { describe, expect, it } from "vitest";
import { lugarLibre } from "./clippi-libre";

const ancho = 390;
const alto = 800;
const preferido = { x: 330, y: 672 };

describe("lugarLibre", () => {
  it("se queda en su lugar si está libre", () => {
    expect(lugarLibre(preferido, ancho, alto, () => false)).toEqual(preferido);
  });

  it("sube por el mismo borde cuando algo lo ocupa", () => {
    const ocupado = (p: { x: number; y: number }) => p.x > 300 && p.y >= 600;
    const p = lugarLibre(preferido, ancho, alto, ocupado);
    expect(p.x).toBeGreaterThan(300);
    expect(p.y).toBeLessThan(600);
  });

  it("pasa al borde izquierdo si el derecho está todo ocupado", () => {
    const p = lugarLibre(preferido, ancho, alto, (q) => q.x > 100);
    expect(p.x).toBe(8);
  });

  it("nunca pasa por el encabezado ni por la barra de abajo", () => {
    const visto: number[] = [];
    lugarLibre(preferido, ancho, alto, (q) => (visto.push(q.y), true));
    // El primero es el lugar de siempre; los demás candidatos quedan entre el encabezado y la barra.
    const candidatos = visto.slice(1);
    expect(Math.min(...candidatos)).toBeGreaterThanOrEqual(96);
    expect(Math.max(...candidatos)).toBeLessThanOrEqual(alto - 48 - 84);
  });

  it("si no hay lugar libre queda en el preferido", () => {
    expect(lugarLibre(preferido, ancho, alto, () => true)).toEqual(preferido);
  });
});
