import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Fila desplegable del Asesor IA, cerrada al abrir. Va suelta (con `cj-tarjeta`) o dentro de otra tarjeta. */
export function SeccionPlegable({
  titulo,
  Icon,
  suelta = true,
  children,
}: {
  titulo: string;
  Icon: React.ComponentType<{ className?: string }>;
  suelta?: boolean;
  children: React.ReactNode;
}) {
  const [abierta, setAbierta] = React.useState(false);
  return (
    <div className={cn(suelta ? "cj-tarjeta overflow-hidden" : "cj-linea border-t")}>
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => setAbierta((v) => !v)}
        className={cn("flex min-h-12 w-full touch-manipulation items-center gap-3 py-2 text-left", suelta && "px-3.5")}
      >
        <Icon className="cj-violeta size-5 shrink-0" />
        <span className="cj-texto min-w-0 flex-1 text-[15px] font-semibold leading-tight">{titulo}</span>
        <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", abierta && "rotate-180")} />
      </button>
      {abierta && <div className={cn("cj-linea border-t pt-1", suelta ? "px-3.5 pb-3" : "pb-2")}>{children}</div>}
    </div>
  );
}
