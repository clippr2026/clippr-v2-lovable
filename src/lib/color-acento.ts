// Color de acento (botones, «Efectivo», estados) de la página pública. Si el negocio o la sucursal eligió un color
// principal pero no guardó un acento, el acento sale de ese color (más claro), no del dorado de fábrica:
// así «Violeta» no termina con botones amarillos.
function aclarar(hex: string, cantidad: number): string {
  const h = hex.replace("#", "");
  return (
    "#" +
    [0, 2, 4]
      .map((i) => {
        const c = parseInt(h.slice(i, i + 2), 16);
        return Math.round(c + (255 - c) * cantidad).toString(16).padStart(2, "0");
      })
      .join("")
  );
}

const HEX = /^#([0-9a-fA-F]{6})$/;

export function acentoPublico(
  colores: { primary?: string | null; secondary?: string | null; accent?: string | null } | null | undefined,
  respaldo?: string | null,
): string {
  if (colores?.accent && HEX.test(colores.accent)) return colores.accent;
  const base = [colores?.primary, colores?.secondary].find((c) => c && HEX.test(c));
  if (base) return aclarar(base, 0.35);
  return respaldo || "#a78bfa";
}
