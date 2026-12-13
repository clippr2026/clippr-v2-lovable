// Contenido de los modales "Ver detalle" de un Movimiento — un componente
// por tipo (Pago, Adelanto, Ajuste, Deducción), cada uno con su propia
// identidad visual premium (azul/verde/rojo) pero el mismo lenguaje de
// diseño: gradiente sutil, borde con brillo, sombra difusa, divisores
// tintados. Usados tanto por Caja > Liquidaciones como por el Panel del
// profesional, siempre envueltos en el mismo `AgendaCenteredModal` de cada
// pantalla — acá solo vive el contenido, sin fetch propio: cada pantalla ya
// tiene los datos (payments/advances/services) resueltos.
import * as React from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PAY_METHOD_LABEL, type PayMethod } from "@/components/cash-register/register-payment";
import { displayResponsable, fmtDetalleDateTime, isInternalNote, money } from "./movimiento-format";
import { VentaRow } from "./unified-row";
import { desgloseLiquidacion } from "@/lib/liquidacion-detalle";
import type { EmployeeCommissionMap } from "@/lib/service-pricing";
import { etiquetaVentaAnulada } from "@/lib/historial-movimientos";

// Portal a document.body: este popover suele vivir dentro de modales con
// overflow-y-auto — sin portal queda recortado por ese overflow.
export function InfoPopover({ text }: { text: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [coords, setCoords] = React.useState<{ top: number; left: number } | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const supportsHover = React.useRef(false);
  React.useEffect(() => {
    supportsHover.current = typeof window !== "undefined" && window.matchMedia?.("(hover: hover)").matches;
  }, []);

  const updatePosition = React.useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const halfPanel = 112;
    const idealLeft = rect.left + rect.width / 2;
    const clampedLeft = Math.min(Math.max(idealLeft, halfPanel + 8), window.innerWidth - halfPanel - 8);
    setCoords({ top: rect.bottom + 8, left: clampedLeft });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    updatePosition();
    function handleOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  return (
    <span className="relative inline-flex shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        onMouseEnter={() => supportsHover.current && setOpen(true)}
        onMouseLeave={() => supportsHover.current && setOpen(false)}
        aria-label="Más información"
        aria-expanded={open}
        className="-m-2 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white/32 transition hover:text-white/65"
      >
        <Info className="size-3.5" />
      </button>
      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            onClick={(event) => event.stopPropagation()}
            style={{ position: "fixed", top: coords.top, left: coords.left, transform: "translateX(-50%)" }}
            className="z-[70] w-56 rounded-2xl border border-white/[0.12] bg-[#0A0D18] p-3 text-left normal-case shadow-[0_20px_60px_rgba(0,0,0,0.6)]"
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar"
              className="absolute right-2 top-2 text-white/35 transition hover:text-white/70"
            >
              <X className="size-3" />
            </button>
            <div className="pr-4 text-[11px] font-normal leading-relaxed tracking-normal text-white/70">{text}</div>
          </div>,
          document.body,
        )}
    </span>
  );
}

export type PagoDetalleRun = {
  professional_name: string | null;
  previous_balance: number;
  new_commissions: number;
  // Propinas de este período — siempre separadas de new_commissions, tanto
  // acá como en prepare_settlement_run (nunca se suman en una sola cifra).
  new_tips?: number;
  adjustments: number;
  adjustment_items: { amount: number; reason: string }[] | null;
  deductions: number;
  deduction_items: { amount: number; reason: string }[] | null;
  advances: number;
  total_to_settle: number;
  amount_paid: number;
  period_start_at: string | null;
  prepared_at: string;
  service_count?: number | null;
  recovered_commissions?: number | null;
  recovered_tips?: number | null;
  presentismo_adjustment?: number | null;
  advance_balance_carried?: number | null;
};

export type PagoDetallePayment = {
  id: string;
  payment_method: string | null;
  amount: number;
  paid_at: string;
  paid_by_name: string;
  note: string | null;
};

export type PagoDetalleAdvance = {
  id: string;
  advanced_at: string;
  amount: number;
  note: string | null;
};

export type PagoDetalleService = {
  id: string;
  amount: number;
  created_at: string | null;
  sale: {
    client_name: string | null;
    service_name: string | null;
    total: number | null;
    amount: number | null;
    method: string | null;
    payment_method: string | null;
  } | null;
};

export function PagoDetalleContent({
  run,
  payments,
  services,
  loadingServices,
  hideServices = false,
  paidAtDisplayOverride = null,
  commissionsMap = null,
  saldoAdelantosAnterior = 0,
  periodo = null,
}: {
  // Adelantos que la liquidación anterior no alcanzó a descontar y se restaron en esta.
  saldoAdelantosAnterior?: number;
  periodo?: string | null;
  run: PagoDetalleRun;
  payments: PagoDetallePayment[];
  advances?: PagoDetalleAdvance[];
  services: PagoDetalleService[] | null;
  loadingServices: boolean;
  // Panel del profesional > Historial ya muestra sus propias "Ventas
  // incluidas" (con VentaRow, detalle de descuento/promo/propina) debajo
  // de este componente — sin esto, el bloque "Servicios incluidos" de
  // acá (más simple, sin esos campos) se duplicaba con un mensaje de
  // "Sin servicios" de más, sin aportar nada.
  hideServices?: boolean;
  // Excepción visual puntual (liquidación #101 de Melany, pedido explícito
  // del negocio) — reemplaza SOLO el texto mostrado en "Fecha y hora" de
  // Datos del pago, sin tocar paid_at real ni ningún cálculo. Quien decide
  // si corresponde vive en historial-panel-view.tsx, nunca acá.
  paidAtDisplayOverride?: string | null;
  // Reenviado tal cual a VentaRow (Servicios incluidos) para que filtre del
  // concepto los productos sin comisión activa — ver resolveDisplayConcept.
  commissionsMap?: EmployeeCommissionMap | null;
}) {
  const remaining = Math.max(Number(run.total_to_settle) - Number(run.amount_paid), 0);
  // Mismo criterio de tolerancia que isPaymentFull/isRunEffectivelySettled
  // (movimiento-format.ts) — un resto menor a $1 es redondeo entre
  // comisiones/adelantos con centavos, nunca plata real pendiente.
  const isFullyPaid = remaining < 1;
  const sortedPayments = [...payments].sort((a, b) => String(a.paid_at ?? "").localeCompare(String(b.paid_at ?? "")));
  const firstPayment = sortedPayments[0] ?? null;
  const realServices = (services ?? []).filter((s) => Number(s.amount ?? 0) > 0);
  const lineas = desgloseLiquidacion(run, saldoAdelantosAnterior);
  const sinPago = sortedPayments.length === 0;
  const fila = (etiqueta: React.ReactNode, valor: React.ReactNode, clase = "cj-texto") => (
    <div className="flex items-start justify-between gap-3">
      <span className="cj-suave">{etiqueta}</span>
      <span className={cn("min-w-0 text-right font-semibold tabular-nums", clase)}>{valor}</span>
    </div>
  );
  const metodo = (m: string | null) => PAY_METHOD_LABEL[m as PayMethod] ?? m ?? "—";
  const detalleItems = (items: { amount: number; reason: string }[] | null | undefined) =>
    Array.isArray(items) && items.length > 0 ? (
      <InfoPopover
        text={
          <div className="space-y-1.5">
            {items.map((item, i) => (
              <div key={i} className="flex items-center justify-between gap-2">
                <span className="text-white/70">{item.reason}</span>
                <span className="shrink-0 font-semibold text-white">{money(Number(item.amount))}</span>
              </div>
            ))}
          </div>
        }
      />
    ) : null;

  return (
    <div className="space-y-3">
      <div className="cj-tarjeta px-4 py-5 text-center">
        <div className="cj-suave text-[13px] font-medium">Monto pagado</div>
        <div className={cn("mt-1 text-[34px] font-bold leading-none tabular-nums", isFullyPaid ? "cj-verde" : "cj-amarillo")}>
          {money(Number(run.amount_paid))}
        </div>
        <div className={cn("mt-2 text-sm font-semibold", isFullyPaid ? "cj-verde" : "cj-amarillo")}>
          {!isFullyPaid ? "Pago parcial" : sinPago ? "Cerrada sin pago" : "Liquidación completa"}
        </div>
      </div>

      <div className="cj-tarjeta px-4 py-4 text-sm">
        <div className="cj-texto text-base font-bold">Resumen de liquidación</div>
        <div className="cj-linea mt-3 space-y-2.5 border-t pt-3">
          {fila("Profesional", run.professional_name || "—")}
          {periodo && fila("Período", periodo)}
          {run.service_count != null && fila("Servicios", run.service_count)}
          {lineas.map((l) => (
            <React.Fragment key={l.clave}>
              {fila(
                <span className="inline-flex items-center gap-1">
                  {l.etiqueta}
                  {l.clave === "adicionales" && detalleItems(run.adjustment_items)}
                  {l.clave === "deducciones" && detalleItems(run.deduction_items)}
                </span>,
                `${l.importe < 0 ? "−" : ""}${money(Math.abs(l.importe))}`,
                l.clave === "diferencia" ? "cj-amarillo" : l.importe < 0 ? "cj-rojo" : "cj-texto",
              )}
            </React.Fragment>
          ))}
        </div>
        <div className="cj-linea mt-3 space-y-2.5 border-t pt-3">
          <div className="flex items-center justify-between gap-3">
            <span className="cj-texto text-[15px] font-bold">Total final registrado</span>
            <span className="cj-texto text-lg font-bold tabular-nums">{money(Number(run.total_to_settle))}</span>
          </div>
          {fila("Saldo pendiente", money(remaining), isFullyPaid ? "cj-verde" : "cj-amarillo")}
        </div>
      </div>

      {firstPayment && (
        <div className="cj-tarjeta px-4 py-4 text-sm">
          <div className="cj-texto text-base font-bold">Datos del pago</div>
          <div className="cj-linea mt-3 space-y-2.5 border-t pt-3">
            {fila("Fecha y hora", paidAtDisplayOverride ?? (firstPayment.paid_at ? fmtDetalleDateTime(firstPayment.paid_at) : "—"))}
            {sortedPayments.length === 1
              ? fila("Medio de pago", metodo(firstPayment.payment_method))
              : sortedPayments.map((p, i) => (
                  <React.Fragment key={p.id ?? i}>{fila(metodo(p.payment_method), money(Number(p.amount ?? 0)))}</React.Fragment>
                ))}
            {fila("Registrado por", displayResponsable(firstPayment.paid_by_name))}
            {firstPayment.note && !isInternalNote(firstPayment.note) && fila("Nota", firstPayment.note)}
          </div>
        </div>
      )}

      {!hideServices && (
        <div>
          <div className="cj-suave mb-2 text-[13px] font-semibold">Servicios incluidos</div>
          {loadingServices ? (
            <div className="cj-suave py-6 text-center text-sm">Cargando…</div>
          ) : realServices.length === 0 ? (
            <div className="cj-suave py-6 text-center text-sm">Sin servicios en esta liquidación.</div>
          ) : (
            // VentaRow (unified-row.tsx): la misma fila de Movimientos, con la misma lógica de descuentos y promos.
            <div className="space-y-2">
              {realServices.map((c) => (
                <VentaRow key={c.id} c={c} commissionsMap={commissionsMap} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AdelantoDetalleContent({
  professionalName,
  advance,
}: {
  professionalName: string;
  advance: {
    amount: number;
    payment_method: string | null;
    advanced_at: string;
    // Ver 20261028170000_professional_advances_display_date.sql — null/
    // ausente = mostrar advanced_at, como siempre.
    display_date?: string | null;
    registered_by_name: string;
    note: string | null;
  };
}) {
  const fechaMostrada = advance.display_date ?? advance.advanced_at;
  return (
    <div className="overflow-hidden rounded-2xl border border-rose-300/25 bg-[linear-gradient(135deg,rgba(244,63,94,0.14),rgba(8,11,20,0.96),rgba(2,4,12,0.98))] text-sm shadow-[0_0_40px_rgba(244,63,94,0.12),0_18px_55px_-34px_rgba(0,0,0,1)]">
      <div className="divide-y divide-rose-300/10">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Profesional</span>
          <span className="font-semibold text-white">{professionalName}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Monto adelantado</span>
          <span className="font-bold tabular-nums text-rose-300">{money(Number(advance.amount ?? 0))}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Método</span>
          <span className="font-semibold capitalize text-white">{advance.payment_method ?? "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Fecha y hora</span>
          <span className="font-semibold text-white">
            {fechaMostrada ? fmtDetalleDateTime(fechaMostrada) : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Registrado por</span>
          <span className="font-semibold text-white">{displayResponsable(advance.registered_by_name)}</span>
        </div>
        {advance.note && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="text-white/50">Nota</span>
            <span className="truncate font-semibold text-white">{advance.note}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export type ItemsDetalleData = {
  professionalName: string | null;
  preparedByName: string;
  preparedAt: string;
  amount: number;
  items: { amount: number; reason: string }[];
};

function ItemsDetalleContent({ data, tone }: { data: ItemsDetalleData; tone: "ajuste" | "deduccion" }) {
  const isAjuste = tone === "ajuste";
  const border = isAjuste ? "border-emerald-300/25" : "border-rose-300/25";
  const gradient = isAjuste
    ? "bg-[linear-gradient(135deg,rgba(16,185,129,0.14),rgba(8,11,20,0.96),rgba(2,4,12,0.98))]"
    : "bg-[linear-gradient(135deg,rgba(244,63,94,0.14),rgba(8,11,20,0.96),rgba(2,4,12,0.98))]";
  const shadow = isAjuste
    ? "shadow-[0_0_40px_rgba(16,185,129,0.12),0_18px_55px_-34px_rgba(0,0,0,1)]"
    : "shadow-[0_0_40px_rgba(244,63,94,0.12),0_18px_55px_-34px_rgba(0,0,0,1)]";
  const divide = isAjuste ? "divide-emerald-300/10" : "divide-rose-300/10";
  const amountColor = isAjuste ? "text-emerald-300" : "text-rose-300";
  const sign = isAjuste ? "+" : "−";

  return (
    <div className={cn("overflow-hidden rounded-2xl border text-sm", border, gradient, shadow)}>
      <div className={cn("divide-y", divide)}>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Profesional</span>
          <span className="font-semibold text-white">{data.professionalName || "—"}</span>
        </div>
        {data.items.map((item, i) => (
          <div key={i} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="text-white/50">{item.reason}</span>
            <span className={cn("font-semibold", amountColor)}>
              {sign}
              {money(Number(item.amount))}
            </span>
          </div>
        ))}
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="font-bold text-white/70">Total</span>
          <span className={cn("text-base font-bold", amountColor)}>
            {sign}
            {money(data.amount)}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Preparado por</span>
          <span className="font-semibold text-white">{displayResponsable(data.preparedByName)}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Fecha y hora</span>
          <span className="font-semibold text-white">{fmtDetalleDateTime(data.preparedAt)}</span>
        </div>
      </div>
    </div>
  );
}

export function AjusteDetalleContent({ data }: { data: ItemsDetalleData }) {
  return <ItemsDetalleContent data={data} tone="ajuste" />;
}

export function DeduccionDetalleContent({ data }: { data: ItemsDetalleData }) {
  return <ItemsDetalleContent data={data} tone="deduccion" />;
}

// "Venta anulada" — ver historial-movimientos.ts (HistorialVentaAnuladaRow) y
// 20261026020000_void_adjustment_settlement_tracking.sql. Tono violeta,
// distinto del verde/rojo de Ajuste/Deducción y del rojo de Adelanto —
// pedido explícito de distinguirlo visualmente de un adelanto normal,
// aunque aparezca en la misma lista.
export function VentaAnuladaDetalleContent({ data }: { data: import("@/lib/historial-movimientos").HistorialVentaAnuladaRow }) {
  const isCompensado = Boolean(data.appliedSettlementRunId);
  // "credito" — ver restore_payment_authorized: la venta se restableció
  // después de que su deducción ya se había compensado en una liquidación
  // cerrada (que no se toca) — esto es un crédito A FAVOR del profesional,
  // nunca otra deducción. Mismo monto, signo y título opuestos.
  const isCredito = data.kind === "credito";
  const metodoLabel = data.method
    ? (PAY_METHOD_LABEL[data.method as PayMethod] ?? data.method)
    : "—";
  return (
    <div className="overflow-hidden rounded-2xl border border-violet-300/25 bg-[linear-gradient(135deg,rgba(167,139,250,0.14),rgba(8,11,20,0.96),rgba(2,4,12,0.98))] text-sm shadow-[0_0_40px_rgba(167,139,250,0.12),0_18px_55px_-34px_rgba(0,0,0,1)]">
      <div className="flex items-center justify-between px-3.5 py-2.5">
        <span className="text-sm font-bold text-white">
          {isCredito && data.accion !== "void" ? (data.concepto === "propina" ? "Crédito por venta restablecida (propina)" : "Crédito por venta restablecida") : etiquetaVentaAnulada(data)}
        </span>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
            isCompensado
              ? "text-emerald-300 bg-emerald-400/10 ring-emerald-400/20"
              : "text-amber-300 bg-amber-400/10 ring-amber-400/20",
          )}
        >
          {isCompensado ? "Compensado" : "Pendiente"}
        </span>
      </div>
      <div className="divide-y divide-violet-300/10">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Número de venta</span>
          <span className="font-semibold text-white">#{data.saleId.slice(-6).toUpperCase()}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Fecha y hora de la venta</span>
          <span className="font-semibold text-white">
            {data.saleCreatedAt ? fmtDetalleDateTime(data.saleCreatedAt) : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Cliente</span>
          <span className="font-semibold text-white">{data.clientName || "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Profesional</span>
          <span className="font-semibold text-white">{data.professionalName || "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Servicio/producto</span>
          <span className="font-semibold text-white">{data.serviceName || "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Importe original cobrado</span>
          <span className="font-semibold text-white">{money(data.saleTotal)}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Medio de pago</span>
          <span className="font-semibold capitalize text-white">{metodoLabel}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">{isCredito ? "Crédito a favor del profesional" : data.origen === "correccion" ? (data.concepto === "propina" ? "Baja de propina" : "Baja de comisión") : data.concepto === "propina" ? "Propina ya pagada" : "Comisión ya pagada"}</span>
          <span className={cn("font-semibold", isCredito ? "text-emerald-300" : "text-violet-300")}>
            {isCredito ? "+" : ""}
            {money(data.commissionAmount)}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Liquidación donde se pagó</span>
          <span className="font-semibold text-white">
            {data.originalSettlementRunNumber != null ? `#${data.originalSettlementRunNumber}` : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <span className="text-white/50">{isCredito ? "Motivo del restablecimiento" : "Motivo de la anulación"}</span>
          <span className="truncate font-semibold text-white">{data.reason || "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">{isCredito ? "Restablecido por" : "Anulado por"}</span>
          <span className="font-semibold text-white">{displayResponsable(data.performedByName)}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Autorizado por</span>
          <span className="font-semibold text-white">{data.authorizedByName || "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">{isCredito ? "Fecha y hora del restablecimiento" : "Fecha y hora de la anulación"}</span>
          <span className="font-semibold text-white">{fmtDetalleDateTime(data.voidedAt)}</span>
        </div>
        {isCompensado ? (
          <>
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="text-white/50">Compensado en liquidación</span>
              <span className="font-semibold text-emerald-300">
                {data.appliedSettlementRunNumber != null ? `#${data.appliedSettlementRunNumber}` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="text-white/50">Fecha de la compensación</span>
              <span className="font-semibold text-white">
                {data.appliedAt ? fmtDetalleDateTime(data.appliedAt) : "—"}
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-white/50">Estado</span>
            <span className="font-semibold text-amber-300">Pendiente de la próxima liquidación</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Presentismo de UNA jornada confirmada — ver historial-movimientos.ts
// (HistorialPresentismoRow) y la migración de presentismo
// (attendance_confirmations/attendance_adjustments). Un único movimiento
// diario, nunca por venta. Tono según impacto: rojo si descontó, verde si
// no descontó nada o si fue un ajuste a favor.
export function PresentismoDetalleContent({
  data,
}: {
  data: import("@/lib/historial-movimientos").HistorialPresentismoRow;
}) {
  const statusLabel = data.status === "a_tiempo" ? "A tiempo" : data.status === "tarde" ? "Tarde" : "Ausente";
  const statusClass =
    data.status === "a_tiempo"
      ? "text-emerald-300 bg-emerald-400/10 ring-emerald-400/20"
      : data.status === "tarde"
        ? "text-rose-300 bg-rose-400/10 ring-rose-400/20"
        : "text-zinc-300 bg-zinc-400/10 ring-zinc-400/20";
  const amount = data.discountAmountApplied;
  const amountColor = amount > 0 ? "text-rose-300" : "text-emerald-300";
  const amountSign = amount === 0 ? "" : amount > 0 ? "-" : "+";
  const borderTone = amount > 0 ? "border-rose-400/25" : "border-emerald-400/25";
  const bgTone =
    amount > 0
      ? "bg-[linear-gradient(135deg,rgba(244,63,94,0.13),rgba(20,7,9,0.94),rgba(10,3,4,0.96))]"
      : "bg-[linear-gradient(135deg,rgba(52,211,153,0.10),rgba(5,14,11,0.95),rgba(2,8,6,0.98))]";
  return (
    <div className={cn("overflow-hidden rounded-2xl border text-sm", borderTone, bgTone)}>
      <div className="flex items-center justify-between px-3.5 py-2.5">
        <span className="text-sm font-bold text-white">Puntualidad</span>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1", statusClass)}>
          {statusLabel}
        </span>
      </div>
      <div className="divide-y divide-white/10">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Fecha</span>
          <span className="font-semibold text-white">
            {new Date(`${data.date}T12:00:00`).toLocaleDateString("es-AR", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Horario programado</span>
          <span className="font-semibold text-white">
            {data.expectedStartAt
              ? new Date(data.expectedStartAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })
              : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Hora real de llegada</span>
          <span className="font-semibold text-white">
            {data.effectiveClockInAt
              ? new Date(data.effectiveClockInAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })
              : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Minutos de tardanza</span>
          <span className="font-semibold text-white">{data.lateMinutes > 0 ? `${data.lateMinutes} min` : "—"}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">{data.penaltyOverridden ? "Ajuste manual" : "Ajuste automático"}</span>
          <span className={cn("text-base font-bold", amountColor)}>
            {amountSign}
            {money(Math.abs(amount))}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Confirmado por</span>
          <span className="font-semibold text-white">{displayResponsable(data.confirmedByName)}</span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-white/50">Fecha y hora de confirmación</span>
          <span className="font-semibold text-white">{fmtDetalleDateTime(data.confirmedAt)}</span>
        </div>
      </div>
    </div>
  );
}
