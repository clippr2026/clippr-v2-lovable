import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { COMMISSION_EXAMPLE, pasosExplicacionComision } from "@/lib/commission-rule";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const MARGEN = 12;
const HUECO = 14;

type Rect = { top: number; left: number; width: number; height: number };

// Tour guiado de «Cálculo de comisiones» con foco (coach marks): oscurece la pantalla, resalta el bloque
// que se explica y ancla la tarjeta a él. Solo informativo: no cambia ninguna regla guardada.
export function ExplicacionComisiones({ onClose }: { onClose: () => void }) {
  const pasos = React.useMemo(() => pasosExplicacionComision(), []);
  const [i, setI] = React.useState(0);
  const [rect, setRect] = React.useState<Rect | null>(null);
  const [altoTarjeta, setAltoTarjeta] = React.useState(260);
  const [vp, setVp] = React.useState({ w: window.innerWidth, h: window.innerHeight });
  const tarjetaRef = React.useRef<HTMLDivElement>(null);
  const p = pasos[i];
  const ultimo = i === pasos.length - 1;

  const medir = React.useCallback(() => {
    const el = document.getElementById(p.objetivo);
    setVp({ w: window.innerWidth, h: window.innerHeight });
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [p.objetivo]);

  // Al cambiar de paso: el foco recorre la pantalla (scroll al bloque) y se vuelve a medir.
  React.useLayoutEffect(() => {
    const el = document.getElementById(p.objetivo);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    medir();
    const t1 = window.setTimeout(medir, 250);
    const t2 = window.setTimeout(medir, 600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [p.objetivo, medir]);

  React.useEffect(() => {
    window.addEventListener("resize", medir);
    window.addEventListener("scroll", medir, true);
    return () => {
      window.removeEventListener("resize", medir);
      window.removeEventListener("scroll", medir, true);
    };
  }, [medir]);

  React.useLayoutEffect(() => {
    const h = tarjetaRef.current?.offsetHeight;
    if (h && Math.abs(h - altoTarjeta) > 1) setAltoTarjeta(h);
  });

  const ancho = Math.min(vp.w - MARGEN * 2, 400);
  const izq = (vp.w - ancho) / 2;
  let lado: "abajo" | "arriba" | "fijo" = "fijo";
  let top = vp.h - altoTarjeta - MARGEN;
  if (rect) {
    const abajo = rect.top + rect.height + HUECO;
    const arriba = rect.top - HUECO - altoTarjeta;
    if (abajo + altoTarjeta <= vp.h - MARGEN) {
      lado = "abajo";
      top = abajo;
    } else if (arriba >= MARGEN) {
      lado = "arriba";
      top = arriba;
    }
  }
  const flechaX = rect ? Math.min(Math.max(rect.left + rect.width / 2 - izq, 28), ancho - 28) : 0;

  return createPortal(
    <div className="fixed inset-0 z-[10000]" style={{ touchAction: "none" }} role="dialog" aria-label="Cómo funciona el cálculo de comisiones">
      {/* Bloquea toques al fondo; sin foco visible el fondo se oscurece entero. */}
      <div className="absolute inset-0" style={rect ? undefined : { background: "rgba(0,0,0,.75)" }} />
      {rect && (
        <div
          className="pointer-events-none absolute rounded-2xl ring-2 ring-violet-400 transition-all duration-300"
          style={{
            top: rect.top - 4,
            left: rect.left - 4,
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: "0 0 0 9999px rgba(0,0,0,.75), 0 0 24px 2px rgba(139,92,246,.55)",
          }}
        />
      )}
      <div
        ref={tarjetaRef}
        className="absolute rounded-3xl border border-white/10 bg-[#141418] text-white shadow-2xl transition-[top] duration-300"
        style={{ top, left: izq, width: ancho }}
      >
        {lado !== "fijo" && (
          <span
            aria-hidden
            className="absolute h-3.5 w-3.5 rotate-45 bg-[#141418]"
            style={{
              left: flechaX - 7,
              ...(lado === "abajo"
                ? { top: -7, borderLeft: "1px solid rgba(255,255,255,.1)", borderTop: "1px solid rgba(255,255,255,.1)" }
                : { bottom: -7, borderRight: "1px solid rgba(255,255,255,.1)", borderBottom: "1px solid rgba(255,255,255,.1)" }),
            }}
          />
        )}
        <div className="flex items-center justify-between py-1 pl-4 pr-1.5">
          <h3 className="whitespace-nowrap font-display text-base font-semibold">{p.titulo}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full text-white/80">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-2.5 px-4 pb-3">
          {p.frase ? <p className="text-[13px] leading-snug text-white/80">{p.frase}</p> : null}
          {p.filas.length > 0 && (
            <>
              <div className="whitespace-nowrap text-[12px] font-semibold text-violet-200">
                Corte de cabello · Comisión {COMMISSION_EXAMPLE.pct}%
              </div>
              <div className="overflow-hidden rounded-2xl border border-white/10 text-[13px] tabular-nums">
                <div className="grid grid-cols-[minmax(0,1fr)_70px_70px] gap-x-2 border-b border-white/10 px-3 py-1.5 text-[11px] text-white/60">
                  <span className="whitespace-nowrap">Medio de pago</span>
                  <span className="whitespace-nowrap text-right">Precio</span>
                  <span className="whitespace-nowrap text-right">Comisión</span>
                </div>
                {p.filas.map((f) => (
                  <div key={f.medio} className="grid grid-cols-[minmax(0,1fr)_70px_70px] items-center gap-x-2 border-b border-white/5 px-3 py-1.5 last:border-b-0">
                    <span className="whitespace-nowrap font-semibold">{f.medio}</span>
                    <span className="whitespace-nowrap text-right text-white/70">{pesos(f.precio)}</span>
                    <span className="whitespace-nowrap text-right font-bold text-emerald-300">{pesos(f.comision)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {p.nota ? <p className="text-[12px] text-white/60">{p.nota}</p> : null}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2.5">
          <button
            type="button"
            disabled={i === 0}
            onClick={() => setI(i - 1)}
            aria-label="Paso anterior"
            className="grid h-10 w-10 place-items-center rounded-full bg-white/10 disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="whitespace-nowrap text-[13px] text-white/70">
            Paso {i + 1} de {pasos.length}
          </span>
          {ultimo ? (
            <button type="button" onClick={onClose} className="h-10 whitespace-nowrap rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-bold text-white">
              Finalizar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setI(i + 1)}
              aria-label="Paso siguiente"
              className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-violet-500"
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
