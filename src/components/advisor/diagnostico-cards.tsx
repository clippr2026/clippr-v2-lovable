import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Lightbulb, ListChecks } from "lucide-react";
import { DetalleIndicador } from "@/components/advisor/detalle-indicador";
import { useAuth } from "@/hooks/use-auth";
import { useClientsData } from "@/hooks/use-clients-data";
import { computeMonthlyDetail, fetchMonthlyDetailRaw } from "@/lib/monthly-detail";
import { loadMonthlyPerformance } from "@/lib/monthly-performance";
import { useNoAtendidos } from "@/components/advisor/clientes-perdidos-card";
import { accionesRecomendadas, interpretarSalud, type Accion } from "@/lib/diagnostico";
import { resumirNoAtendidos } from "@/lib/clientes-no-atendidos-resumen";
import type { HealthScore } from "@/lib/health-score";
import { variacionOcupacion, type OcupacionPeriodo } from "@/lib/ocupacion";

/** Qué quieren decir los puntos de salud, en una o dos frases. */
export function DiagnosticoPersonalizado({ score }: { score: HealthScore | null }) {
  const texto = interpretarSalud(score);
  if (!texto) return null;
  return (
    <section className="cj-tarjeta p-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <Lightbulb className="cj-violeta size-5 shrink-0" /> Diagnóstico personalizado
      </h2>
      <p className="cj-texto mt-2 text-[15px] leading-relaxed">{texto}</p>
    </section>
  );
}

/** Qué hacer, cruzando ocupación, clientes nuevos, ventas y quienes se fueron sin atender. Cada acción con sus datos. */
export function AccionesRecomendadas({
  businessId,
  monthKey,
  nuevos,
  ocupacion,
  anterior,
  diasHabituales,
  vsLabel,
  hoy,
  onSimular,
}: {
  businessId: string | null | undefined;
  monthKey: string;
  nuevos: { elegibles: number; volvieron: number } | null;
  ocupacion: OcupacionPeriodo | null;
  anterior: OcupacionPeriodo | null;
  diasHabituales: number[];
  vsLabel: string;
  hoy: string;
  onSimular: () => void;
}) {
  const navigate = useNavigate();
  const { activeBranchId, profile, permissions } = useAuth();
  const esDueno = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [verOcupacion, setVerOcupacion] = React.useState(false);
  const consulta = useNoAtendidos(businessId, monthKey);
  // Las mismas consultas que Indicadores destacados (y que el detalle de Análisis): no se piden dos veces.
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
  const ventas = React.useMemo(() => {
    if (!perf.data || !raw.data || !clientes.data) return null;
    const lista = clientes.data.map((c) => ({ id: c.id, name: c.name, created_at: c.created_at, status: c.status, vipTag: c.vipTag, grupo: c.grupo }));
    const d = computeMonthlyDetail(monthKey, raw.data, perf.data, lista);
    return { total: d.ventas.total, conProducto: d.ventas.conProducto, conTurno: d.ticket.conTurno, sinTurno: d.ticket.sinTurno };
  }, [perf.data, raw.data, clientes.data, monthKey]);
  const r = resumirNoAtendidos(consulta.data?.filas ?? [], null);
  const acciones = accionesRecomendadas({ nuevos, ventas, ocupacion, diasHabituales, sinDisponibilidad: r.sinDisponibilidad, porPrecio: r.porPrecio });
  if (acciones.length === 0) return null;
  // Sin permiso para la pantalla de destino, la recomendación se muestra igual, sin el acceso.
  const ir: Record<NonNullable<Accion["destino"]>, { boton: string; abrir: () => void } | null> = {
    ocupacion: { boton: "Ver ocupación", abrir: () => setVerOcupacion(true) },
    precios: { boton: "Simular precios", abrir: onSimular },
    clientes: esDueno || permissions.clientes ? { boton: "Ver clientes", abrir: () => void navigate({ to: "/clients" }) } : null,
    agenda: esDueno || permissions.agenda ? { boton: "Ver agenda", abrir: () => void navigate({ to: "/agenda" }) } : null,
  };
  return (
    <section className="cj-tarjeta px-4 pt-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </h2>
      <ul className="mt-1">
        {acciones.map((a) => {
          const acceso = a.destino ? ir[a.destino] : null;
          return (
            <li key={a.clave} className="cj-linea border-b py-3 last:border-b-0">
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${a.prioridad === "alta" ? "cj-amarillo bg-amber-500/15" : "cj-violeta bg-violet-500/15"}`}>
                {a.prioridad === "alta" ? "Prioridad alta" : "Oportunidad"}
              </span>
              <h3 className="cj-texto mt-1.5 text-[15px] font-bold leading-snug">{a.titulo}</h3>
              <p className="cj-suave mt-0.5 text-sm leading-relaxed">{a.texto}</p>
              {acceso && (
                <button type="button" onClick={acceso.abrir} className="cj-violeta -mb-2 flex min-h-11 touch-manipulation items-center gap-1.5 text-sm font-bold">
                  {acceso.boton} <ArrowRight className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <DetalleIndicador
        kind={verOcupacion ? "ocupacion" : null}
        onClose={() => setVerOcupacion(false)}
        monthKey={monthKey}
        ocupacion={ocupacion}
        diferencia={variacionOcupacion(ocupacion, anterior)}
        vsLabel={vsLabel}
        regreso={null}
        hoy={hoy}
      />
    </section>
  );
}
