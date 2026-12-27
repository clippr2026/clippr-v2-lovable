import * as React from "react";
import { Gauge, Info } from "lucide-react";
import { useGuia } from "@/components/advisor/como-se-calcula";
import { OCUPACION_AGENDADA_TEXTO, OCUPACION_ATENDIDA_TEXTO, type OcupacionPeriodo } from "@/lib/ocupacion";

// Mismo semáforo que la Agenda para la atendida: rojo hasta 49%, amarillo de 50 a 69 y verde desde 70.
const tonoAtendida = (pct: number) =>
  pct >= 70 ? { texto: "cj-verde", barra: "bg-emerald-400" } : pct >= 50 ? { texto: "cj-amarillo", barra: "bg-amber-400" } : { texto: "cj-rojo", barra: "bg-rose-400" };
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];

function Barra({ pct, clase }: { pct: number; clase: string }) {
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-violet-500/15">
      <div className={`h-full rounded-full ${clase}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

/** Ocupación del mes: agendada y atendida, en general y por día de la semana, sobre las mismas jornadas. */
export function OcupacionMesCard({ ocupacion }: { ocupacion: OcupacionPeriodo | null }) {
  const { raiz, abrir, guia } = useGuia<HTMLElement>();
  const explicar = () =>
    abrir(
      [["agendada", OCUPACION_AGENDADA_TEXTO], ["atendida", OCUPACION_ATENDIDA_TEXTO]].map(([clave, texto]) => {
        const [titulo, ...resto] = texto.split(": ");
        const t = resto.join(": ");
        return { clave, titulo, texto: t.charAt(0).toUpperCase() + t.slice(1) };
      }),
    );
  const agendada = ocupacion?.agendada ?? null;
  const atendida = ocupacion?.atendida ?? null;
  const porDia = ORDEN_SEMANA.map((dow) => ocupacion?.porDia.find((d) => d.dow === dow)).filter((d): d is OcupacionPeriodo["porDia"][number] => !!d);
  return (
    <section ref={raiz} className="cj-tarjeta p-4">
      {guia}
      <div className="flex items-center justify-between gap-2">
        <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
          <Gauge className="cj-violeta size-5" /> Ocupación del mes
        </h2>
        <button type="button" aria-label="Qué significan Agendada y Atendida" aria-haspopup="dialog" onClick={explicar} className="grid size-11 shrink-0 touch-manipulation place-items-center">
          <Info className="cj-violeta size-5" />
        </button>
      </div>
      <div className="mt-1 grid grid-cols-2">
        <div data-guia="agendada" className="pr-3">
          <div className="cj-suave text-sm">Agendada</div>
          <div className="cj-violeta text-3xl font-bold tabular-nums">{agendada == null ? "—" : `${agendada}%`}</div>
          <Barra pct={agendada ?? 0} clase="bg-violet-500" />
        </div>
        <div data-guia="atendida" className="cj-linea border-l pl-3">
          <div className="cj-suave text-sm">Atendida</div>
          <div className={`${atendida == null ? "cj-texto" : tonoAtendida(atendida).texto} text-3xl font-bold tabular-nums`}>{atendida == null ? "—" : `${atendida}%`}</div>
          <Barra pct={atendida ?? 0} clase={tonoAtendida(atendida ?? 0).barra} />
        </div>
      </div>
      {porDia.length > 0 && (
        <div className="cj-linea mt-4 border-t pt-3">
          <div className="cj-suave grid grid-cols-[5.5rem_1fr_1fr] gap-3 pb-1 text-[13px]">
            <span>Por día</span>
            <span className="text-right">Agendada</span>
            <span className="text-right">Atendida</span>
          </div>
          <div className="space-y-2.5">
            {porDia.map((d) => (
              <div key={d.dow} className="grid grid-cols-[5.5rem_1fr_1fr] items-center gap-3 text-sm">
                <span className="cj-texto font-semibold">{DIAS[d.dow]}</span>
                <div>
                  <div className="cj-violeta text-right font-semibold tabular-nums">{d.agendada}%</div>
                  <Barra pct={d.agendada} clase="bg-violet-500" />
                </div>
                <div>
                  <div className={`${tonoAtendida(d.atendida).texto} text-right font-semibold tabular-nums`}>{d.atendida}%</div>
                  <Barra pct={d.atendida} clase={tonoAtendida(d.atendida).barra} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
