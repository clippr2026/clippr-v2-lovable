import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, MapPin, Store, X } from "lucide-react";
import { atencionDelDia, useHorarioSucursal, type Atencion } from "./horario-atencion";
import { ATRIBUCION_GOOGLE, type DiaGoogle, type HoraGoogle } from "@/lib/clima/google";
import { supabase } from "@/integrations/supabase/client";
import { etiquetaCondicion, intensidadLluvia } from "@/lib/clima/condiciones";

// Tarjeta del clima en Inicio (datos de la sucursal, nunca la ubicación del
// teléfono). Lee lo que el servidor ya guardó: abrir la app no consulta a los
// proveedores. Sin datos, la tarjeta no aparece y nada más cambia.

export type HoraClima = {
  hora: string;
  horas: number;
  tipo: "observado" | "estimado" | "pronostico" | "sin_dato";
  condicion: string | null;
  temp: number | null;
  sensacion: number | null;
  humedad: number | null;
  viento_kmh: number | null;
  precip_mm: number | null;
  precip_tipo: string;
  precip_prob: number | null;
  fuente: string;
  actualizado: string | null;
  /** «SMN» o «Google» cuando la lluvia de esa hora viene de ese proveedor. */
  lluvia_fuente?: string;
  /** Resumen del día de Google (máx., mín., condición y lluvia), si está vigente. */
  dia_google?: DiaGoogle;
};

// ---- Google Weather (proveedor principal; datos temporales) ----
export type ClimaGoogle = {
  actual: (HoraGoogle & { obtenido: string }) | null;
  horas: Array<HoraGoogle & { obtenido: string }>;
  dias: Array<DiaGoogle & { obtenido: string }>;
};
const cacheGoogle = new Map<string, { t: number; v: ClimaGoogle | null }>();

/** Clima de Google de la zona de la sucursal (null si no hay vigente: sin cupo o sin clave). */
export function useClimaGoogle(branchId: string | null) {
  const [v, setV] = React.useState<ClimaGoogle | null>(() => (branchId ? (cacheGoogle.get(branchId)?.v ?? null) : null));
  const tic = useRelojClima();
  React.useEffect(() => {
    if (!branchId) {
      setV(null);
      return;
    }
    const c = cacheGoogle.get(branchId);
    if (c && Date.now() - c.t < 9 * 60_000) {
      setV(c.v);
      return;
    }
    let vigente = true;
    void (supabase.rpc as any)("clima_google_v1", { p_branch: branchId })
      .then(({ data, error }: { data: ClimaGoogle | null; error: unknown }) => {
        if (!vigente) return;
        const r = error ? null : (data ?? null);
        cacheGoogle.set(branchId, { t: Date.now(), v: r });
        setV(r);
      })
      .catch(() => vigente && setV(null));
    return () => {
      vigente = false;
    };
  }, [branchId, tic]);
  return v;
}

/** Usa Google en las horas que cubre (próximas 24 h) y su resumen diario (10 días). */
export function combinarGoogle(filas: HoraClima[] | null, g: ClimaGoogle | null | undefined): HoraClima[] | null {
  if (!filas || !g || (!g.horas?.length && !g.dias?.length)) return filas;
  const porHora = new Map((g.horas ?? []).map((h) => [Date.parse(h.hora), h]));
  const porDia = new Map((g.dias ?? []).map((d) => [d.dia, d]));
  return filas.map((f) => {
    let r = f;
    const h = f.tipo === "pronostico" && f.horas === 1 ? porHora.get(Date.parse(f.hora)) : undefined;
    if (h) {
      r = {
        ...r,
        condicion: h.condicion ?? r.condicion,
        temp: h.temp ?? r.temp,
        sensacion: h.sensacion ?? r.sensacion,
        humedad: h.humedad ?? r.humedad,
        viento_kmh: h.viento_kmh ?? r.viento_kmh,
        precip_mm: h.precip_mm ?? r.precip_mm,
        precip_prob: h.precip_prob,
        fuente: "Google",
        lluvia_fuente: h.precip_mm != null ? "Google" : r.lluvia_fuente,
        actualizado: h.obtenido,
      };
    }
    const d = porDia.get(diaKey(f.hora));
    return d ? { ...r, dia_google: d } : r;
  });
}

/** «Ahora»: Google si está vigente; si no, la estación del SMN (con el cielo del
 * parte del aeropuerto si es más reciente); sin SMN, el último parte del aeropuerto. */
export type Ahora = {
  fuente: "Google" | "SMN" | "METAR";
  /** Hora del parte del aeropuerto usado para el cielo, si corresponde. */
  cielo_metar?: string | null;
  estacion: string | null;
  hora: string;
  condicion: string | null;
  texto: string | null;
  temp: number | null;
  sensacion: number | null;
};
export function ahoraDe(g: ClimaGoogle | null | undefined, smn: ClimaSmn | null | undefined): Ahora | null {
  if (g?.actual && g.actual.temp != null) {
    const a = g.actual;
    return { fuente: "Google", estacion: null, hora: a.hora, condicion: a.condicion, texto: a.texto, temp: a.temp, sensacion: a.sensacion };
  }
  const o = smn?.ahora;
  // Último parte del aeropuerto ya completo (cada fila resume HH:00 a HH:59).
  const t = Date.now();
  const m = (smn?.metar ?? []).filter((x) => x.condicion && Date.parse(x.hora) + 3600_000 <= t).pop();
  const finM = m ? Date.parse(m.hora) + 3600_000 : 0;
  if (o) {
    const masNuevo = m && finM > Date.parse(o.hora) + 30 * 60_000;
    return {
      fuente: "SMN",
      estacion: o.estacion,
      hora: o.hora,
      condicion: masNuevo ? m.condicion : o.condicion,
      texto: masNuevo ? null : o.texto,
      temp: o.temp,
      sensacion: o.sensacion,
      cielo_metar: masNuevo ? m.hora : null,
    };
  }
  if (m && t - finM < 2 * 3600_000) {
    return { fuente: "METAR", estacion: null, hora: m.hora, condicion: m.condicion, texto: null, temp: null, sensacion: null, cielo_metar: m.hora };
  }
  return null;
}

/** Proveedores usados en un conjunto de horas (para mostrar la fuente). */
export function fuentesDe(filas: HoraClima[], ahora?: Ahora | null) {
  const usa = (x: string) => filas.some((f) => f.fuente === x || f.lluvia_fuente === x) || ahora?.fuente === x;
  return {
    google: usa("Google") || filas.some((f) => f.dia_google),
    smn: usa("SMN"),
    met: filas.some((f) => f.tipo === "pronostico" && f.fuente !== "Google"),
  };
}


// ---- SMN (Servicio Meteorológico Nacional) ----
export type ClimaSmn = {
  ahora: {
    estacion: string;
    distancia_km: number | null;
    hora: string;
    condicion: string | null;
    texto: string | null;
    temp: number | null;
    sensacion: number | null;
    humedad: number | null;
    viento_kmh: number | null;
  } | null;
  bloques: Array<{ hora: string; punto: string; temp: number | null; precip_mm: number | null; actualizado: string }>;
  /** Observaciones de cada hora (últimas 48 h) en la estación del SMN más cercana. */
  horas?: Array<{
    hora: string;
    estacion: string;
    condicion: string | null;
    texto: string | null;
    temp: number | null;
    sensacion: number | null;
    humedad: number | null;
    viento_kmh: number | null;
  }>;
  /** Partes del aeropuerto (METAR) de las últimas 48 h: cielo y si hubo precipitación. */
  metar?: Array<{ hora: string; condicion: string | null; lluvia: boolean | null }>;
};
const cacheSmn = new Map<string, { t: number; v: ClimaSmn | null }>();

/** Observación actual y pronóstico del SMN de la sucursal (null si no hay: fuera de Argentina o sin dato). */
export function useClimaSmn(branchId: string | null) {
  const [v, setV] = React.useState<ClimaSmn | null>(() => (branchId ? (cacheSmn.get(branchId)?.v ?? null) : null));
  const tic = useRelojClima();
  React.useEffect(() => {
    if (!branchId) {
      setV(null);
      return;
    }
    const c = cacheSmn.get(branchId);
    if (c && Date.now() - c.t < 9 * 60_000) {
      setV(c.v);
      return;
    }
    let vigente = true;
    void (supabase.rpc as any)("clima_smn_v1", { p_branch: branchId })
      .then(({ data, error }: { data: ClimaSmn | null; error: unknown }) => {
        if (!vigente) return;
        const r = error ? null : (data ?? null);
        cacheSmn.set(branchId, { t: Date.now(), v: r });
        setV(r);
      })
      .catch(() => vigente && setV(null));
    return () => {
      vigente = false;
    };
  }, [branchId, tic]);
  return v;
}

const LLUVIOSAS = new Set(["llovizna", "lluvia_leve", "lluvia_moderada", "lluvia_intensa", "tormenta"]);

/**
 * Usa la lluvia del SMN (bloques de 3 h, acumulada en las 3 h previas a cada
 * hora) en las horas de pronóstico que cubre, repartida en partes iguales por
 * hora. El cielo sigue siendo el de MET, salvo que contradiga al SMN: si el SMN
 * no prevé lluvia no se muestra lluvia, y si la prevé se muestra su intensidad.
 */
export function combinarSmn(
  filas: HoraClima[] | null,
  bloques: ClimaSmn["bloques"] | null | undefined,
  horas?: ClimaSmn["horas"] | null,
  metar?: ClimaSmn["metar"] | null,
): HoraClima[] | null {
  return horasPasadas(lluviaSmn(filas, bloques), horas, metar);
}

/**
 * Horas ya pasadas que todavía no tienen historial (siguen como pronóstico):
 * se usa lo observado en la estación del SMN a esa hora. Sin observación, una
 * hora terminada no muestra lluvia pronosticada como si hubiera ocurrido.
 */
function horasPasadas(
  filas: HoraClima[] | null,
  horas: ClimaSmn["horas"] | null | undefined,
  metar?: ClimaSmn["metar"] | null,
): HoraClima[] | null {
  if (!filas) return filas;
  const ahora = Date.now();
  const obs = new Map((horas ?? []).map((h) => [Date.parse(h.hora), h]));
  const partes = new Map((metar ?? []).map((m) => [Date.parse(m.hora), m]));
  return filas.map((f) => {
    const ini = Date.parse(f.hora);
    if (f.tipo !== "pronostico" || f.horas !== 1 || ini > ahora) return f;
    const o = obs.get(ini);
    // Parte del aeropuerto de una hora ya terminada: cielo observado y si hubo
    // precipitación (sin milímetros). Tiene prioridad para cielo y lluvia.
    const m = ini + 3600_000 <= ahora ? partes.get(ini) : undefined;
    if (m && (m.condicion || m.lluvia != null)) {
      const base = o?.condicion ?? (f.condicion && LLUVIOSAS.has(f.condicion) ? null : f.condicion);
      return {
        ...f,
        tipo: "observado",
        condicion: m.condicion ?? (m.lluvia ? null : base),
        temp: o?.temp ?? f.temp,
        sensacion: o?.sensacion ?? f.sensacion,
        humedad: o?.humedad ?? f.humedad,
        viento_kmh: o?.viento_kmh ?? f.viento_kmh,
        precip_mm: m.lluvia === false ? 0 : null,
        precip_prob: null,
        fuente: o ? "SMN y METAR" : "METAR",
        lluvia_fuente: "METAR",
      };
    }
    if (o) {
      const llueve = !!o.condicion && LLUVIOSAS.has(o.condicion);
      return {
        ...f,
        tipo: "observado",
        condicion: o.condicion ?? (f.condicion && LLUVIOSAS.has(f.condicion) ? null : f.condicion),
        temp: o.temp ?? f.temp,
        sensacion: o.sensacion ?? f.sensacion,
        humedad: o.humedad ?? f.humedad,
        viento_kmh: o.viento_kmh ?? f.viento_kmh,
        precip_mm: llueve ? null : 0,
        precip_prob: null,
        fuente: "SMN",
        lluvia_fuente: "SMN",
      };
    }
    if (ini + 3600_000 > ahora) return f; // la hora en curso conserva el pronóstico
    return {
      ...f,
      condicion: f.condicion && LLUVIOSAS.has(f.condicion) ? null : f.condicion,
      precip_mm: null,
      precip_prob: null,
    };
  });
}

function lluviaSmn(filas: HoraClima[] | null, bloques: ClimaSmn["bloques"] | null | undefined): HoraClima[] | null {
  if (!filas || !bloques?.length) return filas;
  const b = bloques
    .filter((x) => x.precip_mm != null)
    .map((x) => ({ fin: Date.parse(x.hora), mm: Number(x.precip_mm) }))
    .sort((x, y) => x.fin - y.fin);
  if (!b.length) return filas;
  return filas.map((f) => {
    if (f.tipo !== "pronostico") return f;
    const ini = Date.parse(f.hora);
    const fin = ini + f.horas * 3600_000;
    let cubierto = 0;
    let mmTotal = 0;
    for (const x of b) {
      const s = Math.max(ini, x.fin - 3 * 3600_000);
      const e = Math.min(fin, x.fin);
      if (e > s) {
        cubierto += (e - s) / 3600_000;
        mmTotal += (x.mm * (e - s)) / (3 * 3600_000);
      }
    }
    if (cubierto < f.horas - 0.01) return f;
    const mm = Math.round(mmTotal * 10) / 10;
    let condicion = f.condicion;
    if (mm === 0 && condicion && LLUVIOSAS.has(condicion)) condicion = "nublado";
    else if (mm > 0 && condicion !== "tormenta") condicion = intensidadLluvia(mm / f.horas);
    return { ...f, precip_mm: mm, condicion, lluvia_fuente: "SMN" };
  });
}


const TZ = "America/Argentina/Buenos_Aires";

/** Cambia cada 10 minutos: las pantallas que quedan abiertas todo el día (Agenda en la PC del local) vuelven a leer el clima. */
export function useRelojClima() {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    const id = window.setInterval(() => setN((x) => x + 1), 10 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  return n;
}
const cache = new Map<string, { t: number; filas: HoraClima[] }>();

export const diaKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
export const horaBA = (iso: string) => Number(new Date(iso).toLocaleString("en-US", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24;
export const deNoche = (iso: string) => {
  const h = horaBA(iso);
  return h < 7 || h >= 20;
};
export const grados = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n)}°`);
export const mm = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} mm`;

export function useClimaSucursal(branchId: string | null, dias = 10) {
  const [filas, setFilas] = React.useState<HoraClima[] | null>(() => (branchId ? (cache.get(branchId)?.filas ?? null) : null));
  const tic = useRelojClima();
  React.useEffect(() => {
    if (!branchId) {
      setFilas(null);
      return;
    }
    const c = cache.get(branchId);
    if (c && Date.now() - c.t < 9 * 60_000) {
      setFilas(c.filas);
      return;
    }
    let vigente = true;
    const desde = new Date(Date.now() - 36 * 3600_000).toISOString();
    const hasta = new Date(Date.now() + dias * 86400_000).toISOString();
    void (supabase.rpc as any)("clima_sucursal_v1", { p_branch: branchId, p_desde: desde, p_hasta: hasta })
      .then(({ data, error }: { data: HoraClima[] | null; error: unknown }) => {
        if (!vigente) return;
        const f = error ? [] : ((data ?? []) as HoraClima[]);
        cache.set(branchId, { t: Date.now(), filas: f });
        setFilas(f);
      })
      .catch(() => vigente && setFilas([]));
    return () => {
      vigente = false;
    };
  }, [branchId, dias, tic]);
  return filas;
}

// Resumen de un día: máxima, mínima, lluvia total y condición más relevante en
// horario diurno (la de mayor "peso": tormenta > lluvia > niebla > nublado...).
const PESO: Record<string, number> = {
  tormenta: 9, nieve: 8, lluvia_intensa: 7, lluvia_moderada: 6, lluvia_leve: 5, llovizna: 4, niebla: 3, nublado: 2, parcial: 1, despejado: 0,
};
export function resumenDia(filas: HoraClima[]) {
  const temps = filas.map((f) => f.temp).filter((t): t is number => t != null);
  const conLluviaDato = filas.filter((f) => f.precip_mm != null);
  const total = conLluviaDato.reduce((s, f) => s + Number(f.precip_mm), 0);
  const diurnas = filas.filter((f) => !deNoche(f.hora) && f.condicion);
  const conds = (diurnas.length ? diurnas : filas.filter((f) => f.condicion)).map((f) => f.condicion as string);
  // Condición dominante: la más frecuente, salvo que haya lluvia/tormenta (se informa).
  const cuenta = new Map<string, number>();
  for (const c of conds) cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
  const frecuente = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const peor = conds.sort((a, b) => (PESO[b] ?? 0) - (PESO[a] ?? 0))[0] ?? null;
  const cond = peor && (PESO[peor] ?? 0) >= 4 ? peor : frecuente;
  const probs = filas.map((f) => f.precip_prob).filter((p): p is number => p != null);
  const g = filas.find((f) => f.dia_google)?.dia_google;
  // Probabilidad de lluvia: solo si el proveedor la da (hoy, Google). Nunca se estima.
  const prob = g?.precip_prob ?? (probs.length ? Math.max(...probs) : null);
  if (g) {
    return {
      max: g.max ?? (temps.length ? Math.max(...temps) : null),
      min: g.min ?? (temps.length ? Math.min(...temps) : null),
      lluvia: g.precip_mm ?? (conLluviaDato.length ? total : null),
      lluviaCompleta: g.precip_mm != null || conLluviaDato.length === filas.length,
      cond: g.condicion ?? cond,
      prob,
    };
  }
  return {
    max: temps.length ? Math.max(...temps) : null,
    min: temps.length ? Math.min(...temps) : null,
    lluvia: conLluviaDato.length ? total : null,
    lluviaCompleta: conLluviaDato.length === filas.length,
    cond,
    prob,
  };
}

const MALAS = new Set(["llovizna", "lluvia_leve", "lluvia_moderada", "lluvia_intensa", "tormenta", "nieve"]);
const MOMENTOS: Array<[number, number, string]> = [
  [0, 6, "la madrugada"],
  [6, 12, "la mañana"],
  [12, 19, "la tarde"],
  [19, 24, "la noche"],
];

/**
 * Resumen en palabras del día: si lluvia o tormenta ocupan solo parte del día,
 * «Soleado con tormentas por la tarde»; si dominan el día, la condición sola.
 */
// Partes del resumen: condición principal y, si lluvia o tormenta ocupan solo
// parte del día, la condición de base y los momentos con lluvia.
function partesDia(filas: HoraClima[]) {
  const r = resumenDia(filas);
  if (!r.cond) return null;
  const conCond = filas.filter((f) => f.condicion);
  const malas = conCond.filter((f) => MALAS.has(f.condicion as string));
  if (!malas.length || !MALAS.has(r.cond)) return { cond: r.cond, solo: true as const };
  const horasMalas = malas.reduce((t, f) => t + f.horas, 0);
  const horasTodas = conCond.reduce((t, f) => t + f.horas, 0);
  const diurnas = conCond.filter((f) => !deNoche(f.hora) && !MALAS.has(f.condicion as string));
  const cuenta = new Map<string, number>();
  for (const f of diurnas) cuenta.set(f.condicion as string, (cuenta.get(f.condicion as string) ?? 0) + f.horas);
  const base = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!base || horasMalas * 2 > horasTodas) return { cond: r.cond, solo: true as const };
  const momentos = MOMENTOS.filter(([a, b]) => malas.some((f) => horaBA(f.hora) >= a && horaBA(f.hora) < b)).map((m) => m[2]);
  const cuando = momentos.length > 1 ? `${momentos.slice(0, -1).join(", ")} y ${momentos[momentos.length - 1]}` : momentos[0];
  return { cond: r.cond, solo: false as const, base, cuando };
}

/** Resumen completo del día: «Soleado con tormentas por la tarde». Para el detalle. */
export function textoDia(filas: HoraClima[]): string | null {
  const d = partesDia(filas);
  if (!d) return null;
  if (d.solo) return etiquetaCondicion(d.cond).label;
  const tipo = d.cond === "tormenta" ? "tormentas" : d.cond === "llovizna" ? "lloviznas" : d.cond === "nieve" ? "nevadas" : "lluvias";
  return `${etiquetaCondicion(d.base).label} con ${tipo}${d.cuando ? ` por ${d.cuando}` : ""}`;
}

/** Título corto del día, de una línea, para tarjetas: «Sol y tormentas», «Nublado», «Lluvia leve». */
export function tituloDia(filas: HoraClima[]): string | null {
  const d = partesDia(filas);
  if (!d) return null;
  if (d.solo) return d.cond === "tormenta" ? "Tormentas" : etiquetaCondicion(d.cond).label;
  const tipo = d.cond === "tormenta" ? "tormentas" : d.cond === "nieve" ? "nieve" : "lluvia";
  const conSol = d.base === "despejado" || d.base === "parcial";
  return `${conSol ? "Sol" : etiquetaCondicion(d.base).label} y ${tipo}`;
}

export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

export function ClimaInicioCard({
  branchId,
  sucursal,
  businessId = null,
  branches = [],
}: {
  branchId: string | null;
  sucursal?: string | null;
  businessId?: string | null;
  branches?: Array<{ id: string; is_principal: boolean }>;
}) {
  const filasMet = useClimaSucursal(branchId);
  const smn = useClimaSmn(branchId);
  const google = useClimaGoogle(branchId);
  const filas = React.useMemo(() => combinarGoogle(combinarSmn(filasMet, smn?.bloques, smn?.horas, smn?.metar), google), [filasMet, smn, google]);
  const horario = useHorarioSucursal(businessId, branchId, branches);
  const [abierto, setAbierto] = React.useState(false);
  if (!filas || filas.length === 0) return null;

  const ahora = Date.now();
  const hoy = diaKey(new Date().toISOString());
  const pasadas = filas.filter((f) => Date.parse(f.hora) <= ahora && f.temp != null);
  const actual = pasadas[pasadas.length - 1] ?? filas.find((f) => f.temp != null) ?? null;
  if (!actual) return null;
  const deHoy = filas.filter((f) => diaKey(f.hora) === hoy);
  const r = resumenDia(deHoy);
  const siguientes = filas.filter((f) => Date.parse(f.hora) > ahora && f.horas === 1);
  const deHoyRestantes = siguientes.filter((f) => diaKey(f.hora) === hoy).length;
  const proximas = siguientes.slice(0, Math.max(6, deHoyRestantes));
  // «Ahora»: Google si está vigente; si no, lo observado en la estación del SMN más cercana.
  const obs = ahoraDe(google, smn);
  const tempAhora = obs?.temp ?? actual.temp;
  const sensAhora = obs ? obs.sensacion : actual.sensacion;
  const etBase = etiquetaCondicion(obs?.condicion ?? (obs ? null : actual.condicion), deNoche(obs?.hora ?? actual.hora));
  const et = obs && !obs.condicion && obs.texto ? { ...etiquetaCondicion(actual.condicion, deNoche(actual.hora)), label: obs.texto } : etBase;
  const fu = fuentesDe(filas, obs);
  const lista = [fu.google && "Google", fu.smn && "SMN", (fu.met || !obs) && "MET Norway"].filter(Boolean).join(", ");
  const pron = filas.filter((f) => f.tipo === "pronostico" && f.actualizado);
  const actualizado = pron.length ? pron[pron.length - 1].actualizado : actual.actualizado;

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setAbierto(true)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setAbierto(true)}
        className="clima-tarjeta cursor-pointer glass block w-full rounded-2xl p-4 text-left ring-1 ring-white/5 transition active:scale-[0.99] sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-4xl leading-none" aria-hidden>{et.icono}</span>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tabular-nums text-foreground">{grados(tempAhora)}</span>
                <span className="text-sm text-muted-foreground">{et.label}</span>
              </div>
              <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                Máx. {grados(tempAhora != null && r.max != null ? Math.max(r.max, tempAhora) : r.max)} · Mín.{" "}
                {grados(tempAhora != null && r.min != null ? Math.min(r.min, tempAhora) : r.min)}
                {sensAhora != null && <> · Sensación {grados(sensAhora)}</>}
              </div>
            </div>
          </div>
          <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
        </div>

        {proximas.length > 0 && (
          <div className="-mx-1 mt-3 flex snap-x gap-1 overflow-x-auto px-1 text-center [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {proximas.map((f) => {
              const e = etiquetaCondicion(f.condicion, deNoche(f.hora));
              return (
                <div key={f.hora} className="w-[calc((100%-1.25rem)/6)] min-w-[2.75rem] shrink-0 snap-start rounded-lg bg-white/[0.04] py-1.5">
                  <div className="text-[11px] tabular-nums text-muted-foreground">{horaBA(f.hora)} h</div>
                  <div className="text-base leading-tight" title={e.label}>{e.icono}</div>
                  <div className="text-xs font-semibold tabular-nums text-foreground">{grados(f.temp)}</div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-2.5 text-[11px] text-muted-foreground/80">
          {obs ? (
            <>
              Ahora: {obs.fuente === "SMN" ? `SMN, ${obs.estacion} ${hhmm(obs.hora)}${obs.cielo_metar ? ` (cielo: parte del aeropuerto ${hhmm(obs.cielo_metar)})` : ""}` : obs.fuente === "METAR" ? `parte del aeropuerto ${hhmm(obs.hora)}` : `Google ${hhmm(obs.hora)}`} · Datos: {lista}
            </>
          ) : (
            <>
              Datos: {actual.fuente?.startsWith("Meteostat") ? (actual.fuente.includes("METAR") ? "Meteostat, METAR, " : "Meteostat, ") : ""}
              {lista}
              {actualizado ? ` · Actualizado ${hhmm(actualizado)}` : ""}
            </>
          )}
          {fu.google && <span className="block">{ATRIBUCION_GOOGLE}.</span>}
        </div>
      </div>
      {abierto && typeof document !== "undefined" && createPortal(<PronosticoExtendido filas={filas} sucursal={sucursal} horario={horario} onClose={() => setAbierto(false)} />, document.body)}
    </>
  );
}

function PronosticoExtendido({
  filas,
  sucursal,
  horario,
  onClose,
}: {
  filas: HoraClima[];
  sucursal?: string | null;
  horario?: ReturnType<typeof useHorarioSucursal>;
  onClose: () => void;
}) {
  const hoy = diaKey(new Date().toISOString());
  const ahora = Date.now();
  // Solo pronóstico; de hoy, las horas que todavía no terminaron.
  const futuras = filas.filter((f) => f.tipo === "pronostico" && diaKey(f.hora) >= hoy && Date.parse(f.hora) + f.horas * 3600_000 > ahora);
  const porDia = new Map<string, HoraClima[]>();
  for (const f of futuras) {
    const k = diaKey(f.hora);
    if (!porDia.has(k)) porDia.set(k, []);
    porDia.get(k)!.push(f);
  }
  const dias = [...porDia.entries()].slice(0, 10);
  const [abiertos, setAbiertos] = React.useState<Set<string>>(() => new Set([dias[0]?.[0] ?? hoy]));
  const alternar = (k: string) =>
    setAbiertos((prev) => {
      const n = new Set(prev);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const nombreDia = (k: string) => {
    if (k === hoy) return "Hoy";
    const t = new Date(`${k}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const actualizado = futuras.length ? futuras[futuras.length - 1].actualizado : null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/[0.085] bg-[linear-gradient(135deg,rgba(10,8,14,0.98),rgba(8,10,20,0.97),rgba(3,5,12,0.99))] shadow-[0_40px_120px_-55px_rgba(0,0,0,1)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-white">Pronóstico extendido</h3>
            {sucursal && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-white/55">
                <MapPin className="size-3.5 shrink-0" />
                {sucursal}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid size-10 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {dias.map(([k, fs]) => {
            const r = resumenDia(fs);
            const e = etiquetaCondicion(r.cond);
            const abierto = abiertos.has(k);
            return (
              <div key={k} className="border-b border-white/[0.06] last:border-0">
                <button type="button" onClick={() => alternar(k)} aria-expanded={abierto} className="flex w-full items-center gap-3 px-2 py-2.5 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{nombreDia(k)}</span>
                    <span className={`block text-xs text-white/60 ${abierto ? "" : "truncate"}`}>{(abierto ? textoDia(fs) : tituloDia(fs)) ?? e.label}</span>
                  </span>
                  <span className="text-2xl" title={e.label}>{e.icono}</span>
                  <span className="shrink-0 text-right text-xs tabular-nums">
                    <span className="font-semibold text-white">{grados(r.max)}</span>
                    <span className="text-white/50"> / {grados(r.min)}</span>
                    <span className="block text-[11px] text-sky-300">
                      {r.prob != null ? `Lluvia ${Math.round(r.prob)} %` : r.lluvia == null ? "Lluvia: sin datos" : r.lluvia > 0 ? `${mm(r.lluvia)}${r.lluviaCompleta ? "" : " (parcial)"}` : r.lluviaCompleta ? "Sin lluvia" : "Lluvia: datos parciales"}
                    </span>
                  </span>
                  <ChevronDown className={`size-4 shrink-0 text-white/45 transition-transform ${abierto ? "rotate-180" : ""}`} />
                </button>
                {abierto && (
                  <ListaHoras filas={fs} className="mx-1 mb-3" atencion={horario ? atencionDelDia(horario.schedule, horario.cierres, new Date(`${k}T12:00:00`)) : null} />
                )}
              </div>
            );
          })}
        </div>
        <p className="shrink-0 border-t border-white/10 px-5 py-2.5 text-[10px] text-white/45">
          {fuentesDe(futuras).google && `${ATRIBUCION_GOOGLE} (próximas 24 horas y resumen de cada día). `}
          {futuras.some((f) => f.lluvia_fuente === "SMN") && "Lluvia: Servicio Meteorológico Nacional (SMN), en bloques de 3 horas repartidos por hora. "}
          Resto: MET Norway (met.no){actualizado ? ` · actualizado ${hhmm(actualizado)}` : ""}. Los días lejanos vienen en franjas de 6 horas.
        </p>
      </div>
    </div>
  );
}

// Lista por horario (pronóstico o historial): hora, lluvia, ícono y temperatura.
// Con el horario de atención del día, esas horas van resaltadas (violeta suave
// y línea a la izquierda) y arriba un resumen si se espera lluvia mientras se atiende.
function FilaHora({ f, fuerte = false }: { f: HoraClima; fuerte?: boolean }) {
  const ef = etiquetaCondicion(f.condicion, deNoche(f.hora));
  const fin = new Date(Date.parse(f.hora) + f.horas * 3600_000).toISOString();
  const lluvia = f.precip_mm == null ? null : Number(f.precip_mm);
  const prob = f.precip_prob == null ? null : Math.round(Number(f.precip_prob));
  return (
    <div className="flex items-center gap-3 py-1" title={ef.label}>
      <span className={`min-w-0 flex-1 text-sm tabular-nums ${fuerte ? "font-semibold text-white" : "text-white/70"}`}>
        {f.horas > 1 ? `${hhmm(f.hora)} a ${hhmm(fin)}` : hhmm(f.hora)}
      </span>
      <span className="shrink-0 text-[11px] tabular-nums text-sky-300">{prob != null ? (prob >= 10 ? `${prob} %` : "") : lluvia == null ? (f.condicion && MALAS.has(f.condicion) ? "sin dato de mm" : "sin dato") : lluvia > 0 ? mm(lluvia) : ""}</span>
      <span className="w-7 shrink-0 text-center text-lg leading-none">{ef.icono}</span>
      <span className="w-9 shrink-0 text-right text-sm font-semibold tabular-nums text-white">{grados(f.temp)}</span>
    </div>
  );
}

const horaTexto = (h: number) => (Number.isInteger(h) ? String(h) : `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`);

export function ListaHoras({
  filas,
  titulo = "Pronóstico por horario",
  className = "",
  atencion = null,
  enfocar = false,
}: {
  filas: HoraClima[];
  titulo?: string;
  className?: string;
  atencion?: Atencion;
  /** Al mostrarse, desplaza su contenedor hasta el comienzo del horario de atención. */
  enfocar?: boolean;
}) {
  const bloque = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = bloque.current;
    if (!enfocar || !el) return;
    const cont = el.closest(".overflow-y-auto");
    // Deja a la vista un par de horas antes de la apertura.
    if (cont) cont.scrollTop += el.getBoundingClientRect().top - cont.getBoundingClientRect().top - 72;
  }, [enfocar]);
  const rango = atencion && atencion !== "cerrado" ? atencion : null;
  // Una fila está "en atención" si se superpone con el horario (en horas de Buenos Aires).
  const solape = (f: HoraClima) => {
    if (!rango) return 0;
    const ini = horaBA(f.hora) + new Date(f.hora).getUTCMinutes() / 60;
    return Math.max(0, Math.min(ini + f.horas, rango.fin) - Math.max(ini, rango.inicio));
  };
  const durante = rango ? filas.filter((f) => solape(f) > 0) : [];
  const despues = rango ? filas.filter((f) => solape(f) === 0 && horaBA(f.hora) >= rango.inicio) : [];
  // Horas de atención con lluvia (milímetros o condición): las ya pasadas se
  // informan como registradas y las que vienen como esperadas.
  const ahoraMs = Date.now();
  const llueve = (f: HoraClima) => (f.precip_mm != null && Number(f.precip_mm) > 0) || (!!f.condicion && MALAS.has(f.condicion));
  const finDe = (f: HoraClima) => Date.parse(f.hora) + f.horas * 3600_000;
  // Tramos seguidos con lluvia dentro del horario: «Tormentas entre las 19 y las 20 h».
  const tramosDe = (lista: HoraClima[]) => {
    const t: Array<{ ini: number; fin: number }> = [];
    for (const f of lista) {
      if (!rango) break;
      const ini = Math.max(horaBA(f.hora) + new Date(f.hora).getUTCMinutes() / 60, rango.inicio);
      const fin = Math.min(ini + f.horas, rango.fin);
      const u = t[t.length - 1];
      if (u && Math.abs(u.fin - ini) < 0.01) u.fin = fin;
      else t.push({ ini, fin });
    }
    return t.map((x) => `entre las ${horaTexto(x.ini)} y las ${horaTexto(x.fin)} h`).join(" y ");
  };
  const tipoDe = (lista: HoraClima[]) => {
    const c = new Set(lista.map((f) => f.condicion));
    if (c.has("tormenta")) return { icono: "⛈️", texto: "Tormentas" };
    if (c.has("nieve")) return { icono: "❄️", texto: "Nieve" };
    if ([...c].some((x) => x && x.startsWith("lluvia")) || lista.some((f) => f.condicion !== "llovizna")) return { icono: "🌧️", texto: "Lluvias" };
    return { icono: "🌦️", texto: "Llovizna" };
  };
  const lluviaPasada = durante.filter((f) => llueve(f) && finDe(f) <= ahoraMs);
  const lluviaFutura = durante.filter((f) => llueve(f) && finDe(f) > ahoraMs);
  // Una sola lista; la apertura, el cierre y el paso a pronóstico se marcan con separadores.
  const primeraAtencion = durante[0]?.hora;
  const primeraDespues = durante.length ? despues[0]?.hora : undefined;
  const iPron = filas.findIndex((f) => f.tipo === "pronostico");
  const primeraPron = iPron > 0 && filas.slice(0, iPron).some((f) => f.tipo !== "pronostico") ? filas[iPron].hora : undefined;
  const separador = (texto: string, violeta: boolean, derecha?: string, ref?: React.Ref<HTMLDivElement>) => (
    <div
      ref={ref}
      className={`mt-1 flex items-center justify-between gap-2 border-t border-white/10 pb-0.5 pt-2 text-xs ${violeta ? "font-semibold text-violet-400" : "font-medium text-white/55"}`}
    >
      <span className="flex items-center gap-1.5">
        {violeta && <Store className="size-3.5" />}
        {texto}
      </span>
      {derecha && <span className="tabular-nums">{derecha}</span>}
    </div>
  );
  return (
    <div className={`rounded-2xl bg-white/[0.04] px-3 py-2.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-white">{titulo}</p>
        {filas.length > 0 && filas.every((f) => f.horas === 1) && <span className="text-xs text-white/50">{filas.length} horas</span>}
      </div>
      {atencion === "cerrado" && <p className="mt-0.5 text-xs font-medium text-white/55">Negocio cerrado</p>}
      {lluviaPasada.length > 0 && (
        <p className="mt-0.5 text-xs text-white/75">
          {tipoDe(lluviaPasada).icono} {tipoDe(lluviaPasada).texto} {tramosDe(lluviaPasada)} (según datos disponibles).
        </p>
      )}
      {lluviaFutura.length > 0 && (
        <p className="mt-0.5 text-xs text-white/75">
          {tipoDe(lluviaFutura).icono} {tipoDe(lluviaFutura).texto} {tipoDe(lluviaFutura).texto.endsWith("s") ? "previstas" : "prevista"} {tramosDe(lluviaFutura)}.
        </p>
      )}
      <div className="mt-1">
        {filas.map((f) => (
          <React.Fragment key={f.hora}>
            {rango && f.hora === primeraAtencion && separador("Apertura del negocio", true, `${horaTexto(rango.inicio)} h`, bloque)}
            {rango && f.hora === primeraDespues && separador("Cierre del negocio", true, `${horaTexto(rango.fin)} h`)}
            {f.hora === primeraPron && separador("Pronóstico · próximas horas", false)}
            <FilaHora f={f} fuerte={!!rango && solape(f) > 0} />
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
