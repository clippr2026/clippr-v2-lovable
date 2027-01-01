import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { CalendarDays, Clock, DoorOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fmtAR } from "@/components/dashboard/use-dashboard-data";
import { resumirNoAtendidos, type FilaNoAtendido } from "@/lib/clientes-no-atendidos-resumen";
import { SeccionPlegable } from "@/components/advisor/seccion-plegable";

/** Límites [desde, hasta) de un mes "2026-11" en hora de Buenos Aires. */
function rangoMes(monthKey: string) {
  const [y, m] = monthKey.split("-").map(Number);
  const sig = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { desde: `${monthKey}-01T00:00:00-03:00`, hasta: `${sig}-01T00:00:00-03:00` };
}

function Linea({ nombre, n, parte, suave }: { nombre: string; n: number; parte?: number; suave?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className={suave ? "cj-suave pl-3 text-sm" : "cj-texto text-sm font-medium"}>{nombre}</span>
      <span className="cj-texto shrink-0 text-base font-bold tabular-nums">
        {n}
        {parte != null && <span className="cj-suave ml-2 text-[13px] font-medium">{Math.round(parte)}%</span>}
      </span>
    </div>
  );
}

function Motivo({ nombre, n, total }: { nombre: string; n: number; total: number }) {
  const parte = total > 0 ? (n / total) * 100 : 0;
  return (
    <div className="py-1">
      <Linea nombre={nombre} n={n} parte={parte} />
      <div className="h-1.5 overflow-hidden rounded-full bg-violet-500/15">
        <div className="h-full rounded-full bg-violet-500" style={{ width: `${parte}%` }} />
      </div>
    </div>
  );
}

/** Registros del mes de quienes se fueron sin atender (botón "Se fue" de la Agenda), de la sucursal elegida. */
export function useNoAtendidos(businessId: string | null | undefined, monthKey: string) {
  // Solo los de la sucursal elegida (una sucursal nueva arranca en 0).
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: ["clientes-no-atendidos", businessId, activeBranchId, monthKey],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: async () => {
      const { desde, hasta } = rangoMes(monthKey);
      let consulta = (supabase.from("clientes_no_atendidos" as any) as any)
        .select("occurred_at,preferencia,requested_employee_id")
        .eq("business_id", businessId)
        .gte("occurred_at", desde)
        .lt("occurred_at", hasta);
      if (activeBranchId) consulta = consulta.or(`branch_id.eq.${activeBranchId},branch_id.is.null`);
      const [reg, emp]: any[] = await Promise.all([consulta, supabase.from("employees").select("id,full_name").eq("business_id", businessId!)]);
      if (reg.error) throw new Error(reg.error.message);
      return {
        filas: (reg.data ?? []) as FilaNoAtendido[],
        nombres: new Map(((emp.data ?? []) as any[]).map((e) => [e.id as string, e.full_name as string])),
      };
    },
  });
}

/**
 * Asesor IA: ventas que no se hicieron porque el cliente se fue sin atender. Separa la falta de lugar general de la
 * demanda por un profesional puntual y del precio. No son clientes perdidos por dejar de venir.
 */
export function ClientesPerdidosCard({
  businessId,
  monthKey,
  ticket,
}: {
  businessId: string | null | undefined;
  monthKey: string;
  ticket: number | null;
}) {
  const consulta = useNoAtendidos(businessId, monthKey);
  const nombres = consulta.data?.nombres ?? new Map<string, string>();
  if (!consulta.data && !consulta.isError) return null;
  const r = consulta.data ? resumirNoAtendidos(consulta.data.filas, ticket) : null;

  return (
    <section className="cj-tarjeta px-4 pt-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <DoorOpen className="cj-violeta size-5 shrink-0" /> Oportunidades de venta perdidas
      </h2>
      {!r ? (
        <p className="cj-suave py-4 text-sm">No se pudieron cargar los registros. Probá de nuevo en un momento.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 pb-4">
            <div className="pr-3">
              <div className="cj-suave text-sm">Clientes sin atender</div>
              <div className={`${r.total > 0 ? "cj-rojo" : "cj-texto"} text-3xl font-bold tabular-nums`}>{r.total}</div>
            </div>
            <div className="cj-linea border-l pl-3">
              <div className="cj-suave text-sm">Ingresos potenciales</div>
              <div className={`${r.noConcretado > 0 ? "cj-amarillo" : "cj-texto"} text-[clamp(1.35rem,6.5vw,1.875rem)] font-bold leading-9 tabular-nums`}>{r.noConcretado > 0 ? fmtAR(r.noConcretado) : "—"}</div>
              {r.noConcretado > 0 && <div className="cj-suave text-[13px]">Importe estimado</div>}
            </div>
          </div>
          {r.total > 0 && (
            <>
              <div className="cj-linea border-t py-3">
                <h3 className="cj-texto pb-1 text-[15px] font-bold">Motivos</h3>
                <Motivo nombre="Sin disponibilidad" n={r.sinDisponibilidad} total={r.total} />
                <Motivo nombre="Por el precio" n={r.porPrecio} total={r.total} />
                <Motivo nombre="Profesional no disponible" n={r.profesionalNoDisponible} total={r.total} />
                {r.pedidos.map(([id, n]) => (
                  <Linea key={id ?? "sin"} nombre={(id && nombres.get(id)) || "Profesional sin indicar"} n={n} suave />
                ))}
                {r.noConcretado > 0 && (
                  <p className="cj-suave pt-2 text-[13px] leading-snug">Ingresos no concretados: estimación basada en el ticket promedio del mes y los clientes sin atender registrados.</p>
                )}
              </div>
              <SeccionPlegable suelta={false} titulo="Por día de la semana" Icon={CalendarDays}>
                {r.porDia.map((d) => (
                  <Linea key={d.nombre} nombre={d.nombre} n={d.n} />
                ))}
              </SeccionPlegable>
              <SeccionPlegable suelta={false} titulo="Por horario" Icon={Clock}>
                {r.porHora.map((h) => (
                  <Linea key={h.nombre} nombre={h.nombre} n={h.n} />
                ))}
              </SeccionPlegable>
            </>
          )}
        </>
      )}
    </section>
  );
}
