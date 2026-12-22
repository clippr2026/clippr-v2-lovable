// Lectura de los proveedores meteorológicos (solo servidor).
// A los proveedores se les envían únicamente coordenadas o el código de una
// estación pública: nunca datos de negocios, clientes, ventas ni turnos.

import { condicionDesdeMet, condicionDesdeMeteostat } from "./condiciones";

// MET Norway exige identificar la aplicación (sin esto responde 403).
export const USER_AGENT = "Clippr/1.0 (+https://myclippr.com)";

export type FilaPronostico = {
  hora: string;
  horas: 1 | 6;
  condicion: string | null;
  simbolo: string | null;
  temp: number | null;
  humedad: number | null;
  viento_kmh: number | null;
  precip_mm: number | null;
  precip_prob: number | null;
  nubes: number | null;
};

export type FilaHistorial = {
  hora: string;
  temp: number | null;
  temp_fuente: string | null;
  humedad: number | null;
  humedad_fuente: string | null;
  viento_kmh: number | null;
  viento_fuente: string | null;
  precip_mm: number | null;
  precip_fuente: string | null;
  condicion: string | null;
  condicion_fuente: string | null;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

// Locationforecast 2.0 "complete": primero pasos de 1 hora y después de 6 horas.
// Se guarda cada paso con su período propio; nada se rellena ni se inventa.
export function leerPronosticoMet(json: unknown): FilaPronostico[] {
  const serie = ((json as any)?.properties?.timeseries ?? []) as any[];
  const filas: FilaPronostico[] = [];
  for (const p of serie) {
    const inst = p?.data?.instant?.details ?? {};
    const h1 = p?.data?.next_1_hours;
    const h6 = p?.data?.next_6_hours;
    const periodo = h1 ? h1 : h6;
    if (!periodo || !p?.time) continue;
    const horas: 1 | 6 = h1 ? 1 : 6;
    const mm = num(periodo?.details?.precipitation_amount);
    const simbolo = (periodo?.summary?.symbol_code as string | undefined) ?? null;
    const viento = num(inst.wind_speed);
    filas.push({
      hora: new Date(p.time).toISOString(),
      horas,
      condicion: condicionDesdeMet(simbolo, mm == null ? null : mm / horas),
      simbolo,
      temp: r1(num(inst.air_temperature)),
      humedad: r1(num(inst.relative_humidity)),
      viento_kmh: viento == null ? null : r1(viento * 3.6),
      precip_mm: r1(mm),
      precip_prob: r1(num(periodo?.details?.probability_of_precipitation)),
      nubes: r1(num(inst.cloud_area_fraction)),
    });
  }
  return filas;
}

// Expires de MET Norway, con el mínimo de 3 horas que piden sus condiciones
// fuera de los países nórdicos.
export function vencimientoMet(expires: string | null, ahora = Date.now()): string {
  const minimo = ahora + 3 * 3600_000;
  const e = expires ? Date.parse(expires) : NaN;
  return new Date(Number.isFinite(e) ? Math.max(e, minimo) : minimo).toISOString();
}

// Meteostat (data.meteostat.net/hourly/{año}/{estación}.csv.gz): una fila por
// hora UTC con la fuente de cada variable. Una celda vacía es "sin dato".
export function leerHistorialMeteostat(csv: string, desde?: Date | null): FilaHistorial[] {
  const lineas = csv.split(/\r?\n/);
  const cab = (lineas.shift() ?? "").split(",");
  const i = (n: string) => cab.indexOf(n);
  const ix = {
    year: i("year"), month: i("month"), day: i("day"), hour: i("hour"),
    temp: i("temp"), temp_s: i("temp_source"), rhum: i("rhum"), rhum_s: i("rhum_source"),
    prcp: i("prcp"), prcp_s: i("prcp_source"), wspd: i("wspd"), wspd_s: i("wspd_source"),
    coco: i("coco"), coco_s: i("coco_source"),
  };
  if (ix.year < 0 || ix.hour < 0) return [];
  const limite = desde ? desde.getTime() : -Infinity;
  const out: FilaHistorial[] = [];
  for (const l of lineas) {
    if (!l) continue;
    const c = l.split(",");
    const t = Date.UTC(Number(c[ix.year]), Number(c[ix.month]) - 1, Number(c[ix.day]), Number(c[ix.hour]));
    if (!Number.isFinite(t) || t < limite) continue;
    const g = (k: number) => (k >= 0 ? c[k] ?? "" : "");
    const temp = num(g(ix.temp));
    const rhum = num(g(ix.rhum));
    const wspd = num(g(ix.wspd));
    const prcp = num(g(ix.prcp));
    const coco = num(g(ix.coco));
    out.push({
      hora: new Date(t).toISOString(),
      temp: r1(temp), temp_fuente: temp == null ? null : g(ix.temp_s) || null,
      humedad: r1(rhum), humedad_fuente: rhum == null ? null : g(ix.rhum_s) || null,
      viento_kmh: r1(wspd), viento_fuente: wspd == null ? null : g(ix.wspd_s) || null,
      precip_mm: r1(prcp), precip_fuente: prcp == null ? null : g(ix.prcp_s) || null,
      condicion: condicionDesdeMeteostat(coco, prcp),
      condicion_fuente: coco == null ? null : g(ix.coco_s) || null,
    });
  }
  return out;
}

// Estaciones de Meteostat más cercanas con datos por hora (lista "lite").
export function estacionesCercanas(
  lista: unknown,
  lat: number,
  lon: number,
  maxKm = 60,
  cuantas = 3,
): Array<{ id: string; nombre: string; lat: number; lon: number; km: number }> {
  const rad = (x: number) => (x * Math.PI) / 180;
  const km = (a: number, b: number, c: number, d: number) => {
    const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(x));
  };
  const out: Array<{ id: string; nombre: string; lat: number; lon: number; km: number }> = [];
  for (const s of (Array.isArray(lista) ? lista : []) as any[]) {
    const la = num(s?.location?.latitude);
    const lo = num(s?.location?.longitude);
    const fin = s?.inventory?.hourly?.end as string | undefined;
    if (la == null || lo == null || !fin || fin < "2025-01-01") continue;
    const d = km(lat, lon, la, lo);
    if (d <= maxKm) out.push({ id: String(s.id), nombre: String(s?.name?.es ?? s?.name?.en ?? s.id), lat: la, lon: lo, km: Math.round(d * 10) / 10 });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, cuantas);
}
