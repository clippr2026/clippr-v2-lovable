import { supabase } from "@/integrations/supabase/client";

// Profesionales que no tienen que fichar (Equipo → Ajustes → «Fichaje obligatorio» apagado).
// Se guarda en business_settings.schedule._employeeSinFichaje = { [employeeId]: true }.
// Por defecto todos fichan: solo los que figuran acá con true quedan exentos.
export const CLAVE_SIN_FICHAJE = "_employeeSinFichaje";

export function sinFichajeDe(schedule: unknown): Set<string> {
  const mapa = ((schedule ?? {}) as Record<string, unknown>)[CLAVE_SIN_FICHAJE] as Record<string, boolean> | undefined;
  return new Set(Object.entries(mapa ?? {}).filter(([, v]) => v === true).map(([k]) => k));
}

/** Si la consulta falla, se asume que todos fichan (como antes). */
export async function getSinFichaje(businessId: string): Promise<Set<string>> {
  try {
    const { data } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
    return sinFichajeDe(data?.schedule);
  } catch {
    return new Set();
  }
}
