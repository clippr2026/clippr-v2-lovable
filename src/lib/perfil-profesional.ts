import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

const tabla = () => (supabase as any).from("professional_profiles");

/**
 * Perfil profesional propio (descripción, especialidades, portafolio). La fila de professional_profiles también
 * guarda nombre y foto de quien solo tiene perfil personal: ahí `es_profesional` es false.
 */
export async function crearPerfilProfesional(userId: string, nombre: string): Promise<boolean> {
  const { data: existente, error: errorLeer } = await tabla().select("user_id").eq("user_id", userId).maybeSingle();
  if (errorLeer) return false;
  if (existente) {
    const { error } = await tabla().update({ es_profesional: true }).eq("user_id", userId);
    return !error;
  }
  const { error } = await tabla().insert({ user_id: userId, full_name: (nombre.trim() || "Profesional").slice(0, 60), is_public: false, is_listed: false, es_profesional: true });
  return !error;
}

/** Avisa a las pantallas con foto o nombre (encabezado, Equipo) que se actualicen. */
export const avisarPerfilActualizado = () => window.dispatchEvent(new Event("clippr:perfil-actualizado"));
export function alActualizarPerfil(accion: () => void) {
  window.addEventListener("clippr:perfil-actualizado", accion);
  return () => window.removeEventListener("clippr:perfil-actualizado", accion);
}

type Estado = { existe: boolean; esProfesional: boolean };

async function leerEstado(userId: string): Promise<Estado | null> {
  const { data, error } = await tabla().select("user_id,es_profesional").eq("user_id", userId).maybeSingle();
  if (!error) return { existe: !!data, esProfesional: !!data && data.es_profesional !== false };
  // Si la base todavía no tiene la marca, toda fila existente cuenta como profesional.
  const { data: viejo, error: error2 } = await tabla().select("user_id").eq("user_id", userId).maybeSingle();
  return error2 ? null : { existe: !!viejo, esProfesional: !!viejo };
}

/** ¿Esta cuenta tiene perfil profesional? null mientras se averigua. */
export function useTienePerfilProfesional(userId: string | null | undefined, version = 0): boolean | null {
  const [tiene, setTiene] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!userId) return;
    let vigente = true;
    void leerEstado(userId).then((e) => vigente && setTiene(e ? e.esProfesional : null));
    return () => {
      vigente = false;
    };
  }, [userId, version]);
  return tiene;
}
