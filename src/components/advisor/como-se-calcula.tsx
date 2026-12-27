import * as React from "react";
import { Info } from "lucide-react";
import { Recorrido, pasosVisibles, type PasoRecorrido } from "@/components/ui/recorrido";

/** Explicación con el mismo recorrido que Clientes: la pantalla se oscurece y queda iluminado lo que se explica
 * (los elementos con `data-guia`). `raiz` es el bloque donde se buscan. */
export function useGuia<T extends HTMLElement = HTMLDivElement>() {
  const raiz = React.useRef<T>(null);
  const [pasos, setPasos] = React.useState<PasoRecorrido[] | null>(null);
  const abrir = (todos: PasoRecorrido[]) => {
    const visibles = pasosVisibles(raiz.current, todos);
    if (visibles.length) setPasos(visibles);
  };
  return { raiz, abrir, guia: pasos ? <Recorrido raiz={raiz} pasos={pasos} onCerrar={() => setPasos(null)} /> : null };
}

/** Bloque de un detalle con su «¿Cómo se calcula?» al pie: la pantalla muestra los números y acá se aclara de dónde salen. */
export function ComoSeCalcula({ pasos, children }: { pasos: PasoRecorrido[]; children: React.ReactNode }) {
  const { raiz, abrir, guia } = useGuia();
  return (
    <div>
      <div ref={raiz}>{children}</div>
      {guia}
      {pasos.length > 0 && (
        <div className="cj-linea mt-4 border-t pt-1">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => abrir(pasos)}
            className="cj-texto flex min-h-11 w-full touch-manipulation items-center gap-2 text-left text-[13.5px] font-semibold"
          >
            <Info className="cj-violeta size-4 shrink-0" />
            ¿Cómo se calcula?
          </button>
        </div>
      )}
    </div>
  );
}
