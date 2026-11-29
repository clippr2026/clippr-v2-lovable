import { describe, expect, it } from "vitest";
import { hexAHsl, hslAHex } from "./color-hsl";

describe("color-hsl", () => {
  it("convierte colores conocidos", () => {
    expect(hexAHsl("#ff0000")).toEqual({ h: 0, s: 100, l: 50 });
    expect(hslAHex({ h: 120, s: 100, l: 50 })).toBe("#00ff00");
    expect(hslAHex({ h: 240, s: 100, l: 50 })).toBe("#0000ff");
  });

  it("blanco, negro y gris no tienen tono", () => {
    expect(hexAHsl("#ffffff")).toEqual({ h: 0, s: 0, l: 100 });
    expect(hexAHsl("#000000")).toEqual({ h: 0, s: 0, l: 0 });
    expect(hslAHex({ h: 200, s: 0, l: 0 })).toBe("#000000");
  });

  it("ida y vuelta queda prácticamente igual", () => {
    const original = "#7c3aed";
    const vuelta = hslAHex(hexAHsl(original)!);
    const canales = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
    canales(vuelta).forEach((c, i) => expect(Math.abs(c - canales(original)[i])).toBeLessThanOrEqual(2));
  });

  it("rechaza códigos incompletos", () => {
    expect(hexAHsl("#fff")).toBeNull();
    expect(hexAHsl("violeta")).toBeNull();
  });
});
