import React, { useLayoutEffect, useRef, useState } from "react";
import { Activity, ArrowUp, Focus, Layers, Maximize2, Minus, PanelTop, Sparkles, Wind, Zap } from "lucide-react";
import {
  EntryEffectStyles,
  efectoLabel,
  efectosElegibles,
  type EntryEffectKey,
} from "@/components/entry-effects";
import { PublicHero, type PublicHeroProps } from "@/components/public-hero";

/** Lo que el negocio tiene configurado y se ve arriba de su página: portada, logo, colores, encuadre y diseño. */
export type EncabezadoNegocio = Pick<
  PublicHeroProps,
  "name" | "coverUrl" | "avatarUrl" | "coverPosition" | "avatarPosition" | "primary" | "secondary" | "accent" | "light" | "decor" | "neon" | "flat" | "fontFamily"
> & { fondo: string };

/** Icono de cada tarjeta en reposo (los retirados usan el genérico). */
const ICONOS: Partial<Record<EntryEffectKey, typeof Minus>> = {
  none: Minus,
  fade: Layers,
  zoom: Maximize2,
  deslizar: ArrowUp,
  enfoque: Focus,
  pulso: Activity,
  neon: Zap,
  flotar: Wind,
  cortina: PanelTop,
};
/** Ancho de celular con el que se arma el encabezado antes de achicarlo a la tarjeta. */
const ANCHO_PAGINA = 390;

/** El encabezado real de la página (el mismo componente), en miniatura. `vez` > 0 reproduce el efecto. */
function EncabezadoEnMiniatura({ encabezado, efecto, vez }: { encabezado: EncabezadoNegocio; efecto: EntryEffectKey; vez: number }) {
  const { fondo, ...datos } = encabezado;
  const caja = useRef<HTMLSpanElement>(null);
  const pagina = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ escala: 0.27, alto: 70 });
  useLayoutEffect(() => {
    const medir = () => {
      const ancho = caja.current?.clientWidth ?? 0;
      const alto = pagina.current?.offsetHeight ?? 0;
      if (ancho && alto) setMedida({ escala: ancho / ANCHO_PAGINA, alto: Math.round((alto * ancho) / ANCHO_PAGINA) });
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    if (caja.current) observador.observe(caja.current);
    if (pagina.current) observador.observe(pagina.current);
    return () => observador.disconnect();
  }, []);
  return (
    <span ref={caja} aria-hidden className="pointer-events-none relative block w-full overflow-hidden text-left" style={{ height: medida.alto }}>
      <div ref={pagina} className="absolute left-0 top-0" style={{ width: ANCHO_PAGINA, transform: `scale(${medida.escala})`, transformOrigin: "0 0", background: fondo }}>
        <PublicHero {...datos} compact years="—" entryEffect={efecto === "none" ? "none" : efecto} playFx={vez > 0 && efecto !== "none"} effectRun={vez} />
      </div>
    </span>
  );
}

export function EfectosEntrada({
  efecto,
  efectoGuardado,
  encabezado,
  onElegir,
}: {
  efecto: EntryEffectKey;
  /** El que tenía el negocio al abrir la pantalla (se sigue ofreciendo aunque esté retirado). */
  efectoGuardado: EntryEffectKey;
  encabezado: EncabezadoNegocio;
  onElegir: (efecto: EntryEffectKey) => void;
}) {
  // Cada toque sobre una tarjeta vuelve a reproducir su efecto.
  const [demo, setDemo] = useState<{ efecto: EntryEffectKey; vez: number } | null>(null);
  return (
    <section className="cj-tarjeta p-3.5">
      <EntryEffectStyles />
      <h2 className="cj-texto text-base font-bold">Animación de entrada</h2>
      <p className="cj-suave mb-3 mt-1 text-sm">Elegí cómo aparece tu página de reservas.</p>
      <div className="grid grid-cols-3 gap-2">
        {efectosElegibles(efecto, efectoGuardado).map((key) => {
          const Icono = ICONOS[key] ?? Sparkles;
          const elegido = efecto === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={elegido}
              onClick={() => {
                setDemo((d) => ({ efecto: key, vez: (d?.vez ?? 0) + 1 }));
                onElegir(key);
              }}
              className="pr-opcion flex flex-col overflow-hidden rounded-xl"
            >
              {elegido ? (
                <EncabezadoEnMiniatura encabezado={encabezado} efecto={key} vez={demo?.efecto === key ? demo.vez : 0} />
              ) : (
                <span aria-hidden className="grid h-14 w-full place-items-center">
                  <Icono className="cj-violeta h-6 w-6" />
                </span>
              )}
              <span className="grid min-h-10 flex-1 place-items-center px-1 py-1.5 text-center text-xs font-semibold leading-tight">{efectoLabel(key)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
