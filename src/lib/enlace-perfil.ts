/** Página de reservas abierta en el perfil de un profesional. */
export function enlacePerfil(origen: string, slug: string, profesionalId: string, sucursal?: string | null) {
  const q = new URLSearchParams({ perfil: profesionalId, ...(sucursal ? { sucursal } : {}) });
  return `${origen}/reservar/${encodeURIComponent(slug)}?${q.toString()}`;
}
