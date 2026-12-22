import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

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
};
type Impacto = {
  grupos: Grupo[];
  calidad: { horas: number; observadas: number; estimadas: number; sin_dato: number; desde: string | null; hasta: string | null };
  calculado: string | null;
};

const CLIMA: Array<[string, string, string]> = [
  ["soleado", "☀️", "Soleado"],
  ["parcial", "⛅", "Parcialmente nublado"],
  ["nublado", "☁️", "Nublado"],
  ["lluvia_leve", "🌦️", "Lluvia leve o llovizna"],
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

/** Qué se mira en cada detalle: valor principal, su variación contra lo habitual y el texto secundario. */
function medida(foco: FocoClima, g: Grupo) {
  if (foco === "facturacion")
    return {
      valor: g.facturacion_hora,
      texto: g.facturacion_hora != null ? `${money(g.facturacion_hora)} por hora` : "—",
      var: g.var_facturacion,
      sub: `Ocupación ${g.ocup_real != null ? pct(g.ocup_real) : "—"}`,
      nombre: "la facturación por hora fue",
    };
  if (foco === "ventas")
    return {
      valor: g.servicios_hora,
      texto: g.servicios_hora != null ? `${dec(g.servicios_hora)} servicios por hora` : "—",
      var: g.var_servicios,
      sub: `Ocupación agendada ${g.ocup_agendada != null ? pct(g.ocup_agendada) : "—"} · real ${g.ocup_real != null ? pct(g.ocup_real) : "—"}`,
      nombre: "los servicios por hora fueron",
    };
  return {
    valor: g.tasa_cancelacion,
    texto: g.tasa_cancelacion != null ? `${pct(g.tasa_cancelacion)} cancelados` : "—",
    var: null,
    sub: `No asistieron ${g.tasa_inasistencia != null ? pct(g.tasa_inasistencia) : "—"} · reservas del mismo día ${g.tasa_mismo_dia != null ? pct(g.tasa_mismo_dia) : "—"}`,
    nombre: "las cancelaciones fueron",
  };
}

function Variacion({ v }: { v: number | null }) {
  if (v == null || !Number.isFinite(v)) return null;
  if (Math.abs(v) < 0.03) return <span className="cj-suave">igual que lo habitual</span>;
  return (
    <span className={cn("font-semibold", v > 0 ? "cj-verde" : "cj-rojo")}>
      {v > 0 ? "+" : "−"}
      {pct(Math.abs(v))} vs. lo habitual
    </span>
  );
}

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

  // Conclusión: el clima con la diferencia más marcada (solo con datos suficientes).
  const conclusion = React.useMemo(() => {
    if (foco === "clientes") {
      // Tasa general del período: cancelados sobre turnos de todas las horas (cada hora está una sola vez por eje).
      const reservas = grupos.reduce((s, g) => s + (g.tasa_cancelacion ? g.cancelaciones / g.tasa_cancelacion : 0), 0);
      const base = reservas > 0 ? grupos.reduce((s, g) => s + g.cancelaciones, 0) / reservas : 0;
      const peor = validas.filter((f) => (f.g!.tasa_cancelacion ?? 0) > base * 1.25).sort((a, b) => (b.g!.tasa_cancelacion ?? 0) - (a.g!.tasa_cancelacion ?? 0))[0];
      return peor ? `Con ${peor.label.toLowerCase()} se cancelaron más turnos que en el resto (${pct(peor.g!.tasa_cancelacion ?? 0)} contra ${pct(base)}).` : null;
    }
    const top = validas
      .map((f) => ({ f, v: medida(foco, f.g!).var }))
      .filter((x) => x.v != null && Math.abs(x.v) >= 0.1)
      .sort((a, b) => Math.abs(b.v!) - Math.abs(a.v!))[0];
    if (!top) return null;
    return `Con ${top.f.label.toLowerCase()}, ${medida(foco, top.f.g!).nombre} ${pct(Math.abs(top.v!))} ${top.v! > 0 ? "mayor" : "menor"}${foco === "ventas" ? "es" : ""} que lo habitual para esos días y horarios.`;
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
          {conclusion && <p className="cj-texto text-[13.5px] font-semibold leading-snug">{conclusion}</p>}
          <div className="space-y-3.5">
            {filas.map(({ k, icono, label, g }) => {
              const m = medida(foco, g!);
              return (
                <div key={k}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="cj-texto min-w-0 text-sm font-semibold">
                      <span className="mr-1">{icono}</span>
                      {label}
                    </span>
                    <span className={cn("shrink-0 text-sm font-semibold tabular-nums", g!.suficiente ? "cj-texto" : "cj-suave")}>
                      {g!.suficiente ? m.texto : "Datos insuficientes"}
                    </span>
                  </div>
                  {g!.suficiente && (
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-violet-500/15">
                      <div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(0, Math.min(100, ((m.valor ?? 0) / max) * 100))}%` }} />
                    </div>
                  )}
                  <div className="cj-suave mt-1 flex flex-wrap gap-x-2 text-[12.5px] leading-snug">
                    {g!.suficiente && <span>{m.sub}</span>}
                    {g!.suficiente && <Variacion v={m.var} />}
                    <span>
                      {g!.horas} {g!.horas === 1 ? "hora" : "horas"} · {g!.dias} {g!.dias === 1 ? "día" : "días"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="cj-suave text-[12px] leading-snug">
            Solo horas dentro del horario de atención, sin feriados ni días excepcionales. «Lo habitual» es el mismo día de la semana y horario en las
            semanas cercanas. Clima observado en la estación más cercana{cal && cal.horas > 0 ? ` (${Math.round((cal.observadas / cal.horas) * 100)}% de las horas)` : ""}
            ; se necesitan al menos 12 horas en 3 días distintos para mostrar un resultado.
          </p>
        </>
      )}
    </div>
  );
}
