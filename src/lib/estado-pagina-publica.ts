import { supabase } from "@/integrations/supabase/client";

/**
 * Pone la página pública en mantenimiento u online (mismo dato que el botón de Inicio:
 * business_settings.schedule._publicSiteStatus.maintenance). Devuelve true solo si quedó guardado.
 */
export async function guardarMantenimiento(businessId: string, mantenimiento: boolean): Promise<boolean> {
  const { data: fila } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  const schedule = ((fila as { schedule?: unknown } | null)?.schedule ?? {}) as Record<string, unknown>;
  const estado = (schedule._publicSiteStatus ?? {}) as Record<string, unknown>;
  const { error } = await supabase
    .from("business_settings")
    .upsert({ business_id: businessId, schedule: { ...schedule, _publicSiteStatus: { ...estado, maintenance: mantenimiento } } } as never, { onConflict: "business_id" });
  if (error) return false;
  // Se vuelve a leer lo guardado: solo cuenta como hecho si de verdad quedó en la base.
  const { data: guardado, error: errLectura } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  const st = (((guardado as { schedule?: unknown } | null)?.schedule ?? {}) as Record<string, unknown>)._publicSiteStatus as Record<string, unknown> | undefined;
  return !errLectura && (st?.maintenance === true) === mantenimiento;
}
