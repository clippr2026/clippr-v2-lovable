import * as React from "react";
import { ChevronRight, Gauge } from "lucide-react";
import { DetalleIndicador } from "@/components/advisor/detalle-indicador";
import { diaMasFlojo } from "@/lib/diagnostico";
import { variacionOcupacion, type OcupacionPeriodo } from "@/lib/ocupacion";

/** Diagnóstico: cuánto lugar queda. La tabla completa es la misma ventana de detalle que abre Análisis. */
export function OcupacionMesCard({
  ocupacion,
  anterior,
  monthKey,
  vsLabel,
  hoy,
  diasHabituales,
}: {
  diasHabituales: number[];
  ocupacion: OcupacionPeriodo | null;
  anterior: OcupacionPeriodo | null;
  monthKey: string;
  vsLabel: string;
  hoy: string;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const usada = ocupacion?.atendida ?? null;
  if (usada == null) return null;
  const libre = Math.max(0, 100 - usada);
  const flojo = diaMasFlojo(ocupacion, diasHabituales);
  return (
    <section className="cj-tarjeta px-4 pt-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <Gauge className="cj-violeta size-5 shrink-0" /> Oportunidad de ocupación
      </h2>
      <div className="mt-3 grid grid-cols-2">
        <div className="pr-3">
          <div className="cj-suave text-sm">Capacidad utilizada</div>
          <div className="cj-texto text-3xl font-bold tabular-nums">{usada}%</div>
        </div>
        <div className="cj-linea border-l pl-3">
          <div className="cj-suave text-sm">Capacidad disponible</div>
          <div className="cj-texto text-3xl font-bold tabular-nums">{libre}%</div>
        </div>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-violet-500/15">
        <div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.min(100, usada)}%` }} />
      </div>
      {flojo && (
        <p className="cj-suave mt-2.5 text-sm leading-snug">
          El {flojo.nombre} es el día con menor ocupación atendida ({flojo.atendida}%).
        </p>
      )}
      <button type="button" onClick={() => setAbierto(true)} className="cj-linea cj-violeta mt-3 flex min-h-12 w-full touch-manipulation items-center justify-between border-t text-left text-sm font-semibold">
        Ver detalle de ocupación
        <ChevronRight className="size-4" />
      </button>
      <DetalleIndicador
        kind={abierto ? "ocupacion" : null}
        onClose={() => setAbierto(false)}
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
