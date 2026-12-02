import { TAMANO_BURBUJA, type Punto } from "@/lib/clippi-burbuja";

const MARGEN = 8;
const LIBRE_ARRIBA = 96;
const LIBRE_ABAJO = 84;
const PASO = 56;

/** Elementos con los que se interactúa: la burbuja no debe quedar encima de ninguno. */
const INTERACTIVO = 'button, a[href], input, select, textarea, summary, label, [role="button"], [role="switch"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [contenteditable="true"]';

/** ¿La burbuja, con la esquina en `p`, taparía algo con lo que se interactúa? */
export function tapaAlgo(p: Punto, dentroDeBurbuja: (el: Element) => boolean = (el) => !!el.closest(".clippi-burbuja")): boolean {
  const r = TAMANO_BURBUJA;
  const puntos: Punto[] = [
    { x: p.x + r / 2, y: p.y + r / 2 },
    { x: p.x + 4, y: p.y + 4 },
    { x: p.x + r - 4, y: p.y + 4 },
    { x: p.x + 4, y: p.y + r - 4 },
    { x: p.x + r - 4, y: p.y + r - 4 },
  ];
  return puntos.some((pt) => document.elementsFromPoint(pt.x, pt.y).some((el) => !dentroDeBurbuja(el) && !!el.closest(INTERACTIVO)));
}

/**
 * Primer lugar libre: el preferido y, si está ocupado, sube y baja por el borde derecho y después por el izquierdo,
 * sin pasar por el encabezado ni por la barra de abajo. Si no hay ninguno libre, queda en el preferido.
 */
export function lugarLibre(preferido: Punto, ancho: number, alto: number, tapa: (p: Punto) => boolean): Punto {
  if (!tapa(preferido)) return preferido;
  const techo = Math.min(LIBRE_ARRIBA, Math.max(MARGEN, alto - TAMANO_BURBUJA - MARGEN));
  const piso = Math.max(techo, alto - TAMANO_BURBUJA - LIBRE_ABAJO);
  const bordes = [Math.max(MARGEN, ancho - TAMANO_BURBUJA - MARGEN), MARGEN];
  for (const x of bordes) {
    for (let d = 0; d <= piso - techo; d += PASO) {
      for (const y of d === 0 ? [piso] : [piso - d, Math.min(piso, preferido.y + d)]) {
        if (y < techo || y > piso) continue;
        const p = { x, y };
        if (!tapa(p)) return p;
      }
    }
  }
  return preferido;
}
