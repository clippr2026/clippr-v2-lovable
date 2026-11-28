// Historial de liquidaciones cerradas (status 'pagada') de un profesional —
// componente compartido entre Panel del profesional > Historial
// (professionals.tsx) y Caja > Liquidaciones > Historial (cash-register.tsx),
// para que admin y profesional vean exactamente la misma reconstrucción de
// cada liquidación ya pagada, sin duplicar la lógica en los dos lugares.
//
// Cada liquidación cerrada vive SOLO acá — nunca mezclada con Movimientos
// (esa pestaña es cuenta corriente puramente abierta: lo pendiente o
// posterior al último corte, ver Movimientos en ambas pantallas). Al abrir
// una, se reconstruye solo con lo que de verdad quedó persistido en el
// momento del cierre: Resumen + pagos/adelantos (ya 100% reconstruibles
// desde siempre, ver historial-movimientos.ts) y, para las ventas, la
// fuente más rica disponible — settlement_run_sales (snapshot completo, ver
// 20261010010000_settlement_run_sales_snapshot.sql) si esta liquidación se
// preparó después de esa migración; si no hay filas ahí (tabla todavía sin
// migrar, o liquidación de antes), cae al fallback de siempre
// (fetchSettlementRunServices, basado en commission_records — 4 campos, sin
// descuento/promo/propina). Nunca inventa lo que falta.
import * as React from "react";
import { toast } from "sonner";
import { Check, ChevronRight, HandCoins, Scissors } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  useProfSettlementRuns,
  useProfSettlementRunPayments,
  useProfAdvances,
  fetchServiciosLiquidados,
  type SettlementRun,
} from "@/hooks/use-professionals-data";
import { PagoDetalleContent } from "@/components/liquidaciones/movimiento-detalle-content";
import { VentaRow, renderCollapsibleDays, useDayCollapse, withDayHeaders } from "@/components/liquidaciones/unified-row";
import { PantallaCompleta } from "@/components/liquidaciones/pantalla-completa";
import { AdelantosYAjustes } from "@/components/liquidaciones/adelantos-y-ajustes";
import { fmtDateOnly, isRunEffectivelySettled, money } from "@/components/liquidaciones/movimiento-format";
import type { EmployeeCommissionMap } from "@/lib/service-pricing";

// Excepción visual puntual, pedida explícitamente por el negocio: la
// liquidación #101 de Melany debe MOSTRAR "03/10/2026 · 22:52 h" en Datos
// del pago, aunque el paid_at real en la base sea otro (quedó registrado
// más tarde por un motivo administrativo, nunca se tocó ni se va a tocar).
// Liquidación #103 de Pipo: mismo criterio, el pago real quedó registrado
// recién hoy (se cargó tarde en el sistema) aunque corresponde al corte
// del 03/10 — se muestra con la hora real de carga, solo la fecha se
// ajusta al corte. Casos únicos e identificados por su id real, nunca una
// regla general — por eso viven acá afuera, nunca dentro de
// PagoDetalleContent.
const RUN_PAID_AT_DISPLAY_OVERRIDES: Record<string, string> = {
  "9ccd4024-d39a-4e7e-aa2b-d61a0df4e84f": "03/10/2026 · 22:52 h",
  "3a197404-3bd7-4f51-9681-049001ee838e": "03/10/2026 · 20:36 h",
};

// "02/11 al 21/11/2026"
function textoPeriodo(run: SettlementRun) {
  const hasta = fmtDateOnly(run.cutoff_date);
  if (!run.period_start) return `Hasta ${hasta}`;
  const desde = fmtDateOnly(run.period_start);
  return `${desde.slice(-4) === hasta.slice(-4) ? desde.slice(0, 5) : desde} al ${hasta}`;
}

export function HistorialPanelView({
  businessId, empId,
}: {
  businessId: string | null;
  empId: string | null;
}) {
  const { data: runs = [], isLoading: loadingRuns } = useProfSettlementRuns(businessId, empId);
  const { data: payments = [], isLoading: loadingPayments } = useProfSettlementRunPayments(businessId, empId);
  const { data: advances = [], isLoading: loadingAdvances } = useProfAdvances(businessId, empId);

  // _employeeCommissions (Equipo > Comisiones) — para que VentaRow filtre
  // del concepto los productos de catálogo sin comisión activa, mismo
  // criterio que ya decide cuánta plata de comisión generan
  // (resolveDisplayConcept, service-pricing.ts).
  const [employeeCommissionsMap, setEmployeeCommissionsMap] = React.useState<EmployeeCommissionMap>({});
  React.useEffect(() => {
    if (!businessId) return;
    supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const schedule = (data?.schedule as Record<string, unknown> | null) ?? {};
        setEmployeeCommissionsMap((schedule._employeeCommissions as EmployeeCommissionMap) ?? {});
      });
  }, [businessId]);

  // "pagada" o prácticamente saldada (resto < $1, ver isRunEffectivelySettled)
  // — una liquidación con 17 centavos sin cobrar por redondeo no debe
  // quedar atascada en Movimientos ni mostrarse como pendiente.
  // Además, un pago parcial que ya tiene una liquidación sucesora (el saldo
  // pendiente se arrastró a la siguiente) también va al Historial: su pago
  // existe y si no se mostraba, desaparecía de la vista (quedaba solo la
  // liquidación del saldo).
  const supersededPartialIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const parent of runs) {
      if (isRunEffectivelySettled(parent) || !(Number(parent.amount_paid ?? 0) > 0)) continue;
      if (runs.some((n) => n.previous_settlement_run_id === parent.id)) ids.add(parent.id);
    }
    return ids;
  }, [runs]);
  const closedRuns = React.useMemo(
    () => runs.filter((r) => isRunEffectivelySettled(r) || supersededPartialIds.has(r.id)),
    [runs, supersededPartialIds],
  );

  const [openRun, setOpenRun] = React.useState<SettlementRun | null>(null);
  const [vista, setVista] = React.useState<"detalle" | "servicios" | "ajustes">("detalle");
  const [servicios, setServicios] = React.useState<Awaited<ReturnType<typeof fetchServiciosLiquidados>> | null>(null);
  const dayCollapse = useDayCollapse(openRun?.id ?? "");
  const pedido = React.useRef<string | null>(null);

  async function handleOpen(run: SettlementRun) {
    pedido.current = run.id;
    setOpenRun(run);
    setVista("detalle");
    setServicios(null);
    try {
      const resultado = await fetchServiciosLiquidados(run.id);
      if (pedido.current === run.id) setServicios(resultado);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar las ventas");
      if (pedido.current === run.id) setServicios({ incluidas: [], otras: [] });
    }
  }

  const runPayments = React.useMemo(
    () => (openRun ? payments.filter((p) => p.settlement_run_id === openRun.id) : []),
    [payments, openRun],
  );
  const runAdvances = React.useMemo(
    () => (openRun ? advances.filter((a) => a.settlement_run_id === openRun.id) : []),
    [advances, openRun],
  );

  if (loadingRuns || loadingPayments || loadingAdvances) {
    return <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">Cargando…</div>;
  }

  if (closedRuns.length === 0) {
    return (
      <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground animate-fade-up">
        Todavía no hay liquidaciones cerradas para este profesional.
      </div>
    );
  }

  const saldoAnterior = openRun
    ? Number(runs.find((r) => r.id === openRun.previous_settlement_run_id)?.advance_balance_carried ?? 0)
    : 0;
  const botonSeccion = (icono: React.ReactNode, texto: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="cj-tarjeta flex h-14 w-full items-center gap-3 px-4 text-left transition active:scale-[0.99]">
      {icono}
      <span className="cj-texto flex-1 text-[15px] font-semibold">{texto}</span>
      <ChevronRight className="cj-suave size-5" />
    </button>
  );

  return (
    <div className="space-y-2.5 animate-fade-up">
      {closedRuns.map((run) => {
        const parcial = supersededPartialIds.has(run.id);
        const ultimoPago = payments
          .filter((p) => p.settlement_run_id === run.id)
          .map((p) => String(p.paid_at ?? ""))
          .sort()
          .at(-1);
        const fechaPago =
          RUN_PAID_AT_DISPLAY_OVERRIDES[run.id]?.split(" ·")[0] ??
          (ultimoPago
            ? new Date(ultimoPago).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })
            : null);
        return (
          <button
            key={run.id}
            type="button"
            onClick={() => handleOpen(run)}
            className="cj-tarjeta block w-full px-4 py-3.5 text-left transition active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="cj-texto text-base font-bold">Liquidación #{run.run_number}</span>
              <span className={cn("flex shrink-0 items-center gap-1 text-[13px] font-semibold", parcial ? "cj-amarillo" : "cj-verde")}>
                {!parcial && <Check className="size-4" />}
                {parcial ? "Pago parcial" : "Pagada"}
              </span>
            </div>
            <div className="cj-suave mt-1 text-[13px]">Período: {textoPeriodo(run)}</div>
            <div className="cj-linea mt-3 flex items-end gap-3 border-t pt-3">
              <div className="min-w-0 flex-1">
                <div className="cj-suave text-[12px]">Monto pagado</div>
                <div className={cn("text-xl font-bold leading-tight tabular-nums", parcial ? "cj-amarillo" : "cj-verde")}>
                  {money(Number(run.amount_paid ?? 0))}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="cj-suave text-[12px]">Fecha de pago</div>
                <div className="cj-texto text-[14px] font-semibold tabular-nums">{fechaPago ?? "Sin pago"}</div>
              </div>
              <ChevronRight className="cj-suave mb-0.5 size-5 shrink-0" />
            </div>
          </button>
        );
      })}

      {openRun && vista === "detalle" && (
        <PantallaCompleta titulo={`Liquidación #${openRun.run_number}`} onVolver={() => setOpenRun(null)}>
          <PagoDetalleContent
            run={openRun}
            payments={runPayments}
            services={null}
            loadingServices={false}
            hideServices
            periodo={textoPeriodo(openRun)}
            saldoAdelantosAnterior={saldoAnterior}
            paidAtDisplayOverride={RUN_PAID_AT_DISPLAY_OVERRIDES[openRun.id] ?? null}
          />
          {botonSeccion(<Scissors className="cj-violeta size-5" />, "Ver servicios liquidados", () => setVista("servicios"))}
          {botonSeccion(<HandCoins className="cj-rojo size-5" />, "Ver adelantos y ajustes", () => setVista("ajustes"))}
        </PantallaCompleta>
      )}

      {openRun && vista === "servicios" && (
        <PantallaCompleta
          titulo="Servicios liquidados"
          subtitulo={`Liquidación #${openRun.run_number}`}
          onVolver={() => setVista("detalle")}
        >
          {!servicios ? (
            <div className="cj-suave py-10 text-center text-sm">Cargando…</div>
          ) : (
            <>
              {servicios.incluidas.length === 0 ? (
                <div className="cj-tarjeta cj-suave px-4 py-8 text-center text-sm">
                  No hay servicios para mostrar de esta liquidación.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {renderCollapsibleDays(
                    withDayHeaders(servicios.incluidas.map((c: any) => ({ kind: "venta", at: c.created_at, commission: c }))),
                    dayCollapse,
                    (item: any) => (
                      <VentaRow key={item.commission.id} c={item.commission} soloHora commissionsMap={employeeCommissionsMap} />
                    ),
                  )}
                </div>
              )}
              {servicios.otras.length > 0 && (
                <details className="cj-tarjeta">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">
                      <span className="cj-texto block text-[15px] font-semibold">No entraron en esta liquidación ({servicios.otras.length})</span>
                      <span className="cj-suave block text-[12.5px]">
                        {Array.from(new Set(servicios.otras.map((o) => o.motivo))).join(" · ")}
                      </span>
                    </span>
                    <ChevronRight className="cj-suave size-5 shrink-0" />
                  </summary>
                  <div className="cj-linea divide-y border-t px-4">
                    {servicios.otras.map(({ fila, motivo }) => (
                      <div key={fila.id} className="cj-linea flex items-center justify-between gap-3 py-2.5 text-[13px]">
                        <div className="min-w-0">
                          <div className="cj-texto truncate font-semibold">{fila.sale?.client_name ?? "Sin cliente"}</div>
                          <div className="cj-suave truncate">
                            {fila.created_at
                              ? new Date(fila.created_at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })
                              : "—"}
                            {" · "}
                            {fila.sale?.service_name ?? "—"}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="cj-texto font-semibold tabular-nums">{money(Number(fila.sale?.total ?? 0))}</div>
                          <div className="cj-amarillo text-[12px]">{motivo}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </PantallaCompleta>
      )}

      {openRun && vista === "ajustes" && (
        <PantallaCompleta
          titulo="Adelantos y ajustes"
          subtitulo={`Liquidación #${openRun.run_number}`}
          onVolver={() => setVista("detalle")}
        >
          <AdelantosYAjustes run={openRun} advances={runAdvances} saldoAdelantosAnterior={saldoAnterior} />
        </PantallaCompleta>
      )}
    </div>
  );
}
