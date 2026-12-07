import { RUTAS_APP, RUTAS_PUBLICAS } from "@/lib/enlaces-publicos";
// Modo claro: tema claro propio en toda la app de gestión (html.modo-claro). Ver styles.css.
// El modo oscuro es el diseño original y no cambia.
export const COLOR_MODE_KEY = "clippr-color-mode";
const CLASS = "modo-claro";
const THEME_DARK = "#0b0a14";
// En modo claro el encabezado es blanco.
const THEME_LIGHT = "#ffffff";

// Páginas para clientes: tienen su propio diseño (o tema claro/oscuro propio) y no se invierten.
// También la portada, el ingreso y la creación de cuenta. Es todo lo que no sea una pantalla de la app,
// porque los locales tienen enlace corto (myclippr.com/<local>).
export const PUBLIC_PATHS = new RegExp(`^/(?!(?:${RUTAS_APP.join("|")})(?:/|$))`, "i");

// EXPERIMENTO (reversible): las páginas públicas de reserva, perfil del negocio y bolsa de trabajo respetan el modo claro.
// Para volver a verlas siempre oscuras: poner PUBLICAS_SOLO_OSCURAS en true (o revertir el commit del experimento).
export const PUBLICAS_SOLO_OSCURAS = false;
const PUBLICAS_QUE_VAN_EN_CLARO = ["bolsa-de-trabajo", "negocio", "reservar"];
const OSCURAS_SIEMPRE = [...RUTAS_APP, ...RUTAS_PUBLICAS.filter((r) => !PUBLICAS_QUE_VAN_EN_CLARO.includes(r))];
// Primer tramo = una de las páginas de arriba o el enlace corto de un local (cualquier otro nombre).
export const PUBLICA_CON_MODO_CLARO = new RegExp(`^/(?!(?:${OSCURAS_SIEMPRE.join("|")})(?:/|$))[^/]+`, "i");

/** ¿Esta ruta se fuerza a oscuro? Las pantallas de la app nunca; las públicas, salvo las del experimento. */
export function rutaSiempreOscura(pathname: string): boolean {
  if (!PUBLIC_PATHS.test(pathname)) return false;
  return PUBLICAS_SOLO_OSCURAS || !PUBLICA_CON_MODO_CLARO.test(pathname);
}

export type Tema = "claro" | "oscuro" | "automatico";
const GUARDADO: Record<Tema, string> = { claro: "light", oscuro: "dark", automatico: "auto" };

// Respaldo en memoria por si localStorage no está disponible.
let memory: Tema | null = null;

/** Tema elegido: claro, oscuro o automático (sigue al celular). Por defecto, oscuro. */
export function readTema(): Tema {
  if (memory !== null) return memory;
  try {
    const v = localStorage.getItem(COLOR_MODE_KEY);
    return v === "light" ? "claro" : v === "auto" ? "automatico" : "oscuro";
  } catch {
    return "oscuro";
  }
}

const sistemaClaro = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: light)").matches;

/** ¿Se ve en claro ahora? (en automático depende del celular). */
export function readLightMode(): boolean {
  const t = readTema();
  return t === "claro" || (t === "automatico" && sistemaClaro());
}

export function applyColorMode(pathname: string) {
  const light = readLightMode() && !rutaSiempreOscura(pathname);
  document.documentElement.classList.toggle(CLASS, light);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", light ? THEME_LIGHT : THEME_DARK);
}

export function setTema(t: Tema) {
  memory = t;
  try {
    localStorage.setItem(COLOR_MODE_KEY, GUARDADO[t]);
  } catch {
    // Sin almacenamiento: la elección dura hasta recargar.
  }
  applyColorMode(window.location.pathname);
}

export function setLightMode(light: boolean) {
  setTema(light ? "claro" : "oscuro");
}

// Va en <head> y corre antes del primer pintado, para que no parpadee al recargar.
export const COLOR_MODE_BOOT_SCRIPT = `try{var m=localStorage.getItem(${JSON.stringify(COLOR_MODE_KEY)});if((m==="light"||(m==="auto"&&window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches))&&!(${PUBLIC_PATHS}.test(location.pathname)&&(${PUBLICAS_SOLO_OSCURAS}||!${PUBLICA_CON_MODO_CLARO}.test(location.pathname))))document.documentElement.classList.add(${JSON.stringify(CLASS)})}catch(e){}`;
