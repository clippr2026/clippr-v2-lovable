import * as React from "react";
import { LayoutGrid, List, Plus, type LucideIcon } from "lucide-react";

export type AccionAgenda = { id: string; label: string; Icono: LucideIcon; color: string; onClick: () => void };

const MENU =
  "menu-estados absolute right-0 top-14 z-[61] w-64 overflow-hidden rounded-2xl border border-white/10 bg-[#15131f] py-1 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)]";
const FILA = "flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium transition hover:bg-white/[0.06]";

/** Cabecera de Mi Agenda: el mismo botón de lista/calendario y el mismo «+» que Agenda. */
export function AccionesAgenda({
  filtro,
  vista,
  onVista,
  acciones,
}: {
  /** Filtro de estados: va a la izquierda del icono de lista. */
  filtro?: React.ReactNode;
  vista: "calendario" | "lista";
  onVista: (v: "calendario" | "lista") => void;
  acciones: AccionAgenda[];
}) {
  const [abierto, setAbierto] = React.useState(false);
  const rotulo = vista === "lista" ? "Ver calendario" : "Ver lista de turnos";
  return (
    <div className="relative z-30 flex items-center justify-between gap-3">
      <h2 className="font-display text-[22px] font-extrabold leading-tight tracking-tight">Mi Agenda</h2>
      <div className="flex items-center gap-1.5">
        {filtro}
        <button
          type="button"
          onClick={() => onVista(vista === "lista" ? "calendario" : "lista")}
          aria-label={rotulo}
          title={rotulo}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-violet-300 active:bg-white/10"
        >
          {vista === "lista" ? <LayoutGrid className="h-6 w-6" /> : <List className="h-6 w-6" />}
        </button>
        {acciones.length > 0 ? (
          <button
            type="button"
            aria-label="Nuevo"
            aria-expanded={abierto}
            onClick={() => setAbierto(!abierto)}
            className="boton-mas grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-violet-500/20 text-violet-200 transition active:scale-95"
          >
            <Plus className="h-6 w-6" />
          </button>
        ) : null}
      </div>
      {abierto ? (
        <>
          <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-[60] cursor-default" onClick={() => setAbierto(false)} />
          <div role="menu" className={MENU}>
            {acciones.map((a) => (
              <button
                key={a.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setAbierto(false);
                  a.onClick();
                }}
                className={FILA}
              >
                <a.Icono className="h-4 w-4 shrink-0" style={{ color: a.color }} />
                <span className="whitespace-nowrap">{a.label}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
