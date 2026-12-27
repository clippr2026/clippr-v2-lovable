import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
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
};
type Dato = { etiqueta: string; valor: string };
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

/** Primer y último día del mes que se está mirando: la sección muestra solo ese mes, como el resto del detalle. */
function limitesMes(monthKey: string): [string, string] {
  const [y, m] = monthKey.split("-").map(Number);
  const desde = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [desde, hasta];
}

/** Qué se mira en cada detalle: un solo número por detalle (sin mezclar). En Facturación y Ventas, el promedio por
 * hora y, como comparación, cuánto varía contra lo habitual. */
function medida(foco: FocoClima, g: Grupo): { valor: string; etiqueta: string; var: number | null; datos: Dato[] } {
  if (foco === "facturacion")
    return { valor: g.facturacion_hora != null ? money(g.facturacion_hora) : "—", etiqueta: "Promedio por hora", var: g.var_facturacion, datos: [] };
  if (foco === "ventas") return { valor: g.servicios_hora != null ? dec(g.servicios_hora) : "—", etiqueta: "Servicios por hora", var: g.var_servicios, datos: [] };
  return {
    valor: g.tasa_cancelacion != null ? pct(g.tasa_cancelacion) : "—",
    etiqueta: "Turnos cancelados",
    var: null,
    datos: [
      { etiqueta: "No asistieron", valor: g.tasa_inasistencia != null ? pct(g.tasa_inasistencia) : "—" },
      { etiqueta: "Reservas del mismo día", valor: g.tasa_mismo_dia != null ? pct(g.tasa_mismo_dia) : "—" },
    ],
  };
}

// Calidad de la muestra, con un solo aviso por clima. Sin la muestra mínima (12 horas en 3 días) no se
// muestra la variación: una sola venta la cambiaría mucho y engañaría.
const avisoMuestra = (g: Grupo): string | null => (!g.suficiente ? "Pocas horas para comparar" : g.horas < 30 || g.dias < 7 ? "Pocas horas" : null);

/** «1 al 26 de diciembre de 2026» (siempre dentro de un mismo mes). */
const rangoDelMes = (desde: string, hasta: string) => {
  const [a, b] = [new Date(`${desde}T12:00:00`), new Date(`${hasta}T12:00:00`)];
  const mes = `${b.toLocaleDateString("es-AR", { month: "long" })} de ${b.getFullYear()}`;
  return desde === hasta ? `${b.getDate()} de ${mes}` : `${a.getDate()} al ${b.getDate()} de ${mes}`;
};

function Aviso({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-amber-300 [html.modo-claro_&]:text-amber-700">{children}</span>;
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
  const [eje, setEje] = React.useState<"clima" | "temp">("clima");
  const [desde, hasta] = limitesMes(monthKey);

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
  const cal = q.data?.calidad;
  return (
    <div className="space-y-3">
      <Chips value={eje} onChange={setEje} opciones={[["clima", "Clima"], ["temp", "Temperatura"]]} />
      {q.isLoading ? (
        <p className="cj-suave text-sm">Calculando…</p>
      ) : q.isError || !q.data ? (
        <p className="cj-suave text-sm">No se pudo cargar el análisis por clima.</p>
      ) : filas.length === 0 ? (
        <p className="cj-suave text-sm">Todavía no hay horas de atención con clima registrado en este mes.</p>
      ) : (
        <>
          {cal?.desde && cal.hasta && (
            <p className="cj-suave text-[13px]">{rangoDelMes(cal.desde, cal.hasta)}</p>
          )}
          <div className="space-y-2.5">
            {filas.map(({ k, icono, label, g }) => {
              const m = medida(foco, g!);
              const aviso = avisoMuestra(g!);
              const v = g!.suficiente && m.var != null && Number.isFinite(m.var) ? m.var : null;
              const igual = v != null && Math.abs(v) < 0.05;
              return (
                <div key={k} className="rounded-2xl border border-violet-500/15 px-3.5 py-3">
                  <p className="cj-texto text-[14.5px] font-semibold">
                    <span className="mr-1.5">{icono}</span>
                    {label}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <p className="cj-texto text-[22px] font-bold leading-tight tabular-nums">{m.valor}</p>
                      <p className="cj-suave whitespace-nowrap text-[12.5px]">{m.etiqueta}</p>
                    </div>
                    {v != null && (
                      <div className="shrink-0 text-right">
                        {/* En palabras; el porcentaje acompaña. Con pocas horas va en gris: orienta, pero no es firme. */}
                        <p className={cn("text-[14px] font-bold leading-tight", igual || aviso ? "cj-suave" : v > 0 ? "cj-verde" : "cj-rojo")}>
                          {igual ? "Casi igual que siempre" : v > 0 ? "Más que siempre" : "Menos que siempre"}
                        </p>
                        {!igual && <p className="cj-suave text-[12.5px] tabular-nums">{`${v > 0 ? "+" : "−"}${pct(Math.abs(v))}`}</p>}
                      </div>
                    )}
                  </div>
                  {m.datos.length > 0 && (
                    <dl className="mt-2 space-y-0.5 text-[13px]">
                      {m.datos.map((x) => (
                        <div key={x.etiqueta} className="flex items-baseline justify-between gap-3">
                          <dt className="cj-suave">{x.etiqueta}</dt>
                          <dd className="cj-texto text-right font-semibold tabular-nums">{x.valor}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="cj-suave mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t border-violet-500/10 pt-2 text-[12.5px]">
                    <span className="whitespace-nowrap">
                      {g!.horas} {g!.horas === 1 ? "hora" : "horas"} · {g!.dias} {g!.dias === 1 ? "día" : "días"}
                    </span>
                    {aviso && <Aviso>{aviso}</Aviso>}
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
                  «Siempre» es lo que {foco === "facturacion" ? "se cobra" : "se atiende"} normalmente ese mismo día de la semana y a esa misma hora, en las semanas
                  cercanas. Cada clima se compara con sus propios horarios, no con los otros climas. Con menos de 5% de diferencia dice «Casi igual que siempre».
                </p>
                <p className="cj-texto font-semibold">El porcentaje no significa que el clima sea la causa: también influyen las promociones, el equipo disponible o el crecimiento del negocio.</p>
              </>
            )}
            <p>Solo cuentan las horas dentro del horario de atención, sin feriados ni días excepcionales.</p>
            <p>
              El clima es el observado en el aeropuerto o la estación más cercana
              {cal && cal.horas > 0 ? ` (${Math.round((cal.observadas / cal.horas) * 100)}% de las horas)` : ""}. Con menos de 12 horas o 3 días dice
              «Pocas horas para comparar», porque una sola venta podría cambiar mucho el resultado; con menos de 30 horas o 7 días, «Pocas horas». Se recalcula cada noche.
            </p>
          </ComoSeCalcula>
        </>
      )}
    </div>
  );
}
