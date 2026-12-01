import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

/** Estado: [id, nombre, color, cantidad]. */
export type OpcionEstado = [string, string, string, number];

/** Filtro de estados de la Agenda y de Mi Agenda: botón compacto con contador; elegir un estado abre sus turnos. */
export function SelectorEstados({
  opciones,
  onElegir,
  elegido,
  total: totalFijo,
  onAbrir,
  compacto = false,
}: {
  opciones: OpcionEstado[];
  onElegir: (id: string | null) => void;
  elegido: string | null;
  /** Turnos del día, si no es la suma de todas las opciones. */
  total?: number;
  /** Para cerrar otros desplegables al abrir este. */
  onAbrir?: () => void;
  /** Escritorio: más bajo. */
  compacto?: boolean;
}) {
  const [posicion, setPosicion] = React.useState<{ top: number; right: number } | null>(null);
  const total = totalFijo ?? opciones.reduce((t, o) => t + o[3], 0);
  const actual = opciones.find((o) => o[0] === elegido);
  const color = actual?.[2] ?? "#a78bfa";
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          // El menú (256 px) queda alineado al botón sin salirse de la pantalla.
          setPosicion(posicion ? null : { top: r.bottom + 6, right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 264)) });
          onAbrir?.();
        }}
        aria-expanded={!!posicion}
        aria-label={`Filtrar por estado: ${actual?.[1] ?? "Todos"} (${actual?.[3] ?? total})`}
        data-activo={actual ? true : undefined}
        className={cn("filtro-estado inline-flex shrink-0 items-center gap-1.5 rounded-full pl-3 pr-2 font-semibold", compacto ? "h-8 text-xs" : "h-11 text-sm")}
        style={{ ["--c" as string]: color } as React.CSSProperties}
      >
        <Filter className="h-4 w-4 shrink-0" style={{ color }} />
        <span className="filtro-numero tabular-nums">{actual?.[3] ?? total}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 opacity-70 transition-transform", posicion && "rotate-180")} />
      </button>
      {posicion && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="fixed inset-0 z-[60]" onClick={() => setPosicion(null)} />
              <div style={posicion} className="menu-estados fixed z-[61] w-64 rounded-2xl border border-white/10 bg-[#15131f] p-1.5 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)] animate-fade-up">
                <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/50">Ver en la agenda</p>
                {[["todos", "Todos", "#94a3b8", total] as OpcionEstado, ...opciones].map(([id, nombre, color, cantidad], i) => {
                  const marcado = id === "todos" ? !elegido : elegido === id;
                  return (
                    <React.Fragment key={id}>
                      {i === 1 && <div className="my-1 h-px bg-white/10" />}
                      <button
                        type="button"
                        onClick={() => {
                          setPosicion(null);
                          onElegir(id === "todos" ? null : id);
                        }}
                        className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-white hover:bg-white/[0.06]", marcado && "font-semibold")}
                      >
                        <span
                          className="grid h-5 w-5 shrink-0 place-items-center rounded-full border"
                          style={marcado ? { background: color, borderColor: color, color: "#0b0a14" } : { borderColor: "rgba(127,127,140,0.45)" }}
                        >
                          {marcado && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="flex-1">{nombre}</span>
                        <span className="tabular-nums text-white/60">{cantidad}</span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
