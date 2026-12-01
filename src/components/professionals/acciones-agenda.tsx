import * as React from "react";
import { Check, List, Plus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type EstadoAgenda = { id: string; label: string; cantidad: number; color: string };
export type AccionAgenda = { id: string; label: string; Icono: LucideIcon; color: string; onClick: () => void };

const MENU =
  "menu-estados absolute right-0 top-14 z-[61] w-64 overflow-hidden rounded-2xl border border-white/10 bg-[#15131f] py-1 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)]";
const FILA = "flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium transition hover:bg-white/[0.06]";

/** Cabecera de Mi Agenda: los mismos botones de lista y «+» que Agenda. */
export function AccionesAgenda({
  estados,
  filtro,
  onFiltro,
  acciones,
}: {
  estados: EstadoAgenda[];
  filtro: string | null;
  onFiltro: (id: string | null) => void;
  acciones: AccionAgenda[];
}) {
  const [abierto, setAbierto] = React.useState<"estados" | "nuevo" | null>(null);
  const elegir = (id: string | null) => {
    setAbierto(null);
    onFiltro(id);
  };
  return (
    <div className="relative z-30 flex items-center justify-between gap-3">
      <h2 className="font-display text-[22px] font-extrabold leading-tight tracking-tight">Mi Agenda</h2>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Estados de los turnos"
          aria-expanded={abierto === "estados"}
          onClick={() => setAbierto(abierto === "estados" ? null : "estados")}
          className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full text-violet-300 active:bg-white/10", filtro && "bg-violet-500/20")}
        >
          <List className="h-6 w-6" />
        </button>
        {acciones.length > 0 ? (
          <button
            type="button"
            aria-label="Nuevo"
            aria-expanded={abierto === "nuevo"}
            onClick={() => setAbierto(abierto === "nuevo" ? null : "nuevo")}
            className="boton-mas grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-violet-500/20 text-violet-200 transition active:scale-95"
          >
            <Plus className="h-6 w-6" />
          </button>
        ) : null}
      </div>
      {abierto ? <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-[60] cursor-default" onClick={() => setAbierto(null)} /> : null}
      {abierto === "estados" ? (
        <div role="menu" className={MENU}>
          <button type="button" role="menuitemradio" aria-checked={!filtro} onClick={() => elegir(null)} className={FILA}>
            <List className="h-4 w-4 shrink-0 text-violet-300" />
            <span className="flex-1">Todos</span>
            {!filtro ? <Check className="h-4 w-4 text-violet-300" /> : null}
          </button>
          {estados.map((e) => (
            <button key={e.id} type="button" role="menuitemradio" aria-checked={filtro === e.id} onClick={() => elegir(e.id)} className={FILA}>
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: e.color }} />
              <span className="flex-1">{e.label}</span>
              <span className="tabular-nums font-bold">{e.cantidad}</span>
              {filtro === e.id ? <Check className="h-4 w-4 text-violet-300" /> : null}
            </button>
          ))}
        </div>
      ) : null}
      {abierto === "nuevo" ? (
        <div role="menu" className={MENU}>
          {acciones.map((a) => (
            <button
              key={a.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setAbierto(null);
                a.onClick();
              }}
              className={FILA}
            >
              <a.Icono className="h-4 w-4 shrink-0" style={{ color: a.color }} />
              <span className="whitespace-nowrap">{a.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
