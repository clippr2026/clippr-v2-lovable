import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Calculator, CalendarDays, Clock, Lightbulb, ListChecks, Users } from "lucide-react";
import { DetalleIndicador } from "@/components/advisor/detalle-indicador";
import { useAuth } from "@/hooks/use-auth";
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

const ICONO = { ocupacion: CalendarDays, clientes: Users, precios: Calculator, lugar: Clock } as const;

/** Qué hacer, según la ocupación, la retención y quienes se fueron sin atender. Cada acción lleva a donde se hace. */
export function AccionesRecomendadas({
  businessId,
  monthKey,
  score,
  ocupacion,
  anterior,
  diasHabituales,
  vsLabel,
  hoy,
  onSimular,
}: {
  businessId: string | null | undefined;
  monthKey: string;
  score: HealthScore | null;
  ocupacion: OcupacionPeriodo | null;
  anterior: OcupacionPeriodo | null;
  diasHabituales: number[];
  vsLabel: string;
  hoy: string;
  onSimular: () => void;
}) {
  const navigate = useNavigate();
  const { profile, permissions } = useAuth();
  const esDueno = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [verOcupacion, setVerOcupacion] = React.useState(false);
  const consulta = useNoAtendidos(businessId, monthKey);
  const r = resumirNoAtendidos(consulta.data?.filas ?? [], null);
  const acciones = accionesRecomendadas({ score, ocupacion, diasHabituales, sinDisponibilidad: r.sinDisponibilidad, porPrecio: r.porPrecio });
  if (acciones.length === 0) return null;
  // Sin permiso para la pantalla de destino, la recomendación se muestra igual, sin el acceso.
  const ir: Record<Accion["clave"], (() => void) | null> = {
    ocupacion: () => setVerOcupacion(true),
    precios: onSimular,
    clientes: esDueno || permissions.clientes ? () => void navigate({ to: "/clients" }) : null,
    lugar: esDueno || permissions.agenda ? () => void navigate({ to: "/agenda" }) : null,
  };
  return (
    <section className="cj-tarjeta px-4 pt-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </h2>
      <ul className="mt-1">
        {acciones.map((a) => {
          const Icono = ICONO[a.clave];
          const abrir = ir[a.clave];
          return (
            <li key={a.clave} className="cj-linea flex gap-3 border-b py-3 last:border-b-0">
              <Icono className="cj-violeta mt-0.5 size-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <h3 className="cj-texto text-[15px] font-bold leading-snug">{a.titulo}</h3>
                <p className="cj-suave mt-0.5 text-sm leading-relaxed">{a.texto}</p>
                {abrir && (
                  <button type="button" onClick={abrir} className="cj-violeta -mb-2 flex min-h-11 touch-manipulation items-center gap-1.5 text-sm font-bold">
                    {a.boton} <ArrowRight className="size-4" />
                  </button>
                )}
              </div>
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
