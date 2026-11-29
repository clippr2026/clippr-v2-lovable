import React, { useState } from "react";
import { ChevronRight, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { PublicDecor, type PublicDecorKey } from "@/components/public-decor";
import { neonPalette } from "@/components/neon-frame";
import type { PublicNeonKey } from "@/lib/public-neon";
import { hexAHsl, hslAHex, type Hsl } from "@/lib/color-hsl";

// Piezas de Página de reservas → Diseño: color propio y miniaturas del encabezado público.
// Ojo: en el panel oscuro se quitan los degradados radiales de elementos con clase "rounded",
// por eso estas miniaturas redondean con `borderRadius` en el estilo.

type Colores = { primary: string; secondary: string; accent: string };

export function ColorPersonalizado({ color, activo, onElegir }: { color: string; activo: boolean; onElegir: (hex: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [hsl, setHsl] = useState<Hsl>({ h: 265, s: 80, l: 55 });
  const [texto, setTexto] = useState("");

  const abrir = () => {
    if (!abierto) {
      setHsl(hexAHsl(color) ?? { h: 265, s: 80, l: 55 });
      setTexto(color);
    }
    setAbierto(!abierto);
  };
  const cambiar = (cambios: Partial<Hsl>) => {
    const nuevo = { ...hsl, ...cambios };
    const hex = hslAHex(nuevo);
    setHsl(nuevo);
    setTexto(hex);
    onElegir(hex);
  };
  const escribir = (valor: string) => {
    setTexto(valor);
    const limpio = valor.trim().startsWith("#") ? valor.trim() : `#${valor.trim()}`;
    const leido = hexAHsl(limpio);
    if (!leido) return;
    setHsl(leido);
    onElegir(limpio.toLowerCase());
  };

  const barras: { clave: keyof Hsl; nombre: string; max: number; fondo: string }[] = [
    { clave: "h", nombre: "Tono", max: 360, fondo: "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" },
    { clave: "s", nombre: "Intensidad", max: 100, fondo: `linear-gradient(90deg, ${hslAHex({ ...hsl, s: 0 })}, ${hslAHex({ ...hsl, s: 100 })})` },
    { clave: "l", nombre: "Brillo", max: 100, fondo: `linear-gradient(90deg, #000, ${hslAHex({ ...hsl, l: 50 })}, #fff)` },
  ];

  return (
    <div className="cj-linea mt-3.5 border-t pt-3">
      <button type="button" onClick={abrir} aria-expanded={abierto} className="flex w-full items-center gap-2.5 text-left">
        <Palette className="cj-violeta h-4.5 w-4.5" />
        <span className="cj-texto flex-1 text-sm font-bold">Color personalizado</span>
        {activo ? <span className="pr-muestra h-5 w-5" aria-pressed="true" style={{ background: color, borderRadius: 999 }} /> : null}
        <ChevronRight className={cn("cj-violeta h-4 w-4 transition-transform", abierto && "rotate-90")} />
      </button>
      {abierto ? (
        <div className="space-y-3 pt-3">
          {barras.map((b) => (
            <label key={b.clave} className="block">
              <span className="cj-suave mb-1.5 block text-xs font-semibold">{b.nombre}</span>
              <input type="range" min={0} max={b.max} value={hsl[b.clave]} onChange={(e) => cambiar({ [b.clave]: Number(e.target.value) })} className="pr-barra" style={{ backgroundImage: b.fondo }} />
            </label>
          ))}
          <label className="flex items-center gap-3">
            <span className="h-11 w-11 shrink-0" style={{ background: color, borderRadius: 12, boxShadow: "0 0 0 1px rgba(127,127,127,.4)" }} />
            <input
              value={texto}
              onChange={(e) => escribir(e.target.value)}
              maxLength={7}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              aria-label="Código del color"
              className="pr-campo h-11 min-w-0 flex-1 rounded-xl px-3 text-base uppercase outline-none"
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

const fondoEncabezado = (claro: boolean) => (claro ? "#f4f4f5" : "#08070c");

/** Dónde se prende la luz: portada, logo y tarjetas, con las mismas reglas que la página pública. */
export function PreviaIluminacion({ neon, colores, claro }: { neon: PublicNeonKey; colores: Colores; claro: boolean }) {
  const { primary, secondary } = colores;
  const luzLogo = neon === "logo" || neon === "ambos" || neon === "marco" || neon === "todo";
  const luzPortada = neon === "banner" || neon === "ambos";
  const marco = neon === "marco" || neon === "todo";
  const [n1, n2, n3] = neonPalette(primary);
  const borde = `0 0 0 1px ${secondary}, 0 0 8px ${secondary}`;
  return (
    <span aria-hidden className="relative block h-14 w-full overflow-hidden" style={{ background: fondoEncabezado(claro) }}>
      <span
        className="absolute"
        style={{
          left: "14%",
          right: "14%",
          top: 8,
          height: 28,
          borderRadius: 8,
          background: `linear-gradient(90deg, ${primary}99, ${secondary}99)`,
          boxShadow: luzPortada ? `0 0 14px 3px ${primary}, 0 0 26px 6px ${secondary}88` : marco ? borde : "none",
        }}
      />
      <span
        className="absolute"
        style={{
          left: "20%",
          top: 24,
          width: 22,
          height: 22,
          borderRadius: 7,
          border: `2px solid ${luzLogo ? n2 : "rgba(150,150,160,.6)"}`,
          background: claro ? "#ffffff" : "#16141d",
          boxShadow: luzLogo ? `0 0 6px ${n2}, 0 0 14px ${n3}, 0 0 20px ${n1}` : "none",
        }}
      />
      {neon === "todo" ? <span className="absolute" style={{ left: "14%", right: "14%", bottom: -5, height: 10, borderRadius: 5, boxShadow: borde }} /> : null}
    </span>
  );
}

/** El dibujo real del encabezado, achicado. */
export function PreviaDecoracion({ decor, colores, claro }: { decor: PublicDecorKey; colores: Colores; claro: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none relative block h-14 w-full overflow-hidden" style={{ background: fondoEncabezado(claro) }}>
      <span className="absolute left-0 top-0 block" style={{ width: "333.4%", height: "333.4%", transform: "scale(0.3)", transformOrigin: "0 0" }}>
        <PublicDecor decor={decor} primary={colores.primary} secondary={colores.secondary} accent={colores.accent} light={claro} />
      </span>
    </span>
  );
}
