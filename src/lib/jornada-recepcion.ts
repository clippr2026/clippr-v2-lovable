import { supabase } from "@/integrations/supabase/client";

// "Registrar su jornada (inicio y cierre)" de una recepcionista — opcional y
// apagado por defecto (Equipo → Accesos). Vive en business_settings.schedule
// ._jornadaRecepcion como { [email en minúscula]: true }: la clave es el mail
// del acceso porque existe desde que se invita a la persona, antes de que
// tenga usuario. Solo guarda el horario de la recepcionista (work_sessions a
// nombre de su usuario): no bloquea ni habilita nada para nadie más y no
// genera ningún descuento.
const KEY = "_jornadaRecepcion";

export function jornadaEmailKey(email: string | null | undefined) {
  return String(email ?? "").trim().toLowerCase();
}

export async function getJornadaRecepcionMap(businessId: string): Promise<Record<string, boolean>> {
  const { data } = await supabase
    .from("business_settings")
    .select("schedule")
    .eq("business_id", businessId)
    .maybeSingle();
  const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
  return ((schedule[KEY] ?? {}) as Record<string, boolean>) || {};
}

export async function setJornadaRecepcion(businessId: string, email: string, enabled: boolean): Promise<void> {
  const key = jornadaEmailKey(email);
  if (!key) return;
  const { data: row, error: errorLectura } = await supabase
    .from("business_settings")
    .select("schedule")
    .eq("business_id", businessId)
    .maybeSingle();
  if (errorLectura) throw errorLectura;
  const schedule = (row?.schedule ?? {}) as Record<string, unknown>;
  const map = { ...((schedule[KEY] ?? {}) as Record<string, boolean>) };
  if (enabled) map[key] = true;
  else delete map[key];
  const { error } = await supabase
    .from("business_settings")
    .upsert({ business_id: businessId, schedule: { ...schedule, [KEY]: map } }, { onConflict: "business_id" });
  if (error) throw error;
}

// Días y horarios de quien tiene el fichaje obligatorio (encargados y recepcionistas): se piden al encender la opción.
// Viven en business_settings.schedule._jornadaHorarios como { [email en minúscula]: horario semanal }.
const KEY_HORARIOS = "_jornadaHorarios";
export type DiaJornada = { enabled: boolean; start: string; end: string; breakStart?: string; breakEnd?: string };
export type HorarioJornada = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", DiaJornada>;

export async function getJornadaHorarios(businessId: string): Promise<Record<string, HorarioJornada>> {
  const { data } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
  return ((schedule[KEY_HORARIOS] ?? {}) as Record<string, HorarioJornada>) || {};
}

export async function setJornadaHorario(businessId: string, email: string, horario: HorarioJornada | null): Promise<void> {
  const key = jornadaEmailKey(email);
  if (!key) return;
  const { data: row, error: errorLectura } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  if (errorLectura) throw errorLectura;
  const schedule = (row?.schedule ?? {}) as Record<string, unknown>;
  const map = { ...((schedule[KEY_HORARIOS] ?? {}) as Record<string, HorarioJornada>) };
  if (horario) map[key] = horario;
  else delete map[key];
  const { error } = await supabase
    .from("business_settings")
    .upsert({ business_id: businessId, schedule: { ...schedule, [KEY_HORARIOS]: map } }, { onConflict: "business_id" });
  if (error) throw error;
}

const CLAVES_DIA = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
/** Horario de hoy de esa persona: null si no tiene horarios cargados; {trabaja:false} si hoy no le toca. */
export function horarioDeHoy(horario: HorarioJornada | null | undefined, fecha = new Date()): { trabaja: boolean; start?: string; end?: string } | null {
  if (!horario) return null;
  const d = horario[CLAVES_DIA[fecha.getDay()]];
  if (!d) return null;
  return d.enabled && d.start && d.end ? { trabaja: true, start: d.start, end: d.end } : { trabaja: false };
}
