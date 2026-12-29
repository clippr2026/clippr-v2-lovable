import * as React from "react";

/** Desde dónde llegó quien reserva online. Los turnos cargados a mano no pasan por acá: se reconocen por quién los creó. */
export const CANALES_RESERVA = ["whatsapp", "instagram", "facebook", "tiktok", "google", "anuncio", "directo", "otro"] as const;
export type CanalReserva = (typeof CANALES_RESERVA)[number];

/** Marca corta que llevan los enlaces copiados desde Clippr: myclippr.com/<local>?de=wa */
const MARCA = "de";
const CANAL_DE_MARCA: Record<string, CanalReserva> = { wa: "whatsapp", ig: "instagram", fb: "facebook", tt: "tiktok", go: "google", ad: "anuncio" };

/** Agregados de medición que se sacan de la dirección. El resto (sucursal, profesional, preview…) se conserva. */
const AGREGADOS = new Set([MARCA, "fbclid", "igsh", "igshid", "mibextid", "gclid", "gbraid", "wbraid", "ttclid"]);
const esAgregado = (clave: string) => AGREGADOS.has(clave) || clave.startsWith("utm_");

const DIAS_RECUERDO = 7;
const claveDe = (slug: string) => `clippr_canal_reserva_${slug.toLowerCase()}`;

/** El mismo enlace con la marca del lugar donde se va a compartir. */
export function enlaceConCanal(url: string, canal: CanalReserva): string {
  const marca = Object.entries(CANAL_DE_MARCA).find(([, c]) => c === canal)?.[0];
  if (!url || !marca) return url;
  const u = new URL(url);
  u.searchParams.set(MARCA, marca);
  return u.toString();
}

function canalDeNombre(nombre: string): CanalReserva | null {
  const n = nombre.toLowerCase();
  if (/^(ig|instagram)/.test(n)) return "instagram";
  if (/^(fb|facebook)/.test(n)) return "facebook";
  if (/^(wa|whatsapp)/.test(n)) return "whatsapp";
  if (/^tiktok/.test(n)) return "tiktok";
  if (/^google/.test(n)) return "google";
  return null;
}

/** Canal según lo que trae la dirección; null si no trae ninguna marca. */
export function canalDeParametros(busqueda: string, navegador = ""): CanalReserva | null {
  const p = new URLSearchParams(busqueda);
  const propia = CANAL_DE_MARCA[p.get(MARCA)?.toLowerCase() ?? ""];
  if (propia) return propia;
  if (/^(cpc|ppc|paid|ads?$)/i.test(p.get("utm_medium") ?? "") || p.has("gclid") || p.has("gbraid") || p.has("wbraid")) return "anuncio";
  const fuente = p.get("utm_source");
  if (fuente) return canalDeNombre(fuente) ?? "otro";
  if (p.has("igsh") || p.has("igshid")) return "instagram";
  if (p.has("ttclid")) return "tiktok";
  // `fbclid` lo ponen Instagram y Facebook: decide la app desde la que se abrió.
  if (p.has("fbclid")) return /instagram/i.test(navegador) ? "instagram" : /FBAN|FBAV/.test(navegador) ? "facebook" : "otro";
  return null;
}

/** Canal según la página anterior; null si no hay, o si es la propia app. */
export function canalDeReferencia(referencia: string, hostPropio: string): CanalReserva | null {
  let host: string;
  try {
    host = new URL(referencia).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host || host === hostPropio || host.replace(/^www\./, "") === hostPropio.replace(/^www\./, "")) return null;
  const es = (dominio: string) => host === dominio || host.endsWith(`.${dominio}`);
  if (es("instagram.com")) return "instagram";
  if (es("facebook.com")) return "facebook";
  if (es("whatsapp.com") || es("wa.me")) return "whatsapp";
  if (es("tiktok.com")) return "tiktok";
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
  return "otro";
}

/** La misma dirección sin los agregados de medición, o null si no había ninguno. */
export function sinAgregados(href: string): string | null {
  const u = new URL(href);
  const sobran = [...new Set(u.searchParams.keys())].filter(esAgregado);
  if (sobran.length === 0) return null;
  sobran.forEach((k) => u.searchParams.delete(k));
  return u.pathname + u.search + u.hash;
}

function recordado(slug: string): CanalReserva | null {
  try {
    const g = JSON.parse(window.localStorage.getItem(claveDe(slug)) ?? "null") as { canal?: CanalReserva; hasta?: number } | null;
    return g?.canal && CANALES_RESERVA.includes(g.canal) && (g.hasta ?? 0) > Date.now() ? g.canal : null;
  } catch {
    return null;
  }
}

// Sin almacenamiento (modo privado) alcanza con recordarlo mientras la página siga abierta.
const enMemoria = new Map<string, CanalReserva>();

function capturar(slug: string) {
  const marcado = canalDeParametros(window.location.search, navigator.userAgent);
  // La página anterior solo cuenta si no se sabía nada: al recargar sigue siendo la misma y taparía una marca más precisa.
  const canal = marcado ?? recordado(slug) ?? enMemoria.get(slug) ?? canalDeReferencia(document.referrer, window.location.hostname);
  if (canal) {
    enMemoria.set(slug, canal);
    if (marcado || !recordado(slug)) {
      try {
        window.localStorage.setItem(claveDe(slug), JSON.stringify({ canal, hasta: Date.now() + DIAS_RECUERDO * 86_400_000 }));
      } catch {
        /* sin almacenamiento */
      }
    }
  }
  // Primero se anota y recién después se acorta.
  const corta = sinAgregados(window.location.href);
  if (corta) window.history.replaceState(window.history.state, "", corta);
}

/** En las páginas públicas: anota de dónde viene la visita y deja la dirección corta. */
export function useCanalReserva(slug: string) {
  React.useEffect(() => {
    try {
      capturar(slug.toLowerCase());
    } catch (e) {
      console.error("Canal de la reserva", e);
    }
  }, [slug]);
}

export function canalDeLaVisita(slug: string): CanalReserva {
  const s = slug.toLowerCase();
  return enMemoria.get(s) ?? recordado(s) ?? "directo";
}
