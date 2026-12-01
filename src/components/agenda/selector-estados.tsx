import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Estado: [id, nombre, color, cantidad]. */
export type OpcionEstado = [string, string, string, number];

/** Desplegable «Todos» de la Agenda: contadores por estado; elegir uno abre sus turnos. */
export function SelectorEstados({ opciones, onElegir, elegido }: { opciones: OpcionEstado[]; onElegir: (id: string | null) => void; elegido: string | null }) {
  const [posicion, setPosicion] = React.useState<{ top: number; right: number } | null>(null);
  const total = opciones.reduce((t, o) => t + o[3], 0);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPosicion(posicion ? null : { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
        }}
        aria-expanded={!!posicion}
        data-activo={true}
        className="filtro-estado inline-flex h-8 w-full min-w-0 items-center gap-1.5 rounded-full pl-3 pr-2 text-xs font-semibold sm:w-60"
        style={{ ["--c" as string]: "#94a3b8" } as React.CSSProperties}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: "#94a3b8" }} />
        <span className="min-w-0 truncate">Todos</span>
        <span className="filtro-numero tabular-nums">{total}</span>
        <span className="flex-1" />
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
