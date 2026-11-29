import React, { useEffect, useState } from "react";
import { Activity, ArrowUp, Focus, Layers, Maximize2, Minus, PanelTop, Sparkles, Wind, Zap } from "lucide-react";
import {
  CoverSweep,
  EntryEffectStyles,
  avatarFxStyle,
  coverFxStyle,
  efectoLabel,
  efectosElegibles,
  type EntryEffectKey,
} from "@/components/entry-effects";
import { NeonFrame, neonPalette } from "@/components/neon-frame";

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
/** Cuánto se ve la demostración antes de volver al icono. */
const DURACION_DEMO = 1900;

/** Mini página (portada, logo y texto) que reproduce el efecto con las mismas animaciones que la real. */
function Demostracion({ efecto, color }: { efecto: EntryEffectKey; color: string }) {
  const jugar = true;
  const logo = <span className="block h-5 w-5" style={{ background: "#8b6fe0", borderRadius: 6 }} />;
  return (
    <span aria-hidden className="relative block h-14 w-full overflow-hidden" style={{ background: "#08070c" }}>
      <span
        className="fx-anim absolute block overflow-hidden"
        style={{ left: 8, right: 8, top: 7, height: 24, borderRadius: 7, background: "#3b2b6b", ...coverFxStyle(efecto, jugar) }}
      >
        <CoverSweep effect={efecto} play={jugar} />
      </span>
      <span className="fx-anim absolute block" style={{ left: 14, top: 22, ...avatarFxStyle(efecto, jugar) }}>
        {efecto === "neon" ? (
          <NeonFrame colors={neonPalette(color)} mode="intro" className="!rounded-[8px] !p-[2px]" innerClassName="!rounded-[6px] !bg-transparent">
            {logo}
          </NeonFrame>
        ) : (
          logo
        )}
      </span>
      <span className="absolute block" style={{ left: 44, right: 14, bottom: 7, height: 5, borderRadius: 3, background: "rgba(255,255,255,0.28)" }} />
    </span>
  );
}

export function EfectosEntrada({
  efecto,
  efectoGuardado,
  color,
  onElegir,
}: {
  efecto: EntryEffectKey;
  /** El que tenía el negocio al abrir la pantalla (se sigue ofreciendo aunque esté retirado). */
  efectoGuardado: EntryEffectKey;
  color: string;
  onElegir: (efecto: EntryEffectKey) => void;
}) {
  // Cada toque vuelve a montar la miniatura, así la animación arranca de nuevo.
  const [demo, setDemo] = useState<{ efecto: EntryEffectKey; vez: number } | null>(null);
  useEffect(() => {
    if (!demo) return;
    const t = window.setTimeout(() => setDemo(null), DURACION_DEMO);
    return () => window.clearTimeout(t);
  }, [demo]);
  return (
    <section className="cj-tarjeta p-3.5">
      <EntryEffectStyles />
      <h2 className="cj-texto text-base font-bold">Animación de entrada</h2>
      <p className="cj-suave mb-3 mt-1 text-sm">Elegí cómo aparece tu página de reservas.</p>
      <div className="grid grid-cols-3 gap-2">
        {efectosElegibles(efecto, efectoGuardado).map((key) => {
          const jugando = demo?.efecto === key && key !== "none";
          const Icono = ICONOS[key] ?? Sparkles;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={efecto === key}
              onClick={() => {
                setDemo((d) => ({ efecto: key, vez: (d?.vez ?? 0) + 1 }));
                onElegir(key);
              }}
              className="pr-opcion flex flex-col overflow-hidden rounded-xl"
            >
              {jugando ? (
                <Demostracion key={demo.vez} efecto={key} color={color} />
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
