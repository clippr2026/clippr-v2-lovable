import * as React from "react";
import { ArrowDownWideNarrow, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Lista desplegable propia de Clippr (la del celular abre una ventana del sistema que no combina). */
export function SelectorOrden<T extends string>({ valor, opciones, onChange }: { valor: T; opciones: ReadonlyArray<{ id: T; nombre: string }>; onChange: (v: T) => void }) {
  const [abierto, setAbierto] = React.useState(false);
  const actual = opciones.find((o) => o.id === valor) ?? opciones[0];
  return (
    <div className="relative">
      <button type="button" aria-haspopup="listbox" aria-expanded={abierto} aria-label="Ordenar" onClick={() => setAbierto((v) => !v)} className="cj-tarjeta cj-texto flex h-11 touch-manipulation items-center gap-2 rounded-full! px-3.5 text-sm font-semibold">
        <ArrowDownWideNarrow className="cj-violeta size-4 shrink-0" />
        {actual.nombre}
        <ChevronDown className={cn("cj-suave size-4 transition-transform", abierto && "rotate-180")} />
      </button>
      {abierto && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden onClick={() => setAbierto(false)} />
          <ul role="listbox" className="cj-tarjeta absolute right-0 top-12 z-50 w-52 rounded-2xl! p-1.5 shadow-xl">
            {opciones.map((o) => (
              <li key={o.id} role="option" aria-selected={o.id === valor}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(o.id);
                    setAbierto(false);
                  }}
                  className="cj-texto flex min-h-11 w-full touch-manipulation items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-semibold"
                >
                  {o.nombre}
                  {o.id === valor && <Check className="cj-violeta size-4 shrink-0" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
