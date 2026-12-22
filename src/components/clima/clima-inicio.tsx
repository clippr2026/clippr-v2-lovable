import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronRight, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { etiquetaCondicion } from "@/lib/clima/condiciones";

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
};

const TZ = "America/Argentina/Buenos_Aires";
const cache = new Map<string, { t: number; filas: HoraClima[] }>();

const diaKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const horaBA = (iso: string) => Number(new Date(iso).toLocaleString("en-US", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24;
const deNoche = (iso: string) => {
  const h = horaBA(iso);
  return h < 7 || h >= 20;
};
const grados = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n)}°`);
const mm = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} mm`;

export function useClimaSucursal(branchId: string | null, dias = 10) {
  const [filas, setFilas] = React.useState<HoraClima[] | null>(() => (branchId ? (cache.get(branchId)?.filas ?? null) : null));
  React.useEffect(() => {
    if (!branchId) {
      setFilas(null);
      return;
    }
    const c = cache.get(branchId);
    if (c && Date.now() - c.t < 15 * 60_000) {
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
  }, [branchId, dias]);
  return filas;
}

// Resumen de un día: máxima, mínima, lluvia total y condición más relevante en
// horario diurno (la de mayor "peso": tormenta > lluvia > niebla > nublado...).
const PESO: Record<string, number> = {
  tormenta: 9, nieve: 8, lluvia_intensa: 7, lluvia_moderada: 6, lluvia_leve: 5, llovizna: 4, niebla: 3, nublado: 2, parcial: 1, despejado: 0,
};
function resumenDia(filas: HoraClima[]) {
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
  return {
    max: temps.length ? Math.max(...temps) : null,
    min: temps.length ? Math.min(...temps) : null,
    lluvia: conLluviaDato.length ? total : null,
    lluviaCompleta: conLluviaDato.length === filas.length,
    cond,
  };
}

// Franjas con lluvia prevista (horas consecutivas con más de 0 mm).
function franjasLluvia(filas: HoraClima[]) {
  const out: Array<{ desde: string; hasta: string; mm: number }> = [];
  for (const f of filas) {
    if (f.precip_mm == null || Number(f.precip_mm) <= 0) continue;
    const fin = new Date(Date.parse(f.hora) + f.horas * 3600_000).toISOString();
    const ult = out[out.length - 1];
    if (ult && Date.parse(ult.hasta) === Date.parse(f.hora)) {
      ult.hasta = fin;
      ult.mm += Number(f.precip_mm);
    } else out.push({ desde: f.hora, hasta: fin, mm: Number(f.precip_mm) });
  }
  return out;
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

export function ClimaInicioCard({ branchId }: { branchId: string | null }) {
  const filas = useClimaSucursal(branchId);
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
  const et = etiquetaCondicion(actual.condicion, deNoche(actual.hora));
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
                <span className="text-3xl font-semibold tabular-nums text-foreground">{grados(actual.temp)}</span>
                <span className="text-sm text-muted-foreground">{et.label}</span>
              </div>
              <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                Máx. {grados(r.max)} · Mín. {grados(r.min)}
                {actual.sensacion != null && <> · Sensación {grados(actual.sensacion)}</>}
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
          Datos: {actual.fuente === "Meteostat" ? "Meteostat y MET Norway" : "MET Norway"}
          {actualizado ? ` · Actualizado ${hhmm(actualizado)}` : ""}
        </div>
      </div>
      {abierto && typeof document !== "undefined" && createPortal(<PronosticoExtendido filas={filas} onClose={() => setAbierto(false)} />, document.body)}
    </>
  );
}

function PronosticoExtendido({ filas, onClose }: { filas: HoraClima[]; onClose: () => void }) {
  const hoy = diaKey(new Date().toISOString());
  const futuras = filas.filter((f) => f.tipo === "pronostico" && diaKey(f.hora) >= hoy);
  const porDia = new Map<string, HoraClima[]>();
  for (const f of futuras) {
    const k = diaKey(f.hora);
    if (!porDia.has(k)) porDia.set(k, []);
    porDia.get(k)!.push(f);
  }
  const dias = [...porDia.entries()].slice(0, 10);
  const nombreDia = (k: string) => {
    if (k === hoy) return "Hoy";
    const t = new Date(`${k}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const actualizado = futuras.length ? futuras[futuras.length - 1].actualizado : null;
  const ahora = Date.now();
  const restoHoy = futuras.filter((f) => diaKey(f.hora) === hoy && Date.parse(f.hora) + f.horas * 3600_000 > ahora);
  const lluvias = franjasLluvia(restoHoy);
  const lluviaHoy =
    restoHoy.length === 0
      ? null
      : lluvias.length > 0
        ? `Lluvia prevista hoy: ${lluvias.map((l) => `de ${horaBA(l.desde)} a ${horaBA(l.hasta)} h (${mm(l.mm)})`).join(", ")}.`
        : restoHoy.some((f) => f.precip_mm == null)
          ? "Lluvia: sin datos para el resto del día."
          : "Sin lluvia prevista para el resto del día.";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/[0.085] bg-[linear-gradient(135deg,rgba(10,8,14,0.98),rgba(8,10,20,0.97),rgba(3,5,12,0.99))] shadow-[0_40px_120px_-55px_rgba(0,0,0,1)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <h3 className="text-lg font-bold text-white">Pronóstico extendido</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-white/[0.06] text-white/70 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {lluviaHoy && (
            <p className={`mx-2 mb-1 mt-1 rounded-xl px-3 py-2 text-xs ${lluvias.length ? "bg-sky-500/10 text-sky-200" : "bg-white/[0.04] text-white/60"}`}>
              {lluvias.length ? "🌧️ " : ""}
              {lluviaHoy}
            </p>
          )}
          {dias.map(([k, fs]) => {
            const r = resumenDia(fs);
            const e = etiquetaCondicion(r.cond);
            return (
              <div key={k} className="flex items-center gap-3 border-b border-white/[0.06] px-2 py-2.5 last:border-0">
                <span className="w-28 shrink-0 text-sm font-medium text-white">{nombreDia(k)}</span>
                <span className="text-xl" title={e.label}>{e.icono}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-white/60">{e.label}</span>
                <span className="shrink-0 text-right text-xs tabular-nums">
                  <span className="font-semibold text-white">{grados(r.max)}</span>
                  <span className="text-white/50"> / {grados(r.min)}</span>
                  <span className="block text-[11px] text-sky-300">
                    {r.lluvia == null ? "Lluvia: sin datos" : r.lluvia > 0 ? `${mm(r.lluvia)}${r.lluviaCompleta ? "" : " (parcial)"}` : r.lluviaCompleta ? "Sin lluvia" : "Lluvia: datos parciales"}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        <p className="shrink-0 border-t border-white/10 px-5 py-2.5 text-[10px] text-white/45">
          Pronóstico de MET Norway (met.no){actualizado ? ` · actualizado ${hhmm(actualizado)}` : ""}. La probabilidad de lluvia solo se muestra cuando el proveedor la informa.
        </p>
      </div>
    </div>
  );
}
