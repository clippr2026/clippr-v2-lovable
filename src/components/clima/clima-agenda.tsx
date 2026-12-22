import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Info, MapPin, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { etiquetaCondicion } from "@/lib/clima/condiciones";
import type { Atencion } from "./horario-atencion";
import { fuentesDe, useRelojClima, type Ahora } from "./clima-inicio";
import { ATRIBUCION_GOOGLE } from "@/lib/clima/google";
import { DemandaDia } from "./demanda-dia";
import {
  ListaHoras,
  deNoche,
  diaKey,
  grados,
  hhmm,
  horaBA,
  mm,
  resumenDia,
  tituloDia,
  type HoraClima,
} from "./clima-inicio";

// Clima en la Agenda. Solo lee lo que el servidor ya guardó en la base
// (historial para fechas pasadas, pronóstico para las futuras): nunca consulta
// a los proveedores. Sin datos, no se muestra nada.

const cache = new Map<string, { t: number; filas: HoraClima[] }>();

/** Clima de una sucursal entre dos fechas (cacheado 15 min por rango). */
export function useClimaRango(branchId: string | null, desde: Date | null, hasta: Date | null) {
  const clave =
    branchId && desde && hasta ? `${branchId}|${desde.toISOString()}|${hasta.toISOString()}` : null;
  const [filas, setFilas] = React.useState<HoraClima[] | null>(() =>
    clave ? (cache.get(clave)?.filas ?? null) : null,
  );
  const tic = useRelojClima();
  React.useEffect(() => {
    if (!clave || !branchId || !desde || !hasta) {
      setFilas(null);
      return;
    }
    const c = cache.get(clave);
    if (c && Date.now() - c.t < 9 * 60_000) {
      setFilas(c.filas);
      return;
    }
    let vigente = true;
    void (supabase.rpc as any)("clima_sucursal_v1", {
      p_branch: branchId,
      p_desde: desde.toISOString(),
      p_hasta: hasta.toISOString(),
    })
      .then(({ data, error }: { data: HoraClima[] | null; error: unknown }) => {
        if (!vigente) return;
        const f = error ? [] : ((data ?? []) as HoraClima[]);
        cache.set(clave, { t: Date.now(), filas: f });
        setFilas(f);
      })
      .catch(() => vigente && setFilas([]));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, tic]);
  return filas;
}

/** Rango del mes de una fecha (con una semana de margen para las celdas de los meses vecinos). */
export function rangoMes(d: Date): [Date, Date] {
  return [
    new Date(d.getFullYear(), d.getMonth(), 1 - 7),
    new Date(d.getFullYear(), d.getMonth() + 1, 1 + 7),
  ];
}

/** Clave de día (yyyy-mm-dd) de una fecha local de la Agenda. */
export const claveDia = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Horas con dato de un día: pasadas del historial, futuras del pronóstico. */
export function horasDelDia(filas: HoraClima[] | null, dia: string) {
  return (filas ?? []).filter((f) => diaKey(f.hora) === dia && f.tipo !== "sin_dato");
}

/** Ícono del día para el calendario mensual (null si no hay datos). */
export function iconosPorDia(filas: HoraClima[] | null) {
  const porDia = new Map<string, HoraClima[]>();
  for (const f of filas ?? []) {
    if (f.tipo === "sin_dato") continue;
    const k = diaKey(f.hora);
    if (!porDia.has(k)) porDia.set(k, []);
    porDia.get(k)!.push(f);
  }
  const out = new Map<string, { icono: string; label: string }>();
  for (const [k, fs] of porDia) {
    const r = resumenDia(fs);
    if (!r.cond) continue;
    const e = etiquetaCondicion(r.cond);
    out.set(k, { icono: e.icono, label: e.label });
  }
  return out;
}

/** Ícono y temperatura por hora (0–23) de un día, para la columna de horarios. */
export function climaPorHora(filas: HoraClima[]) {
  const out = new Map<number, { icono: string; label: string; temp: number | null }>();
  for (const f of filas) {
    const e = etiquetaCondicion(f.condicion, deNoche(f.hora));
    if (!f.condicion && f.temp == null) continue;
    const h0 = horaBA(f.hora);
    for (let i = 0; i < f.horas && h0 + i < 24; i++) {
      if (!out.has(h0 + i))
        out.set(h0 + i, { icono: f.condicion ? e.icono : "", label: e.label, temp: f.temp });
    }
  }
  return out;
}

/** Fila compacta con el clima del día elegido; al tocarla abre el detalle por horario. */
export function ClimaDiaAgenda({
  filas,
  fecha,
  sucursal,
  className = "",
  atencion = null,
  ahora = null,
  branchId = null,
}: {
  /** Sucursal del clima: para la demanda estimada de hoy y los días futuros. */
  branchId?: string | null;
  filas: HoraClima[];
  fecha: Date;
  sucursal?: string | null;
  className?: string;
  atencion?: Atencion;
  /** Clima actual (Google o SMN; solo se usa si la fecha es hoy). */
  ahora?: Ahora | null;
}) {
  const [abierto, setAbierto] = React.useState(false);
  if (filas.length === 0) return null;
  const r = resumenDia(filas);
  if (!r.cond && r.max == null) return null;
  // Hoy: clima actual. Futuro: pronóstico del día. Pasado: registro histórico.
  const hoy = claveDia(new Date());
  const dia = claveDia(fecha);
  const momento = dia === hoy ? "hoy" : dia > hoy ? "futuro" : "pasado";
  const t = Date.now();
  const horaActual =
    filas
      .filter(
        (f) =>
          Date.parse(f.hora) <= t &&
          Date.parse(f.hora) + f.horas * 3600_000 > t &&
          (f.temp != null || f.condicion),
      )
      .pop() ?? null;
  const obs = momento === "hoy" ? ahora : null;
  const tempAhora = obs?.temp ?? horaActual?.temp ?? null;
  const condAhora = obs ? obs.condicion : (horaActual?.condicion ?? null);
  const max =
    r.max != null && tempAhora != null && momento === "hoy" ? Math.max(r.max, tempAhora) : r.max;
  const min =
    r.min != null && tempAhora != null && momento === "hoy" ? Math.min(r.min, tempAhora) : r.min;
  const mostrarAhora = momento === "hoy" && tempAhora != null;
  const e = mostrarAhora
    ? etiquetaCondicion(condAhora, deNoche(new Date().toISOString()))
    : etiquetaCondicion(r.cond);
  const etiquetaAhora = obs && !obs.condicion && obs.texto ? obs.texto : e.label;
  const titulo = mostrarAhora
    ? `${grados(tempAhora)} · ${condAhora || obs?.texto ? etiquetaAhora : "Ahora"}`
    : r.cond
      ? (tituloDia(filas) ?? e.label)
      : "Clima";
  // Sin observación reciente de una estación, lo de esta hora es pronóstico: se dice así.
  const partes = [
    mostrarAhora ? (obs ? "Ahora" : "Pronóstico") : null,
    max != null ? `${grados(max)} máx.` : null,
    min != null ? `${grados(min)} mín.` : null,
    !mostrarAhora && r.prob != null
      ? `lluvia ${Math.round(r.prob)} %`
      : !mostrarAhora && r.lluvia != null && r.lluvia > 0
        ? mm(r.lluvia)
        : null,
  ].filter(Boolean);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={`clima-dia-agenda flex w-full items-center gap-2.5 rounded-2xl bg-white/[0.05] px-3 py-2 text-left ring-1 ring-white/[0.06] transition active:scale-[0.99] ${className}`}
      >
        <span className="text-2xl leading-none" aria-hidden>
          {e.icono}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-snug text-foreground">
            {titulo}
          </span>
          <span className="block truncate text-xs tabular-nums text-muted-foreground">
            {partes.join(" · ")}
          </span>
          {momento === "pasado" && (
            <span className="block truncate text-[11px] text-muted-foreground/80">
              Registro histórico
            </span>
          )}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {abierto &&
        typeof document !== "undefined" &&
        createPortal(
          <DetalleDia
            filas={filas}
            fecha={fecha}
            sucursal={sucursal}
            atencion={atencion}
            branchId={momento === "pasado" ? null : branchId}
            onClose={() => setAbierto(false)}
          />,
          document.body,
        )}
    </>
  );
}

function DetalleDia({
  filas,
  fecha,
  sucursal,
  atencion,
  branchId,
  onClose,
}: {
  filas: HoraClima[];
  fecha: Date;
  sucursal?: string | null;
  atencion: Atencion;
  branchId: string | null;
  onClose: () => void;
}) {
  const r = resumenDia(filas);
  const e = etiquetaCondicion(r.cond);
  const [fuentes, setFuentes] = React.useState(false);
  const titulo = fecha.toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const hayPronostico = filas.some((f) => f.tipo === "pronostico");
  const hayHistorial = filas.some((f) => f.tipo !== "pronostico");
  const actualizado =
    filas.filter((f) => f.tipo === "pronostico" && f.actualizado).pop()?.actualizado ?? null;
  return (
    <div
      className="fixed inset-0 z-[120] grid place-items-center bg-black/70 p-3 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/[0.085] bg-[linear-gradient(135deg,rgba(10,8,14,0.98),rgba(8,10,20,0.97),rgba(3,5,12,0.99))] shadow-[0_40px_120px_-55px_rgba(0,0,0,1)]"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-white">
              {titulo.charAt(0).toUpperCase() + titulo.slice(1)}
            </h3>
            {sucursal && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-white/55">
                <MapPin className="size-3.5 shrink-0" />
                {sucursal}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          <div className="flex items-center gap-3 px-2 py-2.5">
            <span className="text-3xl leading-none">{e.icono}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold text-white">
                {r.cond ? (tituloDia(filas) ?? e.label) : "Sin datos del cielo"}
              </span>
              <span className="block text-xs tabular-nums text-white/60">
                {[
                  r.max != null ? `${grados(r.max)} máx.` : null,
                  r.min != null ? `${grados(r.min)} mín.` : null,
                  r.prob != null
                    ? `lluvia ${Math.round(r.prob)} %`
                    : r.lluvia != null && r.lluvia > 0
                      ? `${mm(r.lluvia)} estimados`
                      : r.lluvia === 0 && r.lluviaCompleta
                        ? "sin lluvia"
                        : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </div>
          <ListaHoras
            filas={filas}
            titulo={hayPronostico && !hayHistorial ? "Pronóstico por horario" : "Clima por horario"}
            className="mx-1 mb-3"
            atencion={atencion}
            enfocar
          />
          {branchId && <DemandaDia branchId={branchId} dia={claveDia(fecha)} />}
        </div>
        <div className="shrink-0 border-t border-white/10 px-5 py-2.5 text-[10px] text-white/45">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-xs text-white/55">
              {hayHistorial && hayPronostico
                ? "Datos históricos y pronóstico"
                : hayPronostico
                  ? "Pronóstico"
                  : r.lluviaCompleta && filas.every((f) => f.condicion)
                    ? "Registro histórico"
                    : "Registro parcial"}
              {hayPronostico && fuentesDe(filas).google && (
                <span className="block text-[10px] text-white/45">{ATRIBUCION_GOOGLE}.</span>
              )}
            </p>
            <button
              type="button"
              onClick={() => setFuentes((v) => !v)}
              aria-expanded={fuentes}
              className="flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2 py-1 text-[10px] font-medium text-white/60 hover:text-white"
            >
              <Info className="size-3" /> Fuentes
            </button>
          </div>
          {fuentes && (
            <p className="mt-2">
              {hayHistorial &&
                "Datos históricos de estaciones meteorológicas cercanas; las precipitaciones son estimadas. "}
              {hayPronostico && "Pronóstico de servicios meteorológicos. "}
              {filas.some((f) => (f.fuente === "METAR" || f.fuente === "SMN y METAR") && f.tipo === "observado") &&
                "Horas de hoy ya pasadas: cielo y lluvia según los partes del aeropuerto más cercano (METAR, Iowa Environmental Mesonet), sin milímetros; temperatura de la estación del SMN cuando la hay. "}
              {filas.some((f) => f.fuente === "SMN" && f.tipo === "observado") &&
                "Horas de hoy ya pasadas: lo observado en la estación del SMN (sin milímetros). "}
              {filas.some((f) => f.tipo !== "pronostico" && f.fuente === "Meteostat y METAR") &&
                "Horas pasadas: temperatura de estaciones cercanas (Meteostat); cielo y lluvia según los partes del aeropuerto más cercano (METAR, Iowa Environmental Mesonet); los milímetros son estimados. "}
              {filas.some((f) => f.tipo !== "pronostico" && f.fuente === "Meteostat") &&
                !filas.some((f) => f.fuente === "Meteostat y METAR") &&
                "Horas pasadas: estaciones cercanas (Meteostat); el estado del cielo y parte de la lluvia son estimados. "}
              {hayPronostico && fuentesDe(filas).google && `${ATRIBUCION_GOOGLE}. `}
              {hayPronostico &&
                `Pronóstico: ${filas.some((f) => f.lluvia_fuente === "SMN") ? "lluvia del SMN (bloques de 3 h repartidos por hora); " : ""}${fuentesDe(filas).met ? "resto de MET Norway" : ""}${actualizado ? ` · actualizado ${hhmm(actualizado)}` : ""}.`}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
