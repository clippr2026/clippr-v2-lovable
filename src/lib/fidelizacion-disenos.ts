import type { Diseno } from "@/lib/fidelizacion";

// Diseños de la tarjeta de sellos. Cada uno queda identificado por su par color + fondo (lo único que la base
// guarda del diseño), así el correo y la página pública usan el mismo color sin cambiar nada en la base.
// Diseños neutros: sirven para cualquier rubro (sin tijeras, tazas ni íconos de un oficio).

export type FormaSello = "cuadrada" | "circulo" | "pildora";

export type EstiloTarjeta = {
  id: string;
  nombre: string;
  color: string;
  fondo: "oscuro" | "claro";
  /** Fondo de la tarjeta (va en style, así el modo claro de la app no lo cambia). */
  fondoCss: string;
  borde: string;
  sombra: string;
  texto: string;
  suave: string;
  linea: string;
  forma: FormaSello;
  titulo: "sans" | "serif" | "espaciado";
  lleno: { fondo: string; texto: string; sombra?: string };
  vacio: { fondo: string; borde: string; texto: string };
  /** Acento para la recompensa y el contador. */
  acento: string;
  disponible: string;
  /** Color de la muestra en el selector. */
  muestra: string;
};

export const ESTILOS_TARJETA: EstiloTarjeta[] = [
  {
    id: "grafito",
    nombre: "Grafito",
    color: "#a78bfa",
    fondo: "oscuro",
    fondoCss: "linear-gradient(160deg, #2b2836 0%, #1b1924 100%)",
    borde: "rgba(255,255,255,0.08)",
    sombra: "0 24px 50px -28px rgba(0,0,0,0.7)",
    texto: "#ffffff",
    suave: "rgba(255,255,255,0.6)",
    linea: "rgba(255,255,255,0.1)",
    forma: "cuadrada",
    titulo: "sans",
    lleno: { fondo: "#7c5cdb", texto: "#ffffff" },
    vacio: { fondo: "rgba(255,255,255,0.06)", borde: "rgba(255,255,255,0.12)", texto: "rgba(255,255,255,0.4)" },
    acento: "#c4b5fd",
    disponible: "#34d399",
    muestra: "#3a3747",
  },
  {
    id: "clasica",
    nombre: "Clásica",
    color: "#2f6f5e",
    fondo: "claro",
    fondoCss: "linear-gradient(180deg, #f7f2e7 0%, #efe7d6 100%)",
    borde: "#e0d5bf",
    sombra: "0 20px 44px -30px rgba(60,45,20,0.55)",
    texto: "#2b2620",
    suave: "#7a6f60",
    linea: "#ddd2bb",
    forma: "circulo",
    titulo: "serif",
    lleno: { fondo: "#2f6f5e", texto: "#ffffff" },
    vacio: { fondo: "transparent", borde: "#c4b697", texto: "#a0937a" },
    acento: "#2f6f5e",
    disponible: "#0f8a5f",
    muestra: "#e9e1cf",
  },
  {
    id: "violeta",
    nombre: "Violeta",
    color: "#9b6bff",
    fondo: "oscuro",
    fondoCss: "radial-gradient(120% 90% at 100% 0%, #6d28d9 0%, #3b0f8c 42%, #14082a 100%)",
    borde: "rgba(196,181,253,0.25)",
    sombra: "0 24px 60px -28px rgba(109,40,217,0.75)",
    texto: "#ffffff",
    suave: "rgba(237,233,254,0.7)",
    linea: "rgba(196,181,253,0.22)",
    forma: "circulo",
    titulo: "sans",
    lleno: { fondo: "#e9d5ff", texto: "#3b0f8c", sombra: "0 0 16px rgba(196,181,253,0.75)" },
    vacio: { fondo: "rgba(255,255,255,0.06)", borde: "rgba(196,181,253,0.4)", texto: "rgba(237,233,254,0.55)" },
    acento: "#e9d5ff",
    disponible: "#6ee7b7",
    muestra: "#7c3aed",
  },
  {
    id: "azul",
    nombre: "Azul",
    color: "#3aa8ff",
    fondo: "oscuro",
    fondoCss: "linear-gradient(135deg, #0e4a8a 0%, #0b2a52 55%, #071a33 100%)",
    borde: "rgba(125,196,255,0.22)",
    sombra: "0 24px 55px -28px rgba(8,50,100,0.85)",
    texto: "#ffffff",
    suave: "rgba(219,234,254,0.7)",
    linea: "rgba(147,197,253,0.2)",
    forma: "pildora",
    titulo: "sans",
    lleno: { fondo: "#3aa8ff", texto: "#04223f" },
    vacio: { fondo: "rgba(255,255,255,0.07)", borde: "rgba(147,197,253,0.3)", texto: "rgba(219,234,254,0.5)" },
    acento: "#7cc4ff",
    disponible: "#5eead4",
    muestra: "#1e4f86",
  },
  {
    id: "minimal",
    nombre: "Minimal",
    color: "#18181b",
    fondo: "claro",
    fondoCss: "#ffffff",
    borde: "#e7e5ee",
    sombra: "0 18px 40px -30px rgba(20,20,30,0.4)",
    texto: "#18181b",
    suave: "#71717a",
    linea: "#ececf1",
    forma: "circulo",
    titulo: "espaciado",
    lleno: { fondo: "#18181b", texto: "#ffffff" },
    vacio: { fondo: "#f4f4f6", borde: "#f4f4f6", texto: "#a1a1aa" },
    acento: "#18181b",
    disponible: "#059669",
    muestra: "#f4f4f5",
  },
  {
    id: "dorado",
    nombre: "Dorado",
    color: "#d4a84b",
    fondo: "oscuro",
    fondoCss: "linear-gradient(150deg, #1f1c17 0%, #0e0d0b 100%)",
    borde: "rgba(212,168,75,0.38)",
    sombra: "0 24px 55px -28px rgba(0,0,0,0.85)",
    texto: "#f6ecd6",
    suave: "rgba(246,236,214,0.6)",
    linea: "rgba(212,168,75,0.25)",
    forma: "circulo",
    titulo: "espaciado",
    lleno: { fondo: "linear-gradient(145deg, #f0d48a, #b8862b)", texto: "#1f1c17" },
    vacio: { fondo: "transparent", borde: "rgba(212,168,75,0.55)", texto: "rgba(212,168,75,0.75)" },
    acento: "#e6c372",
    disponible: "#6ee7b7",
    muestra: "#b8862b",
  },
];

export const ESTILO_INICIAL = ESTILOS_TARJETA[0];

const igual = (a?: string, b?: string) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

/** Diseño elegido, o null si la tarjeta usa un color propio (tarjetas configuradas antes de los diseños). */
export function estiloDeDiseno(d?: Diseno): EstiloTarjeta | null {
  return ESTILOS_TARJETA.find((e) => igual(e.color, d?.color) && e.fondo === (d?.fondo ?? "oscuro")) ?? null;
}

/** Estilo para un color propio: el diseño de siempre con ese color. */
export function estiloPropio(d?: Diseno): EstiloTarjeta {
  const color = /^#[0-9a-f]{6}$/i.test(d?.color ?? "") ? d!.color! : "#7c3aed";
  const claro = d?.fondo === "claro";
  return {
    id: "propio",
    nombre: "Propio",
    color,
    fondo: claro ? "claro" : "oscuro",
    fondoCss: claro ? "#f6f3ff" : "#17141f",
    borde: claro ? "#e4dcfb" : "rgba(255,255,255,0.06)",
    sombra: "0 20px 50px -30px rgba(0,0,0,0.6)",
    texto: claro ? "#17141f" : "#ffffff",
    suave: claro ? "#5b5670" : "rgba(255,255,255,0.6)",
    linea: claro ? "#ddd6fe" : "rgba(255,255,255,0.1)",
    forma: "cuadrada",
    titulo: "sans",
    lleno: { fondo: color, texto: "#ffffff" },
    vacio: claro
      ? { fondo: "#ffffff", borde: "#ddd6fe", texto: "rgba(91,86,112,0.6)" }
      : { fondo: "rgba(255,255,255,0.06)", borde: "rgba(255,255,255,0.12)", texto: "rgba(255,255,255,0.35)" },
    acento: color,
    disponible: claro ? "#059669" : "#34d399",
    muestra: color,
  };
}

export const estiloTarjeta = (d?: Diseno) => estiloDeDiseno(d) ?? estiloPropio(d);

/** Diseño con el estilo elegido (conserva logo, nombre y frase). */
export const conEstilo = (d: Diseno, e: EstiloTarjeta): Diseno => ({ ...d, color: e.color, fondo: e.fondo });
