import { supabase } from "@/integrations/supabase/client";

// Bolsa de trabajo: cómo se escriben el precio de un alquiler y el pago de un empleo (se guardan como texto en
// job_postings.price, máximo 40 letras) y las solicitudes de cada negocio.

export type Periodo = "dia" | "semana" | "mes";
export const PERIODOS: ReadonlyArray<{ id: Periodo; label: string }> = [
  { id: "dia", label: "Por día" },
  { id: "semana", label: "Por semana" },
  { id: "mes", label: "Por mes" },
];

export type ModoPago = "" | "comision" | "sueldo" | "mixto" | "convenir";
export const MODOS_PAGO: ReadonlyArray<{ id: Exclude<ModoPago, ""> | "ninguno"; label: string }> = [
  { id: "ninguno", label: "No indicar" },
  { id: "comision", label: "Comisión" },
  { id: "sueldo", label: "Sueldo fijo" },
  { id: "mixto", label: "Sueldo + comisión" },
  { id: "convenir", label: "A convenir" },
];
export type Pago = { modo: ModoPago; comision: string; sueldo: string };

const numeros = (t: string) => t.replace(/\D/g, "");
export const pesos = (t: string) => (numeros(t) ? `$${Number(numeros(t)).toLocaleString("es-AR")}` : "");

/** «$150.000 por mes» → monto y período. */
export function leerAlquiler(texto: string | null): { price: string; period: Periodo } {
  const m = (texto ?? "").trim().match(/^(.*?)\s*por\s+(mes|semana|d[ií]a)$/i);
  const p = (m?.[2] ?? "mes").toLowerCase();
  return { price: numeros(m ? m[1] : (texto ?? "")), period: p.startsWith("d") ? "dia" : p === "semana" ? "semana" : "mes" };
}
export function escribirAlquiler(precio: string, periodo: Periodo): string | null {
  return pesos(precio) ? `${pesos(precio)} por ${periodo === "dia" ? "día" : periodo}` : null;
}

/** Pago de un empleo. Los montos son opcionales: «Comisión» sola también vale. */
export function escribirPago({ modo, comision, sueldo }: Pago): string | null {
  const pct = numeros(comision) ? `${Number(numeros(comision))}%` : "";
  const fijo = pesos(sueldo);
  if (modo === "comision") return pct ? `Comisión del ${pct}` : "Comisión";
  if (modo === "sueldo") return fijo ? `Sueldo fijo de ${fijo}` : "Sueldo fijo";
  if (modo === "mixto") return `Sueldo${fijo ? ` ${fijo}` : ""} + comisión${pct ? ` ${pct}` : ""}`;
  return modo === "convenir" ? "Pago a convenir" : null;
}
export function leerPago(texto: string | null): Pago {
  const t = (texto ?? "").trim();
  const comision = t.match(/(\d+)\s*%/)?.[1] ?? "";
  const sueldo = numeros(t.match(/\$\s*([\d.]+)/)?.[1] ?? "");
  const modo: ModoPago = /^sueldo.*\+\s*comisi/i.test(t) ? "mixto" : /^sueldo/i.test(t) ? "sueldo" : /^comisi/i.test(t) ? "comision" : /convenir/i.test(t) ? "convenir" : "";
  return { modo, comision, sueldo };
}

export type EstadoSolicitud = "pendiente" | "aceptada" | "rechazada" | "bloqueada";
export type Solicitud = {
  id: string;
  tipo: "empleo" | "alquiler";
  direccion: "recibida" | "enviada";
  estado: EstadoSolicitud;
  aviso_id: string | null;
  aviso: string | null;
  created_at: string;
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  zone: string | null;
  experience_since: string | null;
  specialties: string[] | null;
  bio: string | null;
  nationality: string | null;
  photos: string[] | null;
  birth_date: string | null;
  whatsapp: string | null;
  instagram: string | null;
  reviews_count: number;
  reviews_avg: number | null;
};

/** Solicitudes de la sucursal (o de todas). null = no se pudieron leer. */
export async function leerSolicitudes(negocio: string, sucursal: string | null): Promise<Solicitud[] | null> {
  const { data, error } = await (supabase as any).rpc("bolsa_solicitudes", { p_business: negocio, p_branch: sucursal });
  return error ? null : ((data as Solicitud[] | null) ?? []);
}

/** Cuántas personas respondieron a cada aviso, y cuántas esperan respuesta. */
export function solicitudesPorAviso(lista: Solicitud[]): Record<string, { total: number; pendientes: number }> {
  const r: Record<string, { total: number; pendientes: number }> = {};
  for (const s of lista) {
    if (!s.aviso_id || s.direccion !== "recibida" || s.estado === "bloqueada") continue;
    const x = (r[s.aviso_id] ??= { total: 0, pendientes: 0 });
    x.total += 1;
    if (s.estado === "pendiente") x.pendientes += 1;
  }
  return r;
}
export const porResponder = (lista: Solicitud[]) => lista.filter((s) => s.direccion === "recibida" && s.estado === "pendiente").length;
