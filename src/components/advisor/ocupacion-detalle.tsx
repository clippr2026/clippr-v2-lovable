import * as React from "react";
import { CalendarDays, CalendarRange, Clock, Users } from "lucide-react";
import { ComoSeCalcula } from "@/components/advisor/como-se-calcula";
import { Seccion, Titulo } from "@/components/advisor/rendimiento-detalle";
import { cn } from "@/lib/utils";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];
// Mismo semáforo que la Agenda para la atendida: rojo hasta 49%, amarillo de 50 a 69 y verde desde 70.
const tono = (pct: number) =>
  pct >= 70 ? { texto: "cj-verde", barra: "bg-emerald-400" } : pct >= 50 ? { texto: "cj-amarillo", barra: "bg-amber-400" } : { texto: "cj-rojo", barra: "bg-rose-400" };
const horas = (minutos: number) => `${Math.round(minutos / 60).toLocaleString("es-AR")} h`;
const puntos = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1).replace(".", ",")} puntos porcentuales`;

function Barra({ pct, clase }: { pct: number; clase: string }) {
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-violet-500/10">
      <div className={cn("h-full rounded-full", clase)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

type Fila = { clave: string; label: string; agendada: number; atendida: number; detalle?: string };

/** Agendada y atendida de cada fila, en dos columnas. */
function Tabla({ filas }: { filas: Fila[] }) {
  if (filas.length === 0) return <p className="cj-suave text-sm">Sin jornadas terminadas en el mes.</p>;
  const columnas = "grid grid-cols-[minmax(6rem,1.3fr)_1fr_1fr] gap-3";
  return (
    <div>
      <div className={cn(columnas, "cj-suave pb-1 text-[12.5px]")}>
        <span />
        <span className="text-right">Agendada</span>
        <span className="text-right">Atendida</span>
      </div>
      <div className="divide-y divide-violet-500/15">
        {filas.map((f) => (
          <div key={f.clave} className={cn(columnas, "items-center py-2 text-sm")}>
            <div className="min-w-0">
              <div className="cj-texto font-semibold">{f.label}</div>
              {f.detalle && <div className="cj-suave text-[12px] leading-tight">{f.detalle}</div>}
            </div>
            <div>
              <div className="cj-violeta text-right font-semibold tabular-nums">{f.agendada}%</div>
              <Barra pct={f.agendada} clase="bg-violet-500" />
            </div>
            <div>
              <div className={cn("text-right font-semibold tabular-nums", tono(f.atendida).texto)}>{f.atendida}%</div>
              <Barra pct={f.atendida} clase={tono(f.atendida).barra} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const libres = (r: { disponible: number; minutosAtendidos: number }) => `${horas(r.disponible - r.minutosAtendidos)} libres de ${horas(r.disponible)}`;
const fila = (clave: string, label: string, r: { agendada: number | null; atendida: number | null; disponible: number; minutosAtendidos: number }): Fila => ({
  clave,
  label,
  agendada: r.agendada ?? 0,
  atendida: r.atendida ?? 0,
  detalle: libres(r),
});

/** Ocupación del mes: cuánto del horario disponible se usó y dónde queda lugar. */
export function OcupacionDetalle({
  ocupacion,
  diferencia,
  vsLabel,
  monthKey,
}: {
  ocupacion: OcupacionPeriodo | null;
  /** Puntos porcentuales de la atendida contra el período anterior; null si no hay con qué comparar. */
  diferencia: number | null;
  vsLabel: string;
  monthKey: string;
}) {
  if (!ocupacion || ocupacion.agendada == null || ocupacion.atendida == null) {
    return <p className="cj-suave text-sm">Todavía no hay jornadas terminadas para medir la ocupación.</p>;
  }
  const [y, m] = monthKey.split("-").map(Number);
  const ultimo = new Date(y, m, 0).getDate();
  const porDia = ORDEN_SEMANA.map((dow) => ocupacion.porDia.find((d) => d.dow === dow))
    .filter((d): d is OcupacionPeriodo["porDia"][number] => !!d)
    .map((d): Fila => ({ clave: String(d.dow), label: DIAS[d.dow], agendada: d.agendada, atendida: d.atendida }));
  // Primero quien tiene más horas sin usar.
  const profesionales = [...(ocupacion.profesionales ?? [])]
    .sort((a, b) => b.disponible - b.minutosAtendidos - (a.disponible - a.minutosAtendidos))
    .map((p) => fila(p.id, p.nombre, p));
  const porHora = (ocupacion.porHora ?? []).map((h) => fila(String(h.hour), `${h.hour} a ${h.hour + 1} h`, h));
  const porSemana = (ocupacion.porSemana ?? []).map((s) =>
    fila(String(s.semana), `Del ${(s.semana - 1) * 7 + 1} al ${Math.min(s.semana * 7, ultimo)}`, s),
  );
  const tarjeta = "cj-tarjeta min-w-0 p-3.5";
  const titulo = "cj-suave text-[13px] leading-snug";
  return (
    <ComoSeCalcula
      pasos={[
        { clave: "agendada", titulo: "Ocupación agendada", texto: "Qué parte de las horas disponibles quedó reservada con turnos." },
        { clave: "atendida", titulo: "Ocupación atendida", texto: "Qué parte de las horas disponibles se usó para atender clientes, con turno o por orden de llegada." },
        {
          clave: "libre",
          titulo: "Horas disponibles",
          texto: "El horario de cada profesional en los días que trabajó, sin descansos, bloqueos ni días cerrados. Lo que no se usó para atender es la capacidad sin utilizar.",
          nota: "Solo cuenta días terminados. Por franja horaria, la hora de cada atención se estima por el momento del cobro.",
        },
      ]}
    >
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div data-guia="agendada" className={tarjeta}>
            <div className={titulo}>Ocupación agendada</div>
            <div className="cj-texto mt-1 text-[26px] font-bold tabular-nums">{ocupacion.agendada}%</div>
            <Barra pct={ocupacion.agendada} clase="bg-violet-500" />
          </div>
          <div data-guia="atendida" className={tarjeta}>
            <div className={titulo}>Ocupación atendida</div>
            <div className={cn("mt-1 text-[26px] font-bold tabular-nums", tono(ocupacion.atendida).texto)}>{ocupacion.atendida}%</div>
            {diferencia != null && (
              <div className="mt-0.5 leading-tight">
                <div className={cn("text-[12.5px] font-semibold", diferencia > 0 ? "cj-verde" : diferencia < 0 ? "cj-rojo" : "cj-suave")}>{puntos(diferencia)}</div>
                <div className="cj-suave text-[12px]">{vsLabel}</div>
              </div>
            )}
          </div>
        </div>
        <div data-guia="libre" className={tarjeta}>
          <div className={titulo}>Capacidad sin utilizar</div>
          <div className="cj-texto mt-1 text-[26px] font-bold tabular-nums">{100 - ocupacion.atendida}%</div>
          <div className="cj-linea mt-2.5 grid grid-cols-3 gap-2 border-t pt-2.5">
            {[
              ["Disponibles", ocupacion.disponible],
              ["Ocupadas", ocupacion.minutosAtendidos],
              ["Sin utilizar", ocupacion.disponible - ocupacion.minutosAtendidos],
            ].map(([label, min]) => (
              <div key={label} className="min-w-0">
                <div className="cj-suave text-[12px]">{label}</div>
                <div className="cj-texto text-[15px] font-bold tabular-nums">{horas(Number(min))}</div>
              </div>
            ))}
          </div>
        </div>

        <Titulo>Detalle de ocupación</Titulo>
        <Seccion titulo="Por día de la semana" Icon={CalendarDays} inicial>
          <Tabla filas={porDia} />
        </Seccion>
        <Seccion titulo="Por profesional" Icon={Users}>
          <Tabla filas={profesionales} />
        </Seccion>
        <Seccion titulo="Por franja horaria" Icon={Clock}>
          <Tabla filas={porHora} />
        </Seccion>
        <Seccion titulo="Por semana del mes" Icon={CalendarRange}>
          <Tabla filas={porSemana} />
        </Seccion>
      </div>
    </ComoSeCalcula>
  );
}
