import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Sparkles } from "lucide-react";
import { ComoSeCalcula } from "@/components/advisor/como-se-calcula";

// «Por clima» de los detalles del Asesor: cómo se comportó el negocio según el
// clima que hubo en cada hora de atención. Lo calcula la base cada noche
// (clima_franjas); abrir esta sección no consulta a ningún proveedor del clima.

export type FocoClima = "facturacion" | "ventas" | "clientes";

type Grupo = {
  eje: "clima" | "temp";
  clave: string;
  horas: number;
  dias: number;
  suficiente: boolean;
  ocup_agendada: number | null;
  ocup_real: number | null;
  servicios: number;
  servicios_hora: number | null;
  cancelaciones: number;
  tasa_cancelacion: number | null;
  inasistencias: number;
  tasa_inasistencia: number | null;
  mismo_dia: number;
  tasa_mismo_dia: number | null;
  facturacion_hora: number | null;
  var_ocupacion: number | null;
  var_facturacion: number | null;
  var_servicios: number | null;
  dif_facturacion?: number | null;
  dif_servicios?: number | null;
  horas_ref?: number;
};
type Dato = { etiqueta: string; valor: string; tono?: "verde" | "rojo" };
type Impacto = {
  grupos: Grupo[];
  calidad: { horas: number; observadas: number; estimadas: number; sin_dato: number; desde: string | null; hasta: string | null };
  calculado: string | null;
};

const CLIMA: Array<[string, string, string]> = [
  ["soleado", "☀️", "Soleado"],
  ["parcial", "⛅", "Parcialmente nublado"],
  ["nublado", "☁️", "Nublado"],
  ["lluvia_leve", "🌦️", "Lluvia leve"],
  ["lluvia_moderada", "🌧️", "Lluvia moderada"],
  ["lluvia_fuerte", "🌧️", "Lluvia fuerte"],
  ["tormenta", "⛈️", "Tormenta"],
];
const TEMP: Array<[string, string, string]> = [
  ["menos_15", "🥶", "Menos de 15°"],
  ["15_22", "🌤️", "De 15° a 22°"],
  ["22_28", "😎", "De 22° a 28°"],
  ["mas_28", "🥵", "Más de 28°"],
];

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const pct = (n: number) => `${(n * 100).toFixed(1).replace(".", ",")}%`;
const dec = (n: number) => n.toFixed(1).replace(".", ",");

function claveMes(monthKey: string, meses: number): [string, string] {
  const [y, m] = monthKey.split("-").map(Number);
  const desde = new Date(Date.UTC(y, m - meses, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [desde, hasta];
}

/** Qué se mira en cada detalle: un solo indicador por detalle (sin mezclar). En Facturación y Ventas el número
 * principal es la variación contra lo habitual; debajo, la diferencia estimada y el promedio por hora. */
function medida(foco: FocoClima, g: Grupo): { valor: number | null; texto: string; var: number | null; datos: Dato[] } {
  // Diferencia estimada: solo si hubo horas comparables.
  const conRef = (g.horas_ref ?? 0) > 0;
  const signo = (d: number) => (d >= 0 ? "+" : "−");
  const tono = (d: number): Dato["tono"] => (Math.abs(g[foco === "ventas" ? "var_servicios" : "var_facturacion"] ?? 0) < 0.03 ? undefined : d >= 0 ? "verde" : "rojo");
  if (foco === "facturacion") {
    const d = g.dif_facturacion;
    const hora = g.facturacion_hora != null ? money(g.facturacion_hora) : "—";
    return {
      valor: g.facturacion_hora,
      texto: hora,
      var: g.var_facturacion,
      datos: [
        { etiqueta: "Promedio por hora", valor: hora },
        ...(d != null && conRef ? [{ etiqueta: "Diferencia estimada", valor: `${signo(d)}${money(Math.abs(d))}`, tono: tono(d) }] : []),
      ],
    };
  }
  if (foco === "ventas") {
    const d = g.dif_servicios;
    const n = d != null ? Math.round(Math.abs(d)) : 0;
    const hora = g.servicios_hora != null ? dec(g.servicios_hora) : "—";
    return {
      valor: g.servicios_hora,
      texto: hora,
      var: g.var_servicios,
      datos: [
        { etiqueta: "Servicios por hora", valor: hora },
        ...(d != null && conRef ? [{ etiqueta: "Diferencia estimada", valor: `${n === 0 ? "" : signo(d)}${n} ${n === 1 ? "servicio" : "servicios"}`, tono: n === 0 ? undefined : tono(d) }] : []),
      ],
    };
  }
  return {
    valor: g.tasa_cancelacion,
    texto: g.tasa_cancelacion != null ? pct(g.tasa_cancelacion) : "—",
    var: null,
    datos: [
      { etiqueta: "No asistieron", valor: g.tasa_inasistencia != null ? pct(g.tasa_inasistencia) : "—" },
      { etiqueta: "Reservas del mismo día", valor: g.tasa_mismo_dia != null ? pct(g.tasa_mismo_dia) : "—" },
    ],
  };
}

// Con resultado, pero con pocas horas o pocos días: se muestra y se avisa.
const muestraLimitada = (g: Grupo) => g.horas < 30 || g.dias < 7;

const fechaCorta = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" }).replace(/\./g, "").replace(/ de /g, " ");

function Chips<T extends string>({ value, onChange, opciones }: { value: T; onChange: (v: T) => void; opciones: Array<[T, string]> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {opciones.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          aria-pressed={value === k}
          className={cn(
            "rounded-full px-3 py-1 text-[13px] font-semibold ring-1 transition-colors",
            value === k ? "bg-violet-500 text-white ring-violet-500" : "cj-texto ring-violet-500/30",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function PorClima({ foco, monthKey }: { foco: FocoClima; monthKey: string }) {
  const { businessId, activeBranchId } = useAuth();
  const [periodo, setPeriodo] = React.useState<"mes" | "3m" | "todo">("todo");
  const [eje, setEje] = React.useState<"clima" | "temp">("clima");
  const [desde, hasta] = periodo === "mes" ? claveMes(monthKey, 1) : periodo === "3m" ? claveMes(monthKey, 3) : ["2000-01-01", claveMes(monthKey, 1)[1]];

  const q = useQuery({
    queryKey: ["clima-impacto", businessId, activeBranchId, desde, hasta],
    enabled: !!businessId,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("clima_impacto_v1", {
        p_business: businessId,
        p_branch: activeBranchId ?? null,
        p_desde: desde,
        p_hasta: hasta,
      });
      if (error) throw error;
      return data as Impacto | null;
    },
  });

  const lista = eje === "clima" ? CLIMA : TEMP;
  const grupos = (q.data?.grupos ?? []).filter((g) => g.eje === eje);
  const filas = lista.map(([k, icono, label]) => ({ k, icono, label, g: grupos.find((x) => x.clave === k) })).filter((f) => f.g);
  const validas = filas.filter((f) => f.g!.suficiente);
  const max = Math.max(1e-9, ...validas.map((f) => medida(foco, f.g!).valor ?? 0));
  const maxVar = Math.max(0.05, ...validas.map((f) => Math.abs(medida(foco, f.g!).var ?? 0)));

  // Conclusión: el clima con la diferencia más marcada (solo con datos suficientes).
  const conclusion = React.useMemo((): { titulo: string; texto: string } | null => {
    if (foco === "clientes") {
      // Tasa general del período: cancelados sobre turnos de todas las horas (cada hora está una sola vez por eje).
      const reservas = grupos.reduce((s, g) => s + (g.tasa_cancelacion ? g.cancelaciones / g.tasa_cancelacion : 0), 0);
      const base = reservas > 0 ? grupos.reduce((s, g) => s + g.cancelaciones, 0) / reservas : 0;
      const peor = validas.filter((f) => (f.g!.tasa_cancelacion ?? 0) > base * 1.25).sort((a, b) => (b.g!.tasa_cancelacion ?? 0) - (a.g!.tasa_cancelacion ?? 0))[0];
      return peor
        ? { titulo: `Más cancelaciones con ${peor.label.toLowerCase()}`, texto: `Se cancelaron el ${pct(peor.g!.tasa_cancelacion ?? 0)} de los turnos, contra el ${pct(base)} en general.` }
        : null;
    }
    const top = validas
      .map((f) => ({ f, v: medida(foco, f.g!).var }))
      .filter((x) => x.v != null && Math.abs(x.v) >= 0.1)
      .sort((a, b) => Math.abs(b.v!) - Math.abs(a.v!))[0];
    if (!top) return null;
    const mas = top.v! > 0;
    const clima = top.f.label.toLowerCase();
    const n = pct(Math.abs(top.v!));
    return foco === "facturacion"
      ? { titulo: `${mas ? "Mayor" : "Menor"} facturación con ${clima}`, texto: `${n} ${mas ? "más" : "menos"} que en horarios habituales comparables.` }
      : { titulo: `${mas ? "Más" : "Menos"} servicios con ${clima}`, texto: `${n} ${mas ? "más" : "menos"} que en horarios habituales comparables.` };
  }, [foco, validas, grupos]);

  const cal = q.data?.calidad;
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Chips value={periodo} onChange={setPeriodo} opciones={[["mes", "Este mes"], ["3m", "3 meses"], ["todo", "Todo el historial"]]} />
        <Chips value={eje} onChange={setEje} opciones={[["clima", "Clima"], ["temp", "Temperatura"]]} />
      </div>
      {q.isLoading ? (
        <p className="cj-suave text-sm">Calculando…</p>
      ) : q.isError || !q.data ? (
        <p className="cj-suave text-sm">No se pudo cargar el análisis por clima.</p>
      ) : filas.length === 0 ? (
        <p className="cj-suave text-sm">Todavía no hay horas de atención con clima registrado en este período.</p>
      ) : (
        <>
          {cal?.desde && cal.hasta && (
            <p className="cj-suave text-[12.5px]">
              Período analizado: del {fechaCorta(cal.desde)} al {fechaCorta(cal.hasta)}
            </p>
          )}
          {conclusion && (
            <div className="flex gap-2.5 rounded-2xl bg-violet-500/[0.07] p-3 ring-1 ring-violet-500/10">
              <Sparkles className="cj-violeta mt-0.5 size-4 shrink-0" />
              <div className="min-w-0">
                <p className="cj-texto text-[14px] font-bold leading-snug">{conclusion.titulo}</p>
                <p className="cj-texto mt-0.5 text-[13px] leading-snug">{conclusion.texto}</p>
              </div>
            </div>
          )}
          {foco === "clientes" && <p className="cj-suave text-[12.5px] font-semibold">Turnos cancelados</p>}
          <div className="space-y-5">
            {filas.map(({ k, icono, label, g }) => {
              const m = medida(foco, g!);
              const conVar = g!.suficiente && m.var != null && Number.isFinite(m.var);
              const v = conVar ? m.var! : 0;
              const igual = conVar && Math.abs(v) < 0.03;
              return (
                <div key={k}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="cj-texto min-w-0 text-[15px] font-semibold">
                      <span className="mr-1.5">{icono}</span>
                      {label}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 whitespace-nowrap tabular-nums",
                        !g!.suficiente ? "cj-suave text-[13px]" : conVar ? cn("text-[15px] font-bold", igual ? "cj-suave" : v > 0 ? "cj-verde" : "cj-rojo") : "cj-texto text-[15px] font-bold",
                      )}
                    >
                      {!g!.suficiente ? "Datos insuficientes" : conVar ? (igual ? "Igual" : `${v > 0 ? "+" : "−"}${pct(Math.abs(v))}`) : m.texto}
                    </span>
                  </div>
                  {g!.suficiente &&
                    (conVar ? (
                      // Barra desde el centro: a la derecha (verde) más que lo habitual, a la izquierda (roja) menos.
                      <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-violet-500/15">
                        <div className="absolute inset-y-0 left-1/2 w-px bg-violet-500/40" />
                        <div
                          className={cn("absolute inset-y-0 rounded-full", v >= 0 ? "left-1/2 bg-emerald-500" : "right-1/2 bg-rose-500")}
                          style={{ width: `${Math.min(50, (Math.abs(v) / maxVar) * 50)}%` }}
                        />
                      </div>
                    ) : (
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-violet-500/15">
                        <div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(0, Math.min(100, ((m.valor ?? 0) / max) * 100))}%` }} />
                      </div>
                    ))}
                  {g!.suficiente && (
                    <dl className="mt-2 space-y-1 text-sm">
                      {m.datos.map((x) => (
                        <div key={x.etiqueta} className="flex items-baseline justify-between gap-3">
                          <dt className="cj-suave">{x.etiqueta}</dt>
                          <dd className={cn("text-right font-bold tabular-nums", x.tono === "verde" ? "cj-verde" : x.tono === "rojo" ? "cj-rojo" : "cj-texto")}>{x.valor}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="cj-suave mt-1.5 flex items-center justify-between gap-2 text-[12.5px] leading-snug">
                    <span>
                      {g!.horas} {g!.horas === 1 ? "hora" : "horas"} · {g!.dias} {g!.dias === 1 ? "día" : "días"}
                    </span>
                    {g!.suficiente && muestraLimitada(g!) && (
                      <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-amber-300 [html.modo-claro_&]:text-amber-700">
                        Muestra limitada
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <ComoSeCalcula>
            {foco === "clientes" ? (
              <p>Turnos cancelados sobre el total de turnos de esas horas; también, los que no asistieron y los reservados el mismo día.</p>
            ) : (
              <>
                <p>
                  El porcentaje compara {foco === "facturacion" ? "lo cobrado" : "los servicios cobrados"} en esas horas con lo habitual: el mismo día de la semana y
                  horario en las semanas cercanas. La diferencia estimada es esa misma comparación en {foco === "facturacion" ? "plata" : "cantidad de servicios"}, solo
                  en las horas que se pueden comparar.
                </p>
                <p className="cj-texto font-semibold">La diferencia no significa que el clima la haya causado: también influyen las promociones, los feriados cercanos o el equipo disponible.</p>
              </>
            )}
            <p>Solo cuentan las horas dentro del horario de atención, sin feriados ni días excepcionales.</p>
            <p>
              El clima es el observado en el aeropuerto o la estación más cercana
              {cal && cal.horas > 0 ? ` (${Math.round((cal.observadas / cal.horas) * 100)}% de las horas)` : ""}. Hacen falta al menos 12 horas en 3 días para mostrar un
              resultado; con menos de 30 horas o 7 días se marca «Muestra limitada». Se recalcula cada noche.
            </p>
          </ComoSeCalcula>
        </>
      )}
    </div>
  );
}
