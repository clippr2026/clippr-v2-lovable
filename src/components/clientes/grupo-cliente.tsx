import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

// Clasificación de clientes por frecuencia de visita. Las reglas viven en la base de datos (clippr_clientes_grupos_v1);
// acá solo se lee y se muestra. La clave «dos_meses» es la categoría «+30 días».
export type ClientGrupo =
  | "nuevo"
  | "una_visita"
  | "sin_visitas"
  | "semanal"
  | "quincenal"
  | "tres_semanas"
  | "mensual"
  | "dos_meses"
  | "en_riesgo"
  | "perdido";

export const GRUPOS_CLIENTE: Array<{
  key: ClientGrupo;
  label: string;
  corto: string;
  cls: string;
  glow: string;
  /** Color del grupo ("r, g, b") para tintar su tarjeta. */
  rgb: string;
  regla: string;
}> = [
  { key: "nuevo", label: "Nuevos", corto: "NUEVO", cls: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30", glow: "bg-emerald-500/20",
    rgb: "52, 211, 153",
    regla: "Tienen su primer turno reservado o vinieron una sola vez hace menos de 21 días." },
  { key: "una_visita", label: "Una visita", corto: "UNA VISITA", cls: "bg-fuchsia-400/10 text-fuchsia-300 ring-fuchsia-400/30", glow: "bg-fuchsia-500/20",
    rgb: "232, 121, 249",
    regla: "Vinieron una sola vez y hace entre 21 y 44 días que no regresan." },
  { key: "sin_visitas", label: "Sin visitas", corto: "SIN VISITAS", cls: "bg-white/5 text-muted-foreground ring-white/10", glow: "bg-slate-500/20",
    rgb: "148, 163, 184",
    regla: "Están registrados, pero todavía no vinieron ni tienen un turno reservado." },
  { key: "semanal", label: "Semanal", corto: "SEMANAL", cls: "bg-gradient-to-r from-amber-300/20 to-violet-400/15 text-amber-100 ring-amber-300/40", glow: "bg-amber-500/25",
    rgb: "252, 211, 77",
    regla: "Regresan cada 10 días o menos." },
  { key: "quincenal", label: "2 semanas", corto: "2 SEMANAS", cls: "bg-sky-300/10 text-sky-200 ring-sky-300/30", glow: "bg-sky-400/20",
    rgb: "125, 200, 255",
    regla: "Regresan cada 11 a 17 días." },
  { key: "tres_semanas", label: "3 semanas", corto: "3 SEMANAS", cls: "bg-blue-400/10 text-blue-300 ring-blue-400/30", glow: "bg-blue-500/20",
    rgb: "79, 156, 255",
    regla: "Regresan cada 18 a 24 días." },
  { key: "mensual", label: "Mensual", corto: "MENSUAL", cls: "bg-blue-500/10 text-blue-400 ring-blue-500/30", glow: "bg-blue-600/20",
    rgb: "59, 115, 246",
    regla: "Regresan cada 25 a 30 días." },
  { key: "dos_meses", label: "+30 días", corto: "+30 DÍAS", cls: "bg-indigo-400/10 text-indigo-300 ring-indigo-400/30", glow: "bg-indigo-500/20",
    rgb: "99, 102, 241",
    regla: "Regresan cada 31 días o más." },
  { key: "en_riesgo", label: "En riesgo", corto: "EN RIESGO", cls: "bg-orange-400/10 text-orange-300 ring-orange-400/30", glow: "bg-orange-500/20",
    rgb: "251, 146, 60",
    regla: "Están tardando más de lo habitual en volver." },
  { key: "perdido", label: "Perdidos", corto: "PERDIDO", cls: "bg-rose-400/10 text-rose-300 ring-rose-400/30", glow: "bg-rose-500/20",
    rgb: "251, 113, 133",
    regla: "Hace mucho tiempo que no regresan." },
];

/** "VIP de un barbero" solo existe para quien ya tiene un ritmo de visitas: no en Nuevos, Una visita ni Sin visitas. */
export const grupoPermiteVip = (g: ClientGrupo | null | undefined) => g !== "nuevo" && g !== "una_visita" && g !== "sin_visitas";

export const grupoInfo = (g: ClientGrupo | null | undefined) => GRUPOS_CLIENTE.find((x) => x.key === g) ?? null;

type GrupoRow = { client_id: string; grupo: ClientGrupo; cada_dias: number | string | null; ultima_visita: string | null; dias_visitas: number; gasto: number | string | null };

type GruposGuardados = { rows: GrupoRow[]; genericos: string[]; ts: number };
const claveGrupos = (businessId: string | null, branchId: string | null | undefined) => `clippr_grupos_${businessId}_${branchId ?? "todas"}`;

function armarGrupos(rows: GrupoRow[], genericosIds: string[]) {
  const porCliente = new Map<string, GrupoRow>();
  const counts: Record<string, number> = {};
  for (const r of rows) {
    porCliente.set(r.client_id, r);
    counts[r.grupo] = (counts[r.grupo] ?? 0) + 1;
  }
  return { porCliente, counts, genericos: new Set<string>(genericosIds) };
}

// Lo último que se vio se muestra al instante mientras llega lo actualizado (la base puede tardar varios segundos).
function leerGruposGuardados(businessId: string | null, branchId: string | null | undefined) {
  try {
    const raw = localStorage.getItem(claveGrupos(businessId, branchId));
    if (!raw) return undefined;
    const g = JSON.parse(raw) as GruposGuardados;
    if (!Array.isArray(g.rows) || Date.now() - g.ts > 7 * 24 * 3600 * 1000) return undefined;
    return armarGrupos(g.rows, g.genericos ?? []);
  } catch {
    return undefined;
  }
}

export function useClientGroups(businessId: string | null) {
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: ["clients-grupos", businessId, activeBranchId],
    enabled: !!businessId,
    staleTime: 60_000,
    placeholderData: () => leerGruposGuardados(businessId, activeBranchId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("clippr_clientes_grupos_v1" as any, { p_business_id: businessId, p_branch_id: activeBranchId });
      if (error) throw new Error("Error cargando grupos de clientes: " + error.message);
      const rows = (data ?? []) as GrupoRow[];
      // Fichas genéricas ("Sin agendar"): no se muestran en Clientes. Si la columna todavía no existe, no hay ninguna.
      const { data: gen, error: errGen } = await supabase
        .from("clients")
        .select("id")
        .eq("business_id", businessId!)
        .eq("es_generico" as never, true as never);
      const genericosIds = errGen ? [] : ((gen ?? []) as unknown as Array<{ id: string }>).map((g) => g.id);
      try {
        localStorage.setItem(claveGrupos(businessId, activeBranchId), JSON.stringify({ rows, genericos: genericosIds, ts: Date.now() } satisfies GruposGuardados));
      } catch {
        /* sin espacio: se sigue sin guardar */
      }
      return armarGrupos(rows, genericosIds);
    },
  });
}

export function GrupoBadge({ grupo, className }: { grupo: ClientGrupo | null | undefined; className?: string }) {
  const info = grupoInfo(grupo);
  if (!info) return null;
  return (
    <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1", info.cls, className)}>
      {info.corto.charAt(0) + info.corto.slice(1).toLowerCase()}
    </span>
  );
}

type Cambio = { fecha: string; grupo: ClientGrupo; motivo: string };

// Cambios de grupo del cliente, del más reciente al más viejo.
// `activo`: solo se consulta cuando se abre la pestaña Grupos (no demora la apertura de la ficha).
export function GrupoHistorial({ clientId, activo = true }: { clientId: string; activo?: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ["cliente-grupo-historial", clientId],
    enabled: activo,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("clippr_client_grupo_historial_v1" as any, { p_client_id: clientId });
      if (error) throw new Error(error.message);
      return ((data ?? []) as Cambio[]).slice().reverse();
    },
  });
  if (isLoading) return <div className="cj-tarjeta cj-suave rounded-2xl! p-4 text-sm">Cargando…</div>;
  if (!data) return null;
  if (data.length === 0) {
    return <div className="cj-tarjeta cj-suave rounded-2xl! p-4 text-sm">Todavía no hay cambios de clasificación para este cliente.</div>;
  }
  const fecha = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  };
  return (
    <div className="cj-tarjeta rounded-2xl! p-4">
      <h3 className="cj-texto text-base font-bold">Evolución del cliente</h3>
      {/* Del cambio más reciente al más viejo. */}
      <ol className="mt-3">
        {data.map((c, i) => {
          const info = grupoInfo(c.grupo);
          const color = { "--cli": info?.rgb ?? "148, 163, 184" } as React.CSSProperties;
          return (
            <li key={`${c.fecha}-${c.grupo}`} className="relative flex gap-3 pb-4 last:pb-0" style={color}>
              {i < data.length - 1 && <span className="cj-linea absolute bottom-0 left-[7px] top-5 border-l-2" aria-hidden />}
              <span className="cli-punto mt-1 size-4 shrink-0 rounded-full" aria-hidden />
              <span className="min-w-0">
                <span className="cli-color block text-[15px] font-semibold leading-tight">{info?.label ?? c.grupo}</span>
                <span className="cj-suave block text-[13px] tabular-nums">{fecha(c.fecha)}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
