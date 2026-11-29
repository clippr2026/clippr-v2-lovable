import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Fila desplegable del Asesor IA, cerrada al abrir. Va suelta (con `cj-tarjeta`) o dentro de otra tarjeta. */
export function SeccionPlegable({
  titulo,
  detalle,
  Icon,
  suelta = true,
  children,
}: {
  titulo: string;
  detalle?: string;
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
        className="flex min-h-14 w-full touch-manipulation items-center gap-3 px-3.5 py-2.5 text-left"
      >
        <Icon className="cj-violeta size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-[15px] font-semibold leading-tight">{titulo}</span>
          {detalle && <span className="cj-suave mt-0.5 block text-[12.5px] leading-snug">{detalle}</span>}
        </span>
        <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", abierta && "rotate-180")} />
      </button>
      {abierta && <div className="cj-linea border-t px-3.5 pb-3 pt-1">{children}</div>}
    </div>
  );
}
