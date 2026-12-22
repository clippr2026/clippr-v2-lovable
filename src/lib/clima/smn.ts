import { inflateRawSync } from "node:zlib";
import { intensidadLluvia } from "./condiciones";

// Lectura de los datos abiertos del Servicio Meteorológico Nacional (SMN).
// Los archivos vienen en zip, en latin1 y con nombres de estación que no son
// iguales entre archivos; las coordenadas salen del listado de estaciones.
// Si una estación o punto no se puede identificar con seguridad, se ignora
// (mejor sin dato que con el dato de otro lugar).

export const SMN_BASE = "https://ssl.smn.gob.ar/dpd/zipopendata.php?dato=";
export const SMN_OBS_KM = 30;
export const SMN_PRON_KM = 40;

/** Contenido del primer archivo de un zip (lo que publica el SMN: un solo archivo por zip). */
export function primerArchivoZip(buf: Buffer): string {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip inválido");
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error("zip inválido");
  const metodo = buf.readUInt16LE(cd + 10);
  const tam = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("zip inválido");
  const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const datos = buf.subarray(ini, ini + tam);
  const plano = metodo === 0 ? datos : metodo === 8 ? inflateRawSync(datos) : null;
  if (!plano) throw new Error("zip con compresión no soportada");
  return plano.toString("latin1");
}

/** Nombre normalizado para comparar entre archivos del SMN. */
export function normalizarNombre(n: string) {
  return n
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/_/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/\bOBS\b\.?/g, "OBSERVATORIO")
    .replace(/\bB\.A\.(?=\s|$)/g, " ")
    .replace(/\b(AERO|AEROPUERTO)\b/g, " ")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type EstacionSmn = { nombre: string; clave: string; lat: number; lon: number };

/** Listado de estaciones (ancho fijo, grados y minutos). */
export function leerEstacionesSmn(txt: string): EstacionSmn[] {
  const out: EstacionSmn[] = [];
  for (const linea of txt.split(/\r?\n/)) {
    const m = linea.match(/^(\S.*?)\s{2,}\S.*?\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(\d+)\s+-?\d+\s+\d{5}\b/);
    if (!m) continue;
    const coord = (g: string, mi: string) => {
      const v = Math.abs(Number(g)) + Number(mi) / 60;
      return g.trim().startsWith("-") ? -v : v;
    };
    const lat = coord(m[2], m[3]);
    const lon = coord(m[4], m[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({ nombre: m[1].trim(), clave: normalizarNombre(m[1]), lat, lon });
  }
  return out;
}

/**
 * Identifica las estaciones de todos los nombres de un archivo. Primero las
 * coincidencias exactas; un nombre más largo («Aeroparque Buenos Aires») solo
 * se acepta si ningún otro nombre del mismo archivo ya es esa estación (así
 * «Santa Rosa del Conlara» no se confunde con «Santa Rosa»). Solo coincidencias únicas.
 */
export function identificarEstaciones(nombres: string[], estaciones: EstacionSmn[]): Map<string, EstacionSmn> {
  const out = new Map<string, EstacionSmn>();
  const unica = (xs: EstacionSmn[]) => (xs.length === 1 ? xs[0] : null);
  const sinObs = (c: string) => c.replace(/\s*\bOBSERVATORIO\b\s*/g, " ").trim();
  const pendientes: string[] = [];
  for (const nombre of nombres) {
    const n = normalizarNombre(nombre);
    if (!n) continue;
    const exacta = estaciones.filter((e) => e.clave === n);
    const e = exacta.length ? unica(exacta) : unica(estaciones.filter((x) => sinObs(x.clave) === n));
    if (e) out.set(nombre, e);
    else if (!exacta.length) pendientes.push(nombre);
  }
  const tomadas = new Set([...out.values()].map((e) => e.nombre));
  const porPrefijo = new Map<string, string[]>();
  for (const nombre of pendientes) {
    const n = normalizarNombre(nombre);
    const prefijo = estaciones.filter((e) => e.clave && n.startsWith(`${e.clave} `));
    if (!prefijo.length) continue;
    const largo = Math.max(...prefijo.map((e) => e.clave.length));
    const e = unica(prefijo.filter((x) => x.clave.length === largo));
    if (!e || tomadas.has(e.nombre)) continue;
    porPrefijo.set(e.nombre, [...(porPrefijo.get(e.nombre) ?? []), nombre]);
    out.set(nombre, e);
  }
  // Dos nombres largos para la misma estación: ninguno es seguro.
  for (const nombresIguales of porPrefijo.values()) if (nombresIguales.length > 1) for (const n of nombresIguales) out.delete(n);
  return out;
}

export function distanciaKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

const MESES: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06", julio: "07", agosto: "08",
  septiembre: "09", setiembre: "09", octubre: "10", noviembre: "11", diciembre: "12",
  ene: "01", feb: "02", mar: "03", abr: "04", may: "05", jun: "06", jul: "07", ago: "08", sep: "09", set: "09", oct: "10", nov: "11", dic: "12",
};
// Hora oficial argentina (UTC−3, sin horario de verano).
const isoAr = (y: string, m: string, d: string, hh: string, mm = "00") =>
  `${y}-${m}-${d.padStart(2, "0")}T${hh.padStart(2, "0")}:${mm}:00-03:00`;
const num = (s: string | undefined) => {
  const v = Number(String(s ?? "").trim().replace(",", "."));
  return s != null && /\d/.test(s) && Number.isFinite(v) ? v : null;
};

/** Condición de Clippr a partir del texto del SMN (null si no corresponde a ninguna). */
export function condicionDesdeSmn(texto: string): string | null {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/tormenta/.test(t)) return "tormenta";
  if (/niev|nevad/.test(t)) return "nieve";
  if (/llovizna/.test(t)) return "llovizna";
  if (/lluvia|chaparron|precipitacion/.test(t)) return /fuerte|intensa/.test(t) ? "lluvia_intensa" : /moderad/.test(t) ? "lluvia_moderada" : "lluvia_leve";
  if (/niebla|neblina|bruma/.test(t)) return "niebla";
  if (/despejado|cielo claro/.test(t)) return "despejado";
  if (/algo nublado|parcialmente nublado|ligeramente nublado|poco nublado/.test(t)) return "parcial";
  if (/nublado|cubierto/.test(t)) return "nublado";
  return null;
}

export type ObsSmn = {
  nombre: string;
  hora: string;
  texto: string;
  condicion: string | null;
  temp: number | null;
  sensacion: number | null;
  humedad: number | null;
  viento_kmh: number | null;
};

/** Estado del tiempo actual (una línea por estación, separada por «;»). */
export function leerObservacionesSmn(txt: string): ObsSmn[] {
  const out: ObsSmn[] = [];
  for (const linea of txt.split(/\r?\n/)) {
    const c = linea.split(";");
    if (c.length < 9) continue;
    const f = c[1].trim().match(/^(\d{1,2})-([a-záéíóú]+)-(\d{4})$/i);
    const h = c[2].trim().match(/^(\d{1,2}):(\d{2})$/);
    const mes = f ? MESES[f[2].toLowerCase()] : null;
    if (!f || !h || !mes) continue;
    const viento = c[8].trim();
    out.push({
      nombre: c[0].trim(),
      hora: isoAr(f[3], mes, f[1], h[1], h[2]),
      texto: c[3].trim(),
      condicion: condicionDesdeSmn(c[3]),
      temp: num(c[5]),
      sensacion: num(c[6]),
      humedad: num(c[7]),
      viento_kmh: /calma/i.test(viento) ? 0 : num(viento.match(/(\d+(?:[.,]\d+)?)\s*$/)?.[1]),
    });
  }
  return out;
}

export type PuntoPronSmn = { nombre: string; filas: Array<{ hora: string; temp: number | null; viento_kmh: number | null; precip_mm: number | null }> };

/** Pronóstico a 5 días: bloques por punto, una fila cada 3 h. */
export function leerPronosticoSmn(txt: string): PuntoPronSmn[] {
  const out: PuntoPronSmn[] = [];
  const lineas = txt.split(/\r?\n/);
  let actual: PuntoPronSmn | null = null;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (/^\s*=+\s*$/.test(lineas[i + 1] ?? "") && /^\s*[A-Z0-9_.() -]+\s*$/.test(l) && l.trim() && !/FECHA/.test(l)) {
      actual = { nombre: l.trim(), filas: [] };
      out.push(actual);
      continue;
    }
    const m = l.match(/^\s*(\d{2})\/([A-Z]{3})\/(\d{4})\s+(\d{2})Hs\.?\s+(-?[\d.]+)\s+(\d+)\s*\|\s*(\d+)\s+([\d.]+)/);
    if (!m || !actual) continue;
    const mes = MESES[m[2].toLowerCase()];
    if (!mes) continue;
    actual.filas.push({ hora: isoAr(m[3], mes, m[1], m[4]), temp: num(m[5]), viento_kmh: num(m[7]), precip_mm: num(m[8]) });
  }
  return out.filter((p) => p.filas.length > 0);
}

/** Lo más cercano a cada ubicación, dentro del radio. */
export function masCercano<T extends { lat: number; lon: number }>(lista: T[], lat: number, lon: number, km: number) {
  let mejor: (T & { distancia_km: number }) | null = null;
  for (const x of lista) {
    const d = distanciaKm(lat, lon, x.lat, x.lon);
    if (d <= km && (!mejor || d < mejor.distancia_km)) mejor = { ...x, distancia_km: Math.round(d * 10) / 10 };
  }
  return mejor;
}

export { intensidadLluvia };
