import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hiddenPublicBranchIds } from "./public-branches";

const readSrc = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");

describe("Sucursales ocultas en la página pública", () => {
  it("lee la lista de ids ocultos y tolera datos ausentes o raros", () => {
    expect(hiddenPublicBranchIds({ _publicHiddenBranches: ["a", "b"] })).toEqual(["a", "b"]);
    expect(hiddenPublicBranchIds({ _publicHiddenBranches: ["a", 3, null] })).toEqual(["a"]);
    expect(hiddenPublicBranchIds({})).toEqual([]);
    expect(hiddenPublicBranchIds(null)).toEqual([]);
  });

  it("ya no hay interruptor de sucursal oculta: una sucursal cerrada se marca con el modo mantenimiento", () => {
    expect(readSrc("src/components/settings/branding-section.tsx")).not.toContain("MostrarEnPagina");
    for (const f of ["src/routes/negocio/$slug.tsx", "src/routes/reservar/$slug.tsx"]) {
      const src = readSrc(f);
      expect(src).not.toContain("hiddenPublicBranchIds");
      expect(src).toContain("visibleBranches.length > 0 ? visibleBranches : allBranches");
    }
  });
});
