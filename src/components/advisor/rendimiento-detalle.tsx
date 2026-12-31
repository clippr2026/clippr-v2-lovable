import * as React from "react";
import {
  AlignLeft, BarChart3, CalendarCheck, CalendarDays, CalendarRange, ChevronDown, ChevronRight, Clock, CreditCard, Footprints,
  CloudSun, Info, Layers, ListOrdered, Package, Percent, Receipt, RefreshCw, Scissors, Tag, TrendingDown, TrendingUp, Trophy, User,
  UserCheck, UserPlus, Users, Wallet, X, XCircle,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useNombreSucursal } from "@/hooks/use-nombre-sucursal";
import { useClientsData } from "@/hooks/use-clients-data";
import { enfocarPantalla, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { DIAS_PLAZO, DIAS_REGRESO } from "@/lib/estadisticas";
import { monthLabel, variationPct, type MonthlyPerformance } from "@/lib/monthly-performance";
import {
  type ShareRow,
  computeMonthlyDetail,
  fetchMonthlyDetailRaw,
  gastosPorNombre,
  redondearPartes,
  type MonthlyDetail,
} from "@/lib/monthly-detail";
import { useRegresoNuevos } from "@/components/clientes/grupo-cliente";
import { textoRegreso } from "@/lib/clientes-explicacion";
import { methodLabel } from "@/lib/monthly-performance-pdf";
import { PorClima } from "@/components/advisor/por-clima";
import { ComoSeCalcula, useGuia } from "@/components/advisor/como-se-calcula";
import type { PasoRecorrido } from "@/components/ui/recorrido";

export type DetalleKind = "facturacion" | "gastos" | "profesionales" | "ventas" | "ticket" | "clientes";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-AR")}`;
const pct1 = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;
// Participación: un decimal solo cuando hace falta (12%, 0,3%); algo chico nunca se muestra como 0%.
export const pctParte = (n: number) => {
  if (n > 0 && n < 0.05) return "menos de 0,1%";
  return pct1(n).replace(",0%", "%");
};
const int = (n: number) => Math.round(n).toLocaleString("es-AR");
const dateLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

const TITLES: Record<DetalleKind, string> = {
  facturacion: "Ingresos cobrados",
  gastos: "Gastos",
  profesionales: "Comisiones",
  ventas: "Ventas",
  ticket: "Ticket promedio",
  clientes: "Clientes atendidos",
};

// ───────────────────────────── piezas ─────────────────────────────
// Mismo diseño en los seis detalles: fondo sólido, tarjetas principales con ícono violeta y el resto en secciones
// desplegables, cerradas al entrar. Las barras son todas violetas.

type Icono = React.ComponentType<{ className?: string }>;

function Stat({
  label,
  value,
  Icon,
  sub,
  tone,
  info,
}: {
  label: string;
  value: string;
  Icon: Icono;
  sub?: React.ReactNode;
  tone?: "pos" | "neg";
  info?: string;
}) {
  const { raiz, abrir, guia } = useGuia();
  return (
    <div ref={raiz} className="min-w-0">
    {guia}
    <div data-guia="dato" className="cj-tarjeta flex h-full min-w-0 flex-col p-3.5">
      <div className="flex items-center justify-between">
        <Icon className="cj-violeta size-5" />
        {info && (
          <button type="button" aria-label={`Qué es ${label}`} aria-haspopup="dialog" onClick={() => abrir([{ clave: "dato", titulo: label, texto: info }])} className="cj-suave -m-2 p-2">
            <Info className="size-4" />
          </button>
        )}
      </div>
      <div className="cj-suave mt-2 text-[13px] leading-snug">{label}</div>
      <div
        className={cn(
          "mt-0.5 whitespace-nowrap font-display text-[clamp(1.05rem,5.2vw,1.5rem)] font-bold tabular-nums",
          tone === "pos" ? "cj-verde" : tone === "neg" ? "cj-rojo" : "cj-texto",
        )}
      >
        {value}
      </div>
      {sub && <div className="cj-suave mt-0.5 text-[13px] leading-snug">{sub}</div>}
    </div>
    </div>
  );
}

const StatGrid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-2.5">{children}</div>;

export function Seccion({ titulo, Icon, inicial = false, children }: { titulo: string; Icon: Icono; inicial?: boolean; children: React.ReactNode }) {
  const [abierta, setAbierta] = React.useState(inicial);
  return (
    <div className="cj-tarjeta overflow-hidden">
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
        <Icon className="cj-violeta size-5 shrink-0" />
        <span className="cj-texto flex-1 text-[15px] font-semibold leading-tight">{titulo}</span>
        <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", abierta && "rotate-180")} />
      </button>
      {abierta && <div className="cj-linea border-t px-3.5 pb-3.5 pt-3">{children}</div>}
    </div>
  );
}

export const Titulo = ({ children }: { children: React.ReactNode }) => <h3 className="cj-texto pt-2 text-base font-bold">{children}</h3>;
const Nota = ({ children }: { children: React.ReactNode }) => <p className="cj-suave text-[12.5px] leading-snug">{children}</p>;
const Vacio = ({ children }: { children: React.ReactNode }) => <p className="cj-suave text-sm">{children}</p>;

/** Barra violeta de 0 a 1. */
function Barra({ parte }: { parte: number }) {
  return (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-violet-500/10">
      <div className="h-full rounded-full bg-violet-400" style={{ width: `${Math.max(0, Math.min(100, parte * 100))}%` }} />
    </div>
  );
}

type Fila = { label: string; value: number; count?: number; extra?: number; puntual?: boolean };

// Con `total`, la barra es la participación real sobre ese total. Sin `total` (comparar promedios), es relativa al
// valor más alto.
function Bars({
  rows,
  total,
  format = money,
  sub,
  empty = "Sin datos en el mes.",
  tono,
  dinero = format === money,
  suave,
  nota,
  enCurso,
  puntual,
}: {
  rows: Fila[];
  total?: number;
  format?: (n: number) => string;
  sub?: (r: Fila) => string;
  empty?: string;
  tono?: "rojo";
  /** Los valores son importes: se redondean para que sumen el total. */
  dinero?: boolean;
  /** La cantidad a la izquierda y la participación a la derecha, en lugar de juntas. */
  suave?: boolean;
  /** Dato aparte, en su propio renglón (ej. el descuento). */
  nota?: (r: Fila) => React.ReactNode;
  /** Marca la fila del período que todavía no terminó. */
  enCurso?: (r: Fila) => boolean;
  /** Marca el día en que se atendió sin ser un día habitual. */
  puntual?: (r: Fila) => boolean;
}) {
  if (rows.length === 0) return <Vacio>{empty}</Vacio>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const enPesos = total != null ? redondearPartes(rows.map((r) => r.value), total) : null;
  return (
    <div className="space-y-3.5">
      {rows.map((r, i) => {
        const parte = total != null ? (total > 0 ? r.value / total : 0) : r.value / max;
        return (
          <div key={r.label} data-guia={i === 0 ? "fila" : undefined}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="cj-texto min-w-0 text-sm font-semibold">
                {r.label}
                {enCurso?.(r) && <EnCurso />}
                {puntual?.(r) && <Marca>Apertura puntual</Marca>}
              </span>
              <span className={cn("shrink-0 whitespace-nowrap text-sm font-bold tabular-nums", tono === "rojo" && r.value > 0 ? "cj-rojo" : "cj-texto")}>{format(enPesos && dinero ? enPesos[i] : r.value)}</span>
            </div>
            {suave ? (
              <div className="cj-suave flex justify-between gap-3 text-[12.5px]">
                <span>{sub?.(r)}</span>
                <span className="tabular-nums">{total != null ? pctParte(parte * 100) : null}</span>
              </div>
            ) : (sub || total != null) && (
              <div className="cj-suave text-[12.5px]">{[sub?.(r), total != null ? pctParte(parte * 100) : null].filter(Boolean).join(" · ")}</div>
            )}
            {nota?.(r) && <div className="cj-suave text-[12.5px]">{nota(r)}</div>}
            <Barra parte={parte} />
          </div>
        );
      })}
    </div>
  );
}

export const Marca = ({ children, pegada }: { children: React.ReactNode; pegada?: boolean }) => (
  <span className={cn(!pegada && "ml-2", "inline-block whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-amber-300 [html.modo-claro_&]:text-amber-700")}>{children}</span>
);
const EnCurso = () => <Marca>En curso</Marca>;

function KV({ rows }: { rows: Array<[string, React.ReactNode]> }) {
  return (
    <dl className="space-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-3">
          <dt className="cj-suave">{k}</dt>
          <dd className="cj-texto text-right font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// `lowerIsBetter`: en gastos, que baje es bueno (verde). Sin cambio se ve en gris.
function Delta({ cur, prev, lowerIsBetter = false, neutro = false, flecha = false }: { cur: number; prev: number | null; lowerIsBetter?: boolean; neutro?: boolean; flecha?: boolean }) {
  const v = prev != null ? variationPct(cur, prev) : null;
  if (v == null) return null;
  if (Math.abs(v) < 0.05) return <span className="cj-suave">0,0%</span>;
  const good = lowerIsBetter ? v < 0 : v > 0;
  return (
    <span className={cn("font-semibold", neutro ? "cj-suave" : good ? "cj-verde" : "cj-rojo")}>
      {flecha ? (v >= 0 ? "↗ " : "↘ ") : v >= 0 ? "+" : "-"}
      {pct1(Math.abs(v))}
    </span>
  );
}

const SIN_PROFESIONAL = "Sin profesional";

// ───────────────────────────── vistas ─────────────────────────────

/** Indicador secundario del resumen: ícono, nombre, importe y variación. */
function Mini({ Icon, label, value, delta }: { Icon: Icono; label: string; value: string; delta: React.ReactNode }) {
  return (
    <div className="cj-tarjeta min-w-0 p-3.5">
      <Icon className="cj-violeta size-5" />
      <div className="cj-suave mt-2 text-[13px]">{label}</div>
      <div className="cj-texto mt-0.5 whitespace-nowrap font-display text-[clamp(1rem,4.9vw,1.4rem)] font-bold tabular-nums">{value}</div>
      <div className="mt-1 text-sm">{delta}</div>
    </div>
  );
}

const cobros = (n: number | undefined) => (n ? `${int(n)} ${n === 1 ? "cobro" : "cobros"}` : "");

export function FacturacionView({ d, perf, prev, prevDet, monthKey, perfCmp, cmpDet }: ViewProps) {
  const f = d.facturacion;
  // Lo que se compara con el mes anterior: los mismos días en los dos meses (el mes en curso, hasta ayer).
  const c = cmpDet?.facturacion ?? f;
  const productos = f.ventasProductos + f.consumos;
  const dias = f.porDiaSemana.filter((r) => r.total !== 0 && !r.cerrado);
  const q = f.porQuincena.filter((x) => x.estado !== "sin_empezar");
  const variacionQ = q.length === 2 && q[0].promedio > 0 && q[1].promedio > 0 ? variationPct(q[1].promedio, q[0].promedio) : null;
  const variacion = prev ? variationPct((perfCmp ?? perf).facturacion, prev.facturacion) : null;
  // Productos a cuenta ya descontados: completan el total, pero no son un medio de pago, una promoción ni un cobro con fecha.
  const aCuenta =
    f.consumos > 0 ? (
      <div data-guia="cuenta" className="cj-linea mt-4 border-t pt-3">
        <KV rows={[["Productos descontados al liquidar", money(f.consumos)]]} />
      </div>
    ) : null;
  const notaCuenta =
    f.consumos > 0 ? `No incluye ${money(f.consumos)} de productos que retiró el equipo y ya se le descontaron al liquidar: completan el total, pero no son un cobro.` : undefined;
  // «¿Cómo se calcula?»: se ilumina la primera fila de cada lista como ejemplo y se explica con palabras.
  const fila = (rows: Fila[], texto: string, nota?: string): PasoRecorrido[] => (rows[0] ? [{ clave: "fila", titulo: rows[0].label, texto, nota }] : []);
  const promos: Fila[] = [...f.porPromo, { label: "Sin promoción", value: f.sinPromo.facturado, count: f.sinPromo.ventas }];
  const medios: Fila[] = perf.metodos.filter((m) => m.key !== "sena" && m.key !== "sin_cobrar").map((m) => ({ label: methodLabel(m.key), value: m.monto }));
  return (
    <div className="space-y-2.5">
      <div className="cj-tarjeta fact-principal p-4">
        <div className="flex items-center gap-2.5">
          <Wallet className="cj-violeta size-5" />
          <span className="cj-suave text-sm font-medium">Total del mes</span>
        </div>
        <div className="cj-texto mt-1.5 whitespace-nowrap font-display text-[clamp(1.9rem,10vw,2.75rem)] font-bold leading-tight tabular-nums">{money(f.total)}</div>
        {variacion != null && (
          <div className={cn("mt-1 flex items-center gap-1.5 text-[15px] font-semibold", Math.abs(variacion) < 0.05 ? "cj-suave" : variacion > 0 ? "cj-verde" : "cj-rojo")}>
            {variacion >= 0 ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
            {variacion >= 0 ? "+" : "−"}
            {pct1(Math.abs(variacion))} vs. mes anterior
          </div>
        )}
      </div>
      <StatGrid>
        <Mini Icon={Scissors} label="Servicios" value={money(f.ventasServicios)} delta={<Delta cur={c.ventasServicios} prev={prevDet?.facturacion.ventasServicios ?? null} />} />
        <Mini
          Icon={Package}
          label="Productos"
          value={money(productos)}
          delta={<Delta cur={c.ventasProductos + c.consumos} prev={prevDet ? prevDet.facturacion.ventasProductos + prevDet.facturacion.consumos : null} />}
        />
      </StatGrid>
      <div className="cj-tarjeta flex items-center gap-3 p-3.5">
        <Tag className="cj-violeta size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="cj-suave text-[13px]">Descuentos otorgados</div>
          <div className="cj-texto font-display text-xl font-bold tabular-nums">{money(f.descuentoTotal)}</div>
        </div>
        <div className="shrink-0 text-[15px]">
          <Delta cur={c.descuentoTotal} prev={prevDet?.facturacion.descuentoTotal ?? null} neutro />
        </div>
      </div>
      {f.consumosSinDescontar > 0 && (
        <div className="cj-tarjeta px-3.5 py-3">
          <KV rows={[["Productos pendientes de descontar", <span className="cj-amarillo">{money(f.consumosSinDescontar)}</span>]]} />
          <p className="cj-suave mt-1 text-[13px] leading-snug">Los retiró el equipo. No están incluidos en los ingresos cobrados: se suman cuando se les descuentan.</p>
        </div>
      )}

      <Titulo>Detalle de ingresos</Titulo>
      <Seccion titulo="Por servicio" Icon={Scissors}>
        <ComoSeCalcula
          pasos={[
            ...fila(
              f.porServicio,
              "Lo cobrado por este servicio en el mes, con los descuentos ya aplicados. El porcentaje es su parte de los ingresos.",
              "La seña suma en el servicio que se señó, el día en que se acreditó, y no se vuelve a contar cuando se paga el resto.",
            ),
            {
              clave: "aparte",
              titulo: "Lo que va aparte",
              texto: f.senasAparte.length > 0 ? "Las señas retenidas o devueltas van aparte porque no hubo servicio." : "Los productos vendidos completan los ingresos y se ven en «Por producto».",
            },
          ]}
        >
        <p className="cj-suave mb-3 text-[13px]">Participación en el total de ingresos</p>
        <Bars suave rows={f.porServicio} total={f.total} sub={(r) => (r.count ? `${r.count} ${r.count === 1 ? "servicio" : "servicios"}` : "")} />
        {f.senasAparte.length > 0 && (
          <div data-guia="aparte" className="cj-linea mt-4 border-t pt-3">
            <KV rows={f.senasAparte.map((r): [string, React.ReactNode] => [r.label, money(r.value)])} />
          </div>
        )}
        </ComoSeCalcula>
      </Seccion>
      {productos > 0 && (
        <Seccion titulo="Por producto" Icon={Package}>
          <p className="cj-suave mb-3 text-[13px]">Participación en la venta de productos</p>
          <Bars
            suave
            rows={f.porProducto}
            total={f.porProducto.reduce((s, r) => s + r.value, 0)}
            sub={(r) => (r.count ? `${r.count} ${r.count === 1 ? "unidad" : "unidades"}` : "")}
            empty="Sin productos vendidos en el mes."
          />
          {f.consumos > 0 && (
            <div className="cj-linea mt-4 border-t pt-3">
              <KV rows={[["Retirados por el equipo y ya descontados", money(f.consumos)]]} />
            </div>
          )}
        </Seccion>
      )}
      <Seccion titulo="Por profesional" Icon={Users}>
        <ComoSeCalcula
          pasos={fila(f.porProfesional, "Lo cobrado por lo que hizo este profesional en el mes. El porcentaje es su parte de los ingresos.", notaCuenta)}
        >
        <Bars rows={f.porProfesional} total={f.total} sub={(r) => cobros(r.count)} />
        {f.devueltasSinProfesional !== 0 && (
          <div className="cj-linea mt-4 border-t pt-3">
            <KV rows={[["Señas devueltas", money(f.devueltasSinProfesional)]]} />
          </div>
        )}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por promoción" Icon={Tag}>
        <ComoSeCalcula
          pasos={fila(
            promos,
            "Lo cobrado con esta condición. El descuento es el precio de lista menos lo que se cobró. En «Descuentos otorgados» también entra el precio especial por pagar en efectivo, aunque no haya promoción.",
            notaCuenta,
          )}
        >
        <p className="cj-suave mb-3 text-[13px]">Participación en el total de ingresos</p>
        <Bars suave rows={promos} total={f.total} sub={(r) => cobros(r.count)} nota={(r) => (r.extra ? `Descuento otorgado: ${money(r.extra)}` : null)} />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por día de la semana" Icon={CalendarDays}>
        <ComoSeCalcula
          pasos={dias[0]
              ? [
                  { clave: "fila", titulo: dias[0].label, texto: "Todo lo cobrado ese día de la semana en el mes. Se usa la fecha de cada cobro.", nota: notaCuenta },
                  {
                    clave: "promedios",
                    titulo: "Los promedios",
                    texto: "«Ingreso promedio por día» divide el total acumulado por las jornadas trabajadas. «Por profesional y jornada» lo divide por las jornadas en que cada profesional atendió.",
                  },
                ]
              : []}
        >
        {dias.length === 0 ? (
          <Vacio>Sin cobros en el mes.</Vacio>
        ) : (
          <>
            <div className="divide-y divide-violet-500/15">
              {dias.map((r, i) => (
                <div key={r.label} data-guia={i === 0 ? "fila" : undefined} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="cj-texto text-[15px] font-semibold">{r.label}</span>
                    <span className="cj-suave shrink-0 text-[12.5px]">
                      {r.dias} {r.dias === 1 ? "jornada" : "jornadas"}
                    </span>
                  </div>
                  <div data-guia={i === 0 ? "promedios" : undefined}>
                    <p className="cj-texto mt-1 text-[22px] font-bold leading-tight tabular-nums">{money(r.promedio)}</p>
                    <p className="cj-suave text-[12.5px]">Ingreso promedio por día</p>
                    <dl className="mt-2 space-y-0.5 text-[13px]">
                      {[
                        ["Total acumulado", money(r.total)],
                        ["Por profesional y jornada", r.facturaPorBarbero > 0 ? money(r.facturaPorBarbero) : "—"],
                      ].map(([etiqueta, valor]) => (
                        <div key={etiqueta} className="flex items-baseline justify-between gap-3">
                          <dt className="cj-suave">{etiqueta}</dt>
                          <dd className="cj-suave text-right font-semibold tabular-nums">{valor}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por quincena" Icon={CalendarRange}>
        <ComoSeCalcula
          pasos={q[0]
              ? [
                  {
                    clave: "fila",
                    titulo: q[0].label,
                    texto: "Lo cobrado en esos días. Los promedios cuentan solo los días con cobros; por eso se pueden comparar aunque una quincena siga en curso.",
                    nota: notaCuenta,
                  },
                  { clave: "contra", titulo: "Una quincena contra la otra", texto: "Compara el promedio por día de las dos quincenas, no el total." },
                ]
              : []}
        >
        <div className="space-y-5">
          {q.map((x, i) => (
            <div key={x.label} data-guia={i === 0 ? "fila" : undefined}>
              <div className="flex items-center justify-between gap-3">
                <span className="cj-texto flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-semibold">
                  {x.label}
                  {x.estado === "en_curso" && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-amber-300 [html.modo-claro_&]:text-amber-700">En curso</span>
                  )}
                </span>
                <span className="cj-texto text-[15px] font-bold tabular-nums">{money(x.total)}</span>
              </div>
              <Barra parte={x.total / Math.max(1, f.total)} />
              <div className="mt-2">
                <KV
                  rows={[
                    ["Promedio por día", money(x.promedio)],
                    ["Promedio por cobro", money(x.ticket)],
                    [`${cobros(x.ventas) || "Sin cobros"} · ${x.dias} ${x.dias === 1 ? "día" : "días"}`, ""],
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
        {variacionQ != null && (
          <div data-guia="contra" className="cj-linea mt-4 border-t pt-3">
            <KV
              rows={[
                [
                  "2ª quincena vs. 1ª, por día",
                  <span className={Math.abs(variacionQ) < 0.05 ? "cj-suave" : variacionQ > 0 ? "cj-verde" : "cj-rojo"}>
                    {variacionQ >= 0 ? "+" : "−"}
                    {pct1(Math.abs(variacionQ))}
                  </span>,
                ],
              ]}
            />
          </div>
        )}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por franja horaria" Icon={Clock}>
        <ComoSeCalcula
          pasos={fila(f.porFranja, "Lo cobrado en ese horario. Se usa la hora de cada cobro, no la del turno.", notaCuenta)}
        >
        <Bars rows={f.porFranja} total={f.total} sub={(r) => cobros(r.count)} />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por medio de pago" Icon={CreditCard}>
        <ComoSeCalcula
          pasos={[
            ...fila(medios, "Lo que entró por este medio de pago en el mes. El porcentaje es su parte de los ingresos."),
            {
              clave: "cuenta",
              titulo: "Productos descontados al liquidar",
              texto: "Productos que retiró el equipo y ya se le descontaron al liquidar: completan el total, pero no son un cobro.",
            },
          ]}
        >
        <Bars rows={medios} total={f.total} />
        {aCuenta}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por clima" Icon={CloudSun}>
        <PorClima foco="facturacion" monthKey={monthKey} />
      </Seccion>
    </div>
  );
}

const TIPO_GASTO: Record<string, string> = { Fijo: "Gastos fijos", Variable: "Gastos variables", Ocasional: "Gastos ocasionales" };

/** Lo que se gastó en lo mismo en todo el mes anterior. */
function GastoAntes({ ahora, antes, mes }: { ahora: number; antes: number; mes: string }) {
  if (antes <= 0) return <div className="cj-suave mt-1 text-[12.5px]">No figura con este nombre en {mes}</div>;
  return (
    <div className="cj-suave mt-1 text-[12.5px]">
      En {mes}: {money(antes)} · <Delta cur={ahora} prev={antes} lowerIsBetter flecha />
    </div>
  );
}

function GastosView({ d, perf, prev, monthKey, perfCmp, gastosPrev }: ViewProps) {
  const g = d.gastos;
  // Con el mes en curso se compara hasta el último día completo contra los mismos días del mes anterior.
  const parcial = !!perfCmp && perfCmp !== perf;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  const semanaActual = hoy.startsWith(monthKey) ? `Semana ${Math.min(5, Math.ceil(Number(hoy.slice(8, 10)) / 7))} ` : null;
  const gastos = (r: Fila) => `${r.count} ${r.count === 1 ? "gasto" : "gastos"}`;
  const parte = (p: MonthlyPerformance) => (p.facturacion > 0 ? (100 * p.gastosTotal) / p.facturacion : null);
  const [parteAhora, parteAntes] = [parte(perfCmp ?? perf), prev ? parte(prev) : null];
  const puntos = parteAhora != null && parteAntes != null ? parteAhora - parteAntes : null;
  const mesPrevio = prev ? monthLabel(prev.monthKey).toLowerCase().replace(/ \d+$/, "") : "";
  return (
    <div className="space-y-2.5">
      <StatGrid>
        <Stat
          Icon={Wallet}
          label="Gastos del mes"
          value={money(g.total)}
          sub={prev ? <Delta cur={(perfCmp ?? perf).gastosTotal} prev={prev.gastosTotal} lowerIsBetter flecha /> : undefined}
        />
        <Stat
          Icon={Percent}
          label="Gastos sobre ingresos"
          value={g.porcentajeDeFacturacion != null ? pct1(g.porcentajeDeFacturacion) : "—"}
          sub={
            puntos == null ? undefined : (
              <span className={cn("font-semibold", Math.abs(puntos) < 0.05 ? "cj-suave" : puntos > 0 ? "cj-rojo" : "cj-verde")}>
                {Math.abs(puntos) < 0.05 ? "" : puntos > 0 ? "↗ " : "↘ "}
                {Math.abs(puntos).toFixed(1).replace(".", ",")} puntos
              </span>
            )
          }
        />
      </StatGrid>
      <p className="cj-suave px-1 text-[13px] leading-snug">
        {prev ? `Comparado con ${parcial ? "el mismo período del" : "el"} mes anterior. ` : ""}Los gastos no incluyen las comisiones del equipo.
      </p>

      <Titulo>Detalle de gastos</Titulo>
      <Seccion titulo="Por tipo de gasto" Icon={Layers}>
        <ComoSeCalcula
          pasos={
            g.porTipo.length === 0
              ? []
              : [
                  {
                    clave: "fila",
                    titulo: "Los gastos del mes",
                    texto: "Suma los gastos cargados en el mes. Incluye los descontados y los no descontados de caja.",
                    nota: "Las comisiones del equipo no entran acá: se ven en «Comisiones».",
                  },
                ]
          }
        >
          <div className="space-y-4">
            <Bars rows={g.porTipo.map((r) => ({ ...r, label: TIPO_GASTO[r.label] ?? r.label }))} total={g.total} sub={gastos} />
            {g.porCategoria.length > 0 && (
              <>
                <div className="cj-suave text-[12px] font-semibold uppercase tracking-wide">Por categoría</div>
                <Bars rows={g.porCategoria} total={g.total} />
              </>
            )}
          </div>
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Principales gastos" Icon={ListOrdered}>
        {g.mayores.length === 0 ? (
          <Vacio>Sin gastos en el mes.</Vacio>
        ) : (
          <div className="space-y-3.5">
            <p className="cj-suave text-[13px]">{g.mayores.length === 5 ? "Los 5 gastos más grandes del mes" : "Los gastos más grandes del mes"}</p>
            {g.mayores.map((e) => (
              <div key={e.clave}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="cj-texto min-w-0 text-sm font-semibold">{e.name}</span>
                  <span className="cj-texto shrink-0 text-sm font-bold tabular-nums">{money(e.amount)}</span>
                </div>
                <div className="cj-suave text-[12.5px]">
                  {[e.type ? (TIPO_GASTO[e.type] ?? e.type) : null, e.cantidad > 1 ? `${e.cantidad} pagos` : e.date ? dateLabel(e.date) : null, g.total > 0 ? pctParte((e.amount / g.total) * 100) : null].filter(Boolean).join(" · ")}
                </div>
                <Barra parte={g.total > 0 ? e.amount / g.total : 0} />
                {gastosPrev && <GastoAntes ahora={e.amount} antes={gastosPrev.get(e.clave) ?? 0} mes={mesPrevio} />}
              </div>
            ))}
          </div>
        )}
      </Seccion>
      <Seccion titulo="Por semana del mes" Icon={CalendarDays}>
        <Bars rows={g.porSemana} total={g.total} sub={gastos} enCurso={(r) => !!semanaActual && r.label.startsWith(semanaActual)} />
      </Seccion>
      <Seccion titulo="Por medio de pago" Icon={CreditCard}>
        <Bars rows={g.porMedio} total={g.total} />
      </Seccion>
    </div>
  );
}

const tardanzas = (n: number) => `${n} ${n === 1 ? "tardanza" : "tardanzas"}`;
const ausencias = (n: number) => `${n} ${n === 1 ? "ausencia" : "ausencias"}`;

function Integrante({ f, totalComisiones, guia }: { f: MonthlyDetail["profesionales"]["filas"][number]; totalComisiones: number; guia?: string }) {
  const [abierto, setAbierto] = React.useState(false);
  const faltas = [f.tardes ? tardanzas(f.tardes) : null, f.ausencias ? ausencias(f.ausencias) : null].filter(Boolean).join(" · ");
  const parte = totalComisiones > 0 ? f.comision / totalComisiones : 0;
  return (
    <div data-guia={guia} className="cj-linea border-b pb-3 last:border-b-0 last:pb-0">
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)} className="flex min-h-11 w-full items-center gap-2 text-left">
        <span className="cj-texto min-w-0 flex-1 truncate text-[15px] font-semibold">{f.name}</span>
        <span className="cj-texto text-[15px] font-bold tabular-nums">{money(f.comision)}</span>
        <ChevronDown className={cn("cj-suave size-4 shrink-0 transition-transform", abierto && "rotate-180")} />
      </button>
      <div className="cj-suave text-[12.5px]">{pctParte(parte * 100)} del total de comisiones</div>
      <Barra parte={parte} />
      {abierto && (
        <div className="mt-2.5">
          <KV
            rows={[
              ["Ingresos cobrados", money(f.facturacion)],
              ["Comisión efectiva", f.comisionPct != null ? pct1(f.comisionPct) : "—"],
              [`Puntualidad${faltas ? ` · ${faltas}` : ""}`, f.puntualidad === 0 ? (faltas ? "$0" : "Sin faltas") : <span className="cj-rojo">{money(-f.puntualidad)}</span>],
              ["Comisión neta", money(f.pagoNeto)],
              ["Productos retirados", money(f.consumos)],
            ]}
          />
        </div>
      )}
    </div>
  );
}

/** Retiros a cuenta: por producto o por integrante, separando lo ya descontado de lo que falta. */
function Retiros({ p }: { p: MonthlyDetail["profesionales"] }) {
  const [por, setPor] = React.useState<"producto" | "profesional">("producto");
  const retiros = (r: Fila) => `${r.count} ${r.count === 1 ? "retiro" : "retiros"}`;
  if (p.consumosTotal === 0) return <Vacio>Sin retiros en el mes.</Vacio>;
  return (
    <div className="space-y-3">
      <div>
        <div className="cj-suave text-[13px]">Total de productos retirados</div>
        <div className="cj-texto font-display text-xl font-bold tabular-nums">{money(p.consumosTotal)}</div>
        <div className="my-2 flex h-1.5 overflow-hidden rounded-full bg-amber-500" aria-hidden>
          <div className="h-full bg-emerald-500" style={{ width: `${(100 * (p.consumosTotal - p.consumosPendientes)) / p.consumosTotal}%` }} />
        </div>
        <KV
          rows={[
            ["Ya descontados", <span className="cj-verde">{money(p.consumosTotal - p.consumosPendientes)}</span>],
            ["Pendientes de descontar", <span className={p.consumosPendientes > 0 ? "cj-amarillo" : undefined}>{money(p.consumosPendientes)}</span>],
          ]}
        />
      </div>
      <div className="flex gap-1.5">
        {(["producto", "profesional"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={por === k}
            onClick={() => setPor(k)}
            className={cn("rounded-full px-3 py-1 text-[13px] font-semibold ring-1 transition-colors", por === k ? "bg-violet-500 text-white ring-violet-500" : "cj-texto ring-violet-500/30")}
          >
            {k === "producto" ? "Por producto" : "Por profesional"}
          </button>
        ))}
      </div>
      {por === "producto" ? (
        <Bars rows={p.consumosPorProducto} total={p.consumosTotal} sub={retiros} />
      ) : (
        <Bars rows={p.consumosPorProfesional} total={p.consumosTotal} sub={retiros} nota={(r) => (r.extra ? `Pendiente de descontar: ${money(r.extra)}` : "Todo descontado")} />
      )}
    </div>
  );
}

function ProfesionalesView({ d, perf, prev, perfCmp }: ViewProps) {
  const p = d.profesionales;
  const ordenadas = [...p.filas].sort((a, b) => b.comision - a.comision);
  const enPesos = redondearPartes(ordenadas.map((f) => f.comision), p.comisionTotal);
  const porComision = ordenadas.map((f, i) => ({ ...f, comision: enPesos[i], pagoNeto: enPesos[i] - f.puntualidad }));
  const sobreIngresos = (n: number) => (perf.facturacion > 0 ? pct1((100 * n) / perf.facturacion) : "—");
  const conFaltas = porComision.filter((f) => f.tardes || f.ausencias || f.puntualidad !== 0).sort((a, b) => b.puntualidad - a.puntualidad);
  // Las dos comparaciones usan los mismos días y el mismo criterio (todo lo retirado, descontado o no).
  const actual = perfCmp ?? perf;
  const retirado = (m: MonthlyPerformance) => m.consumosProfesionales + m.consumosSinDescontar;
  const vs = perfCmp && perfCmp !== perf ? "vs. mismos días del mes anterior" : "vs. mes anterior";
  const comparacion = (cur: number, antes: number | null) =>
    antes == null ? undefined : (
      <>
        <Delta cur={cur} prev={antes} neutro flecha />
        <span className="block">{vs}</span>
      </>
    );
  return (
    <div className="space-y-2.5">
      <div className="cj-tarjeta px-3.5 py-3">
        <dl className="space-y-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="cj-suave">Comisiones generadas</dt>
            <dd className="cj-texto whitespace-nowrap font-bold tabular-nums">{money(p.comisionTotal)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="cj-suave">
              Descuentos por tardanzas y ausencias
              <span className="block text-[12.5px]">{`${tardanzas(p.tardes)} · ${ausencias(p.ausencias)}`}</span>
            </dt>
            <dd className={cn("whitespace-nowrap font-bold tabular-nums", p.puntualidadTotal > 0 ? "cj-rojo" : "cj-texto")}>
              {p.puntualidadTotal > 0 ? `−${money(p.puntualidadTotal)}` : money(0)}
            </dd>
          </div>
        </dl>
        <div className="cj-linea mt-3 border-t pt-2.5">
          <div className="cj-suave text-[13px]">Comisiones netas del mes</div>
          <div className="cj-violeta whitespace-nowrap font-display text-[1.6rem] font-bold tabular-nums">{money(perf.pagoProfesionales)}</div>
          {prev && (
            <div className="cj-suave text-[12.5px]">
              <Delta cur={actual.pagoProfesionales} prev={prev.pagoProfesionales} neutro flecha /> {vs}
            </div>
          )}
        </div>
      </div>
      <StatGrid>
        <Stat Icon={Package} label="Productos retirados" value={money(p.consumosTotal)} sub={comparacion(retirado(actual), prev ? retirado(prev) : null)} />
        <Stat Icon={Percent} label="Comisiones sobre ingresos" value={sobreIngresos(perf.pagoProfesionales)} sub="Netas, después de los descuentos"
          info={`De cada $100 cobrados, cuánto se lleva el equipo: las comisiones netas divididas por los ingresos cobrados del mes. Es la que se usa para calcular tu ganancia. Antes de los descuentos por tardanzas y ausencias sería ${sobreIngresos(p.comisionTotal)}.`} />
      </StatGrid>

      <Titulo>Detalle de comisiones</Titulo>
      <Seccion titulo="Por profesional" Icon={Users}>
        {porComision.length === 0 ? (
          <Vacio>Sin datos en el mes.</Vacio>
        ) : (
          <ComoSeCalcula
            pasos={[
              {
                clave: "fila",
                titulo: porComision[0].name,
                texto: "La comisión que generó con lo cobrado en el mes, antes de descuentos. El porcentaje es su parte del total de comisiones.",
                nota: "Tocando el nombre se ve el detalle: ingresos, puntualidad y comisión neta.",
              },
            ]}
          >
            <p className="cj-suave mb-3 text-[13px] leading-snug">Participación en el total de comisiones generadas. No es el porcentaje de comisión de cada uno.</p>
            <div className="space-y-3">
              {porComision.map((f, i) => (
                <Integrante key={f.id} f={f} totalComisiones={p.comisionTotal} guia={i === 0 ? "fila" : undefined} />
              ))}
            </div>
          </ComoSeCalcula>
        )}
      </Seccion>
      <Seccion titulo="Descuentos por tardanzas y ausencias" Icon={Clock}>
        <ComoSeCalcula
          pasos={
            conFaltas.length === 0
              ? []
              : [
                  {
                    clave: "fila",
                    titulo: conFaltas[0].name,
                    texto: "Lo descontado por sus tardanzas y ausencias del mes. El porcentaje es su participación en el total de descuentos.",
                    nota: "No es el porcentaje que se le descontó de su comisión.",
                  },
                ]
          }
        >
          {conFaltas.length > 0 && <p className="cj-suave mb-3 text-[13px]">Participación en el total de descuentos</p>}
          <Bars
            rows={conFaltas.map((f) => ({ label: f.name, value: f.puntualidad, count: f.tardes, extra: f.ausencias }))}
            total={p.puntualidadTotal}
            tono="rojo"
            dinero
            format={(n) => money(-n)}
            sub={(r) => `${tardanzas(r.count ?? 0)} · ${ausencias(r.extra ?? 0)}`}
            empty="Sin tardanzas ni ausencias en el mes."
          />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Productos retirados a cuenta" Icon={Package}>
        <ComoSeCalcula
          pasos={
            p.consumosTotal === 0
              ? []
              : [
                  {
                    clave: "retiros",
                    titulo: "Productos retirados",
                    texto: "Lo que el equipo retiró del inventario en el mes, al precio del retiro.",
                    nota: "«Pendientes» son los que todavía no entraron en una liquidación.",
                  },
                ]
          }
        >
          <div data-guia="retiros">
            <Retiros p={p} />
          </div>
        </ComoSeCalcula>
      </Seccion>
    </div>
  );
}

const decimal = (n: number) => n.toFixed(1).replace(".", ",");

/** «¿Cómo se calcula?» de una sección de barras: se ilumina la primera fila. */
const explica = (rows: Fila[], titulo: string, texto: string, nota?: string): PasoRecorrido[] =>
  rows.length === 0 ? [] : [{ clave: "fila", titulo, texto, nota }];

function VentasView({ d, perf, prev, monthKey, perfCmp }: ViewProps) {
  const v = d.ventas;
  const porDia = v.porDiaSemana.filter((r) => r.dias > 0).map((r) => ({ label: r.label, value: r.ventas / r.dias, count: r.dias, puntual: r.excepcional }));
  const registradas = v.total + v.anuladas.count;
  const servicios = v.porServicio.reduce((s, r) => s + r.value, 0);
  const actual = perfCmp ?? perf;
  const vs = perfCmp && perfCmp !== perf ? "vs. mismos días del mes anterior" : "vs. mes anterior";
  const modalidad = [
    { label: "Con turno agendado", value: v.conTurno },
    { label: "Por orden de llegada", value: v.sinTurno },
    ...(v.soloProductos > 0 ? [{ label: "Solo productos, sin turno", value: v.soloProductos }] : []),
  ];
  // Los días más fuertes: el primero, y el segundo si queda casi igual.
  const fuertes = porDia.filter((r) => !r.puntual).sort((a, b) => b.value - a.value);
  const lideres = fuertes.slice(0, fuertes[1] && fuertes[1].value >= fuertes[0].value * 0.95 ? 2 : 1).map((r) => r.label);
  return (
    <div className="space-y-2.5">
      <StatGrid>
        <Stat
          Icon={Receipt}
          label="Ventas realizadas"
          value={int(v.total)}
          sub={
            prev ? (
              <>
                <Delta cur={actual.ventas} prev={prev.ventas} />
                <span className="block">{vs}</span>
              </>
            ) : undefined
          }
        />
        <Stat Icon={BarChart3} label="Promedio diario" value={decimal(v.promedioPorDia)} sub={`ventas por día · ${v.diasTrabajados} ${v.diasTrabajados === 1 ? "día trabajado" : "días trabajados"}`} />
        <Stat Icon={XCircle} label="Ventas anuladas" value={int(v.anuladas.count)} sub={`${money(v.anuladas.monto)} anulados`} />
        <Stat Icon={Percent} label="Tasa de anulación" value={registradas > 0 ? pct1((v.anuladas.count / registradas) * 100) : "—"} sub="Sobre ventas registradas" />
      </StatGrid>

      <Titulo>Detalle de ventas</Titulo>
      <Seccion titulo="Tipo de venta" Icon={CalendarCheck}>
        <ComoSeCalcula pasos={explica(modalidad, "Tipo de venta", "Ventas del mes según si la atención tenía turno en la agenda o fue por orden de llegada.", "Las compras de productos sin servicio se cuentan aparte.")}>
          <Bars rows={modalidad} total={v.total} format={int} />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por servicio" Icon={Scissors}>
        <ComoSeCalcula
          pasos={explica(
            v.porServicio,
            "Cantidad por servicio",
            "Cuántas veces se vendió cada servicio y cuánto sumó. Un combo («Corte + Barba») cuenta como un solo servicio.",
            "Las ventas de solo productos no suman acá, y una venta con dos servicios suma dos. Por eso el total puede no coincidir con las ventas.",
          )}
        >
          <p className="cj-suave mb-3 text-[13px]">Participación en la cantidad de servicios</p>
          <Bars suave rows={v.porServicio} total={servicios} format={int} sub={(r) => money(r.extra ?? 0)} />
          <div className="cj-linea mt-4 border-t pt-3">
            <KV
              rows={[
                ["Servicios realizados", int(servicios)],
                ["Ventas con servicio", int(v.conTurno + v.sinTurno)],
                ["Ventas con un combo", int(v.conCombo)],
                ["Ventas con más de un servicio", int(v.variosServicios)],
                ["Ventas con productos", int(v.conProducto)],
              ]}
            />
          </div>
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por profesional" Icon={Users}>
        <ComoSeCalcula pasos={explica(v.porProfesional, "Ventas por profesional", "Cuántas ventas atendió cada uno y cuánto sumaron.")}>
          <p className="cj-suave mb-3 text-[13px]">Participación en la cantidad de ventas</p>
          <Bars suave rows={v.porProfesional} total={v.total} format={int} sub={(r) => money(r.extra ?? 0)} />
          <div className="cj-linea mt-4 border-t pt-3">
            <KV rows={[["Importe de las ventas", money(v.porProfesional.reduce((s, r) => s + (r.extra ?? 0), 0))], ["Ingresos cobrados", money(perf.facturacion)]]} />
            <p className="cj-suave mt-2 text-[13px] leading-snug">
              Pueden no coincidir: las ventas cuentan lo vendido en el mes, aunque falte cobrar. Los ingresos cuentan lo que entró en el mes, con señas y deudas de antes.
            </p>
          </div>
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por día de la semana" Icon={CalendarDays}>
        <ComoSeCalcula pasos={explica(porDia, "Promedio por jornada", "Las ventas de ese día de la semana divididas por las veces que hubo ventas ese día en el mes.", "«Apertura puntual»: se atendió un día que el local no abre habitualmente. No se compara con los demás.")}>
          <p className="cj-suave mb-3 text-[13px]">Promedio de ventas por jornada</p>
          <Bars rows={porDia} format={decimal} sub={(r) => `${r.count} ${r.count === 1 ? "jornada" : "jornadas"}`} puntual={(r) => !!r.puntual} />
          {lideres.length > 0 && (
            <p className="cj-suave cj-linea mt-4 border-t pt-3 text-[13px]">
              {lideres.length === 2
                ? `${lideres[0]} y ${lideres[1].toLowerCase()} registran el mayor promedio de ventas.`
                : `${lideres[0]} registra el mayor promedio de ventas.`}
            </p>
          )}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por franja horaria" Icon={Clock}>
        <ComoSeCalcula pasos={explica(v.porFranja, "Por franja horaria", "Ventas según la hora del turno; sin turno, la hora de la venta.", "Como las franjas no duran lo mismo, compará las ventas por hora: las del horario de atención divididas por las horas abiertas.")}>
          <Bars
            rows={v.porFranja}
            total={v.total}
            format={int}
            sub={(r) => money(r.extra ?? 0)}
            nota={(r) => {
              const h = v.porFranja.find((x) => x.label === r.label)?.porHora;
              return h != null ? `${decimal(h)} ventas por hora de atención` : null;
            }}
          />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por clima" Icon={CloudSun}>
        <PorClima foco="ventas" monthKey={monthKey} />
      </Seccion>
    </div>
  );
}

const cuantasVentas = (r: Fila) => `${r.count} ${r.count === 1 ? "venta" : "ventas"}`;

/** Dos tickets promedio lado a lado, con la conclusión en palabras. */
function Comparacion({ a, b, sujeto }: { a: Lado; b: Lado; sujeto: string }) {
  const dif = a.ventas > 0 && b.ventas > 0 && b.ticket > 0 ? (a.ticket / b.ticket - 1) * 100 : null;
  const igual = dif != null && Math.abs(dif) < 0.5;
  return (
    <div>
      <div data-guia="fila" className="grid grid-cols-2 gap-3">
        {[a, b].map((x) => (
          <div key={x.label} className="min-w-0">
            <div className="cj-suave text-[12.5px] leading-snug">{x.label}</div>
            <div className="cj-texto mt-1 whitespace-nowrap text-[20px] font-bold tabular-nums">{x.ventas > 0 ? money(x.ticket) : "—"}</div>
            <div className="cj-suave text-[12.5px]">{`${int(x.ventas)} ${x.ventas === 1 ? "venta" : "ventas"}`}</div>
            {pocas(x.ventas)}
          </div>
        ))}
      </div>
      {dif != null && (
        <p className={cn("mt-3 rounded-2xl px-3.5 py-2.5 text-[13.5px] font-semibold", igual || dif < 0 || Math.min(a.ventas, b.ventas) < POCAS_VENTAS ? "cj-texto bg-violet-500/10" : "cj-verde bg-emerald-500/15")}>
          {igual ? `${sujeto} tienen un ticket promedio similar.` : `${sujeto} tienen un ticket promedio ${pct1(Math.abs(dif))} ${dif > 0 ? "superior" : "inferior"}.`}
        </p>
      )}
    </div>
  );
}
type Lado = { label: string; ventas: number; ticket: number };
/** Con menos ventas que esto, un promedio puede cambiar mucho con una sola. */
const POCAS_VENTAS = 10;
const pocas = (ventas: number) => (ventas > 0 && ventas < POCAS_VENTAS ? <Marca pegada>Datos limitados</Marca> : null);

function TicketView({ d, perf, prev, perfCmp }: ViewProps) {
  const t = d.ticket;
  const { activeBranchId } = useAuth();
  const sinProfesional = t.porProfesional.find((r) => r.label === SIN_PROFESIONAL);
  const profesionales = t.porProfesional.filter((r) => r.label !== SIN_PROFESIONAL);
  const actual = perfCmp ?? perf;
  const dias = t.porDiaSemana.filter((r) => r.ventas > 0).map((r) => ({ label: r.label, value: r.ticket, count: r.ventas }));
  const medios = t.porMedio.map((r) => ({ ...r, label: methodLabel(r.label) }));
  const unaVez = "Cada venta se cuenta una sola vez, por su total, aunque se haya pagado con seña o en partes. Las anuladas no entran.";
  return (
    <div className="space-y-2.5">
      <ComoSeCalcula
        pasos={[
          { clave: "tarjetas", titulo: "Ticket promedio", texto: "Lo vendido en el mes dividido la cantidad de ventas.", nota: unaVez },
          { clave: "tarjetas", titulo: "Ticket mediano", texto: "La venta del medio: la mitad fue por ese importe o menos y la otra mitad por ese importe o más." },
          { clave: "tarjetas", titulo: "Servicios y productos", texto: "Promedio de las ventas de solo servicios, y de las que sumaron algún producto al servicio. Las compras de solo productos no entran en ninguna de las dos." },
        ]}
      >
        <div data-guia="tarjetas">
          <StatGrid>
            <Stat
              Icon={BarChart3}
              label="Ticket promedio"
              value={money(t.promedio)}
              sub={
                prev ? (
                  <>
                    <Delta cur={actual.ticket} prev={prev.ticket} />
                    <span className="block">vs. mes anterior</span>
                  </>
                ) : undefined
              }
            />
            <Stat Icon={AlignLeft} label="Ticket mediano" value={money(t.mediana)} sub="La mitad de las ventas fue de este importe o menos" />
            <Stat Icon={Scissors} label="Solo servicios" value={t.soloServicios.ventas > 0 ? money(t.soloServicios.ticket) : "—"} sub={pocas(t.soloServicios.ventas)} />
            <Stat Icon={Package} label="Servicios + productos" value={t.conProductos.ventas > 0 ? money(t.conProductos.ticket) : "—"} sub={pocas(t.conProductos.ventas)} />
          </StatGrid>
        </div>
      </ComoSeCalcula>

      <Titulo>Detalle del ticket promedio</Titulo>
      <Seccion titulo="Por profesional" Icon={Users}>
        <ComoSeCalcula
          pasos={explica(
            profesionales.map((r) => ({ label: r.label, value: r.value })),
            "Comparado con el promedio",
            "El ticket promedio de cada profesional y cuánto queda por encima o por debajo del promedio general.",
            "Un ticket menor no significa un peor desempeño: depende de los servicios y precios de cada profesional.",
          )}
        >
          <p className="cj-suave mb-1 text-[13px] leading-snug">
            {`Ticket promedio ${activeBranchId ? "de la sucursal" : "del negocio"}: `}
            <span className="cj-texto font-semibold">{money(t.promedio)}</span>. El porcentaje compara a cada uno con ese promedio, no con el mes anterior.
          </p>
          <div className="divide-y divide-violet-500/15">
            {profesionales.map((r, i) => {
              const dif = t.promedio > 0 ? (r.value / t.promedio - 1) * 100 : 0;
              return (
                <div key={r.label} data-guia={i === 0 ? "fila" : undefined} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="cj-texto text-sm font-semibold">{r.label}</div>
                    <div className="cj-suave text-[12.5px]">{cuantasVentas(r)}</div>
                    {pocas(r.count ?? 0)}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="cj-texto text-sm font-bold tabular-nums">{money(r.value)}</div>
                    <div className={cn("text-[12.5px] font-semibold tabular-nums", dif >= 0.5 ? "cj-verde" : "cj-suave")}>
                      {Math.abs(dif) < 0.05 ? "0,0%" : `${dif > 0 ? "+" : "−"}${pct1(Math.abs(dif))}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {sinProfesional && (
            <div className="cj-linea border-t pt-3">
              <KV rows={[[`${SIN_PROFESIONAL} · ${cuantasVentas(sinProfesional)}`, money(sinProfesional.value)]]} />
            </div>
          )}
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Modalidad de atención" Icon={CalendarCheck}>
        <ComoSeCalcula pasos={explica([{ label: "", value: 0 }], "Modalidad de atención", "Ticket promedio de las ventas con turno en la agenda y de las atendidas por orden de llegada.", "Que una sea mayor no quiere decir que sea por reservar: también depende de qué servicios se piden con turno. Las compras de solo productos no entran.")}>
          <Comparacion
            a={{ label: "Con turno agendado", ...t.conTurno }}
            b={{ label: "Por orden de llegada", ...t.sinTurno }}
            sujeto="Las ventas con turno agendado"
          />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por promoción" Icon={Tag}>
        <ComoSeCalcula pasos={explica([{ label: "", value: 0 }], "Con y sin promoción", "Ticket promedio de las ventas que tuvieron una promoción aplicada y de las que no.", "El importe es lo que quedó a pagar, con el descuento ya aplicado.")}>
          <Comparacion a={{ label: "Con promoción", ...t.conPromo }} b={{ label: "Sin promoción", ...t.sinPromo }} sujeto="Las ventas con promoción" />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por día de la semana" Icon={CalendarDays}>
        <ComoSeCalcula pasos={explica(dias, "Por día de la semana", "Ticket promedio de las ventas de cada día de la semana.", `Con menos de ${POCAS_VENTAS} ventas dice «Datos limitados».`)}>
          <Bars rows={dias} sub={cuantasVentas} nota={(r) => pocas(r.count ?? 0)} />
        </ComoSeCalcula>
      </Seccion>
      <Seccion titulo="Por medio de pago" Icon={CreditCard}>
        <ComoSeCalcula pasos={explica(medios, "Por medio de pago", "Ticket promedio según el medio con el que quedó registrada la venta.", `Un pago combinado cuenta una sola vez, por el total, en el medio principal de la venta. Con menos de ${POCAS_VENTAS} ventas dice «Datos limitados».`)}>
          <Bars rows={medios} sub={cuantasVentas} nota={(r) => pocas(r.count ?? 0)} />
          <p className="cj-suave mt-3 text-[12.5px]">Los pagos combinados cuentan una vez, en el medio principal.</p>
        </ComoSeCalcula>
      </Seccion>
    </div>
  );
}

// Las clasificaciones en orden de frecuencia (no por cantidad). Los nombres son los que arma el detalle del mes.
const ANTES_DE_FRECUENCIA: Array<[string, string]> = [["Nuevos", "Nuevos"], ["Una visita", "Una visita"], ["Sin visitas", "Sin visitas"], ["Sin clasificar", "Sin clasificar"]];
const FIDELIZADOS: Array<[string, string]> = [
  ["Semanal", "Semanal"], ["2 semanas", "Cada 2 semanas"], ["3 semanas", "Cada 3 semanas"],
  ["Mensual", "Mensual"], ["+1 mes", "Entre 1 y 2 meses"], ["+2 meses", "Más de 2 meses"],
];
const ALEJADOS: Array<[string, string, string]> = [["En riesgo", "En riesgo", "text-amber-300 [html.modo-claro_&]:text-amber-700"], ["Perdidos", "Perdidos", "cj-rojo"]];

function Clasificacion({ rows }: { rows: ShareRow[] }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const valor = (k: string) => rows.find((r) => r.label === k)?.value ?? 0;
  const armar = (lista: Array<[string, string]>) => lista.map(([k, label]) => ({ label, value: valor(k) })).filter((r) => r.value > 0);
  const antes = armar(ANTES_DE_FRECUENCIA);
  const frecuentes = armar(FIDELIZADOS);
  const fidelizados = frecuentes.reduce((s, r) => s + r.value, 0);
  if (total === 0) return <Vacio>Sin clientes con ficha en el mes.</Vacio>;
  return (
    <div className="space-y-3">
      <Bars rows={[...antes, ...frecuentes]} total={total} format={int} />
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-violet-500/10 px-3.5 py-3">
        <div className="min-w-0">
          <div className="cj-violeta text-[14px] font-bold">Total fidelizados</div>
          <div className="cj-suave text-[12.5px]">{`${pct1((fidelizados / total) * 100)} de los clientes identificados`}</div>
        </div>
        <div className="cj-violeta shrink-0 text-[22px] font-bold tabular-nums">{int(fidelizados)}</div>
      </div>
      <div className="cj-linea space-y-1.5 border-t pt-3">
        {ALEJADOS.map(([k, label, color]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 text-sm">
            <span className={cn("font-semibold", color)}>{label}</span>
            <b className="cj-texto tabular-nums">{int(valor(k))}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function TurnosDelMes({ tn }: { tn: MonthlyDetail["clientes"]["turnos"] }) {
  const ambar = "text-amber-300 [html.modo-claro_&]:text-amber-700";
  const otros = tn.agendados - tn.cobrados - tn.sinCerrar - tn.proximos - tn.cancelados - tn.noAsistieron;
  const filas = [
    { label: "Cobrados", n: tn.cobrados, texto: "cj-verde", barra: "bg-emerald-500", tasa: null as number | null },
    { label: "Cancelados", n: tn.cancelados, texto: "cj-rojo", barra: "bg-red-500", tasa: tn.tasaCancelacion },
    { label: "No asistieron", n: tn.noAsistieron, texto: "cj-rojo", barra: "bg-red-800", tasa: tn.tasaNoAsistencia },
    ...(tn.sinCerrar > 0 ? [{ label: "Pasados sin cerrar", n: tn.sinCerrar, texto: ambar, barra: "bg-amber-400", tasa: null }] : []),
    ...(tn.proximos > 0 ? [{ label: "De hoy y próximos", n: tn.proximos, texto: "cj-violeta", barra: "bg-violet-400", tasa: null }] : []),
    ...(otros > 0 ? [{ label: "Otros", n: otros, texto: "cj-suave", barra: "bg-violet-300", tasa: null }] : []),
  ];
  return (
    <div>
      <div className="cj-texto text-[28px] font-bold leading-tight tabular-nums">{int(tn.agendados)}</div>
      <div className="cj-suave text-[12.5px]">Total de turnos agendados, sin contar los bloqueos</div>
      {tn.agendados > 0 && (
        <div className="mt-2.5 flex h-3 gap-1" aria-hidden>
          {filas.filter((f) => f.n > 0).map((f) => (
            <div key={f.label} className={cn("min-w-1 rounded-full", f.barra)} style={{ flexGrow: f.n, flexBasis: 0 }} />
          ))}
        </div>
      )}
      <div className="mt-2.5 space-y-1.5">
        {filas.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-3 text-sm">
            <span className={cn("min-w-0 font-semibold", f.texto)}>{f.label}</span>
            <span className="shrink-0 tabular-nums">
              {f.tasa != null && <span className="cj-suave mr-2 text-[12.5px]">{pct1(f.tasa)}</span>}
              <b className="cj-texto">{int(f.n)}</b>
            </span>
          </div>
        ))}
      </div>
      <p className="cj-suave mt-2.5 text-[12.5px]">Los porcentajes salen solo de los {int(tn.agendados - tn.proximos)} turnos que ya pasaron.</p>
      {tn.sinCerrar > 0 && (
        <p className="cj-suave mt-1.5 text-[12.5px]">«Pasados sin cerrar»: nadie los cobró, canceló ni marcó como ausentes. Se resuelven desde la Agenda.</p>
      )}
    </div>
  );
}

function ClientesView({ d, perf, prev, prevDet, monthKey }: ViewProps) {
  const c = d.clientes;
  const { businessId } = useAuth();
  const regreso = useRegresoNuevos(businessId ?? null).data ?? null;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  const retorno = regreso ? textoRegreso(regreso, hoy) : null;
  return (
    <div className="space-y-2.5">
      <StatGrid>
        <Stat Icon={Users} label="Clientes atendidos" value={int(c.atendidos)} sub={<Delta cur={perf.clientes} prev={prev?.clientes ?? null} />} />
        <Stat Icon={UserPlus} label="Clientes nuevos" value={int(c.nuevos)} sub={<Delta cur={c.nuevos} prev={prevDet?.clientes.nuevos ?? null} />} info="Atendidos que vinieron por primera vez este mes, aunque hayan reservado antes." />
        <Stat Icon={RefreshCw} label="Clientes recurrentes" value={int(c.recurrentes)} sub={<Delta cur={c.recurrentes} prev={prevDet?.clientes.recurrentes ?? null} />} info="Atendidos que ya habían venido antes de este mes." />
        <Stat Icon={User} label="Sin ficha de cliente" value={int(c.sinFicha)} sub={<Delta cur={c.sinFicha} prev={prevDet?.clientes.sinFicha ?? null} lowerIsBetter />} info="Ventas sin un cliente identificado. No son necesariamente personas distintas: la misma pudo venir varias veces. Las cargadas como «Sin agendar» cuentan todas como una." />
        <div className="col-span-2">
          <Stat
            Icon={UserCheck}
            label="Retorno de clientes nuevos"
            value={retorno?.valor ?? "—"}
            sub={
              regreso && retorno && retorno.valor !== "—" ? (
                <>
                  Volvieron dentro de los primeros {DIAS_PLAZO} días.
                  <span className="block">{`${int(regreso.volvieron)} de ${int(regreso.evaluables)} clientes nuevos evaluados.`}</span>
                </>
              ) : (
                retorno?.detalle
              )
            }
            info={`De los que vinieron por primera vez en los últimos ${DIAS_REGRESO} días, solo se evalúa a quienes ya tuvieron ${DIAS_PLAZO} días completos para volver. Se cuenta desde hoy: no cambia con el mes elegido y es el mismo número que en Clientes.`}
          />
        </div>
      </StatGrid>

      <Titulo>Detalle de clientes</Titulo>
      <Seccion titulo="Clasificación de clientes" Icon={Users}>
        <div className="space-y-3">
          <Nota>Es la clasificación de hoy en Clientes. Ahí «Nuevos» son los que vinieron por primera vez hace menos de 30 días, por eso puede no coincidir con los nuevos del mes.</Nota>
          <Clasificacion rows={c.porEstado} />
        </div>
      </Seccion>
      <Seccion titulo="Visitas durante el mes" Icon={RefreshCw}>
        <div className="space-y-3">
          <Bars rows={c.frecuencia} total={c.frecuencia.reduce((s, r) => s + r.value, 0)} format={int} />
          <Nota>Solo clientes con ficha: sin ella no se puede saber si volvieron.</Nota>
        </div>
      </Seccion>
      <Seccion titulo="Clientes que más gastaron" Icon={Trophy}>
        {c.topClientes.length === 0 ? (
          <Vacio>Sin datos en el mes.</Vacio>
        ) : (
          <div className="space-y-1">
            {c.topClientes.map((t, i) => {
              const contenido = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="cj-texto block truncate text-sm font-semibold">{t.name}</span>
                    <span className="cj-suave block text-[12.5px]">
                      {t.visitas} {t.visitas === 1 ? "visita" : "visitas"}
                    </span>
                  </span>
                  <span className="cj-texto shrink-0 text-sm font-bold tabular-nums">{money(t.gasto)}</span>
                  {t.id && <ChevronRight className="cj-violeta size-4 shrink-0" />}
                </>
              );
              const clase = "flex min-h-12 items-center gap-2";
              return t.id ? (
                <a key={t.id} href={`/clients?clientId=${encodeURIComponent(t.id)}`} className={clase}>
                  {contenido}
                </a>
              ) : (
                <div key={`${t.name}-${i}`} className={clase}>
                  {contenido}
                </div>
              );
            })}
          </div>
        )}
      </Seccion>
      <Seccion titulo="Turnos del mes" Icon={CalendarDays}>
        <TurnosDelMes tn={c.turnos} />
      </Seccion>
      <Seccion titulo="Turnos por clima" Icon={CloudSun}>
        <PorClima foco="clientes" monthKey={monthKey} />
      </Seccion>
    </div>
  );
}

type ViewProps = { d: MonthlyDetail; perf: MonthlyPerformance; prev: MonthlyPerformance | null; vsLabel: string; prevDet?: MonthlyDetail | null; monthKey: string; perfCmp?: MonthlyPerformance | null; cmpDet?: MonthlyDetail | null; gastosPrev?: Map<string, number> | null };

const diaAR = (iso: string) => Number(new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).slice(8, 10));
const hastaDia = <T extends { payments: Array<{ created_at: string }> }>(raw: T, dia: number | null | undefined): T =>
  dia ? { ...raw, payments: raw.payments.filter((p) => diaAR(p.created_at) <= dia) } : raw;

/** Con qué se compara: «Del 1 al 29, contra el 1 al 29 de noviembre» o, con el mes cerrado, el mes anterior entero. */
export const periodoComparado = (mesAnterior: string, dia?: number | null) => {
  const mes = monthLabel(mesAnterior).toLowerCase().replace(/ \d+$/, "");
  if (!dia) return `Comparado con ${mes}`;
  return dia === 1 ? `El día 1, contra el 1 de ${mes}` : `Del 1 al ${dia}, contra el 1 al ${dia} de ${mes}`;
};

export function DetalleSheet({
  kind,
  onClose,
  monthKey,
  perf,
  prev,
  vsLabel,
  compDay,
  perfCmp,
}: {
  compDay?: number | null;
  /** El mes en curso hasta el último día completo: es lo que se compara. */
  perfCmp?: MonthlyPerformance | null;
  kind: DetalleKind | null;
  onClose: () => void;
  monthKey: string;
  perf: MonthlyPerformance;
  prev: MonthlyPerformance | null;
  vsLabel: string;
}) {
  const { businessId, activeBranchId } = useAuth();
  const sucursal = useNombreSucursal();
  const clientsQuery = useClientsData(businessId ?? null, { staleTime: 60_000 });
  const raw = useQuery({
    queryKey: ["monthly-detail", businessId, activeBranchId, monthKey],
    enabled: !!businessId && kind !== null,
    staleTime: 60_000,
    queryFn: () => fetchMonthlyDetailRaw(businessId!, activeBranchId, monthKey),
  });

  // Mes anterior (recortado al mismo día cuando se mira el mes en curso): para comparar Servicios, Productos y Descuentos.
  const prevRaw = useQuery({
    queryKey: ["monthly-detail", businessId, activeBranchId, prev?.monthKey ?? "", "prev", compDay ?? 0],
    enabled: !!businessId && (kind === "facturacion" || kind === "clientes" || kind === "profesionales" || kind === "gastos") && !!prev,
    staleTime: 60_000,
    queryFn: () => fetchMonthlyDetailRaw(businessId!, activeBranchId, prev!.monthKey),
  });
  const prevDet = React.useMemo(() => {
    if (!prevRaw.data || !prev) return null;
    const raw = hastaDia(prevRaw.data, compDay);
    const clients = (clientsQuery.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      created_at: c.created_at,
      status: c.status,
      vipTag: c.vipTag, grupo: c.grupo, firstVisitAt: c.firstVisitAt,
    }));
    return computeMonthlyDetail(prev.monthKey, raw, prev, clients);
  }, [prevRaw.data, prev, compDay, clientsQuery.data]);

  const detail = React.useMemo(() => {
    if (!raw.data) return null;
    const clients = (clientsQuery.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      created_at: c.created_at,
      status: c.status,
      vipTag: c.vipTag, grupo: c.grupo, firstVisitAt: c.firstVisitAt,
    }));
    return computeMonthlyDetail(monthKey, raw.data, perf, clients);
  }, [raw.data, clientsQuery.data, monthKey, perf]);

  const cmpDet = React.useMemo(
    () => (raw.data && perfCmp && compDay && kind === "facturacion" ? computeMonthlyDetail(monthKey, hastaDia(raw.data, compDay), perfCmp, []) : null),
    [raw.data, perfCmp, compDay, kind, monthKey],
  );

  // Mes anterior entero: un gasto fijo puede haberse pagado otro día.
  const gastosPrev = React.useMemo(
    () => (kind === "gastos" && prev && prevRaw.data ? new Map(gastosPorNombre(prevRaw.data.expenses).map((e) => [e.clave, e.amount])) : null),
    [kind, prev, prevRaw.data],
  );

  const view = detail && kind ? { d: detail, perf, prev, vsLabel, prevDet, monthKey, perfCmp, cmpDet, gastosPrev } : null;

  return (
    <Sheet open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent onOpenAutoFocus={enfocarPantalla}
        side="right"
        hideClose
        className="cj-hoja outline-none adv-detalle flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl"
      >
        {/* Encabezado fijo: título, mes y cerrar siempre a la vista. */}
        <div className="cj-hoja cj-linea flex shrink-0 items-start justify-between gap-3 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] sm:px-6">
          <SheetHeader className="min-w-0 space-y-0 text-left">
            <SheetTitle className="cj-texto text-2xl font-bold">{kind ? TITLES[kind] : ""}</SheetTitle>
            <SheetDescription className="cj-suave text-sm">
              {[sucursal, monthLabel(monthKey)].filter(Boolean).join(" · ")}
              {prev && <span className="block text-[13px]">{periodoComparado(prev.monthKey, compDay)}</span>}
            </SheetDescription>
          </SheetHeader>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="cj-tarjeta cj-texto grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full! active:scale-95">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div key={kind ?? "nada"} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          {raw.isLoading || (kind && !view) ? (
            <div className="cj-suave py-16 text-center text-base">Calculando el detalle…</div>
          ) : raw.isError ? (
            <div className="cj-tarjeta cj-rojo px-4 py-6 text-sm">No se pudo cargar el detalle. Probá de nuevo en un momento.</div>
          ) : view && kind === "facturacion" ? (
            <FacturacionView {...view} />
          ) : view && kind === "gastos" ? (
            <GastosView {...view} />
          ) : view && kind === "profesionales" ? (
            <ProfesionalesView {...view} />
          ) : view && kind === "ventas" ? (
            <VentasView {...view} />
          ) : view && kind === "ticket" ? (
            <TicketView {...view} />
          ) : view && kind === "clientes" ? (
            <ClientesView {...view} />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
