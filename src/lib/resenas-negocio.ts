// Gestión de reseñas del negocio (Configuración → Reseñas y reputación).
export type ResenaNegocio = {
  id: string;
  professional_id: string | null;
  professional_name: string | null;
  client_name: string;
  rating: number;
  comment: string | null;
  review_date: string;
  created_at: string;
  status: "pending" | "published" | "hidden" | "removed";
  source: "manual" | "page";
  verified: boolean;
  service_name: string | null;
  branch_id: string | null;
  business_reply?: string | null;
  professional_reply?: string | null;
};

export type Filtros = { profesional: string; sucursal: string; periodo: "todo" | "30" | "90" | "365"; estrellas: number; respuesta: "todas" | "respondidas" | "sin" };
export const SIN_FILTROS: Filtros = { profesional: "", sucursal: "", periodo: "todo", estrellas: 0, respuesta: "todas" };

/** Respondida: tiene respuesta del negocio o del profesional. */
export function estaRespondida(r: Pick<ResenaNegocio, "business_reply" | "professional_reply">): boolean {
  return Boolean(r.business_reply || r.professional_reply);
}

/** Identifica al profesional aunque ya no esté en el equipo (queda su nombre en la reseña). */
export function claveProfesional(r: Pick<ResenaNegocio, "professional_id" | "professional_name">): string {
  return r.professional_id ?? (r.professional_name ? `nombre:${r.professional_name}` : "");
}

/** `hoy` en formato AAAA-MM-DD. */
export function desdeDelPeriodo(periodo: Filtros["periodo"], hoy: string): string {
  if (periodo === "todo") return "";
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - Number(periodo));
  return d.toISOString().slice(0, 10);
}

export function filtrarResenas<T extends ResenaNegocio>(lista: T[], f: Filtros, hoy: string): T[] {
  const desde = desdeDelPeriodo(f.periodo, hoy);
  return lista.filter(
    (r) =>
      (!f.profesional || claveProfesional(r) === f.profesional) &&
      (!f.sucursal || r.branch_id === f.sucursal) &&
      (!desde || r.review_date >= desde) &&
      (!f.estrellas || r.rating === f.estrellas) &&
      (f.respuesta === "todas" || estaRespondida(r) === (f.respuesta === "respondidas")),
  );
}

/** Puntaje, cantidad y cuántas hay de cada estrella. Solo cuentan las publicadas. */
export function resumenResenas(lista: ResenaNegocio[]) {
  const publicadas = lista.filter((r) => r.status === "published");
  const porEstrella = [5, 4, 3, 2, 1].map((n) => ({ estrellas: n, cantidad: publicadas.filter((r) => r.rating === n).length }));
  const promedio = publicadas.length ? publicadas.reduce((s, r) => s + r.rating, 0) / publicadas.length : null;
  return { promedio, cantidad: publicadas.length, porEstrella };
}

export type Visibilidad = { negocio: boolean; profesionales: boolean };

/** Lee `business_settings.schedule`. Si el negocio no eligió, se muestra todo. */
export function visibilidadResenas(schedule: unknown): Visibilidad {
  const r = (schedule as { _reviews?: { show_business?: unknown; show_pros?: unknown } } | null | undefined)?._reviews;
  const visible = (v: unknown) => v !== false && v !== "false";
  return { negocio: visible(r?.show_business), profesionales: visible(r?.show_pros) };
}

export const MOTIVOS_DENUNCIA = [
  { id: "ofensivo", label: "Contenido ofensivo" },
  { id: "falsa", label: "Reseña falsa o fraudulenta" },
  { id: "acoso", label: "Acoso o discriminación" },
  { id: "inapropiado", label: "Contenido inapropiado" },
  { id: "otro", label: "Otro motivo" },
] as const;
