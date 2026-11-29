import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";

// Pantalla completa en el celular (columna centrada en la computadora), con la flecha para volver
// siempre visible. Va en el body para quedar por encima de las barras de la app.
export function PantallaCompleta({
  titulo,
  subtitulo,
  onVolver,
  children,
}: {
  titulo: string;
  subtitulo?: string;
  onVolver: () => void;
  children: React.ReactNode;
}) {
  useBodyScrollLock(true);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onVolver();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onVolver]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fg-encabezado pointer-events-auto fixed inset-0 z-50 flex justify-center">
      <div className="flex h-full w-full max-w-md flex-col">
        <div className="flex shrink-0 items-center gap-3 px-4 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onVolver}
            aria-label="Volver"
            className="cj-menu grid size-10 shrink-0 place-items-center rounded-full text-white transition active:scale-95"
          >
            <ArrowLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <h2 className="cj-texto truncate text-lg font-bold leading-tight">{titulo}</h2>
            {subtitulo && <div className="cj-suave text-[12.5px]">{subtitulo}</div>}
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
