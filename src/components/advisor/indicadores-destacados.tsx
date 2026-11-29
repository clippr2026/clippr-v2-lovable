import * as React from "react";
import { CalendarDays, Package, Scissors, User, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useClientsData } from "@/hooks/use-clients-data";
import type { RadiografiaItem } from "@/hooks/use-advisor-analytics";
import { loadMonthlyPerformance, monthLabel } from "@/lib/monthly-performance";
import { computeMonthlyDetail, fetchMonthlyDetailRaw } from "@/lib/monthly-detail";
import { destacadosDelMes, type FilaDestacada } from "@/lib/indicadores-destacados";
import { SeccionPlegable } from "@/components/advisor/seccion-plegable";

const TONO = { texto: "cj-texto", verde: "cj-verde", amarillo: "cj-amarillo" } as const;

function Filas({ filas }: { filas: FilaDestacada[] }) {
  return (
    <div>
      {filas.map((f) => (
        <div key={f.label} className="cj-linea border-b py-2.5 last:border-b-0">
          <div className="cj-suave text-[13px]">{f.label}</div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="cj-texto min-w-0 break-words text-base font-bold leading-snug first-letter:uppercase">{f.valor}</span>
            {f.detalle && <span className={`${TONO[f.tono ?? "texto"]} text-sm font-semibold tabular-nums`}>{f.detalle}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Indicadores destacados del mes elegido. Los importes salen del mismo cálculo que la pestaña Análisis (lo cobrado en el
 * mes), con las mismas consultas, así las dos pestañas muestran las mismas cifras.
 */
export function RadiografiaSection({ monthKey, horarios, diasHabituales }: { monthKey: string; horarios: RadiografiaItem[]; diasHabituales: number[] }) {
  const { businessId, activeBranchId } = useAuth();
  const clientes = useClientsData(businessId ?? null, { staleTime: 60_000 });
  const perf = useQuery({
    queryKey: ["monthly-performance", businessId, activeBranchId, monthKey, "mes-completo"],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () => loadMonthlyPerformance(businessId!, activeBranchId, monthKey),
  });
  const raw = useQuery({
    queryKey: ["monthly-detail", businessId, activeBranchId, monthKey],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () => fetchMonthlyDetailRaw(businessId!, activeBranchId, monthKey),
  });
  const datos = React.useMemo(() => {
    if (!perf.data || !raw.data || !clientes.data) return null;
    const lista = clientes.data.map((c) => ({ id: c.id, name: c.name, created_at: c.created_at, status: c.status, vipTag: c.vipTag }));
    return destacadosDelMes(computeMonthlyDetail(monthKey, raw.data, perf.data, lista), lista.filter((c) => c.vipTag === "vip").length, diasHabituales);
  }, [perf.data, raw.data, clientes.data, monthKey, diasHabituales]);
  const fallo = perf.isError || raw.isError || clientes.isError;

  return (
    <section>
      <div className="mb-2.5 px-1">
        <h2 className="cj-texto text-lg font-bold">Indicadores destacados</h2>
        <p className="cj-suave text-[13px]">{monthLabel(monthKey)}</p>
      </div>
      {!datos ? (
        <div className="cj-tarjeta cj-suave px-4 py-5 text-sm">{fallo ? "No se pudieron cargar los indicadores. Probá de nuevo en un momento." : "Calculando los indicadores…"}</div>
      ) : (
        <div className="space-y-2.5">
          <SeccionPlegable titulo="Servicios" detalle="Servicio más vendido y mayores ingresos" Icon={Scissors}>
            <Filas filas={datos.servicios} />
          </SeccionPlegable>
          <SeccionPlegable titulo="Días y horarios" detalle="Mayores y menores ingresos y demanda" Icon={CalendarDays}>
            <Filas
              filas={[
                ...datos.dias,
                ...horarios.map((h): FilaDestacada => ({ label: h.label, valor: h.value, detalle: h.detail, tono: h.tone === "warn" ? "amarillo" : "texto" })),
              ]}
            />
          </SeccionPlegable>
          <SeccionPlegable titulo="Profesionales" detalle="Ingresos cobrados del equipo" Icon={User}>
            <Filas filas={datos.profesionales} />
          </SeccionPlegable>
          <SeccionPlegable titulo="Clientes" detalle="Nuevos, VIP y mayores consumos" Icon={Users}>
            <Filas filas={datos.clientes} />
          </SeccionPlegable>
          <SeccionPlegable titulo="Productos" detalle="Ventas y participación en los ingresos" Icon={Package}>
            <Filas filas={datos.productos} />
          </SeccionPlegable>
        </div>
      )}
    </section>
  );
}
