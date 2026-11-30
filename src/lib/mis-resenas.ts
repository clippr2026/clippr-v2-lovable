// Mi panel → Mis reseñas (las que recibió la persona, en todos sus negocios).
import { desdeDelPeriodo, type Filtros } from "@/lib/resenas-negocio";

export type MiResena = {
  id: string;
  client_name: string;
  rating: number;
  comment: string | null;
  review_date: string;
  created_at: string;
  business_id: string;
  business_name: string;
  current_business: boolean;
  service_name: string | null;
  verified: boolean;
  status: "published" | "removed";
  business_reply: string | null;
  professional_reply: string | null;
  reported: boolean;
};

export type MisFiltros = { negocio: "todos" | "actual" | "anteriores"; estrellas: number; periodo: Filtros["periodo"] };
export const MIS_FILTROS: MisFiltros = { negocio: "todos", estrellas: 0, periodo: "todo" };

export function filtrarMisResenas(lista: MiResena[], f: MisFiltros, hoy: string): MiResena[] {
  const desde = desdeDelPeriodo(f.periodo, hoy);
  return lista.filter(
    (r) =>
      (f.negocio === "todos" || r.current_business === (f.negocio === "actual")) &&
      (!f.estrellas || r.rating === f.estrellas) &&
      (!desde || r.review_date >= desde),
  );
}
