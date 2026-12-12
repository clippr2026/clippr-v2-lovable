// Avisos «Recibiste una nueva reseña» (negocio y profesional).
export type ResenaNueva = { id: string; client_name: string | null; rating: number; comment: string | null; created_at: string };

export function tituloResena(estrellas: number): string {
  const n = Math.max(1, Math.min(5, Math.round(Number(estrellas) || 0)));
  return `Recibiste una nueva reseña de ${n} ${n === 1 ? "estrella" : "estrellas"}`;
}

/**
 * Un aviso por reseña. Si quien mira administra el negocio y además la recibió como profesional,
 * ve uno solo (el del negocio).
 */
export function avisosDeResenas(negocio: ResenaNueva[], propias: ResenaNueva[], administra = false) {
  const aviso = (r: ResenaNueva, to: string, search: Record<string, string>) => ({
    id: `resena-${r.id}`,
    tipo: "resena" as const,
    titulo: tituloResena(r.rating),
    detalle: `${r.client_name || "Un cliente"}${r.comment ? ` · ${r.comment}` : ""}`,
    fecha: r.created_at,
    to,
    search,
  });
  const delNegocio = new Set(negocio.map((r) => r.id));
  return [
    ...negocio.map((r) => aviso(r, "/settings", { section: "resenas", resena: r.id })),
    ...propias.filter((r) => !delNegocio.has(r.id)).map((r) => (administra ? aviso(r, "/settings", { section: "resenas", resena: r.id }) : aviso(r, "/professionals", { tab: "resenas", resena: r.id }))),
  ];
}
