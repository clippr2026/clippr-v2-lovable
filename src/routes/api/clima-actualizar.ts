import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { gunzipSync } from "node:zlib";
import {
  USER_AGENT,
  estacionesCercanas,
  leerHistorialMeteostat,
  leerPronosticoMet,
  vencimientoMet,
  type FilaHistorial,
} from "@/lib/clima/proveedores";
import { METAR_TANDA_DIAS, leerMetar, metarCercano, urlMetar } from "@/lib/clima/metar";
import { leerActualGoogle, leerDiasGoogle, leerHorasGoogle, urlGoogle } from "@/lib/clima/google";
import {
  SMN_BASE,
  SMN_OBS_KM,
  SMN_PRON_KM,
  identificarEstaciones,
  leerEstacionesSmn,
  leerObservacionesSmn,
  leerPronosticoSmn,
  masCercano,
  primerArchivoZip,
} from "@/lib/clima/smn";

// Clima de todas las sucursales: trae y ordena, NO escribe en la base.
// La base llama acá cada 30 minutos (clima_pedir_v1) con un código de un solo
// uso. Con ese código se obtiene lo vencido (clima_reservar_v1) y se devuelve el
// clima en la respuesta; la base lo guarda sola (clima_procesar_v1). Sin un
// código válido no se consulta a ningún proveedor. Si un proveedor falla, va el
// error en la respuesta y la base reintenta más tarde.

const TIEMPO_MAX_MS = 8000;
const DIAS_HISTORIAL = 400; // ~12 meses + margen
const REPASO_DIAS = 3; // las últimas horas se releen: una estimación puede pasar a observación
const MAX_FILAS_HISTORIAL = 9000; // tope por respuesta (la carga inicial sigue en la próxima corrida)

async function traer(url: string, headers: Record<string, string> = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    return await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function traerClima(token: string) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !anonKey) return { error: "sin configuración" };
  const db = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } }) as any;
  const { data: pend, error } = await db.rpc("clima_reservar_v1", { p_token: token });
  if (error) return { error: error.message };
  if (!pend) return { error: "código inválido" };

  const inicio = Date.now();
  const queda = () => Date.now() - inicio < TIEMPO_MAX_MS;
  const out = {
    estaciones: [] as Array<{ ubicacion: string; lista: unknown }>,
    pronosticos: [] as Array<Record<string, unknown>>,
    historial: [] as Array<{ estacion: string; filas?: FilaHistorial[]; completo?: boolean; error?: string }>,
    smn: undefined as undefined | Record<string, unknown>,
    google: undefined as undefined | { llamadas: number; zonas: Array<Record<string, unknown>> },
    metar: undefined as undefined | { buscados: Array<Record<string, unknown>>; estaciones: Array<Record<string, unknown>> },
  };
  let lista: unknown = null; // estaciones de Meteostat (se baja una vez por corrida, si hace falta)
  const listaMeteostat = async () => {
    if (lista == null) {
      const r = await traer("https://bulk.meteostat.net/v2/stations/lite.json.gz");
      if (!r.ok) throw new Error(`Meteostat estaciones ${r.status}`);
      lista = JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8"));
    }
    return lista;
  };

  // Google Weather por zona (clima actual + 24 h cada hora; 10 días una vez por día).
  // Cada consulta hecha se cuenta en la base, aunque falle (cupo mensual).
  const zonasG = (pend.google ?? []) as Array<{ id: string; lat: number; lon: number; hora: boolean; dia: boolean }>;
  if (zonasG.length) {
    const clave = process.env.GOOGLE_WEATHER_API_KEY;
    const g = { llamadas: 0, zonas: [] as Array<Record<string, unknown>> };
    for (const z of zonasG) {
      const r: Record<string, unknown> = { zona: z.id, pidio_hora: z.hora, pidio_dia: z.dia };
      if (!clave) {
        r.error = "sin clave de Google";
        g.zonas.push(r);
        continue;
      }
      if (!queda()) {
        r.error = "sin tiempo en esta corrida";
        g.zonas.push(r);
        continue;
      }
      try {
        const pedir = async (ruta: Parameters<typeof urlGoogle>[0]) => {
          g.llamadas++;
          const resp = await traer(urlGoogle(ruta, clave, Number(z.lat), Number(z.lon)));
          if (!resp.ok) throw new Error(`Google ${ruta.split(":")[0]} ${resp.status}`);
          return resp.json();
        };
        if (z.hora) {
          r.actual = leerActualGoogle(await pedir("currentConditions:lookup"));
          r.horas = leerHorasGoogle(await pedir("forecast/hours:lookup"));
        }
        if (z.dia) r.dias = leerDiasGoogle(await pedir("forecast/days:lookup"));
      } catch (e) {
        r.error = (e as Error).message;
      }
      g.zonas.push(r);
    }
    out.google = g;
  }

  // 0) SMN (datos abiertos): observación actual y pronóstico de las ubicaciones cercanas a sus estaciones.
  const smnPend = (pend.smn ?? []) as Array<{ id: string; lat: number; lon: number; obs: boolean; pron: boolean }>;
  if (smnPend.length) {
    const smn = { ubicaciones: smnPend.map((u) => u.id), obs_ok: false, pron_ok: false, obs: [] as unknown[], pron: [] as unknown[], error: null as string | null };
    try {
      const zip = async (dato: string) => {
        const r = await traer(SMN_BASE + dato);
        if (!r.ok) throw new Error(`SMN ${dato} ${r.status}`);
        return primerArchivoZip(Buffer.from(await r.arrayBuffer()));
      };
      const estaciones = leerEstacionesSmn(await zip("estaciones"));
      if (estaciones.length < 20) throw new Error("SMN: listado de estaciones incompleto");
      if (smnPend.some((u) => u.obs)) {
        const obs = leerObservacionesSmn(await zip("tiepre"));
        const ids = identificarEstaciones(obs.map((o) => o.nombre), estaciones);
        const conCoord = obs.flatMap((o) => {
          const e = ids.get(o.nombre);
          return e ? [{ ...o, lat: e.lat, lon: e.lon }] : [];
        });
        for (const u of smnPend) {
          const o = masCercano(conCoord, Number(u.lat), Number(u.lon), SMN_OBS_KM);
          if (o) smn.obs.push({ ubicacion: u.id, estacion: o.nombre, distancia_km: o.distancia_km, hora: o.hora, condicion: o.condicion, texto: o.texto, temp: o.temp, sensacion: o.sensacion, humedad: o.humedad, viento_kmh: o.viento_kmh });
        }
        smn.obs_ok = obs.length > 0;
      }
      if (smnPend.some((u) => u.pron) && queda()) {
        const puntos = leerPronosticoSmn(await zip("pron5d"));
        const ids = identificarEstaciones(puntos.map((p) => p.nombre), estaciones);
        const conCoord = puntos.flatMap((p) => {
          const e = ids.get(p.nombre);
          return e ? [{ ...p, lat: e.lat, lon: e.lon }] : [];
        });
        for (const u of smnPend) {
          const p = masCercano(conCoord, Number(u.lat), Number(u.lon), SMN_PRON_KM);
          if (p) smn.pron.push({ ubicacion: u.id, punto: p.nombre, filas: p.filas });
        }
        smn.pron_ok = puntos.length > 0;
      }
    } catch (e) {
      smn.error = (e as Error).message; // se reintenta en la próxima corrida
    }
    out.smn = smn;
  }
  const ubicaciones = (pend.ubicaciones ?? []) as Array<{
    id: string; lat: number; lon: number; last_modified: string | null; estaciones: unknown; pronostico_vencido: boolean;
  }>;

  // 1) Estaciones cercanas de las ubicaciones nuevas (una sola vez por ubicación).
  for (const u of ubicaciones) {
    if (u.estaciones != null || !queda()) continue;
    try {
      out.estaciones.push({ ubicacion: u.id, lista: estacionesCercanas(await listaMeteostat(), Number(u.lat), Number(u.lon)) });
    } catch {
      break; // se reintenta en la próxima corrida
    }
  }

  // 1b) Partes METAR: aeropuerto más cercano de cada ubicación (una vez) y una
  // tanda de hasta 31 días por aeropuerto (el archivo pide no más de 1 consulta
  // por segundo; acá va como mucho una por aeropuerto y por corrida).
  const metarBuscar = (pend.metar_buscar ?? []) as Array<{ id: string; lat: number; lon: number }>;
  const metarPend = (pend.metar ?? []) as Array<{ icao: string; desde: string }>;
  if (metarBuscar.length || metarPend.length) {
    const m = { buscados: [] as Array<Record<string, unknown>>, estaciones: [] as Array<Record<string, unknown>> };
    for (const u of metarBuscar) {
      if (!queda()) break;
      try {
        const e = metarCercano(await listaMeteostat(), Number(u.lat), Number(u.lon));
        m.buscados.push(e ? { ubicacion: u.id, ...e } : { ubicacion: u.id });
      } catch {
        break;
      }
    }
    const estaciones = [
      ...metarPend,
      ...m.buscados
        .filter((b) => b.icao && !metarPend.some((p) => p.icao === b.icao))
        .map((b) => ({ icao: String(b.icao), desde: new Date(Date.now() - 150 * 86400_000).toISOString() })),
    ].filter((e, i, a) => a.findIndex((x) => x.icao === e.icao) === i);
    for (const e of estaciones) {
      if (!queda()) break;
      // Se repasan las últimas 2 horas (pueden llegar partes tarde).
      const desde = new Date(Math.max(Date.parse(e.desde) - 2 * 3600_000, Date.now() - 400 * 86400_000));
      const hasta = new Date(Math.min(Date.now(), desde.getTime() + METAR_TANDA_DIAS * 86400_000));
      try {
        const r = await traer(urlMetar(e.icao, desde, hasta));
        if (!r.ok) throw new Error(`METAR ${r.status}`);
        const horas = leerMetar(await r.text());
        // «hasta»: última hora completa cargada (o el fin de la tanda si es del pasado).
        const ultima = hasta.getTime() >= Date.now() - 3600_000 ? Math.floor(Date.now() / 3600_000) * 3600_000 - 3600_000 : hasta.getTime();
        m.estaciones.push({ icao: e.icao, horas, hasta: new Date(ultima).toISOString() });
      } catch (err) {
        m.estaciones.push({ icao: e.icao, error: (err as Error).message });
      }
    }
    out.metar = m;
  }

  // 2) Pronóstico vencido.
  for (const u of ubicaciones) {
    if (!u.pronostico_vencido || !queda()) continue;
    try {
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${Number(u.lat).toFixed(2)}&lon=${Number(u.lon).toFixed(2)}`;
      const r = await traer(url, u.last_modified ? { "If-Modified-Since": u.last_modified } : {});
      const expira = vencimientoMet(r.headers.get("expires"));
      if (r.status === 304) {
        out.pronosticos.push({ ubicacion: u.id, expira, last_modified: null, filas: null });
        continue;
      }
      if (!r.ok) throw new Error(`MET Norway ${r.status}`);
      out.pronosticos.push({ ubicacion: u.id, expira, last_modified: r.headers.get("last-modified"), filas: leerPronosticoMet(await r.json()) });
    } catch (e) {
      out.pronosticos.push({ ubicacion: u.id, expira: null, last_modified: null, filas: null, error: (e as Error).message });
    }
  }

  // 3) Historial (una vez por día; la primera vez, 12 meses, en tandas).
  let filasTotal = 0;
  for (const e of (pend.estaciones ?? []) as Array<{ id: string; desde: string | null }>) {
    if (!queda() || filasTotal >= MAX_FILAS_HISTORIAL) break;
    try {
      const limite = new Date(Date.now() - DIAS_HISTORIAL * 86400_000);
      const ultima = e.desde ? new Date(Date.parse(e.desde) - REPASO_DIAS * 86400_000) : limite;
      const desde = ultima < limite ? limite : ultima;
      let filas: FilaHistorial[] = [];
      for (let y = desde.getUTCFullYear(); y <= new Date().getUTCFullYear(); y++) {
        const r = await traer(`https://data.meteostat.net/hourly/${y}/${encodeURIComponent(e.id)}.csv.gz`);
        if (r.status === 404) continue; // esa estación no tiene datos de ese año
        if (!r.ok) throw new Error(`Meteostat ${r.status}`);
        const csv = gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8");
        filas = filas.concat(leerHistorialMeteostat(csv, desde).filter((f) => Date.parse(f.hora) <= Date.now()));
      }
      filas.sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora));
      const cupo = MAX_FILAS_HISTORIAL - filasTotal;
      const completo = filas.length <= cupo;
      const tanda = completo ? filas : filas.slice(0, cupo);
      filasTotal += tanda.length;
      out.historial.push({ estacion: e.id, filas: tanda, completo });
    } catch (err) {
      out.historial.push({ estacion: e.id, error: (err as Error).message });
    }
  }
  return out;
}

export const Route = createFileRoute("/api/clima-actualizar")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let token = "";
        try {
          token = String(((await request.json()) as { token?: string }).token ?? "");
        } catch {
          /* sin cuerpo */
        }
        if (!/^[0-9a-f]{32,128}$/i.test(token)) return Response.json({ error: "código inválido" }, { status: 400 });
        return Response.json(await traerClima(token));
      },
    },
  },
});
