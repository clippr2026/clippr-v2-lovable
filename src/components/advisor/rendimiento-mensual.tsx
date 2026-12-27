import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, CalendarCheck, ChevronLeft, ChevronRight, Download, HandCoins, Info, Receipt, RefreshCw, TrendingDown, TrendingUp, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useIdentidadComercial } from "@/hooks/use-identidad";
import { supabase } from "@/integrations/supabase/client";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { cn } from "@/lib/utils";
import {
  comparableUptoDay,
  loadMonthlyPerformance,
  monthLabel,
  shiftMonth,
  variationPct,
  type MonthlyPerformance,
} from "@/lib/monthly-performance";
import { printMonthlyPerformance } from "@/lib/monthly-performance-pdf";
import { DetalleSheet, type DetalleKind } from "@/components/advisor/rendimiento-detalle";
import { PendientesDeCobro } from "@/components/advisor/pendientes-cobro";
import { DetalleIndicador, type IndicadorKind } from "@/components/advisor/detalle-indicador";
import { useRegresoNuevos } from "@/components/clientes/grupo-cliente";
import { textoRegreso } from "@/lib/clientes-explicacion";
import { DIAS_REGRESO } from "@/lib/estadisticas";
import { variacionOcupacion, type OcupacionPeriodo } from "@/lib/ocupacion";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-AR")}`;
const pctText = (n: number) => `${Math.abs(n).toFixed(1).replace(".", ",")}%`;

function useMonthlyPerformance(
  businessId: string | null,
  branchId: string | null,
  monthKey: string,
  uptoDay?: number,
  enabled = true,
) {
  return useQuery({
    queryKey: ["monthly-performance", businessId, branchId, monthKey, uptoDay ?? "mes-completo"],
    enabled: !!businessId && enabled,
    staleTime: 60_000,
    queryFn: (): Promise<MonthlyPerformance> => loadMonthlyPerformance(businessId!, branchId, monthKey, uptoDay),
  });
}

function DeltaValue({
  pct,
  label = "vs mes anterior",
  partialStart = false,
  masEsMalo = false,
  neutro = false,
}: {
  pct: number | null;
  label?: string;
  partialStart?: boolean;
  /** En los gastos, subir es malo: la flecha hacia arriba va en rojo. */
  masEsMalo?: boolean;
  /** En las comisiones, subir no es ni bueno ni malo: sin verde ni rojo. */
  neutro?: boolean;
}) {
  // Sin mes anterior que se pueda comparar (por ejemplo, fue el mes de arranque): no se muestra nada.
  if (pct == null) return null;
  const good = masEsMalo ? pct <= 0 : pct >= 0;
  const Icon = pct >= 0 ? TrendingUp : TrendingDown;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-semibold", neutro ? "cj-suave" : good ? "cj-verde" : "cj-rojo")}>
      <Icon className="size-4" />
      {pct >= 0 ? "+" : "-"}
      {pctText(pct)}
      {label ? ` ${label}` : ""}
    </span>
  );
}

/** Diferencia entre dos porcentajes, en puntos. */
function Puntos({ dif, largo = false }: { dif: number; largo?: boolean }) {
  const Icon = dif >= 0 ? TrendingUp : TrendingDown;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-semibold", dif >= 0 ? "cj-verde" : "cj-rojo")}>
      <Icon className="size-4 shrink-0" />
      {dif >= 0 ? "+" : "-"}
      {Math.abs(dif).toFixed(1).replace(".", ",")} {largo ? "puntos porcentuales" : "puntos"}
    </span>
  );
}

// Tarjeta de un indicador: si tiene detalle, toda la tarjeta se toca. «Ver detalle» queda siempre abajo.
function Kpi({
  label,
  value,
  Icono,
  sub,
  onDetail,
}: {
  label: string;
  value: string;
  Icono: React.ComponentType<{ className?: string }>;
  sub?: React.ReactNode;
  onDetail?: () => void;
}) {
  const Tag = onDetail ? "button" : "div";
  return (
    <Tag
      type={onDetail ? "button" : undefined}
      onClick={onDetail}
      className={cn("cj-tarjeta flex h-full min-w-0 flex-col items-start px-3.5 py-3 text-left", onDetail && "touch-manipulation transition active:scale-[0.98]")}
    >
      <Icono className="cj-violeta size-5" />
      <span className="cj-suave mt-1.5 text-[13px] leading-tight">{label}</span>
      {/* El tamaño acompaña el ancho de la pantalla para que el importe entre entero. */}
      <span className="cj-texto mt-0.5 max-w-full whitespace-nowrap font-display text-[clamp(1rem,5.2vw,1.5rem)] font-semibold tabular-nums">{value}</span>
      {sub && <span className="cj-suave mt-0.5 block text-sm">{sub}</span>}
      {onDetail && (
        <span className="cj-suave mt-auto flex w-full items-center justify-between pt-1.5 text-[13px] font-semibold">
          Ver detalle
          <ChevronRight className="cj-violeta size-4" />
        </span>
      )}
    </Tag>
  );
}

// Explicación corta del margen: se muestra en línea debajo de la fila (un globito se cortaba contra el borde de la tarjeta).
function MargenInfoButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label="Qué es el margen de ganancia"
      aria-expanded={open}
      className="cj-suave grid size-5 place-items-center rounded-full border border-current"
    >
      <Info className="size-3" />
    </button>
  );
}

function MargenInfoTexto({ margen }: { margen: number }) {
  const pesos = `$${Math.abs(margen).toFixed(2).replace(".", ",")}`;
  return (
    <div className="cj-tarjeta cj-texto mt-2 px-3.5 py-3 text-sm leading-relaxed">
      Por cada $100 que cobrás, {margen >= 0 ? `te quedan ${pesos} de ganancia` : `perdés ${pesos}`} después de descontar los gastos y las comisiones.
    </div>
  );
}

// Selector de mes: va arriba del título "Evolución del negocio" y manda sobre toda la pantalla.
export function MesSelector({
  monthKey,
  onMonthKeyChange,
  minMonthKey,
}: {
  monthKey: string;
  onMonthKeyChange: (monthKey: string) => void;
  minMonthKey?: string;
}) {
  const currentMonth = cajaDateKeyBA().slice(0, 7);
  const isCurrentMonth = monthKey >= currentMonth;
  const isOldestMonth = minMonthKey ? monthKey <= minMonthKey : false;
  return (
    <div className="mb-3 flex items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => onMonthKeyChange(shiftMonth(monthKey, -1))}
        disabled={isOldestMonth}
        aria-label="Mes anterior"
        className="cj-tarjeta cj-suave grid size-9 place-items-center rounded-xl! disabled:opacity-30"
      >
        <ChevronLeft className="size-4" />
      </button>
      <div className="cj-texto min-w-[10.5rem] text-center text-base font-bold sm:text-lg">{monthLabel(monthKey)}</div>
      <button
        type="button"
        onClick={() => onMonthKeyChange(shiftMonth(monthKey, 1))}
        disabled={isCurrentMonth}
        aria-label="Mes siguiente"
        className="cj-tarjeta cj-suave grid size-9 place-items-center rounded-xl! disabled:opacity-30"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

type RendimientoMensualProps = {
  // Mes elegido ("2026-10"). Si se pasa, el selector es controlado desde afuera para que
  // el resto de la pantalla (ocupación, salud, radiografía) siga el mismo mes.
  monthKey?: string;
  onMonthKeyChange?: (monthKey: string) => void;
  // Primer mes que se puede elegir (no se puede ir más atrás).
  minMonthKey?: string;
  // Ocupación del mes elegido y la del mes anterior hasta el mismo día (la misma cuenta que Diagnóstico).
  ocupacion?: OcupacionPeriodo | null;
  ocupacionAnterior?: OcupacionPeriodo | null;
};

export function RendimientoMensual({ monthKey: controlledMonthKey, ocupacion = null, ocupacionAnterior = null }: RendimientoMensualProps = {}) {
  const { businessId, activeBranchId, branches } = useAuth();
  const todayKey = cajaDateKeyBA();
  const currentMonth = todayKey.slice(0, 7);
  const todayDay = Number(todayKey.slice(8, 10));
  const monthKey = controlledMonthKey ?? currentMonth;
  const isCurrentMonth = monthKey >= currentMonth;
  const [detalle, setDetalle] = React.useState<DetalleKind | IndicadorKind | null>(null);
  const { data: regreso } = useRegresoNuevos(businessId);
  const [margenInfo, setMargenInfo] = React.useState(false);
  // Al cerrar un detalle se vuelve al mismo lugar de la pantalla donde se estaba.
  const raiz = React.useRef<HTMLDivElement | null>(null);
  const scrollGuardado = React.useRef<{ el: HTMLElement; top: number } | null>(null);
  function abrirDetalle(k: DetalleKind | IndicadorKind) {
    let el: HTMLElement | null = raiz.current;
    while (el && el !== document.body) {
      const ov = getComputedStyle(el).overflowY;
      if ((ov === "auto" || ov === "scroll") && el.scrollHeight > el.clientHeight) break;
      el = el.parentElement;
    }
    const cont = (el && el !== document.body ? el : (document.scrollingElement as HTMLElement | null)) ?? null;
    scrollGuardado.current = cont ? { el: cont, top: cont.scrollTop } : null;
    setDetalle(k);
  }
  function cerrarDetalle() {
    setDetalle(null);
    const g = scrollGuardado.current;
    if (g) {
      for (const ms of [0, 60, 250]) window.setTimeout(() => g.el.scrollTo({ top: g.top }), ms);
    }
  }

  const current = useMonthlyPerformance(businessId, activeBranchId, monthKey);
  // Mes en curso: se compara con DÍAS COMPLETOS (hasta ayer) en los dos meses; comparar el día de hoy a medias contra el
  // mismo día entero del mes anterior exageraba las caídas. Mes cerrado: contra el mes anterior completo.
  const compDay = isCurrentMonth ? comparableUptoDay(todayDay) : null;
  const currentComparable = useMonthlyPerformance(businessId, activeBranchId, monthKey, compDay ?? undefined, isCurrentMonth && compDay != null);
  const previous = useMonthlyPerformance(
    businessId,
    activeBranchId,
    shiftMonth(monthKey, -1),
    isCurrentMonth ? (compDay ?? undefined) : undefined,
    !isCurrentMonth || compDay != null,
  );
  const vsLabel = isCurrentMonth ? `vs del 1 al ${compDay ?? 0} del mes anterior (días completos)` : "vs mes anterior";
  // Nombre comercial de la sucursal activa (el de su página pública), no el de la principal.
  const identidad = useIdentidadComercial();
  const businessName = { data: identidad?.nombre ?? null as string | null };

  const perf = current.data;
  // Lo que se compara contra el mes anterior: el mes en curso hasta ayer, o el mes cerrado completo.
  const perfCmp = isCurrentMonth ? currentComparable.data : current.data;

  const prev = previous.data;
  // El mes anterior solo sirve de base si tuvo actividad durante todo el mes; si fue de
  // pruebas o arrancó a medias, no se compara (sería una variación sin sentido).
  const comparable = prev?.hasData && prev.representative ? prev : null;
  const canCompare = comparable !== null && !!perfCmp;
  const prevIsStart = Boolean(prev?.hasData && prev.partialStart);

  function exportPdf() {
    if (!perf) return;
    // El encabezado identifica el negocio y la sucursal del informe.
    const sucursal = branches.find((b) => b.id === activeBranchId)?.name;
    const encabezado = [businessName.data ?? "Mi negocio", sucursal].filter(Boolean).join(" · ");
    const ok = printMonthlyPerformance(perf, comparable, encabezado, vsLabel);
    if (!ok) toast.error("El navegador bloqueó la ventana. Permití ventanas emergentes para exportar el PDF.");
  }


  const difMargen = canCompare && comparable!.margen != null && perfCmp!.margen != null ? perfCmp!.margen - comparable!.margen : null;
  // Mismos días en los dos meses: la ocupación solo cuenta días terminados.
  const difOcupacion = canCompare ? variacionOcupacion(ocupacion, ocupacionAnterior) : null;
  const retorno = regreso ? textoRegreso(regreso, todayKey) : null;
  const indicador: IndicadorKind | null = detalle === "ocupacion" || detalle === "retorno" ? detalle : null;

  return (
    <div ref={raiz} className="mx-auto w-full max-w-5xl space-y-2.5">
      {canCompare && (
        <p className="cj-suave -mt-0.5 px-0.5 text-sm">
          {isCurrentMonth ? `Comparación del 1 al ${compDay ?? 0} de cada mes` : "Comparación con el mes anterior"}
        </p>
      )}

      {current.isLoading || !perf ? (
        <div className="cj-tarjeta cj-suave px-4 py-16 text-center text-sm">Calculando el mes…</div>
      ) : current.isError ? (
        <div className="cj-tarjeta cj-rojo px-4 py-6 text-sm">No se pudo calcular el mes. Probá de nuevo en un momento.</div>
      ) : !perf.hasData ? (
        <div className="cj-tarjeta cj-suave px-4 py-16 text-center text-sm">No hay ventas ni gastos registrados en {monthLabel(monthKey)}.</div>
      ) : (
        <>
          {/* Ganancia — el número principal del mes */}
          <div className={cn("rounded-[20px] border p-4", perf.ganancia >= 0 ? "cj-ganancia" : "cj-perdida")}>
            <div className="cj-suave text-sm">Ganancia del mes</div>
            <div className={cn("whitespace-nowrap font-display text-[clamp(1.75rem,9vw,2.5rem)] font-semibold tabular-nums", perf.ganancia >= 0 ? "cj-verde" : "cj-rojo")}>
              {money(perf.ganancia)}
            </div>
            <div className="mt-1">
              <DeltaValue pct={canCompare ? variationPct(perfCmp!.ganancia, comparable!.ganancia) : null} label="vs. mes anterior" partialStart={prevIsStart} />
            </div>
            {perf.comisionesMedios > 0 && (
              <div className="cj-linea mt-3 space-y-1 border-t pt-3 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="cj-suave">Ventas brutas cobradas</span><b className="cj-texto tabular-nums">{money(perf.facturacion)}</b></div>
                <div className="flex items-center justify-between gap-3"><span className="cj-suave">Costo por cobro (medios de pago)</span><b className="cj-rojo tabular-nums">−{money(perf.comisionesMedios)}</b></div>
                <div className="flex items-center justify-between gap-3"><span className="cj-suave">Ingresos netos</span><b className="cj-texto tabular-nums">{money(perf.ingresosNetos)}</b></div>
              </div>
            )}
            {perf.margen != null && (
              <div className="cj-linea mt-3 border-t pt-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="cj-suave flex items-center gap-2 text-sm">
                    Margen de ganancia
                    <MargenInfoButton open={margenInfo} onToggle={() => setMargenInfo((v) => !v)} />
                  </span>
                  <b className="cj-texto text-xl tabular-nums">{perf.margen < 0 ? "−" : ""}{pctText(perf.margen)}</b>
                </div>
                {difMargen != null && (
                  <div className={cn("mt-0.5 text-right text-sm font-semibold", difMargen >= 0 ? "cj-verde" : "cj-rojo")}>
                    {difMargen >= 0 ? "+" : "-"}
                    {Math.abs(difMargen).toFixed(1).replace(".", ",")} puntos porcentuales
                  </div>
                )}
              </div>
            )}
            {margenInfo && perf.margen != null && <MargenInfoTexto margen={perf.margen} />}
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Kpi
              label="Facturación cobrada"
              Icono={Wallet}
              value={money(perf.facturacion)}
              sub={<DeltaValue pct={canCompare ? variationPct(perfCmp!.facturacion, comparable!.facturacion) : null} label="" partialStart={prevIsStart} />}
              onDetail={() => abrirDetalle("facturacion")}
            />
            <Kpi
              label="Gastos"
              Icono={TrendingDown}
              value={money(perf.gastosTotal)}
              sub={
                <>
                  <DeltaValue pct={canCompare ? variationPct(perfCmp!.gastosTotal, comparable!.gastosTotal) : null} label="" partialStart={prevIsStart} masEsMalo />
                  {perf.devolucionesSena > 0 && <span className="mt-0.5 block text-xs">Sin {money(perf.devolucionesSena)} de señas devueltas</span>}
                </>
              }
              onDetail={() => abrirDetalle("gastos")}
            />
            <Kpi
              label="Comisiones"
              Icono={HandCoins}
              value={money(perf.pagoProfesionales)}
              sub={<DeltaValue pct={canCompare ? variationPct(perfCmp!.pagoProfesionales, comparable!.pagoProfesionales) : null} label="" partialStart={prevIsStart} neutro />}
              onDetail={() => abrirDetalle("profesionales")}
            />
            <Kpi
              label="Ventas"
              Icono={Receipt}
              value={perf.ventas.toLocaleString("es-AR")}
              sub={<DeltaValue pct={canCompare ? variationPct(perfCmp!.ventas, comparable!.ventas) : null} label="" partialStart={prevIsStart} />}
              onDetail={() => abrirDetalle("ventas")}
            />
            <Kpi
              label="Ticket promedio"
              Icono={BarChart3}
              value={money(perf.ticket)}
              sub={<DeltaValue pct={canCompare ? variationPct(perfCmp!.ticket, comparable!.ticket) : null} label="" partialStart={prevIsStart} />}
              onDetail={() => abrirDetalle("ticket")}
            />
            <Kpi
              label="Clientes atendidos"
              Icono={Users}
              value={perf.clientes.toLocaleString("es-AR")}
              sub={<DeltaValue pct={canCompare ? variationPct(perfCmp!.clientes, comparable!.clientes) : null} label="" partialStart={prevIsStart} />}
              onDetail={() => abrirDetalle("clientes")}
            />
            {ocupacion?.atendida != null && (
              <Kpi
                label="Ocupación real"
                Icono={CalendarCheck}
                value={`${ocupacion.atendida}%`}
                sub={difOcupacion != null && <Puntos dif={difOcupacion} />}
                onDetail={() => abrirDetalle("ocupacion")}
              />
            )}
            {retorno && (
              <Kpi
                label="Retorno de clientes nuevos"
                Icono={RefreshCw}
                value={retorno.valor}
                sub={<span className="block text-[13px] leading-tight">{retorno.valor === "—" ? retorno.detalle : `Últimos ${DIAS_REGRESO} días`}</span>}
                onDetail={() => abrirDetalle("retorno")}
              />
            )}
          </div>
          <DetalleSheet
            kind={detalle === "ocupacion" || detalle === "retorno" ? null : detalle}
            onClose={cerrarDetalle}
            monthKey={monthKey}
            perf={perf}
            prev={comparable}
            vsLabel={vsLabel}
            compDay={compDay}
          />
          <DetalleIndicador
            kind={indicador}
            onClose={cerrarDetalle}
            mes={monthLabel(monthKey)}
            ocupacion={ocupacion}
            comparacion={
              difOcupacion != null && (
                <p className="cj-suave text-sm">
                  <Puntos dif={difOcupacion} largo /> {vsLabel}
                </p>
              )
            }
            regreso={regreso ?? null}
            hoy={todayKey}
          />

        </>
      )}
      {/* Deudas de cualquier mes: siguen acá hasta que se cobren. */}
      <PendientesDeCobro />
      <button
        type="button"
        onClick={exportPdf}
        disabled={!perf?.hasData}
        className="cj-tarjeta cj-texto flex h-12 w-full touch-manipulation items-center justify-center gap-2 text-sm font-semibold disabled:opacity-40"
      >
        <Download className="size-4" />
        Exportar informe PDF
      </button>
    </div>
  );
}
