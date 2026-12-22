import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { gunzipSync } from "node:zlib";
import {
  USER_AGENT,
  estacionesCercanas,
  leerHistorialMeteostat,
  leerPronosticoMet,
  vencimientoMet,
} from "@/lib/clima/proveedores";

// Actualización automática del clima de todas las sucursales.
// La llama el programador de la base cada 30 minutos (cron "clima-actualizar").
// No hace falta clave: la base decide qué está vencido (pronóstico cada 3 horas
// como mínimo, historial una vez por día), así que llamarla de más no genera
// consultas a los proveedores. Si un proveedor falla, se anota el error y se
// reintenta más tarde; Clippr sigue funcionando con lo último guardado.

const TIEMPO_MAX_MS = 8000;
const DIAS_HISTORIAL = 400; // ~12 meses + margen
const REPASO_DIAS = 3; // las últimas horas se vuelven a leer: una estimación puede pasar a observación

async function traer(url: string, headers: Record<string, string> = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    return await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function actualizar() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return { error: "faltan credenciales del servidor" };
  const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } }) as any;
  const inicio = Date.now();
  const queda = () => Date.now() - inicio < TIEMPO_MAX_MS;
  const res = { pronosticos: 0, estaciones: 0, historial: 0, errores: [] as string[] };

  const { data: pend, error } = await db.rpc("clima_pendientes_v1");
  if (error) return { error: error.message };
  const ubicaciones = (pend?.ubicaciones ?? []) as Array<{
    id: string; lat: number; lon: number; last_modified: string | null; estaciones: unknown; pronostico_vencido: boolean;
  }>;

  // 1) Estaciones cercanas de las ubicaciones nuevas (una sola vez por ubicación).
  let lista: unknown = null;
  for (const u of ubicaciones) {
    if (u.estaciones != null || !queda()) continue;
    try {
      if (lista == null) {
        const r = await traer("https://bulk.meteostat.net/v2/stations/lite.json.gz");
        if (!r.ok) throw new Error(`Meteostat estaciones ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        lista = JSON.parse(gunzipSync(buf).toString("utf8"));
      }
      const est = estacionesCercanas(lista, Number(u.lat), Number(u.lon));
      await db.rpc("clima_guardar_estaciones_v1", { p_ubicacion: u.id, p_estaciones: est });
      res.estaciones += est.length;
    } catch (e) {
      res.errores.push(`estaciones: ${(e as Error).message}`);
      break;
    }
  }

  // 2) Pronóstico vencido.
  for (const u of ubicaciones) {
    if (!u.pronostico_vencido || !queda()) continue;
    try {
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${Number(u.lat).toFixed(2)}&lon=${Number(u.lon).toFixed(2)}`;
      const r = await traer(url, u.last_modified ? { "If-Modified-Since": u.last_modified } : {});
      const expira = vencimientoMet(r.headers.get("expires"));
      if (r.status === 304) {
        await db.rpc("clima_guardar_pronostico_v1", { p_ubicacion: u.id, p_expira: expira, p_last_modified: null, p_filas: null });
        continue;
      }
      if (!r.ok) throw new Error(`MET Norway ${r.status}`);
      const filas = leerPronosticoMet(await r.json());
      const { data: n } = await db.rpc("clima_guardar_pronostico_v1", {
        p_ubicacion: u.id, p_expira: expira, p_last_modified: r.headers.get("last-modified"), p_filas: filas,
      });
      res.pronosticos += Number(n ?? 0);
    } catch (e) {
      res.errores.push(`pronóstico: ${(e as Error).message}`);
      await db.rpc("clima_guardar_pronostico_v1", {
        p_ubicacion: u.id, p_expira: null, p_last_modified: null, p_filas: null, p_error: (e as Error).message,
      });
    }
  }

  // 3) Historial de las estaciones (una vez por día; la primera vez, 12 meses).
  const { data: pend2 } = await db.rpc("clima_pendientes_v1");
  for (const e of (pend2?.estaciones ?? []) as Array<{ id: string; desde: string | null }>) {
    if (!queda()) break;
    try {
      const limite = new Date(Date.now() - DIAS_HISTORIAL * 86400_000);
      const ultima = e.desde ? new Date(Date.parse(e.desde) - REPASO_DIAS * 86400_000) : limite;
      const desde = ultima < limite ? limite : ultima;
      const anios: number[] = [];
      for (let y = desde.getUTCFullYear(); y <= new Date().getUTCFullYear(); y++) anios.push(y);
      for (const y of anios) {
        const r = await traer(`https://data.meteostat.net/hourly/${y}/${encodeURIComponent(e.id)}.csv.gz`);
        if (r.status === 404) continue; // esa estación no tiene datos de ese año
        if (!r.ok) throw new Error(`Meteostat ${r.status}`);
        const csv = gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8");
        const filas = leerHistorialMeteostat(csv, desde).filter((f) => Date.parse(f.hora) <= Date.now());
        for (let i = 0; i < filas.length; i += 1000) {
          const { data: n, error: err } = await db.rpc("clima_guardar_historial_v1", { p_estacion: e.id, p_filas: filas.slice(i, i + 1000) });
          if (err) throw new Error(err.message);
          res.historial += Number(n ?? 0);
        }
      }
      await db.rpc("clima_historial_listo_v1", { p_estacion: e.id });
    } catch (err) {
      res.errores.push(`historial ${e.id}: ${(err as Error).message}`);
      await db.rpc("clima_guardar_historial_v1", { p_estacion: e.id, p_filas: null, p_error: (err as Error).message });
    }
  }
  return res;
}

export const Route = createFileRoute("/api/clima-actualizar")({
  server: {
    handlers: {
      GET: async () => Response.json(await actualizar()),
      POST: async () => Response.json(await actualizar()),
    },
  },
});
