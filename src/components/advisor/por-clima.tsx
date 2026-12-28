import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Thermometer, ThermometerSnowflake, ThermometerSun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { ComoSeCalcula } from "@/components/advisor/como-se-calcula";
import type { PasoRecorrido } from "@/components/ui/recorrido";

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
  /** Horas que se pudieron comparar contra lo habitual (las que tienen al menos dos horas equivalentes). */
  horas_ref: number;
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

const CLIMA: Array<[string, React.ReactNode, string]> = [
  ["soleado", "☀️", "Soleado"],
  ["parcial", "⛅", "Parcialmente nublado"],
  ["nublado", "☁️", "Nublado"],
  ["lluvia_leve", "🌦️", "Lluvia leve"],
  ["lluvia_moderada", "🌧️", "Lluvia moderada"],
  ["lluvia_fuerte", "🌧️", "Lluvia fuerte"],
  ["tormenta", "⛈️", "Tormenta"],
];
const termometro = (Icono: typeof Thermometer) => <Icono className="cj-violeta inline size-4 align-[-2px]" />;
const TEMP: Array<[string, React.ReactNode, string]> = [
  ["menos_15", termometro(ThermometerSnowflake), "Menos de 15°"],
  ["15_22", termometro(Thermometer), "De 15° a 22°"],
  ["22_28", termometro(Thermometer), "De 22° a 28°"],
  ["mas_28", termometro(ThermometerSun), "Más de 28°"],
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
    return { valor: g.facturacion_hora != null ? money(g.facturacion_hora) : "—", etiqueta: "Facturación promedio por hora", var: g.var_facturacion, datos: [] };
  if (foco === "ventas") return { valor: g.servicios_hora != null ? dec(g.servicios_hora) : "—", etiqueta: "Promedio de servicios por hora", var: g.var_servicios, datos: [] };
  return {
    valor: g.tasa_cancelacion != null ? pct(g.tasa_cancelacion) : "—",
    etiqueta: "Turnos cancelados",
    var: null,
    datos: [
      { etiqueta: "Turnos analizados", valor: turnosDe(g) != null ? turnosDe(g)!.toLocaleString("es-AR") : "—" },
      { etiqueta: "Cancelaciones", valor: g.cancelaciones.toLocaleString("es-AR") },
      { etiqueta: "No asistieron", valor: g.tasa_inasistencia != null ? pct(g.tasa_inasistencia) : "—" },
      { etiqueta: "Reservas del mismo día", valor: g.tasa_mismo_dia != null ? pct(g.tasa_mismo_dia) : "—" },
    ],
  };
}

/** Cuántas horas sostienen lo que se muestra: en Facturación y Ventas, solo las que se pudieron comparar. */
const horasDeMuestra = (foco: FocoClima, g: Grupo) => (foco === "clientes" ? g.horas : g.horas_ref);
/** Sin 12 horas comparables no hay porcentaje, aunque el grupo tenga muchas más horas registradas. */
const conMuestra = (foco: FocoClima, g: Grupo): Grupo => ({ ...g, suficiente: g.suficiente && horasDeMuestra(foco, g) >= 12 });

// Calidad de la muestra, con un solo aviso por clima. Sin la muestra mínima (12 horas en 3 días) no se
// muestra la variación: una sola venta la cambiaría mucho y engañaría.
const avisoMuestra = (foco: FocoClima, g: Grupo): string | null =>
  !g.suficiente ? "Datos insuficientes" : horasDeMuestra(foco, g) < 30 || g.dias < 7 ? "Datos limitados" : null;

const CUANDO: Record<string, string> = {
  soleado: "Durante las horas soleadas",
  parcial: "Durante las horas parcialmente nubladas",
  nublado: "Durante las horas nubladas",
  lluvia_leve: "Durante las horas con lluvia leve",
  lluvia_moderada: "Durante las horas con lluvia moderada",
  lluvia_fuerte: "Durante las horas con lluvia fuerte",
  tormenta: "Durante las horas con tormenta",
  menos_15: "Durante las horas con menos de 15°",
  "15_22": "Durante las horas de 15° a 22°",
  "22_28": "Durante las horas de 22° a 28°",
  mas_28: "Durante las horas con más de 28°",
};
const esLluvia = (clave: string) => clave.startsWith("lluvia") || clave === "tormenta";

/** Turnos (atendidos o no, más cancelados) detrás de los porcentajes. La base devuelve las cantidades y las tasas,
 * no el total: sale de la tasa con la cantidad más grande. null si todas las cantidades son cero. */
function turnosDe(g: Grupo): number | null {
  const pares: Array<[number, number | null]> = [
    [g.mismo_dia, g.tasa_mismo_dia],
    [g.cancelaciones, g.tasa_cancelacion],
  ];
  const [n, tasa] = pares.sort((a, b) => b[0] - a[0])[0];
  return n > 0 && tasa ? Math.round(n / tasa) : null;
}

/** En Clientes: en qué clima se canceló más y en cuál menos, solo con muestra suficiente. */
function resumenTurnos(eje: "clima" | "temp", grupos: Grupo[]): string {
  const validos = grupos.filter((g) => g.suficiente && g.tasa_cancelacion != null).sort((a, b) => b.tasa_cancelacion! - a.tasa_cancelacion!);
  if (validos.length === 0) return "Todavía no hay suficientes datos para sacar conclusiones.";
  const frase = (g: Grupo) => `${CUANDO[g.clave].toLowerCase()} se canceló el ${pct(g.tasa_cancelacion!)} de los turnos${avisoMuestra("clientes", g) ? " (con datos limitados)" : ""}`;
  const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const alto = validos[0];
  const bajo = validos[validos.length - 1];
  const partes = [alto === bajo ? `${mayuscula(frase(alto))}.` : `${mayuscula(frase(alto))}, y ${frase(bajo)}.`];
  if (eje === "clima" && !validos.some((g) => esLluvia(g.clave))) partes.push("Todavía no hay suficientes datos sobre los días de lluvia.");
  return partes.join(" ");
}

/** Resumen en palabras: el clima con más horas que se puede comparar y, si de la lluvia no alcanza, se dice.
 * En Clientes no hay comparación contra lo habitual: compara las cancelaciones entre sí. */
function resumen(foco: FocoClima, eje: "clima" | "temp", grupos: Grupo[]): string | null {
  if (grupos.length === 0) return null;
  if (foco === "clientes") return resumenTurnos(eje, grupos);
  const tema = foco === "facturacion" ? "la facturación" : "la cantidad de servicios";
  const comparables = grupos.filter((g) => g.suficiente && medida(foco, g).var != null).sort((a, b) => b.horas - a.horas);
  const frase = (g: Grupo) => {
    const v = medida(foco, g).var!;
    const cuanto =
      Math.abs(v) < 0.05
        ? foco === "facturacion" ? "facturó dentro de lo habitual" : "hizo una cantidad de servicios dentro de lo habitual"
        : foco === "facturacion"
          ? `facturó un ${pct(Math.abs(v))} ${v > 0 ? "más" : "menos"} de lo habitual`
          : `hizo un ${pct(Math.abs(v))} ${v > 0 ? "más" : "menos"} de servicios de lo habitual`;
    return `${CUANDO[g.clave]}, tu negocio ${cuanto}${avisoMuestra(foco, g) ? " (con datos limitados)" : ""}.`;
  };
  if (comparables.length === 0) return "Todavía no hay suficientes datos para comparar con lo habitual.";
  if (eje === "temp") return frase(comparables[0]);
  const seco = comparables.find((g) => !esLluvia(g.clave));
  const lluvia = comparables.find((g) => esLluvia(g.clave));
  return [seco && frase(seco), lluvia ? frase(lluvia) : `Todavía no hay suficientes datos para saber cómo se comporta ${tema} durante la lluvia.`]
    .filter(Boolean)
    .join(" ");
}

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
  const grupos = (q.data?.grupos ?? []).filter((g) => g.eje === eje).map((g) => conMuestra(foco, g));
  const filas = lista.map(([k, icono, label]) => ({ k, icono, label, g: grupos.find((x) => x.clave === k) })).filter((f) => f.g);
  const cal = q.data?.calidad;
  const analisis = resumen(foco, eje, filas.map((f) => f.g!));

  // «¿Cómo se calcula?»: se ilumina un clima de ejemplo (el que tiene más horas) y, si hay, uno con aviso.
  const ejemplo = [...filas].sort((a, b) => b.g!.horas - a.g!.horas)[0];
  const conAviso = filas.find((f) => f.k !== ejemplo?.k && avisoMuestra(foco, f.g!));
  const este = eje === "clima" ? "este clima" : "esta temperatura";
  const cuanto = (g: Grupo) => `${g.horas} ${g.horas === 1 ? "hora" : "horas"}`;
  const enDias = (g: Grupo) => `${cuanto(g)} en ${g.dias} ${g.dias === 1 ? "día" : "días"}`;
  const pasos: PasoRecorrido[] = !ejemplo
    ? []
    : [
        {
          clave: "clima",
          titulo: ejemplo.label,
          texto:
            foco === "clientes"
              ? `De los turnos en las horas con ${este}, se canceló el ${medida(foco, ejemplo.g!).valor}. Fueron ${enDias(ejemplo.g!)}.`
              : `En las horas con ${este} ${foco === "facturacion" ? "se cobraron" : "se hicieron"}, en promedio, ${medida(foco, ejemplo.g!).valor} ${foco === "facturacion" ? "" : "servicios "}por hora. Fueron ${enDias(ejemplo.g!)}.`,
        },
        {
          clave: "siempre",
          titulo: "¿Qué es «lo habitual»?",
          texto: `Lo que ${foco === "facturacion" ? "cobrás" : "atendés"} normalmente ese mismo día y a esa misma hora, en las 4 semanas anteriores y posteriores.`,
          ejemplo: `un martes a las 15 con ${este} se compara con otros martes a las 15.`,
          nota: `Que dé más o menos no quiere decir que sea por ${eje === "clima" ? "el clima" : "la temperatura"}.`,
        },
        ...(conAviso
          ? [
              {
                clave: "aviso",
                titulo: avisoMuestra(foco, conAviso.g!)!,
                texto: `Hubo solo ${horasDeMuestra(foco, conAviso.g!)} ${foco === "clientes" ? "horas" : "horas comparables"} con ${este}. Con tan poco, ${foco === "clientes" ? "un solo turno" : "una sola venta"} cambia el resultado, por eso ${
                  conAviso.g!.suficiente || foco === "clientes" ? "tomalo solo como orientación" : "no se compara"
                }.`,
              },
            ]
          : []),
      ];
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
          {analisis && (
            <div className="rounded-2xl bg-violet-500/10 px-3.5 py-3">
              <p className="cj-texto text-[14px] font-bold">Análisis del clima</p>
              <p className="cj-suave mt-1 text-[13.5px] leading-snug">{analisis}</p>
            </div>
          )}
          <ComoSeCalcula pasos={pasos}>
          <div className="space-y-2">
            {filas.map(({ k, icono, label, g }) => {
              const m = medida(foco, g!);
              const aviso = avisoMuestra(foco, g!);
              const v = g!.suficiente && m.var != null && Number.isFinite(m.var) ? m.var : null;
              const igual = v != null && Math.abs(v) < 0.05;
              const color =
                v == null || igual || aviso
                  ? { texto: "cj-suave", fondo: "bg-violet-500/10" }
                  : v > 0
                    ? { texto: "cj-verde", fondo: "bg-emerald-500/15" }
                    : { texto: "cj-rojo", fondo: "bg-red-500/15" };
              return (
                <div key={k} data-guia={k === ejemplo?.k ? "clima" : k === conAviso?.k ? "aviso" : undefined} className="rounded-2xl border border-violet-500/15 px-3.5 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="cj-texto min-w-0 text-[14.5px] font-semibold">
                      <span className="mr-1.5">{icono}</span>
                      {label}
                    </p>
                    {!g!.suficiente ? (
                      <Aviso>{aviso}</Aviso>
                    ) : v != null ? (
                      // Con datos limitados va en gris: orienta, pero no es firme.
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[12.5px] font-bold tabular-nums", color.fondo, color.texto)}>
                        {`${v > 0 ? "+" : v < 0 ? "−" : ""}${pct(Math.abs(v))}`}
                      </span>
                    ) : null}
                  </div>
                  <p className="cj-texto mt-0.5 text-[20px] font-bold leading-tight tabular-nums">{m.valor}</p>
                  <p className="cj-suave text-[12.5px]">{m.etiqueta}</p>
                  {v != null && (
                    <p data-guia={k === ejemplo?.k ? "siempre" : undefined} className={cn("mt-0.5 text-[13.5px] font-bold leading-tight", color.texto)}>
                      {igual ? "Dentro de lo habitual" : v > 0 ? "Por encima de lo habitual" : "Por debajo de lo habitual"}
                    </p>
                  )}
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
                  <div className="cj-suave mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-violet-500/10 pt-1.5 text-[12px]">
                    <span>
                      {g!.horas} {g!.horas === 1 ? "hora registrada" : "horas registradas"} · {g!.dias} {g!.dias === 1 ? "día" : "días"}
                      {foco !== "clientes" && aviso && g!.horas_ref < g!.horas && ` · ${g!.horas_ref} comparables`}
                    </span>
                    {g!.suficiente && aviso && <Aviso>{aviso}</Aviso>}
                  </div>
                </div>
              );
            })}
          </div>
          </ComoSeCalcula>
        </>
      )}
    </div>
  );
}
