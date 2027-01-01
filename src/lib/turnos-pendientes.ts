// Turnos futuros de un profesional: se revisan antes de cambiarle el horario y antes de desvincularlo del equipo.
import { supabase } from "@/integrations/supabase/client";
import { checkDaySchedule, resolveDaySchedule, toDateKey, type ScheduleMap } from "@/lib/availability";
import { leerTodo } from "@/lib/supabase-paginate";

export type TurnoFuturo = { id: string; starts_at: string; ends_at: string | null; duration_min: number | null; client_name: string | null; service_name: string | null };

/** Turnos que todavía no se atendieron ni se resolvieron (sin cancelados, cobrados, ausentes ni bloqueos), por fecha. */
export async function turnosFuturosDe(negocio: string, profesionales: string[]): Promise<TurnoFuturo[]> {
  if (profesionales.length === 0) return [];
  const ahora = new Date().toISOString();
  const { data, error } = await leerTodo<TurnoFuturo>(() =>
    (supabase as any)
      .from("appointments")
      .select("id,starts_at,ends_at,duration_min,client_name,service_name")
      .eq("business_id", negocio)
      .in("employee_id", profesionales)
      .gte("starts_at", ahora)
      .not("status", "in", "(cancelled,blocked,charged,completed,done,no_show)")
      .order("starts_at")
      .order("id"),
  );
  if (error) throw new Error(error.message);
  return data ?? [];
}

const entra = (horario: ScheduleMap, t: TurnoFuturo) => {
  const desde = new Date(t.starts_at);
  const minutos = t.ends_at ? Math.round((new Date(t.ends_at).getTime() - desde.getTime()) / 60_000) : Number(t.duration_min ?? 30);
  return checkDaySchedule(resolveDaySchedule(horario, {}, {}, {}, null, desde), desde, minutos) === null;
};

/**
 * Turnos que entraban en el horario anterior y quedan fuera del nuevo. Los días con horario especial no cambian con el
 * horario semanal, y lo que ya estaba fuera de horario no se vuelve a avisar.
 */
export function turnosFueraDelCambio(antes: ScheduleMap, despues: ScheduleMap, turnos: TurnoFuturo[], especiales: Record<string, unknown> = {}): TurnoFuturo[] {
  return turnos.filter((t) => !especiales[toDateKey(new Date(t.starts_at))] && entra(antes, t) && !entra(despues, t));
}
