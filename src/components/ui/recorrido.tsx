import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Una fila del desglose de importes de un paso. */
export type FilaDesglose = {
  etiqueta: string;
  valor: string;
  tono?: "pos" | "neg" | "aviso" | "reserva";
  fuerte?: boolean;
  /** Punto de color antes del valor (clase de fondo). */
  punto?: string;
  /** Resultado del cálculo: más grande. */
  grande?: boolean;
  /** Línea divisoria antes de esta fila. */
  separador?: boolean;
};

/** Un paso del recorrido: ilumina todo lo que tenga `data-guia={clave}` dentro del contenedor. */
export type PasoRecorrido = {
  clave: string;
  titulo: string;
  texto: string;
  /** Con los números reales de quien lo mira; sin datos para dar, no se muestra. */
  ejemplo?: string | null;
  /** Fórmula en palabras, una operación por renglón; el último es el resultado. */
  formula?: Array<{ texto: string; tono?: FilaDesglose["tono"] }>;
  /** Lista corta debajo del texto. */
  lista?: { titulo: string; items: string[] };
  /** Título sobre el desglose. */
  tituloDesglose?: string;
  /** Desglose de importes: se lee más fácil que un párrafo con números. */
  desglose?: FilaDesglose[];
  /** Barra de avance al pie del desglose (0 a 1). */
  progreso?: { avance: number; izquierda: string; derecha: string };
  /** Cifra final del desglose, destacada aparte. */
  resultado?: { etiqueta: string; valor: string; nota?: string };
  /** Aclaración breve al pie. */
  nota?: string;
  /** Para ampliar: cierra el recorrido y abre algo más. */
  accion?: { texto: string; onClick: () => void };
};

const MARGEN = 8;
const BORDE = 16;
const SEPARACION = 14;
/** Lo que tarda la luz en pasar de un dato al siguiente. */
const PASE_MS = 320;
/** Lo que tarda en desvanecerse al cerrar (igual que `.recorrido-sale`). */
const CIERRE_MS = 180;

type Caja = { x: number; y: number; w: number; h: number };

function elementos(raiz: HTMLElement | null, clave: string): HTMLElement[] {
  if (!raiz) return [];
  return Array.from(raiz.querySelectorAll<HTMLElement>("[data-guia]")).filter(
    (el) => el.dataset.guia === clave && el.getClientRects().length > 0,
  );
}

/** Rectángulo que abarca a todos los elementos del paso (por ejemplo, una columna entera de una tabla). */
function cajaDe(els: HTMLElement[]): Caja | null {
  if (!els.length) return null;
  const rs = els.map((e) => e.getBoundingClientRect());
  const x = Math.min(...rs.map((r) => r.left)) - MARGEN;
  const y = Math.min(...rs.map((r) => r.top)) - MARGEN;
  return {
    x,
    y,
    w: Math.max(...rs.map((r) => r.right)) + MARGEN - x,
    h: Math.max(...rs.map((r) => r.bottom)) + MARGEN - y,
  };
}

/** Borde de arriba de la zona que se desplaza dentro de una ventana. */
function topeDe(el: HTMLElement, ventana: HTMLElement): number {
  for (let p = el.parentElement; p && p !== ventana; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p.getBoundingClientRect().top;
  }
  return 0;
}

/** Pasos que tienen algo a la vista para iluminar; los demás se saltean. */
export function pasosVisibles(raiz: HTMLElement | null, pasos: PasoRecorrido[]): PasoRecorrido[] {
  return pasos.filter((p) => elementos(raiz, p.clave).length > 0);
}

/** Recorrido paso a paso: el dato explicado queda iluminado y el resto de la pantalla, apagado. */
export function Recorrido({
  raiz,
  pasos,
  inicio = 0,
  onCerrar,
}: {
  raiz: React.RefObject<HTMLElement | null>;
  pasos: PasoRecorrido[];
  /** Paso por el que empieza. */
  inicio?: number;
  onCerrar: () => void;
}) {
  const [i, setI] = React.useState(inicio);
  // Si lo explicado está dentro de una ventana, el recorrido se dibuja en ella: afuera no recibiría los toques.
  const [ventana] = React.useState(() => raiz.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
  const foco = React.useRef<HTMLDivElement>(null);
  const tarjeta = React.useRef<HTMLDivElement>(null);
  const actual = React.useRef<Caja | null>(null);
  const paso = pasos[i];
  const ultimo = i === pasos.length - 1;
  const idTitulo = React.useId();

  const cerrarRef = React.useRef(onCerrar);
  cerrarRef.current = onCerrar;
  const [saliendo, setSaliendo] = React.useState(false);
  /** Cierra con un desvanecido; con «reducir movimiento», al instante. */
  const cerrar = React.useCallback(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) cerrarRef.current();
    else setSaliendo(true);
  }, []);
  React.useEffect(() => {
    if (!saliendo) return;
    const t = window.setTimeout(() => cerrarRef.current(), CIERRE_MS);
    return () => window.clearTimeout(t);
  }, [saliendo]);

  React.useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    tarjeta.current?.focus({ preventScroll: true });
    return () => previo?.focus?.({ preventScroll: true });
  }, []);

  React.useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Escape cierra la explicación, no la ventana que está detrás.
        e.stopPropagation();
        cerrar();
      }
      else if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, pasos.length - 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [pasos.length, cerrar]);

  // Lleva el dato al centro y sigue su posición en cada cuadro: la luz acompaña el desplazamiento y pasa suave de uno a otro.
  React.useLayoutEffect(() => {
    const quieto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    // Acomoda la pantalla para que entren juntos el dato y su explicación, uno debajo del otro.
    const els = elementos(raiz.current, paso.clave);
    const primero = els[0];
    const margenPrevio = primero?.style.scrollMarginTop ?? "";
    if (primero) {
      const alto = (cajaDe(els)?.h ?? 0) + SEPARACION + (tarjeta.current?.offsetHeight ?? 0);
      // En una ventana, el desplazamiento empieza debajo de su encabezado.
      const techo = ventana ? topeDe(primero, ventana) : 0;
      primero.style.scrollMarginTop = `${Math.max(BORDE, (window.innerHeight - alto) / 2 - techo) + MARGEN}px`;
      primero.scrollIntoView({ block: "start", behavior: quieto ? "auto" : "smooth" });
    }
    let cuadro = 0;
    // La explicación aparece recién cuando la pantalla deja de moverse, para no tapar lo que se resalta.
    let quietos = 0;
    let ultimaY: number | null = null;
    let visible = tarjeta.current?.style.opacity === "1";
    const desde = actual.current;
    const inicio = performance.now();
    const seguir = () => {
      const meta = cajaDe(elementos(raiz.current, paso.clave));
      if (!meta) {
        cerrarRef.current();
        return;
      }
      // Durante el pase va del dato anterior al nuevo; después queda pegada al dato aunque la pantalla se siga moviendo.
      const t01 = !desde || quieto ? 1 : Math.min(1, (performance.now() - inicio) / PASE_MS);
      const k = 1 - (1 - t01) ** 3;
      const mezcla = (a: number, b: number) => a + (b - a) * k;
      const c = desde
        ? {
            x: mezcla(desde.x, meta.x),
            y: mezcla(desde.y, meta.y),
            w: mezcla(desde.w, meta.w),
            h: mezcla(desde.h, meta.h),
          }
        : meta;
      actual.current = c;
      if (foco.current) {
        foco.current.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`;
        foco.current.style.width = `${c.w}px`;
        foco.current.style.height = `${c.h}px`;
      }
      const t = tarjeta.current;
      if (t) {
        const alto = t.offsetHeight;
        const ancho = t.offsetWidth;
        const vh = window.innerHeight;
        const vw = document.documentElement.clientWidth;
        const abajo = c.y + c.h + SEPARACION;
        const y = abajo + alto + BORDE <= vh ? abajo : c.y - SEPARACION - alto;
        const x = c.x + c.w / 2 - ancho / 2;
        t.style.transform = `translate3d(${Math.max(BORDE, Math.min(x, vw - ancho - BORDE))}px, ${Math.max(BORDE, Math.min(y, vh - alto - BORDE))}px, 0)`;
        quietos = ultimaY !== null && Math.abs(meta.y - ultimaY) < 0.5 ? quietos + 1 : 0;
        ultimaY = meta.y;
        if (!visible && (quietos >= 6 || performance.now() - inicio > 1200)) {
          visible = true;
          t.style.opacity = "1";
        }
      }
      cuadro = requestAnimationFrame(seguir);
    };
    if (tarjeta.current && primero && !quieto) {
      tarjeta.current.style.opacity = "0";
      visible = false;
    }
    seguir();
    return () => {
      cancelAnimationFrame(cuadro);
      if (primero) primero.style.scrollMarginTop = margenPrevio;
    };
  }, [paso.clave, raiz, ventana]);

  return createPortal(
    <div className={cn("recorrido", saliendo && "recorrido-sale")} role="dialog" aria-modal="true" aria-labelledby={idTitulo}>
      <div ref={foco} className="recorrido-foco" />
      <div ref={tarjeta} tabIndex={-1} className="recorrido-tarjeta" style={{ opacity: 0 }}>
        <div className="flex items-start justify-between gap-2">
          <h4 id={idTitulo} className="recorrido-titulo text-base font-bold leading-snug">
            {paso.titulo}
          </h4>
          <button
            type="button"
            onClick={cerrar}
            aria-label="Cerrar explicación"
            className="recorrido-suave -mr-2 -mt-2 grid size-10 shrink-0 touch-manipulation place-items-center rounded-full"
          >
            <X className="size-4" />
          </button>
        </div>
        <div aria-live="polite">
          {paso.texto ? (
            <p className="recorrido-suave text-[15px] leading-snug">{paso.texto}</p>
          ) : null}
          {paso.formula?.length ? (
            <div className="recorrido-resultado mt-1 rounded-xl border px-3 py-2 text-center text-[15px] font-semibold leading-snug">
              {paso.formula.map((f, i) => (
                <div
                  key={f.texto}
                  className={cn(
                    "py-0.5",
                    i === paso.formula!.length - 1 &&
                      "recorrido-linea mt-1.5 border-t pt-2 text-[16px] font-extrabold",
                    f.tono === "neg" && "recorrido-neg",
                    f.tono === "reserva" && "recorrido-reserva",
                  )}
                >
                  {f.texto}
                </div>
              ))}
            </div>
          ) : null}
          {paso.lista ? (
            <div className="recorrido-suave mt-2 text-[15px] leading-snug">
              <div>{paso.lista.titulo}</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {paso.lista.items.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {paso.tituloDesglose && paso.desglose?.length ? (
            <div className="recorrido-titulo mt-3 text-[14px] font-semibold">
              {paso.tituloDesglose}
            </div>
          ) : null}
          {paso.desglose?.length ? (
            <div
              className={cn(
                "recorrido-ejemplo rounded-xl px-3 py-1.5",
                paso.tituloDesglose ? "mt-1.5" : "mt-2.5",
              )}
            >
              {paso.desglose.map((f) => (
                <div
                  key={f.etiqueta}
                  className={cn(
                    "flex items-baseline justify-between gap-3 py-1 text-[14px] leading-snug",
                    f.separador && "recorrido-linea mt-1 border-t pt-2",
                    f.grande && "items-center pt-2.5 text-[16px]",
                    // Tabla de niveles: un poco más chica para que cada nivel entre en un renglón.
                    f.punto && "gap-2 text-[13px]",
                  )}
                >
                  <span className={cn(f.fuerte && "font-semibold")}>{f.etiqueta}</span>
                  <span
                    className={cn(
                      "shrink-0 whitespace-nowrap text-right font-bold tabular-nums",
                      f.tono === "neg" && "recorrido-neg",
                      f.tono === "aviso" && "recorrido-aviso",
                      f.tono === "pos" && "recorrido-pos",
                      f.tono === "reserva" && "recorrido-reserva",
                      f.grande && "text-[22px] font-extrabold",
                    )}
                  >
                    {f.punto ? (
                      <span
                        aria-hidden
                        className={cn("mr-1.5 inline-block size-2 rounded-full", f.punto)}
                      />
                    ) : null}
                    {f.valor}
                  </span>
                </div>
              ))}
              {paso.progreso ? (
                <div className="pb-1 pt-1.5">
                  <div className="recorrido-barra h-1.5 overflow-hidden rounded-full">
                    <div
                      className="recorrido-avance h-full rounded-full"
                      style={{
                        width: `${Math.round(Math.min(1, Math.max(0, paso.progreso.avance)) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="recorrido-suave">{paso.progreso.izquierda}</span>
                    <span className="recorrido-aviso whitespace-nowrap text-[14px] font-bold tabular-nums">
                      {paso.progreso.derecha}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          {paso.resultado ? (
            <div className="recorrido-resultado mt-2 rounded-xl border px-3 py-2">
              <div className="recorrido-suave text-[13px]">{paso.resultado.etiqueta}</div>
              <div className="text-xl font-extrabold leading-tight tabular-nums">
                {paso.resultado.valor}
              </div>
              {paso.resultado.nota ? (
                <div className="mt-0.5 text-[14px] leading-snug">{paso.resultado.nota}</div>
              ) : null}
            </div>
          ) : null}
          {paso.nota ? (
            <p className="recorrido-suave mt-2.5 text-[13px] leading-snug">{paso.nota}</p>
          ) : null}
          {paso.ejemplo ? (
            <p className="recorrido-ejemplo mt-2.5 rounded-xl px-3 py-2.5 text-[15px] leading-snug">
              <strong>Ejemplo:</strong> {paso.ejemplo}
            </p>
          ) : null}
          {paso.accion ? (
            <button
              type="button"
              onClick={() => {
                onCerrar();
                paso.accion?.onClick();
              }}
              className="recorrido-titulo mt-1 min-h-10 touch-manipulation text-left text-sm font-semibold underline underline-offset-4"
            >
              {paso.accion.texto}
            </button>
          ) : null}
        </div>
        <div className="mt-3.5 flex items-center justify-between gap-3">
          {pasos.length > 1 ? (
            <span className="recorrido-suave text-[13px] tabular-nums">
              {i + 1} de {pasos.length}
            </span>
          ) : null}
          <div className={cn("flex items-center gap-1", pasos.length === 1 && "w-full")}>
            {i > 0 ? (
              <button
                type="button"
                onClick={() => setI(i - 1)}
                className="recorrido-suave min-h-10 touch-manipulation rounded-full px-3.5 text-sm font-semibold"
              >
                Anterior
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => (ultimo ? cerrar() : setI(i + 1))}
              className={cn(
                "recorrido-seguir min-h-10 touch-manipulation rounded-full px-5 text-sm font-semibold",
                pasos.length === 1 && "min-h-11 w-full",
              )}
            >
              {ultimo ? "Entendido" : "Siguiente"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    ventana ?? document.body,
  );
}
