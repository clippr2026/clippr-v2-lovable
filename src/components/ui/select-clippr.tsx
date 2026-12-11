import * as React from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Selector estilo Clippr: reemplaza al <select> nativo (que en el celular abre una lista blanca). */
export function SelectClippr({
  opciones,
  valor,
  onChange,
  className,
  pill = false,
  compact = false,
  icono,
  botonClassName,
  ariaLabel,
}: {
  /** Reemplaza el estilo del botón (p. ej. los campos de hora de Horarios). */
  botonClassName?: string;
  ariaLabel?: string;
  opciones: Array<{ id: string; label: string }>;
  valor: string;
  onChange: (id: string) => void;
  className?: string;
  // Forma de píldora (pago): borde celeste y fondo negro, igual que los campos de monto.
  pill?: boolean;
  // Versión chica para barras (selector de sucursal).
  compact?: boolean;
  /** Ícono a la izquierda del texto (selector de sucursal). */
  icono?: React.ReactNode;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const [pos, setPos] = React.useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const botonRef = React.useRef<HTMLButtonElement>(null);
  const actual = opciones.find((o) => o.id === valor) ?? opciones[0];
  const activoRef = React.useRef<HTMLButtonElement>(null);
  // Listas largas (horas): abre mostrando la opción elegida.
  const listaRef = React.useRef<HTMLUListElement>(null);
  React.useEffect(() => {
    // Centra la opción elegida moviendo SOLO la lista (scrollIntoView movía la ventana de atrás y la cerraba).
    const lista = listaRef.current;
    const activo = activoRef.current;
    if (abierto && lista && activo) lista.scrollTop = activo.offsetTop - lista.clientHeight / 2 + activo.clientHeight / 2;
  }, [abierto, pos]);

  // La lista va en un portal con posición fija: dentro de una ventana con scroll se cortaba.
  const abrir = () => {
    const r = botonRef.current?.getBoundingClientRect();
    if (r) {
      const abajo = window.innerHeight - r.bottom;
      setPos(
        abajo < 300 && r.top > abajo
          ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 6 }
          : { left: r.left, width: r.width, top: r.bottom + 6 },
      );
    }
    setAbierto(true);
  };
  React.useEffect(() => {
    if (!abierto) return;
    const desde = Date.now();
    const cerrar = (e?: Event) => {
      // Ignora el scroll de la propia lista y los que ocurren justo al abrir (el celular reacomoda la pantalla).
      if (e?.target instanceof Node && listaRef.current?.contains(e.target)) return;
      if (e?.type === "scroll" && Date.now() - desde < 400) return;
      setAbierto(false);
    };
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [abierto]);
  return (
    <div className={cn("relative min-w-0", className)}>
      <button
        ref={botonRef}
        type="button"
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-expanded={abierto}
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        className={cn(
          "flex w-full touch-manipulation items-center justify-between gap-1.5 text-left text-[15px] font-semibold text-white outline-none",
          botonClassName
            ? botonClassName
            : compact
            ? "selector-sucursal h-9 rounded-full border border-violet-400/25 bg-violet-500/12 pl-3.5 pr-3 text-sm focus:border-violet-400/50"
            : pill
            ? "h-11 rounded-full border border-blue-300/25 bg-black/45 pl-4 pr-3 focus:border-blue-300/55"
            : "h-12 rounded-xl border border-white/10 bg-white/[0.04] pl-3 pr-2.5 focus:border-violet-400/50",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icono}
          <span className="truncate">{actual?.label ?? "—"}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-white/60 transition-transform", abierto && "rotate-180")} />
      </button>
      {abierto && pos && typeof document !== "undefined" &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[10040]" aria-hidden onClick={() => setAbierto(false)} />
            <ul
              ref={listaRef}
              role="listbox"
              style={{ left: pos.left, minWidth: Math.max(pos.width, 200), top: pos.top, bottom: pos.bottom }}
              className="fixed z-[10050] max-h-72 overflow-y-auto rounded-2xl border border-violet-400/45 bg-[#08070f] p-1.5 shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9),0_0_40px_-14px_rgba(139,92,246,0.6)] [background-image:radial-gradient(120%_60%_at_85%_0%,rgba(79,125,255,0.18),transparent_60%),radial-gradient(110%_60%_at_0%_100%,rgba(139,92,246,0.2),transparent_62%)]"
            >
              {opciones.map((o) => {
                const activo = o.id === (actual?.id ?? "");
                return (
                  <li key={o.id} role="option" aria-selected={activo}>
                    <button
                      ref={activo ? activoRef : undefined}
                      type="button"
                      onClick={() => {
                        onChange(o.id);
                        setAbierto(false);
                      }}
                      className={cn(
                        "flex min-h-12 w-full touch-manipulation items-center gap-2 whitespace-nowrap rounded-xl px-3 text-left text-base font-semibold",
                        activo ? "bg-violet-500/20 text-white" : "text-white/80",
                      )}
                    >
                      <CheckCircle2 className={cn("h-4 w-4 shrink-0", activo ? "text-emerald-300" : "text-transparent")} />
                      <span className="min-w-0">{o.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>,
          document.body,
        )}
    </div>
  );
}
