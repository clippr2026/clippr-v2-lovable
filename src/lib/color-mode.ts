import { RUTAS_APP } from "@/lib/enlaces-publicos";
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

// Portada, demo de la landing e invitación al equipo (/unirme): tienen diseño propio oscuro y no siguen el tema.
const SIEMPRE_OSCURAS = /^\/(?:landing-demo(?:\/|$)|unirme(?:\/|$)|$)/i;

/** ¿Hay una sesión iniciada en este dispositivo? (Supabase guarda "sb-<proyecto>-auth-token"). */
export function haySesionGuardada(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.+-auth-token$/.test(k)) return true;
    }
  } catch {
    // Sin almacenamiento: se trata como visitante.
  }
  return false;
}

export type Tema = "claro" | "oscuro" | "automatico";
const GUARDADO: Record<Tema, string> = { claro: "light", oscuro: "dark", automatico: "auto" };

// Respaldo en memoria por si localStorage no está disponible.
let memory: Tema | null = null;

/** Tema elegido: claro, oscuro o automático (sigue al celular). Por defecto, claro. */
export function readTema(): Tema {
  if (memory !== null) return memory;
  try {
    const v = localStorage.getItem(COLOR_MODE_KEY);
    return v === "dark" ? "oscuro" : v === "auto" ? "automatico" : "claro";
  } catch {
    return "claro";
  }
}

const sistemaClaro = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: light)").matches;

/**
 * ¿Se ve en claro ahora? Visitantes: siempre claro (no se mira el celular). Con sesión: la preferencia guardada
 * (sin elegir = claro; automático sigue al celular).
 */
export function readLightMode(conSesion: boolean = haySesionGuardada()): boolean {
  if (!conSesion) return true;
  const t = readTema();
  return t === "claro" || (t === "automatico" && sistemaClaro());
}

export function applyColorMode(pathname: string, conSesion: boolean = haySesionGuardada()) {
  const light = readLightMode(conSesion) && !SIEMPRE_OSCURAS.test(pathname);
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
  applyColorMode(window.location.pathname, true);
}

export function setLightMode(light: boolean) {
  setTema(light ? "claro" : "oscuro");
}

// Va en <head> y corre antes del primer pintado, para que no parpadee al recargar.
// Misma regla que applyColorMode: sin sesión, claro; con sesión, lo guardado (sin elegir = claro).
export const COLOR_MODE_BOOT_SCRIPT = `try{var s=false;for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&/^sb-.+-auth-token$/.test(k)){s=true;break}}var m=s?localStorage.getItem(${JSON.stringify(COLOR_MODE_KEY)}):null;var l=!s||(m!=="dark"&&(m!=="auto"||!!(window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches)));if(l&&!${SIEMPRE_OSCURAS}.test(location.pathname))document.documentElement.classList.add(${JSON.stringify(CLASS)})}catch(e){}`;
