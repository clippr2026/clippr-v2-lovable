import * as React from "react";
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

function Linea({ nombre, n, suave }: { nombre: string; n: number; suave?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className={suave ? "cj-suave pl-3 text-sm" : "cj-texto text-sm font-medium"}>{nombre}</span>
      <span className="cj-texto text-base font-bold tabular-nums">{n}</span>
    </div>
  );
}

/**
 * Asesor IA: clientes que se fueron sin atender en el mes (botón "Se fue" de la Agenda). Separa la falta de lugar general
 * de la demanda por un profesional puntual y del precio.
 */
export function ClientesPerdidosCard({
  businessId,
  monthKey,
  monthLabel,
  ticket,
}: {
  businessId: string | null | undefined;
  monthKey: string;
  monthLabel: string;
  ticket: number | null;
}) {
  const [filas, setFilas] = React.useState<FilaNoAtendido[] | "error" | null>(null);
  const [nombres, setNombres] = React.useState<Map<string, string>>(new Map());

  React.useEffect(() => {
    if (!businessId) return setFilas(null);
    let cancelled = false;
    setFilas(null);
    const { desde, hasta } = rangoMes(monthKey);
    void Promise.all([
      (supabase.from("clientes_no_atendidos" as any) as any)
        .select("occurred_at,preferencia,requested_employee_id")
        .eq("business_id", businessId)
        .gte("occurred_at", desde)
        .lt("occurred_at", hasta),
      supabase.from("employees").select("id,full_name").eq("business_id", businessId),
    ]).then(([reg, emp]: any[]) => {
      if (cancelled) return;
      setFilas(reg.error ? "error" : ((reg.data ?? []) as FilaNoAtendido[]));
      setNombres(new Map(((emp.data ?? []) as any[]).map((e) => [e.id as string, e.full_name as string])));
    });
    return () => {
      cancelled = true;
    };
  }, [businessId, monthKey]);

  if (filas === null) return null;
  const r = filas === "error" ? null : resumirNoAtendidos(filas, ticket);

  return (
    <section>
      <div className="mb-2.5 px-1">
        <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
          <DoorOpen className="cj-violeta size-5" /> Clientes que se fueron
        </h2>
        <p className="cj-suave text-[13px]">{monthLabel}</p>
      </div>
      {!r ? (
        <div className="cj-tarjeta cj-suave px-4 py-5 text-sm">No se pudieron cargar los registros. Probá de nuevo en un momento.</div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="cj-tarjeta p-3.5">
              <div className="cj-suave text-[13px]">Clientes sin atender</div>
              <div className={`${r.total > 0 ? "cj-rojo" : "cj-texto"} mt-1 text-3xl font-bold tabular-nums`}>{r.total}</div>
            </div>
            <div className="cj-tarjeta p-3.5">
              <div className="cj-suave text-[13px]">Ingresos no concretados</div>
              <div className={`${r.noConcretado > 0 ? "cj-rojo" : "cj-texto"} mt-1 text-2xl font-bold tabular-nums`}>{r.noConcretado > 0 ? fmtAR(r.noConcretado) : "—"}</div>
              <div className="cj-suave mt-0.5 text-[12px] leading-snug">Estimado con el ticket promedio</div>
            </div>
          </div>
          {r.total > 0 && (
            <>
              <div className="cj-tarjeta px-3.5 py-2">
                <div className="cj-suave py-1 text-[13px]">Motivos</div>
                <Linea nombre="Sin disponibilidad" n={r.sinDisponibilidad} />
                <Linea nombre="Profesional no disponible" n={r.profesionalNoDisponible} />
                {r.pedidos.map(([id, n]) => (
                  <Linea key={id ?? "sin"} nombre={(id && nombres.get(id)) || "Profesional sin indicar"} n={n} suave />
                ))}
                <Linea nombre="Por el precio" n={r.porPrecio} />
              </div>
              <SeccionPlegable titulo="Por día de la semana" Icon={CalendarDays}>
                {r.porDia.map((d) => (
                  <Linea key={d.nombre} nombre={d.nombre} n={d.n} />
                ))}
              </SeccionPlegable>
              <SeccionPlegable titulo="Por horario" Icon={Clock}>
                {r.porHora.map((h) => (
                  <Linea key={h.nombre} nombre={h.nombre} n={h.n} />
                ))}
              </SeccionPlegable>
            </>
          )}
        </div>
      )}
    </section>
  );
}
