import * as React from "react";
import { Star } from "lucide-react";
import { textoCantidad, textoPromedio } from "@/lib/texto-resenas";
import { COVER_ASPECT_CLASS } from "@/lib/cover-frame";
import { NeonFrame, neonPalette } from "@/components/neon-frame";
import { CoverSweep, avatarFxStyle, coverFxStyle, type EntryEffectKey } from "@/components/entry-effects";
import { PublicDecor, type PublicDecorKey } from "@/components/public-decor";
import type { PublicNeonKey } from "@/lib/public-neon";

// Encabezado de la página pública (portada, logo con neón, nombre, estrellas y años de
// experiencia, con dibujos y colores del negocio). Lo usan la página pública y el Inicio,
// así se ven exactamente iguales.
export type PublicHeroProps = {
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  avatarPosition: string;
  coverPosition: string;
  primary: string;
  secondary: string;
  accent: string;
  light: boolean;
  decor: PublicDecorKey;
  neon: PublicNeonKey;
  // Fondo "Liso": el encabezado no lleva el degradé de color.
  flat: boolean;
  entryEffect: EntryEffectKey;
  playFx: boolean;
  effectRun: number;
  fontFamily?: string | null;
  years: string;
  // Promedio y cantidad de reseñas publicadas (debajo del nombre). Sin reseñas no se muestra.
  rating?: { average: number | null; count: number };
  // Al tocar las estrellas o el número: abre el listado de reseñas.
  onRatingClick?: () => void;
  // Globo del anuncio (arriba del logo).
  bubble?: React.ReactNode;
  // Fondo propio del bloque (en Inicio; en la página pública lo pone la página).
  background?: string;
  className?: string;
  // Inicio: la misma portada y el mismo logo que la página pública, sin nombre ni estadísticas.
  compact?: boolean;
  // Inicio: portada más baja y logo más chico, para que el resto de la pantalla suba.
  small?: boolean;
  // Inicio: contenido que va debajo (el carrusel) con el fondo del banner extendido por detrás hasta cerca de su mitad.
  extension?: React.ReactNode;
  // Contenido extra debajo de las estadísticas (selector de sucursal).
  children?: React.ReactNode;
};

const HERO_CSS = `
  .public-hero[data-theme="light"] [class*="text-white"] { color: #111827 !important; }
  .public-hero[data-theme="light"] .hero-extension [class*="text-white"] { color: #ffffff !important; }
  .public-hero[data-theme="dark"]:not([data-decor="none"]) .hero-glow { color: #ffffff !important; font-weight: 700; text-shadow: 0 0 3px rgba(0,0,0,1), 0 0 5px rgba(0,0,0,1), 0 0 7px rgba(0,0,0,1), 0 0 9px rgba(0,0,0,1), 0 0 11px rgba(0,0,0,1), 0 0 12px rgba(0,0,0,1), 0 0 12px rgba(0,0,0,0.9), 0 0 14px rgba(0,0,0,0.8); }
  .public-hero[data-theme="light"]:not([data-decor="none"]) .hero-glow { color: #000000 !important; font-weight: 700; text-shadow: 0 0 3px rgba(255,255,255,1), 0 0 5px rgba(255,255,255,1), 0 0 7px rgba(255,255,255,1), 0 0 9px rgba(255,255,255,1), 0 0 11px rgba(255,255,255,1), 0 0 12px rgba(255,255,255,1), 0 0 12px rgba(255,255,255,0.9), 0 0 14px rgba(255,255,255,0.8); }
  .public-hero[data-theme="dark"]:not([data-decor="none"]) .hero-glow-icon { filter: drop-shadow(0 0 2px rgba(0,0,0,1)) drop-shadow(0 0 4px rgba(0,0,0,1)) drop-shadow(0 0 6px rgba(0,0,0,1)) drop-shadow(0 0 8px rgba(0,0,0,1)) drop-shadow(0 0 10px rgba(0,0,0,1)); }
  .public-hero[data-theme="light"]:not([data-decor="none"]) .hero-glow-icon { filter: drop-shadow(0 0 2px rgba(255,255,255,1)) drop-shadow(0 0 4px rgba(255,255,255,1)) drop-shadow(0 0 6px rgba(255,255,255,1)) drop-shadow(0 0 8px rgba(255,255,255,1)) drop-shadow(0 0 10px rgba(255,255,255,1)); }
  .public-hero.hero-font h1 { font-family: var(--hero-font), sans-serif; line-height: 1.3; padding-bottom: 0.22em; }
  .public-hero.hero-font { font-family: var(--hero-font), sans-serif; }
`;

// Globo del anuncio: siempre con letra normal (legible), aunque el negocio use otra tipografía.
export function AnnouncementBubble({
  children,
  className = "",
  tailClassName = "left-1/2",
}: {
  children: React.ReactNode;
  className?: string;
  /** Dónde va la puntita (debe quedar sobre el logo). */
  tailClassName?: string;
}) {
  return (
    <div
      className={
        "absolute bottom-full left-1/2 mb-2 flex w-fit min-w-[150px] max-w-[176px] -translate-x-1/2 flex-col items-center justify-center rounded-2xl bg-white px-2.5 py-2 text-[11px] font-semibold leading-snug text-zinc-950 shadow-xl ring-1 ring-black/5 sm:min-w-[190px] sm:max-w-[224px] " +
        className
      }
      style={{ fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", letterSpacing: "normal", fontWeight: 600, color: "#111111" }}
    >
      <span className="block whitespace-pre-line break-words text-center [word-break:normal]">{children}</span>
      <span className={"absolute top-full h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-white " + tailClassName} />
    </div>
  );
}

export function PublicHero(p: PublicHeroProps) {
  const logoNeon = p.neon === "logo" || p.neon === "ambos" || p.neon === "marco" || p.neon === "todo";
  const bannerGlow = p.neon === "banner" || p.neon === "ambos";
  const hasFont = Boolean(p.fontFamily);
  return (
    <div
      className={"public-hero" + (hasFont ? " hero-font" : "") + (p.className ? ` ${p.className}` : "")}
      data-theme={p.light ? "light" : "dark"}
      data-decor={p.decor}
      style={
        {
          ["--c-primary" as any]: p.primary,
          ["--c-secondary" as any]: p.secondary,
          ["--c-accent" as any]: p.accent,
          ...(hasFont ? { ["--hero-font" as any]: p.fontFamily } : {}),
          ...(p.background ? { background: p.background } : {}),
          color: p.light ? "#111827" : "#ffffff",
        } as React.CSSProperties
      }
    >
      <style>{HERO_CSS}</style>
      <section className={"relative overflow-hidden " + (p.decor === "none" ? "border-b border-white/[0.06]" : "")}>
        {/* Fondo del banner. Con extensión (Inicio) suma la portada difuminada, baja por detrás de las tarjetas y se
            funde con el fondo de la app; funciona con cualquier imagen que cargue el negocio. */}
        <div
          className="absolute inset-x-0 top-0 overflow-hidden"
          style={
            p.extension
              ? { bottom: 52, WebkitMaskImage: "linear-gradient(to bottom, #000 62%, transparent 100%)", maskImage: "linear-gradient(to bottom, #000 62%, transparent 100%)" }
              : { bottom: 0 }
          }
        >
          {p.extension && p.coverUrl ? (
            <img
              src={p.coverUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-45 blur-2xl saturate-150"
              style={{ objectPosition: p.coverPosition }}
              decoding="async"
            />
          ) : null}
          <div
            className="absolute inset-0"
            style={{
              background: p.flat
                ? "none"
                : "linear-gradient(90deg, color-mix(in oklch, var(--c-primary) 26%, transparent) 0%, transparent 48%, color-mix(in oklch, var(--c-secondary) 26%, transparent) 100%)",
            }}
          />
          <PublicDecor decor={p.decor} primary={p.primary} secondary={p.secondary} accent={p.accent} light={p.light} />
        </div>
        <div className={"relative mx-auto max-w-6xl px-4 " + (p.small ? "py-2 sm:py-3" : p.compact ? "py-3 sm:py-4" : "py-5 sm:py-10")}>
          <div className="relative" key={`cover-${p.effectRun}`}>
            {bannerGlow ? (
              <div
                className="pointer-events-none absolute -inset-3 -z-10 rounded-[2.5rem] opacity-70 blur-2xl sm:-inset-5"
                style={{
                  background:
                    "radial-gradient(60% 90% at 25% 40%, color-mix(in oklch, var(--c-primary) 55%, transparent), transparent 70%), radial-gradient(60% 90% at 78% 55%, color-mix(in oklch, var(--c-secondary) 45%, transparent), transparent 70%)",
                }}
              />
            ) : null}
            <div
              data-pos-kind="cover"
              className={`fx-anim relative ${p.small ? "aspect-[11/3.6] sm:aspect-[5/1]" : COVER_ASPECT_CLASS} overflow-hidden ${p.small ? "rounded-[1.5rem]" : "rounded-[2rem]"} border border-white/20`}
              style={{
                ...(p.entryEffect !== "zoom" ? coverFxStyle(p.entryEffect, p.playFx) : {}),
                background: "linear-gradient(90deg, var(--c-primary), var(--c-secondary))",
                boxShadow: bannerGlow
                  ? "0 0 0 1px rgb(255 255 255 / 0.06), 0 0 34px color-mix(in oklch, var(--c-primary) 55%, transparent), 0 0 80px color-mix(in oklch, var(--c-secondary) 30%, transparent), 0 18px 50px rgb(0 0 0 / 0.35)"
                  : p.neon === "marco" || p.neon === "todo"
                    ? "0 0 0 2px var(--c-secondary), 0 0 12px var(--c-secondary), 0 0 30px color-mix(in oklch, var(--c-primary) 70%, transparent), inset 0 0 14px color-mix(in oklch, var(--c-secondary) 45%, transparent)"
                    : "0 0 0 1px rgb(255 255 255 / 0.06), 0 14px 40px rgb(0 0 0 / 0.30)",
              }}
            >
              {p.coverUrl ? (
                <img
                  loading="lazy"
                  src={p.coverUrl}
                  alt="Portada del negocio"
                  className="h-full w-full object-cover"
                  style={{ objectPosition: p.coverPosition, ...(p.entryEffect === "zoom" ? coverFxStyle("zoom", p.playFx) : {}) }}
                  decoding="async"
                />
              ) : null}
              <CoverSweep effect={p.entryEffect} play={p.playFx} />
            </div>
          </div>
          <div className={"relative z-10 flex flex-col px-4 sm:px-8 " + (p.small ? "-mt-7 sm:-mt-9 lg:-mt-12" : "-mt-12 sm:-mt-14")}>
            <div className="relative w-max">
              {p.bubble}
              <div key={`avatar-${p.effectRun}`} className="fx-anim" style={avatarFxStyle(p.entryEffect, p.playFx)}>
                <NeonFrame plain={!logoNeon} colors={neonPalette(p.primary)} mode={p.entryEffect === "neon" && p.playFx ? "intro" : "static"}>
                  <div data-pos-kind="avatar" className={"grid shrink-0 place-items-center text-3xl font-bold text-zinc-950 " + (p.small ? "h-16 w-16 sm:h-20 sm:w-20 lg:h-28 lg:w-28" : "h-28 w-28 sm:h-32 sm:w-32")}>
                    {p.avatarUrl ? (
                      <img
                        loading="lazy"
                        src={p.avatarUrl}
                        alt={p.name}
                        className="h-full w-full object-cover"
                        style={{ objectPosition: p.avatarPosition }}
                        decoding="async"
                      />
                    ) : (
                      p.name.slice(0, 1)
                    )}
                  </div>
                </NeonFrame>
              </div>
            </div>
            {p.compact ? null : (
            <div className="mt-4">
              <div className="min-w-0">
                {/* Nombre a la izquierda; los años de experiencia a la derecha, a la altura del nombre. */}
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <div className="flex items-center gap-2 sm:gap-3">
                    <h1 className="hero-glow text-3xl font-semibold tracking-tight sm:text-5xl">{p.name}</h1>
                    <span className="inline-grid h-8 w-8 place-items-center text-white sm:h-9 sm:w-9" aria-label="Negocio verificado" title="Negocio verificado">
                      <svg viewBox="0 0 24 24" className="h-8 w-8 drop-shadow-sm sm:h-9 sm:w-9" aria-hidden="true">
                        <path
                          d="M12 1.6l1.75 1.52 2.3-.29.99 2.1 2.2.72.07 2.32 1.64 1.63-1.1 2.04.46 2.27-1.94 1.27-.58 2.24-2.29.2-1.5 1.77L12 18.22l-2 1.17-1.5-1.77-2.29-.2-.58-2.24-1.94-1.27.46-2.27-1.1-2.04 1.64-1.63.07-2.32 2.2-.72.99-2.1 2.3.29L12 1.6z"
                          fill="#1DA1F2"
                        />
                        <path d="M10.45 14.7 6.9 11.15l1.45-1.45 2.1 2.1 5.2-5.2 1.45 1.45-6.65 6.65z" fill="white" />
                      </svg>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="hero-glow whitespace-nowrap text-2xl font-bold leading-none tracking-tight sm:text-3xl">{p.years}</div>
                    <div className="hero-glow text-xs font-medium leading-4 text-white sm:text-sm">
                      Años de
                      <br />
                      experiencia
                    </div>
                  </div>
                </div>
                {p.rating && p.rating.count > 0 && p.rating.average != null ? (
                  <button type="button" onClick={p.onRatingClick} className="mt-2 flex w-fit items-center gap-x-2" aria-label={`${textoPromedio(p.rating.average)} de 5 estrellas, ${textoCantidad(p.rating.count)}. Ver reseñas`}>
                    <span className="hero-glow-icon inline-flex items-center gap-0.5" aria-hidden="true">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star key={n} className={"h-4.5 w-4.5 fill-current sm:h-5 sm:w-5" + (n <= Math.round(p.rating!.average!) ? "" : " opacity-35")} style={{ color: "#F5B301" }} />
                      ))}
                    </span>
                    <span className="hero-glow text-base font-bold leading-none text-white sm:text-lg" aria-hidden="true">{textoPromedio(p.rating.average)} ({p.rating.count})</span>
                  </button>
                ) : null}
                {p.children}
              </div>
            </div>
            )}
          </div>
        </div>
        {p.extension ? <div className="hero-extension relative z-10 px-3 font-sans sm:px-5 lg:px-6">{p.extension}</div> : null}
      </section>
    </div>
  );
}
