import * as React from "react";
import { ChevronDown, Info } from "lucide-react";
import { cn } from "@/lib/utils";

/** Contenido que se despliega y se pliega con una animación corta (sin animación si el teléfono pide menos movimiento). */
export function Desplegable({ abierto, children }: { abierto: boolean; children: React.ReactNode }) {
  return (
    <div
      inert={!abierto}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
        abierto ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/** Explicaciones de un detalle, cerradas al entrar: la pantalla muestra los números y acá se aclara de dónde salen. */
export function ComoSeCalcula({ children }: { children: React.ReactNode }) {
  const [abierto, setAbierto] = React.useState(false);
  return (
    <div className="cj-linea mt-4 border-t pt-1">
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className="cj-texto flex min-h-11 w-full touch-manipulation items-center gap-2 text-left text-[13.5px] font-semibold"
      >
        <Info className="cj-violeta size-4 shrink-0" />
        <span className="flex-1">¿Cómo se calcula?</span>
        <ChevronDown className={cn("cj-suave size-4 shrink-0 transition-transform duration-300 motion-reduce:transition-none", abierto && "rotate-180")} />
      </button>
      <Desplegable abierto={abierto}>
        <div className="cj-suave space-y-1.5 pb-1 text-[12.5px] leading-snug">{children}</div>
      </Desplegable>
    </div>
  );
}
