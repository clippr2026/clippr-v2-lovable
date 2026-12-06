import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { COMMISSION_EXAMPLE, pasosExplicacionComision } from "@/lib/commission-rule";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

// Explicación guiada de «Cálculo de comisiones»: solo informativa, no cambia ninguna regla guardada.
export function ExplicacionComisiones({ onClose }: { onClose: () => void }) {
  useBodyScrollLock(true);
  const pasos = React.useMemo(() => pasosExplicacionComision(), []);
  const [i, setI] = React.useState(0);
  const p = pasos[i];
  const ultimo = i === pasos.length - 1;

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Cómo funciona el cálculo de comisiones"
        className="relative flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-[28px] border border-white/10 bg-[#141418] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-1 pl-5 pr-2">
          <h3 className="whitespace-nowrap font-display text-base font-semibold">{p.titulo}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/80">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-[13px] leading-snug text-white/80">{p.frase}</p>
          <div className="whitespace-nowrap text-[12px] font-semibold text-violet-200">
            Corte de cabello · Comisión {COMMISSION_EXAMPLE.pct}%
          </div>
          <div className="overflow-hidden rounded-2xl border border-white/10 text-[13px] tabular-nums">
            <div className="grid grid-cols-[minmax(0,1fr)_76px_76px] gap-x-2 border-b border-white/10 px-3 py-1.5 text-[11px] text-white/60">
              <span className="whitespace-nowrap">Medio de pago</span>
              <span className="whitespace-nowrap text-right">Precio</span>
              <span className="whitespace-nowrap text-right">Comisión</span>
            </div>
            {p.filas.map((f) => (
              <div key={f.medio} className="grid grid-cols-[minmax(0,1fr)_76px_76px] items-center gap-x-2 border-b border-white/5 px-3 py-2 last:border-b-0">
                <span className="whitespace-nowrap font-semibold">{f.medio}</span>
                <span className="whitespace-nowrap text-right text-white/70">{pesos(f.precio)}</span>
                <span className="whitespace-nowrap text-right font-bold text-emerald-300">{pesos(f.comision)}</span>
              </div>
            ))}
          </div>
          {p.nota ? <p className="text-[12px] text-white/60">{p.nota}</p> : null}
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 px-3 py-3">
          <button
            type="button"
            disabled={i === 0}
            onClick={() => setI(i - 1)}
            aria-label="Paso anterior"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/10 disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="whitespace-nowrap text-[13px] text-white/70">
            Paso {i + 1} de {pasos.length}
          </span>
          {ultimo ? (
            <button type="button" onClick={onClose} className="h-11 whitespace-nowrap rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-bold text-white">
              Finalizar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setI(i + 1)}
              aria-label="Paso siguiente"
              className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-violet-500"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
