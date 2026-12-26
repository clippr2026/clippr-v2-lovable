import * as React from "react";
import { ChevronLeft, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * Pantalla completa en el celular (panel lateral en la computadora) de la sección Clientes: título y filtros fijos arriba,
 * X para cerrar y el contenido que se desplaza.
 */
export function PantallaClientes({
  abierta,
  titulo,
  detalle,
  onClose,
  onVolver,
  soloVolver,
  sinBloqueo,
  fijo,
  children,
}: {
  abierta: boolean;
  titulo: string;
  detalle?: string;
  onClose: () => void;
  onVolver?: () => void;
  /** Se cierra con la flecha para volver, arriba a la izquierda (sin X). */
  soloVolver?: boolean;
  /** Para pantallas que abren ventanas encima (con campos para escribir): no atrapa el foco ni bloquea los toques de afuera. */
  sinBloqueo?: boolean;
  fijo?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Sheet open={abierta} modal={!sinBloqueo} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        hideClose
        {...(sinBloqueo ? { onInteractOutside: (e: Event) => e.preventDefault(), onFocusOutside: (e: Event) => e.preventDefault() } : {})}
        className="cli-panel cj-hoja flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-xl">
        <div className="cj-linea shrink-0 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
          <div className="flex items-start gap-3">
            {(onVolver || soloVolver) && (
              <button type="button" aria-label="Volver" onClick={onVolver ?? onClose} className="cj-tarjeta cj-texto grid size-11 shrink-0 touch-manipulation place-items-center rounded-full!">
                <ChevronLeft className="size-5" />
              </button>
            )}
            <SheetHeader className="min-w-0 flex-1 space-y-0 text-left">
              <SheetTitle className="cj-texto text-xl font-bold leading-tight">{titulo}</SheetTitle>
              <SheetDescription className="cj-suave text-sm">{detalle ?? ""}</SheetDescription>
            </SheetHeader>
            {!soloVolver && (
              <button type="button" aria-label="Cerrar" onClick={onClose} className="cj-tarjeta cj-texto grid size-11 shrink-0 touch-manipulation place-items-center rounded-full!">
                <X className="size-5" />
              </button>
            )}
          </div>
          {fijo && <div className="mt-3">{fijo}</div>}
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
