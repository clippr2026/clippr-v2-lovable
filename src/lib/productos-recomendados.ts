// Productos recomendados de la reserva online.
// La base (vista public_booking_products) entrega solo los destacados activos y con stock; acá se
// filtran por sucursal, se ordenan como en el catálogo y se toman como máximo tres.

export const MAX_DESTACADOS = 3;
// Descripción corta: se ve completa en la tarjeta sin agrandarla.
export const MAX_DESCRIPCION_PRODUCTO = 40;

export type ProductoRecomendado = {
  id: string;
  name: string;
  price: number;
  offer: string;
  image?: string;
  image_position?: string;
  description?: string;
};

export type FilaProductoPublico = {
  id: string;
  branch_id: string | null;
  name: string;
  price: number | string | null;
  offer: string | null;
  description: string | null;
  sort_order: number | null;
};

const mapa = (schedule: unknown, clave: string): Record<string, unknown> => {
  const v = schedule && typeof schedule === "object" ? (schedule as Record<string, unknown>)[clave] : null;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
};

export function recomendadosDeSucursal(
  filas: FilaProductoPublico[],
  schedule: unknown,
  sucursalId: string | null,
): ProductoRecomendado[] {
  const imagenes = mapa(schedule, "_catalogImages");
  const posiciones = mapa(schedule, "_catalogImagePositions");
  const guardados = mapa(schedule, "_bookingProducts").recommended;
  const orden = Array.isArray(guardados) ? guardados.map((x) => (x as { id?: string } | null)?.id) : [];
  const lugar = (id: string) => {
    const i = orden.indexOf(id);
    return i < 0 ? orden.length : i;
  };
  return filas
    .filter((f) => !sucursalId || !f.branch_id || f.branch_id === sucursalId)
    .sort(
      (a, b) =>
        lugar(a.id) - lugar(b.id) ||
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        a.name.localeCompare(b.name, "es"),
    )
    .slice(0, MAX_DESTACADOS)
    .map((f) => ({
      id: f.id,
      name: f.name,
      price: Number(f.price) || 0,
      offer: f.offer || "none",
      image: typeof imagenes[f.id] === "string" ? (imagenes[f.id] as string) : "",
      image_position: typeof posiciones[f.id] === "string" ? (posiciones[f.id] as string) : "50% 50%",
      description: f.description ?? "",
    }));
}
