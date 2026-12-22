// Partes METAR (observación de aeropuerto) del archivo público del Iowa
// Environmental Mesonet (Iowa State University, dominio público). Dicen qué se
// observó (lluvia, llovizna, tormenta, niebla, nubosidad), no cuántos mm.

export const IEM_ASOS = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py";
export const METAR_KM = 35;
export const METAR_TANDA_DIAS = 31;

const n = (v: unknown) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
};

/** Aeropuerto con partes más cercano (de la lista de estaciones de Meteostat, que trae el código OACI). */
export function metarCercano(lista: unknown, lat: number, lon: number, maxKm = METAR_KM) {
  const rad = (x: number) => (x * Math.PI) / 180;
  let mejor: { icao: string; nombre: string; lat: number; lon: number; km: number } | null = null;
  for (const s of (Array.isArray(lista) ? lista : []) as any[]) {
    const icao = String(s?.identifiers?.icao ?? "").toUpperCase();
    if (!/^[A-Z]{4}$/.test(icao)) continue;
    const la = n(s?.location?.latitude);
    const lo = n(s?.location?.longitude);
    const fin = s?.inventory?.hourly?.end as string | undefined;
    if (la == null || lo == null || !fin || fin < "2025-01-01") continue;
    const x = Math.sin(rad(la - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(la)) * Math.sin(rad(lo - lon) / 2) ** 2;
    const km = 2 * 6371 * Math.asin(Math.sqrt(x));
    if (km <= maxKm && (!mejor || km < mejor.km)) {
      mejor = { icao, nombre: String(s?.name?.es ?? s?.name?.en ?? icao), lat: la, lon: lo, km: Math.round(km * 10) / 10 };
    }
  }
  return mejor;
}

export function urlMetar(icao: string, desde: Date, hasta: Date) {
  const q = new URLSearchParams({
    station: icao,
    tz: "Etc/UTC",
    format: "onlycomma",
    latlon: "no",
    missing: "M",
    trace: "T",
    direct: "no",
    sts: desde.toISOString().slice(0, 16) + "Z",
    ets: hasta.toISOString().slice(0, 16) + "Z",
  });
  for (const d of ["metar", "wxcodes", "skyc1", "skyc2", "skyc3", "skyc4"]) q.append("data", d);
  q.append("report_type", "3");
  q.append("report_type", "4");
  return `${IEM_ASOS}?${q.toString()}`;
}

const PESO: Record<string, number> = {
  tormenta: 9, nieve: 8, lluvia_intensa: 7, lluvia_moderada: 6, lluvia_leve: 5, llovizna: 4, niebla: 3, nublado: 2, parcial: 1, despejado: 0,
};

/** Fenómeno de un grupo METAR (p. ej. «-RA», «+TSRA», «VCSH» → null: en las cercanías, no en el aeropuerto). */
function fenomeno(g: string): { cond: string; lluvia: boolean } | null {
  if (!g || g.startsWith("VC") || g.startsWith("RE")) return null;
  const precip = /(RA|DZ|SN|SG|PL|GR|GS|UP)/.test(g);
  if (g.includes("TS")) return { cond: "tormenta", lluvia: precip };
  if (/(SN|SG|PL|GR|GS)/.test(g)) return { cond: "nieve", lluvia: true };
  if (g.includes("RA") || g.includes("UP")) {
    return { cond: g.startsWith("+") ? "lluvia_intensa" : g.startsWith("-") ? "lluvia_leve" : "lluvia_moderada", lluvia: true };
  }
  if (g.includes("DZ")) return { cond: "llovizna", lluvia: true };
  if (g.includes("FG")) return { cond: "niebla", lluvia: false };
  return null;
}

function cielo(capas: string[]): string | null {
  const c = capas.filter((x) => x && x !== "M");
  if (!c.length) return null;
  if (c.some((x) => x === "OVC" || x === "BKN" || x === "VV")) return "nublado";
  if (c.some((x) => x === "SCT")) return "parcial";
  if (c.some((x) => ["FEW", "CLR", "SKC", "NSC", "NCD", "CAVOK"].includes(x))) return "despejado";
  return null;
}

export type HoraMetar = { hora: string; condicion: string | null; lluvia: boolean; codigos: string | null };

/**
 * Resume los partes por hora en punto: la condición es la peor informada entre
 * HH:00 y HH:59 (si llovió en algún parte de esa hora, la hora figura con lluvia);
 * sin fenómenos, la nubosidad del primer parte de la hora.
 */
export function leerMetar(csv: string): HoraMetar[] {
  const lineas = csv.split(/\r?\n/).filter(Boolean);
  if (lineas.length < 2) return [];
  const cab = lineas[0].split(",");
  const ix = (k: string) => cab.indexOf(k);
  const iv = ix("valid"), im = ix("metar"), iw = ix("wxcodes"), ic = [ix("skyc1"), ix("skyc2"), ix("skyc3"), ix("skyc4")];
  if (iv < 0) return [];
  const horas = new Map<number, { cond: string | null; lluvia: boolean; codigos: Set<string>; cielo: string | null }>();
  for (const l of lineas.slice(1)) {
    const c = l.split(",");
    const t = Date.parse(`${c[iv].replace(" ", "T")}:00Z`);
    if (!Number.isFinite(t)) continue;
    const h = Math.floor(t / 3600_000) * 3600_000;
    const r = horas.get(h) ?? { cond: null, lluvia: false, codigos: new Set<string>(), cielo: null };
    const wx = iw >= 0 && c[iw] && c[iw] !== "M" ? c[iw].trim().split(/\s+/) : [];
    for (const g of wx) {
      const f = fenomeno(g);
      if (!f) continue;
      r.codigos.add(g);
      r.lluvia ||= f.lluvia;
      if (!r.cond || (PESO[f.cond] ?? 0) > (PESO[r.cond] ?? 0)) r.cond = f.cond;
    }
    if (r.cielo == null) {
      // CAVOK / NSC / SKC / CLR no vienen en las capas: se leen del parte.
      const texto = im >= 0 ? ` ${c[im] ?? ""} ` : "";
      r.cielo = cielo(ic.map((k) => (k >= 0 ? (c[k] ?? "").trim() : ""))) ?? (/ (CAVOK|NSC|SKC|CLR|NCD) /.test(texto) ? "despejado" : null);
    }
    horas.set(h, r);
  }
  return [...horas.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([h, r]) => ({
      hora: new Date(h).toISOString(),
      condicion: r.cond ?? r.cielo,
      lluvia: r.lluvia,
      codigos: r.codigos.size ? [...r.codigos].join(" ") : null,
    }));
}
