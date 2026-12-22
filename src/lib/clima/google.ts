// Google Weather API (Google Maps Platform). Solo se llama desde el servidor,
// por zona, y lo obtenido se guarda temporalmente (1 h actual y por hora; 24 h
// por día), como exigen las condiciones de Google. No se usa para historial ni
// para análisis. Atribución obligatoria: «Incluye datos meteorológicos de Google».

export const GOOGLE_WEATHER_BASE = "https://weather.googleapis.com/v1";
export const ATRIBUCION_GOOGLE = "Incluye datos meteorológicos de Google";

type Num = { degrees?: number; value?: number; quantity?: number; percent?: number } | undefined;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Condición de Clippr a partir del tipo de Google (null si no corresponde, p. ej. «WINDY»). */
export function condicionDesdeGoogle(tipo: string | null | undefined): string | null {
  const t = String(tipo ?? "").toUpperCase();
  if (!t) return null;
  if (t.includes("THUNDER")) return "tormenta";
  if (t.includes("SNOW") || t.includes("HAIL")) return "nieve";
  if (t.includes("FOG") || t.includes("MIST") || t.includes("HAZE")) return "niebla";
  if (t.includes("RAIN") || t.includes("SHOWER")) {
    if (/HEAVY/.test(t) && !/LIGHT_TO_MODERATE/.test(t)) return "lluvia_intensa";
    if (/^LIGHT|CHANCE_OF|SCATTERED/.test(t)) return "lluvia_leve";
    return "lluvia_moderada";
  }
  if (t === "CLEAR" || t === "MOSTLY_CLEAR") return "despejado";
  if (t === "PARTLY_CLOUDY") return "parcial";
  if (t === "MOSTLY_CLOUDY" || t === "CLOUDY") return "nublado";
  return null;
}

export type HoraGoogle = {
  hora: string;
  condicion: string | null;
  texto: string | null;
  temp: number | null;
  sensacion: number | null;
  humedad: number | null;
  viento_kmh: number | null;
  precip_mm: number | null;
  precip_prob: number | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function leerBloque(x: any, hora: string): HoraGoogle {
  const precip = x?.precipitation ?? {};
  return {
    hora,
    condicion: condicionDesdeGoogle(x?.weatherCondition?.type),
    texto: x?.weatherCondition?.description?.text ?? null,
    temp: n((x?.temperature as Num)?.degrees),
    sensacion: n((x?.feelsLikeTemperature as Num)?.degrees),
    humedad: n(x?.relativeHumidity),
    viento_kmh: n((x?.wind?.speed as Num)?.value),
    precip_mm: n((precip?.qpf as Num)?.quantity),
    precip_prob: n((precip?.probability as Num)?.percent),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function leerActualGoogle(json: any): HoraGoogle | null {
  if (!json?.currentTime) return null;
  return leerBloque(json, json.currentTime);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function leerHorasGoogle(json: any): HoraGoogle[] {
  return ((json?.forecastHours ?? []) as any[]).filter((h) => h?.interval?.startTime).map((h) => leerBloque(h, h.interval.startTime));
}

export type DiaGoogle = {
  dia: string; // yyyy-mm-dd (fecha local de la zona)
  condicion: string | null;
  texto: string | null;
  max: number | null;
  min: number | null;
  precip_mm: number | null;
  precip_prob: number | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function leerDiasGoogle(json: any): DiaGoogle[] {
  const out: DiaGoogle[] = [];
  for (const d of (json?.forecastDays ?? []) as any[]) {
    const f = d?.displayDate;
    if (!f?.year || !f?.month || !f?.day) continue;
    const dia = d?.daytimeForecast ?? {};
    const noche = d?.nighttimeForecast ?? {};
    const qd = n(dia?.precipitation?.qpf?.quantity);
    const qn = n(noche?.precipitation?.qpf?.quantity);
    const pd = n(dia?.precipitation?.probability?.percent);
    const pn = n(noche?.precipitation?.probability?.percent);
    out.push({
      dia: `${f.year}-${String(f.month).padStart(2, "0")}-${String(f.day).padStart(2, "0")}`,
      condicion: condicionDesdeGoogle(dia?.weatherCondition?.type),
      texto: dia?.weatherCondition?.description?.text ?? null,
      max: n(d?.maxTemperature?.degrees),
      min: n(d?.minTemperature?.degrees),
      precip_mm: qd == null && qn == null ? null : Math.round(((qd ?? 0) + (qn ?? 0)) * 10) / 10,
      precip_prob: pd == null && pn == null ? null : Math.max(pd ?? 0, pn ?? 0),
    });
  }
  return out;
}

export function urlGoogle(ruta: "currentConditions:lookup" | "forecast/hours:lookup" | "forecast/days:lookup", clave: string, lat: number, lon: number) {
  const q = new URLSearchParams({
    key: clave,
    "location.latitude": String(lat),
    "location.longitude": String(lon),
    languageCode: "es",
    unitsSystem: "METRIC",
  });
  if (ruta === "forecast/hours:lookup") {
    q.set("hours", "24");
    q.set("pageSize", "24");
  }
  if (ruta === "forecast/days:lookup") {
    q.set("days", "10");
    q.set("pageSize", "10");
  }
  return `${GOOGLE_WEATHER_BASE}/${ruta}?${q.toString()}`;
}
