import * as React from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIAS = ["L", "M", "M", "J", "V", "S", "D"];

// Fecha local (YYYY-MM-DD), nunca toISOString (adelantaría un día en Argentina).
function aISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Selector de fecha estilo Clippr: reemplaza al <input type="date"> nativo (calendario blanco del sistema). */
export function DateClippr({
  value,
  onChange,
  className,
  placeholder = "Elegí una fecha",
  max,
  elegirAnio = false,
  selectorAnio = true,
  conHoy = true,
  icono,
}: {
  value: string;
  onChange: (iso: string) => void;
  className?: string;
  placeholder?: string;
  /** Última fecha elegible (YYYY-MM-DD), p. ej. hoy para una fecha de nacimiento. */
  max?: string;
  /** Tocar «mes año» abre la lista de años (fechas lejanas, como el nacimiento). */
  elegirAnio?: boolean;
  /** Tocar «mes año» permite saltar de año (siempre disponible; la lista solo se abre sola con elegirAnio). */
  selectorAnio?: boolean;
  /** Botón «Hoy» abajo (no tiene sentido para un nacimiento). */
  conHoy?: boolean;
  /** Ícono a la izquierda del texto. */
  icono?: React.ReactNode;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const [viendoAnios, setViendoAnios] = React.useState(false);
  const anioActualRef = React.useRef<HTMLButtonElement>(null);
  const hoy = aISO(new Date());
  const base = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date();
  const [mes, setMes] = React.useState(base.getMonth());
  const [anio, setAnio] = React.useState(base.getFullYear());

  const abrir = () => {
    const b = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date();
    setMes(b.getMonth());
    setAnio(b.getFullYear());
    setViendoAnios(elegirAnio && !value);
    setAbierto(true);
  };
  React.useEffect(() => {
    if (viendoAnios) anioActualRef.current?.scrollIntoView({ block: "center" });
  }, [viendoAnios]);
  const anioTope = max ? Number(max.slice(0, 4)) : new Date().getFullYear() + 5;
  const anios: number[] = [];
  for (let y = anioTope; y >= 1930; y--) anios.push(y);
  const mover = (delta: number) => {
    const d = new Date(anio, mes + delta, 1);
    setMes(d.getMonth());
    setAnio(d.getFullYear());
  };

  const primerDia = (new Date(anio, mes, 1).getDay() + 6) % 7; // lunes = 0
  const cantDias = new Date(anio, mes + 1, 0).getDate();
  const celdas: (string | null)[] = Array(primerDia).fill(null);
  for (let d = 1; d <= cantDias; d++) celdas.push(aISO(new Date(anio, mes, d)));
  while (celdas.length % 7 !== 0) celdas.push(null);

  const etiqueta = value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "";

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className={cn(
          "flex h-12 w-full touch-manipulation items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-left text-lg outline-none focus:border-violet-400/50",
          value ? "text-white" : "text-white/35",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icono}
          <span className="truncate">{etiqueta || placeholder}</span>
        </span>
        {icono ? null : <CalendarDays className="size-5 shrink-0 text-white/55" />}
      </button>
      {abierto &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[10040] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setAbierto(false)}>
            <div
              className="w-full max-w-sm rounded-[28px] border border-violet-400/45 bg-[#08070f] p-4 shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_30px_90px_-20px_rgba(0,0,0,0.9),0_0_60px_-18px_rgba(139,92,246,0.55)] [background-image:radial-gradient(120%_45%_at_85%_0%,rgba(79,125,255,0.20),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.22),transparent_62%)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <button type="button" onClick={() => mover(-1)} aria-label="Mes anterior" className="grid size-11 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white transition active:scale-95">
                  <ChevronLeft className="size-5" />
                </button>
                {elegirAnio || selectorAnio ? (
                  <button type="button" onClick={() => setViendoAnios((v) => !v)} className="rounded-full px-3 py-1.5 text-lg font-semibold text-white transition hover:bg-white/[0.06]">
                    {MESES[mes]} {anio} <span className="text-violet-300">▾</span>
                  </button>
                ) : (
                  <div className="text-lg font-semibold text-white">
                    {MESES[mes]} {anio}
                  </div>
                )}
                <button type="button" onClick={() => mover(1)} aria-label="Mes siguiente" className="grid size-11 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white transition active:scale-95">
                  <ChevronRight className="size-5" />
                </button>
              </div>
              {viendoAnios ? (
                <div className="grid max-h-72 grid-cols-4 gap-1.5 overflow-y-auto pr-1">
                  {anios.map((y) => (
                    <button
                      key={y}
                      ref={y === anio ? anioActualRef : undefined}
                      type="button"
                      onClick={() => {
                        setAnio(y);
                        setViendoAnios(false);
                      }}
                      className={cn(
                        "h-11 rounded-full text-base font-semibold tabular-nums transition",
                        y === anio ? "bg-gradient-to-br from-sky-400 to-violet-500 text-white" : "text-white/85 hover:bg-white/[0.08]",
                      )}
                    >
                      {y}
                    </button>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-7 gap-1 text-center">
                {DIAS.map((d, i) => (
                  <div key={i} className="py-1 text-sm font-semibold text-white/50">
                    {d}
                  </div>
                ))}
                {celdas.map((iso, i) =>
                  iso === null ? (
                    <div key={i} />
                  ) : (
                    <button
                      key={i}
                      type="button"
                      disabled={!!max && iso > max}
                      onClick={() => {
                        onChange(iso);
                        setAbierto(false);
                      }}
                      className={cn(
                        "grid h-11 touch-manipulation place-items-center rounded-full text-base font-semibold tabular-nums transition disabled:opacity-25",
                        iso === value
                          ? "bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-[0_0_18px_rgba(139,92,246,0.5)]"
                          : iso === hoy
                            ? "border border-violet-300/60 text-violet-100"
                            : "text-white/85 hover:bg-white/[0.08]",
                      )}
                    >
                      {Number(iso.slice(8))}
                    </button>
                  ),
                )}
              </div>
              )}
              <div className={cn("mt-3 grid gap-2", conHoy ? "grid-cols-2" : "grid-cols-1")}>
                {conHoy ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange(hoy);
                    setAbierto(false);
                  }}
                  className="h-12 rounded-full border border-violet-400/40 bg-violet-500/15 text-base font-semibold text-violet-100 transition hover:bg-violet-500/25"
                >
                  Hoy
                </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setAbierto(false)}
                  className="h-12 rounded-full border border-white/10 bg-white/[0.04] text-base font-semibold text-white/80 transition hover:bg-white/[0.08]"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
