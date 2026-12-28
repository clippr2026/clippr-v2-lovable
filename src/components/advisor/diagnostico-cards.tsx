import { Lightbulb, ListChecks } from "lucide-react";
import { useNoAtendidos } from "@/components/advisor/clientes-perdidos-card";
import { accionesRecomendadas, interpretarSalud } from "@/lib/diagnostico";
import { resumirNoAtendidos } from "@/lib/clientes-no-atendidos-resumen";
import type { HealthScore } from "@/lib/health-score";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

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

/** Qué hacer, según la ocupación, la retención y quienes se fueron sin atender. */
export function AccionesRecomendadas({
  businessId,
  monthKey,
  score,
  ocupacion,
}: {
  businessId: string | null | undefined;
  monthKey: string;
  score: HealthScore | null;
  ocupacion: OcupacionPeriodo | null;
}) {
  const consulta = useNoAtendidos(businessId, monthKey);
  const r = resumirNoAtendidos(consulta.data?.filas ?? [], null);
  const acciones = accionesRecomendadas({ score, ocupacion, sinDisponibilidad: r.sinDisponibilidad, porPrecio: r.porPrecio });
  if (acciones.length === 0) return null;
  return (
    <section className="cj-tarjeta p-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </h2>
      <ul className="mt-1">
        {acciones.map((a) => (
          <li key={a} className="cj-linea cj-texto border-b py-2.5 text-sm leading-relaxed last:border-b-0 last:pb-0">
            {a}
          </li>
        ))}
      </ul>
    </section>
  );
}
