import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

// Demanda estimada de un día (hoy o futuro) en el detalle del clima de la Agenda.
// La calcula la base con lo habitual de la sucursal, los turnos ya agendados y
// el efecto que tuvo cada clima en su historial; no consulta proveedores. Si el
// usuario no tiene permiso de Asesor IA, la base no devuelve nada y no se muestra.

type Franja = {
  fecha: string;
  nivel: "muy_baja" | "baja" | "moderada" | "alta" | "muy_alta" | null;
  ini: number;
  fin: number;
  climas: string[];
  libres_min: number;
  turnos: number;
  ocupacion: number | null;
  con_efecto: boolean;
  recomendacion: string | null;
};

const NIVEL: Record<NonNullable<Franja["nivel"]>, [string, string]> = {
  muy_baja: ["Muy baja", "bg-sky-500/20 text-sky-200 ring-sky-400/30"],
  baja: ["Baja", "bg-sky-500/10 text-sky-200 ring-sky-400/20"],
  moderada: ["Moderada", "bg-white/[0.06] text-white/75 ring-white/10"],
  alta: ["Alta", "bg-violet-500/20 text-violet-200 ring-violet-400/30"],
  muy_alta: ["Muy alta", "bg-fuchsia-500/20 text-fuchsia-200 ring-fuchsia-400/30"],
};

const horasLibres = (min: number) => {
  const h = Math.round(min / 60);
  return h <= 0 ? "sin horarios libres" : `${h} h libres`;
};

export function DemandaDia({ branchId, dia }: { branchId: string | null | undefined; dia: string }) {
  const q = useQuery({
    queryKey: ["clima-demanda", branchId],
    enabled: !!branchId,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("clima_demanda_v1", { p_branch: branchId, p_dias: 7 });
      if (error) throw error;
      return (data?.franjas ?? null) as Franja[] | null;
    },
  });
  const franjas = (q.data ?? []).filter((f) => f.fecha === dia && f.nivel);
  if (franjas.length === 0) return null;
  return (
    <div className="mx-1 mb-3 rounded-2xl bg-white/[0.04] px-3 py-2.5 ring-1 ring-white/[0.06]">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
        <TrendingUp className="size-3.5 text-violet-300" /> Demanda estimada
      </p>
      <ul className="mt-2 space-y-2">
        {franjas.map((f) => {
          const [label, tono] = NIVEL[f.nivel!];
          return (
            <li key={`${f.ini}-${f.fin}`} className="text-xs">
              <div className="flex items-center gap-2">
                <span className="w-[4.5rem] shrink-0 tabular-nums text-white/70">
                  {f.ini} a {f.fin} h
                </span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", tono)}>{label}</span>
                <span className="min-w-0 truncate text-white/55">
                  {horasLibres(f.libres_min)} · {f.turnos} {f.turnos === 1 ? "turno" : "turnos"}
                </span>
              </div>
              {f.recomendacion && <p className="mt-1 pl-[5rem] text-[11.5px] leading-snug text-white/60">{f.recomendacion}</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[10.5px] leading-snug text-white/40">
        Estimación según lo habitual en esos días y horarios, los turnos ya agendados y el pronóstico
        {franjas.some((f) => f.con_efecto) ? ", con el efecto que tuvo cada clima en la sucursal" : ""}. Se actualiza al cambiar el pronóstico o la agenda.
      </p>
    </div>
  );
}
