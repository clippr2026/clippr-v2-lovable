// Condiciones meteorológicas de Clippr y su traducción desde cada proveedor.
//
// La condición del cielo y la precipitación se guardan por separado: "sin
// lluvia" no es "soleado", y un dato que falta (null) es "sin dato", nunca
// "sin lluvia".

export const CONDICIONES = [
  "despejado",
  "parcial",
  "nublado",
  "llovizna",
  "lluvia_leve",
  "lluvia_moderada",
  "lluvia_intensa",
  "tormenta",
  "niebla",
  "nieve",
] as const;
export type Condicion = (typeof CONDICIONES)[number];

// Etiqueta e ícono. «despejado» se muestra como Soleado de día y Despejado de noche.
export const CONDICION_INFO: Record<Condicion, { label: string; icono: string }> = {
  despejado: { label: "Soleado", icono: "☀️" },
  parcial: { label: "Parcialmente nublado", icono: "🌤️" },
  nublado: { label: "Nublado", icono: "☁️" },
  llovizna: { label: "Llovizna", icono: "🌦️" },
  lluvia_leve: { label: "Lluvia leve", icono: "🌧️" },
  lluvia_moderada: { label: "Lluvia moderada", icono: "🌧️" },
  lluvia_intensa: { label: "Lluvia intensa", icono: "🌧️" },
  tormenta: { label: "Tormenta", icono: "⛈️" },
  niebla: { label: "Niebla", icono: "🌫️" },
  nieve: { label: "Nieve", icono: "❄️" },
};
export const SIN_DATO = { label: "Sin datos", icono: "—" } as const;

export function etiquetaCondicion(c: string | null | undefined, deNoche = false): { label: string; icono: string } {
  if (!c || !(c in CONDICION_INFO)) return SIN_DATO;
  if (c === "despejado" && deNoche) return { label: "Despejado", icono: "🌙" };
  return CONDICION_INFO[c as Condicion];
}

// Intensidad de lluvia por milímetros por hora (criterio meteorológico usual:
// leve < 2,5 mm/h, moderada < 7,6 mm/h, intensa desde 7,6). Por debajo de
// 0,5 mm/h se considera llovizna.
export function intensidadLluvia(mmPorHora: number | null | undefined): Condicion {
  const mm = Number(mmPorHora);
  if (!Number.isFinite(mm) || mm < 0.5) return "llovizna";
  if (mm < 2.5) return "lluvia_leve";
  if (mm < 7.6) return "lluvia_moderada";
  return "lluvia_intensa";
}

// MET Norway: symbol_code (p. ej. "partlycloudy_day", "lightrainshowers_night",
// "heavyrainandthunder"). mmPorHora: precipitación del período dividida por sus horas.
export function condicionDesdeMet(simbolo: string | null | undefined, mmPorHora: number | null | undefined): Condicion | null {
  if (!simbolo) return null;
  const s = simbolo.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return "tormenta";
  if (s.includes("snow") || s.includes("sleet")) return "nieve";
  if (s === "fog") return "niebla";
  if (s.includes("rain")) {
    if (mmPorHora == null) return s.startsWith("heavy") ? "lluvia_intensa" : s.startsWith("light") ? "lluvia_leve" : "lluvia_moderada";
    return intensidadLluvia(mmPorHora);
  }
  if (s === "clearsky") return "despejado";
  if (s === "fair" || s === "partlycloudy") return "parcial";
  if (s === "cloudy") return "nublado";
  return null;
}

// Meteostat: código "coco" (1 a 27).
export function condicionDesdeMeteostat(coco: number | null | undefined, mm: number | null | undefined): Condicion | null {
  const c = Number(coco);
  if (!Number.isFinite(c) || c < 1) return null;
  if (c === 1) return "despejado";
  if (c === 2) return "parcial";
  if (c === 3 || c === 4) return "nublado";
  if (c === 5 || c === 6) return "niebla";
  if (c >= 23) return "tormenta";
  if ((c >= 12 && c <= 16) || (c >= 19 && c <= 22)) return "nieve";
  // Lluvia (7-11, 17-18): si hay milímetros, por intensidad; si no, por el código.
  if (mm != null && Number.isFinite(Number(mm)) && Number(mm) > 0) return intensidadLluvia(Number(mm));
  if (c === 9 || c === 11 || c === 18) return "lluvia_intensa";
  if (c === 8 || c === 10 || c === 17) return "lluvia_moderada";
  return "lluvia_leve";
}
