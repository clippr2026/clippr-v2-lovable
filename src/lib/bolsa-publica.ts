import { leerAlquiler, leerPago, type ModoPago, type Periodo } from "@/lib/bolsa";

// Página pública de la bolsa de trabajo: textos cortos de cada publicación, búsqueda y filtros.

export type Categoria = "empleos" | "alquileres" | "profesionales";
export type Orden = "relevantes" | "cercanos" | "puntuados";
export type Filtros = {
  orden: Orden;
  km: number | null;
  especialidad: string | null;
  pago: Exclude<ModoPago, ""> | null;
  periodo: Periodo | null;
  /** Precio máximo de un alquiler, solo números. */
  precioMax: string;
  /** Años de experiencia, como mínimo. */
  experiencia: number | null;
};
export const SIN_FILTROS: Filtros = { orden: "relevantes", km: null, especialidad: null, pago: null, periodo: null, precioMax: "", experiencia: null };

export const normal = (t: string | null | undefined) => (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Todas las palabras buscadas tienen que aparecer en alguno de los textos. */
export function coincide(busqueda: string, textos: Array<string | null | undefined>): boolean {
  const donde = normal(textos.filter(Boolean).join(" "));
  return normal(busqueda).split(/\s+/).every((p) => donde.includes(p));
}

/** Período del precio; null si el texto no lo dice. */
export function periodoDePrecio(precio: string | null | undefined): Periodo | null {
  return /por\s+(d[ií]a|semana|mes)$/i.test((precio ?? "").trim()) ? leerAlquiler(precio ?? null).period : null;
}

/** «$150.000 por mes» → «$150.000 / mes». */
export const alquilerCorto = (precio: string | null | undefined) => (precio ?? "").trim().replace(/\s+por\s+(d[ií]a|semana|mes)$/i, (_t, p: string) => ` / ${p.toLowerCase()}`);
/** «Comisión del 50%» → «Comisión 50%». */
export const pagoCorto = (pago: string | null | undefined) => (pago ?? "").trim().replace(/^Comisión del /, "Comisión ").replace(/^Sueldo fijo de /, "Sueldo ").replace(/^Pago a convenir$/, "A convenir");

const DIAS: Array<[RegExp, string]> = [
  [/\blunes\b/gi, "lun"], [/\bmartes\b/gi, "mar"], [/\bmi[eé]rcoles\b/gi, "mié"], [/\bjueves\b/gi, "jue"],
  [/\bviernes\b/gi, "vie"], [/(?<![\p{L}])s[aá]bados?(?![\p{L}])/giu, "sáb"], [/\bdomingos?\b/gi, "dom"],
];
/** «De lunes a sábado de 11 a 20hs» → «Lun a sáb · 11 a 20 hs». Lo que no reconoce queda como se escribió. */
export function horarioCorto(horario: string | null | undefined): string {
  let t = (horario ?? "").trim().replace(/\s+/g, " ").replace(/^de\s+(?=lunes|martes|mi|jueves|viernes|s[aá]b|domingo)/i, "");
  for (const [re, corto] of DIAS) t = t.replace(re, corto);
  t = t.replace(/(\d)\s*hs?\.?(?=$|\s|,)/gi, "$1 hs").replace(/(lun|mar|mié|jue|vie|sáb|dom),?\s+(?:de\s+)?(?=\d)/g, "$1 · ");
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

/** «Auro Stylo · Monserrat»: la sucursal solo cuando el negocio tiene más de una y el nombre no la dice ya. */
export function lugarDe(negocio: string, sucursal: string | null | undefined, direccion?: string | null): string {
  const s = (sucursal ?? "").replace(/^sucursal\s+/i, "").trim();
  const extra = s ? (normal(negocio).includes(normal(s)) ? "" : s) : (direccion ?? "").trim();
  return extra ? `${negocio} · ${extra}` : negocio;
}

// Los avisos no tienen un campo de especialidad: se reconoce por lo que dicen el título y la descripción.
const OFICIOS: Array<[string, RegExp]> = [
  ["Barbería", /barber/],
  ["Peluquería", /peluquer|estilista/],
  ["Color", /color|mechas|balayage/],
  ["Uñas", /manicur|uñas|nail/],
  ["Cejas y pestañas", /cejas|pestanas|lashista/],
  ["Estética", /estetic|cosmet|depila|masaj/],
  ["Maquillaje", /maquilla/],
  ["Recepción", /recepci|administrativ/],
];
export const oficiosDe = (...textos: Array<string | null | undefined>) => {
  const texto = textos.filter(Boolean).join(" ");
  // Con y sin acentos: sin la ñ, «uñas» se confundiría con «algunas».
  const t = `${normal(texto)} ${texto.toLowerCase()}`;
  return OFICIOS.filter(([, re]) => re.test(t)).map(([n]) => n);
};

/** Especialidades que existen en lo publicado, sin repetir por mayúsculas o acentos. */
export function opcionesDe(listas: Array<string[] | null | undefined>): string[] {
  const vistas = new Map<string, string>();
  for (const e of listas.flatMap((l) => l ?? [])) if (e.trim() && !vistas.has(normal(e))) vistas.set(normal(e), e.trim());
  return [...vistas.values()].sort((a, b) => a.localeCompare(b, "es"));
}
const tiene = (lista: string[] | null | undefined, buscada: string) => (lista ?? []).some((e) => normal(e) === normal(buscada));

/** Años cumplidos desde una fecha. */
export function aniosDesde(fecha: string | null | undefined): number | null {
  if (!fecha) return null;
  const a = Math.floor((Date.now() - new Date(fecha).getTime()) / (365.25 * 24 * 3600 * 1000));
  return a >= 0 ? a : null;
}

export const pasaEmpleo = (p: { title: string; description?: string | null; price?: string | null }, f: Filtros) =>
  (!f.especialidad || tiene(oficiosDe(p.title, p.description), f.especialidad)) && (!f.pago || leerPago(p.price ?? null).modo === f.pago);

export function pasaAlquiler(p: { price?: string | null }, f: Filtros): boolean {
  if (f.periodo && periodoDePrecio(p.price) !== f.periodo) return false;
  const max = Number(f.precioMax);
  if (!max) return true;
  const precio = Number(leerAlquiler(p.price ?? null).price);
  return precio > 0 && precio <= max;
}

export const pasaProfesional = (p: { specialties: string[] | null; experience_since: string | null }, f: Filtros) =>
  (!f.especialidad || tiene(p.specialties, f.especialidad)) && (!f.experiencia || (aniosDesde(p.experience_since) ?? 0) >= f.experiencia);

/** Cuántos filtros están puestos en esa categoría (los de otra no cuentan). null = Servicios. */
export function filtrosActivos(f: Filtros, c: Categoria | null): number {
  const propios: unknown[] = c === "empleos" ? [f.especialidad, f.pago] : c === "alquileres" ? [f.periodo, Number(f.precioMax)] : c === "profesionales" ? [f.especialidad, f.experiencia] : [];
  // «Más cercanos» se pone solo al elegir la zona: no cuenta como filtro.
  return [f.km, f.orden === "puntuados", ...propios].filter(Boolean).length;
}

/** Identificador corto para el enlace de un perfil cuando no hay sesión (nunca lleva el nombre). */
export function claveDe(texto: string): string {
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h * 33) ^ texto.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
