import { describe, expect, it } from "vitest";
import { ENTRY_EFFECTS, efectoLabel, efectosElegibles, normalizeEntryEffect } from "@/components/entry-effects";

describe("animación de entrada", () => {
  it("ofrece solo los efectos vigentes", () => {
    expect(efectosElegibles("neon", "neon").map(efectoLabel)).toEqual([
      "Sin efecto", "Aparición suave", "Zoom", "Deslizar", "Enfoque", "Pulso de luz", "Neón", "Flotar", "Cortina",
    ]);
  });

  it("conserva el efecto retirado que el negocio ya tenía, aunque esté probando otro", () => {
    expect(efectosElegibles("rebote", "rebote").at(-1)).toBe("rebote");
    expect(efectosElegibles("zoom", "giro").at(-1)).toBe("giro");
    expect(efectosElegibles("rebote", "rebote")).toHaveLength(10);
  });

  it("los retirados siguen siendo válidos en la página pública", () => {
    for (const e of ENTRY_EFFECTS) expect(normalizeEntryEffect(e.key)).toBe(e.key);
  });
});
