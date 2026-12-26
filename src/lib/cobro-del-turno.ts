/**
 * Lo que realmente se cobró en un turno (puede no ser lo reservado: el cliente pidió barba y se hizo un corte).
 * Es solo para mostrar: no calcula ni modifica nada de la caja.
 */
export type VentaDeTurno = {
  status: string | null;
  service_name: string | null;
  total: number | string | null;
  items: unknown;
};

export type CobroDelTurno = {
  servicios: string[];
  productos: string[];
  total: number;
};

type Renglon = { name?: string | null; qty?: number | string | null; is_catalog?: boolean | null };

const conCantidad = (r: Renglon) => {
  const nombre = String(r.name ?? "").trim();
  const cantidad = Number(r.qty ?? 1);
  return nombre && cantidad > 1 ? `${nombre} ×${cantidad}` : nombre;
};

/** Junta las ventas vigentes del turno. Sin ventas vigentes devuelve null (se muestra lo reservado). */
export function cobroDelTurno(ventas: VentaDeTurno[]): CobroDelTurno | null {
  const vigentes = ventas.filter((v) => v.status !== "anulado" && v.status !== "reembolsado");
  if (vigentes.length === 0) return null;
  const servicios: string[] = [];
  const productos: string[] = [];
  let total = 0;
  for (const v of vigentes) {
    total += Number(v.total ?? 0) || 0;
    const renglones = Array.isArray(v.items) ? (v.items as Renglon[]) : [];
    if (renglones.length === 0 && v.service_name?.trim()) servicios.push(v.service_name.trim());
    for (const r of renglones) {
      const texto = conCantidad(r);
      if (texto) (r.is_catalog ? productos : servicios).push(texto);
    }
  }
  return { servicios, productos, total };
}

const partes = (nombres: string[]) =>
  nombres
    .flatMap((n) => n.split("+"))
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");

/** ¿Se cobró un servicio distinto del reservado? El orden y las mayúsculas no cuentan. */
export function cambioElServicio(reservado: string | null | undefined, cobro: CobroDelTurno | null): boolean {
  if (!cobro || cobro.servicios.length === 0 || !reservado?.trim()) return false;
  return partes([reservado]) !== partes(cobro.servicios);
}
