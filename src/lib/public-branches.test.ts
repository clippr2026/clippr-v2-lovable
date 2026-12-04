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

  it("las dos páginas públicas filtran las ocultas (y nunca quedan sin sucursales)", () => {
    for (const f of ["src/routes/negocio/$slug.tsx", "src/routes/reservar/$slug.tsx"]) {
      const src = readSrc(f);
      expect(src).toContain("hiddenPublicBranchIds");
      expect(src).toContain("visibleBranches.length > 0 ? visibleBranches : allBranches");
    }
  });

  it("'Mostrar en la página pública' está en Configuración → Página pública, para la sucursal elegida", () => {
    const pagina = readSrc("src/components/settings/branding-section.tsx");
    expect(pagina).toContain("Mostrar en la página pública");
    expect(pagina).toContain("<MostrarEnPagina businessId={businessId} branchId={activeBranchId} />");
    expect(readSrc("src/components/settings/sucursales-section.tsx")).not.toContain("Mostrar en la página pública");
  });
});
