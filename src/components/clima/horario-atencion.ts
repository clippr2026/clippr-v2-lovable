import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { normalizeSchedule, parseScheduleTime, type ScheduleMap } from "@/lib/availability";
import { fusionarConfigSucursal, sucursalSecundaria } from "@/lib/config-sucursal";
import { useClosures, type Closure } from "@/hooks/use-closures";

// Horario de atención de una sucursal para resaltarlo en el clima por horario.
// Misma regla que la Agenda: la principal usa el horario del negocio; una
// secundaria, el suyo (si todavía no lo cargó, el del negocio). Los cierres
// (días cerrados) de esa sucursal marcan el día como «Negocio cerrado».

export type Atencion = { inicio: number; fin: number } | "cerrado" | null;

const DIAS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const claveLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Atención de un día: horas decimales de apertura y cierre, «cerrado» o null (sin horario cargado). */
export function atencionDelDia(schedule: ScheduleMap | null, cierres: Closure[] | null | undefined, fecha: Date): Atencion {
  const k = claveLocal(fecha);
  if ((cierres ?? []).some((c) => k >= c.start_date && k <= c.end_date)) return "cerrado";
  if (!schedule) return null;
  const dia = (schedule as Record<string, { enabled?: boolean; start: string; end: string } | undefined>)[DIAS[fecha.getDay()]];
  if (!dia) return null;
  if (dia.enabled === false) return "cerrado";
  const inicio = parseScheduleTime(dia.start);
  const fin = parseScheduleTime(dia.end);
  return Number.isFinite(inicio) && Number.isFinite(fin) && fin > inicio ? { inicio, fin } : null;
}

const cache = new Map<string, ScheduleMap | null>();

/** Horario semanal + cierres de una sucursal (para pantallas fuera de la Agenda). */
export function useHorarioSucursal(
  businessId: string | null,
  branchId: string | null,
  branches: Array<{ id: string; is_principal: boolean }>,
) {
  const secundaria = sucursalSecundaria(branches, branchId);
  const clave = businessId ? `${businessId}|${secundaria ?? "negocio"}` : null;
  const [schedule, setSchedule] = React.useState<ScheduleMap | null>(() => (clave ? (cache.get(clave) ?? null) : null));
  React.useEffect(() => {
    if (!clave || !businessId) return;
    if (cache.has(clave)) {
      setSchedule(cache.get(clave) ?? null);
      return;
    }
    let vigente = true;
    void (async () => {
      const [neg, suc] = await Promise.all([
        supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle(),
        secundaria
          ? (supabase.from("branch_settings" as any) as any).select("schedule").eq("business_id", businessId).eq("branch_id", secundaria).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (!vigente || neg.error) return;
      const ramaOk = !!secundaria && !suc.error && normalizeSchedule(suc.data?.schedule) !== null;
      const crudo = ramaOk ? fusionarConfigSucursal(neg.data?.schedule, suc.data.schedule) : (neg.data?.schedule ?? null);
      const s = crudo ? normalizeSchedule(crudo) : null;
      cache.set(clave, s);
      setSchedule(s);
    })();
    return () => {
      vigente = false;
    };
  }, [clave, businessId, secundaria]);
  const cierres = useClosures(businessId, branchId);
  return { schedule, cierres: cierres.data ?? null };
}
