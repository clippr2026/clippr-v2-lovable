import { supabase } from "@/integrations/supabase/client";

export type MotivoReembolso = "cobro_duplicado" | "importe_incorrecto" | "cobro_tras_cancelacion" | "falla_grave" | "arrepentimiento" | "otro";
export type EstadoReembolso = "recibida" | "en_revision" | "aprobada" | "rechazada" | "iniciada" | "acreditada";

export const MOTIVOS: { id: MotivoReembolso; texto: string }[] = [
  { id: "cobro_duplicado", texto: "Me cobraron dos veces" },
  { id: "importe_incorrecto", texto: "El importe cobrado es incorrecto" },
  { id: "cobro_tras_cancelacion", texto: "Me cobraron después de cancelar" },
  { id: "falla_grave", texto: "Una falla grave de Clippr" },
  { id: "arrepentimiento", texto: "Me arrepentí de la contratación" },
  { id: "otro", texto: "Otro motivo" },
];

export const ESTADOS_REEMBOLSO: Record<EstadoReembolso, string> = {
  recibida: "Recibida",
  en_revision: "En revisión",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  iniciada: "Devolución iniciada",
  acreditada: "Acreditada",
};
export const textoMotivo = (m: string) => MOTIVOS.find((x) => x.id === m)?.texto ?? m;

export type SolicitudReembolso = { referencia: string; motivo: MotivoReembolso; estado: EstadoReembolso; creado_en: string };
export type ReembolsoBandeja = SolicitudReembolso & { negocio: string | null; usuario: string | null; detalle: string };

async function llamar<T>(funcion: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(funcion as never, args as never);
  if (error) throw new Error(error.message);
  return data as T;
}

export const solicitarReembolso = (negocio: string, motivo: MotivoReembolso, detalle: string) =>
  llamar<{ referencia: string; estado: EstadoReembolso; creado_en: string }>("solicitar_reembolso", { p_business: negocio, p_motivo: motivo, p_detalle: detalle });
export const misReembolsos = (negocio: string) => llamar<SolicitudReembolso[]>("mis_reembolsos", { p_business: negocio });
export const reembolsosBandeja = () => llamar<ReembolsoBandeja[]>("reembolsos_bandeja");
export const cambiarEstadoReembolso = (referencia: string, estado: EstadoReembolso) => llamar<void>("reembolso_cambiar_estado", { p_referencia: referencia, p_estado: estado });

export function errorReembolso(mensaje: string): string {
  if (mensaje.includes("demasiadas_abiertas")) return "Ya tenés varias solicitudes sin resolver. Esperá a que las revisemos.";
  if (mensaje.includes("sin_permiso")) return "Solo el propietario puede pedir un reembolso.";
  return "No se pudo enviar la solicitud. Probá de nuevo.";
}
