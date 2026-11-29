import * as React from "react";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { toast } from "sonner";
import { Search, X, Loader2, Check, Clock, ChevronRight, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import {
  ACTIVE_PAY_METHODS,
  PAY_METHOD_LABEL,
  type PayMethod,
} from "@/components/cash-register/register-payment";
import type { Employee } from "@/components/cash-register/use-caja-data";

// ============================================================================
// Caja → Ingresar dinero → Cobrar pendiente
// ============================================================================
// Pantalla nueva (sección 2.B del pedido): lista de ventas con saldo
// pendiente (payments.status en pendiente/parcial — ver
// 20261023010000_pending_payments_schema.sql), con buscador/filtros, y un
// formulario de cobro que llama a la RPC collect_pending_payment (ver
// 20261023030000_collect_pending_payment.sql). Nunca crea una venta nueva:
// el cobro queda vinculado al mismo payments.id de siempre.
// ============================================================================

export type PendingDebt = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  employee_id: string | null;
  created_at: string;
  total: number;
  collected_amount: number;
  status: "pendiente" | "parcial" | string;
  method: string | null;
  branch_id: string | null;
};

function fmtMoney(n: number) {
  return `$${Math.round(n).toLocaleString("es-AR")}`;
}

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch {
    return iso;
  }
}

// Server-side: trae ventas con saldo (pendiente/parcial) del negocio,
// filtradas por sucursal/profesional/fecha/cliente — nunca trae TODO para
// filtrar en el cliente (una barbería con historial largo podría tener
// cientos de deudas acumuladas).
export async function searchPendingDebts(params: {
  businessId: string;
  branchId?: string | null;
  query?: string;
  employeeId?: string | null;
  /** Solo las deudas de este cliente (por ficha, o por nombre si la venta no tiene ficha). */
  clientId?: string | null;
  clientName?: string | null;
  status?: "pendiente" | "parcial" | "todos";
  dateFrom?: string | null;
  dateTo?: string | null;
}): Promise<PendingDebt[]> {
  let q = supabase
    .from("payments")
    .select(
      "id,client_name,service_name,employee_id,created_at,total,amount,collected_amount,status,method,payment_method,branch_id",
    )
    .eq("business_id", params.businessId)
    .order("created_at", { ascending: false })
    .limit(300);

  if (params.status === "pendiente" || params.status === "parcial") {
    q = q.eq("status", params.status);
  } else {
    q = q.in("status", ["pendiente", "parcial"]);
  }
  if (params.branchId) q = q.or(`branch_id.eq.${params.branchId},branch_id.is.null`);
  if (params.employeeId) q = q.eq("employee_id", params.employeeId);
  if (params.clientId) {
    const nombre = (params.clientName ?? "").replace(/[%,()"]/g, " ").trim();
    q = nombre
      ? q.or(`client_id.eq.${params.clientId},and(client_id.is.null,client_name.ilike.${nombre})`)
      : q.eq("client_id", params.clientId);
  }
  if (params.dateFrom) q = q.gte("created_at", params.dateFrom);
  if (params.dateTo) q = q.lte("created_at", params.dateTo);
  if (params.query?.trim()) {
    const s = params.query.trim().replace(/[%,()]/g, " ").trim();
    if (s) q = q.ilike("client_name", `%${s}%`);
  }

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    client_name: (r.client_name as string | null) ?? null,
    service_name: (r.service_name as string | null) ?? null,
    employee_id: (r.employee_id as string | null) ?? null,
    created_at: String(r.created_at),
    total: Number(r.total ?? r.amount ?? 0),
    collected_amount: Number(r.collected_amount ?? 0),
    status: String(r.status ?? "pendiente"),
    method: (r.method as string | null) ?? (r.payment_method as string | null) ?? null,
    branch_id: (r.branch_id as string | null) ?? null,
  }));
}

// Total acumulado pendiente de cobro (todas las deudas abiertas del
// negocio, no solo las de hoy — una deuda de hace tres semanas sigue
// siendo plata que falta cobrar) — para el stat card "Pendiente de
// cobro" de Facturación. Separado del total ya cobrado por completo.
export async function getPendingDebtSummary(
  businessId: string,
  branchId?: string | null,
): Promise<{ total: number; count: number }> {
  let q = supabase
    .from("payments")
    .select("total,amount,collected_amount")
    .eq("business_id", businessId)
    .in("status", ["pendiente", "parcial"])
    .limit(2000);
  if (branchId) q = q.or(`branch_id.eq.${branchId},branch_id.is.null`);

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<{ total: number | null; amount: number | null; collected_amount: number | null }>;
  const total = rows.reduce(
    (s, r) => s + Math.max(0, Number(r.total ?? r.amount ?? 0) - Number(r.collected_amount ?? 0)),
    0,
  );
  return { total, count: rows.length };
}

// Hook liviano — carga al montar/cambiar negocio-sucursal, expone
// refresh() para volver a pedirlo después de un cobro (CobrarPendienteModal
// ya llama a data.refresh() del caller, que puede encadenar este refresh
// también).
// Último resumen de deudas conocido por negocio+sucursal, solo en memoria (se
// pierde al recargar la página a propósito: nunca se muestra un dato financiero
// viejo como definitivo). Sirve para que, al volver a Caja dentro de la misma
// sesión, la tarjeta "Deudas de clientes" se pinte de entrada si hay deuda en
// vez de aparecer recién al terminar de cargar; el fetch real la corrige solo.
const pendingDebtSummaryCache = new Map<string, { total: number; count: number }>();

export function usePendingDebtSummary(businessId: string | null, branchId: string | null) {
  const cacheKey = `${businessId ?? ""}:${branchId ?? ""}`;
  const cached = pendingDebtSummaryCache.get(cacheKey);
  const [total, setTotal] = React.useState(cached?.total ?? 0);
  const [count, setCount] = React.useState(cached?.count ?? 0);
  const [loading, setLoading] = React.useState(!cached);

  const load = React.useCallback(async () => {
    if (!businessId) {
      setLoading(false);
      return;
    }
    try {
      const summary = await getPendingDebtSummary(businessId, branchId);
      pendingDebtSummaryCache.set(`${businessId}:${branchId ?? ""}`, { total: summary.total, count: summary.count });
      setTotal(summary.total);
      setCount(summary.count);
    } catch {
      // Silencioso — este stat es informativo, nunca debe tumbar el resto
      // de Facturación si falla.
    } finally {
      setLoading(false);
    }
  }, [businessId, branchId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return { total, count, loading, refresh: load };
}

export async function collectPendingPayment(input: {
  businessId: string;
  branchId?: string | null;
  paymentId: string;
  amount: number;
  method: PayMethod;
  collectedBy: string;
  collectedByName?: string | null;
  observations?: string | null;
  receiptPath?: string | null;
  idempotencyKey?: string | null;
  // 'externo': cuenta como venta pero no suma al efectivo ni al dinero en cuenta de la caja.
  fundsSource?: "caja" | "externo";
}): Promise<{
  payment_collection_id: string;
  payment_id: string;
  new_status: string;
  new_collected_amount: number;
  new_pending_amount: number;
}> {
  const { data, error } = await supabase.rpc("collect_pending_payment" as any, {
    p_business_id: input.businessId,
    p_payment_id: input.paymentId,
    p_amount: input.amount,
    p_method: input.method,
    p_collected_by: input.collectedBy,
    p_branch_id: input.branchId ?? null,
    p_receipt_path: input.receiptPath ?? null,
    p_observations: input.observations ?? null,
    p_collected_by_name: input.collectedByName ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_funds_source: input.fundsSource ?? "caja",
  });
  if (error) throw new Error(error.message || "No se pudo registrar el cobro");
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Respuesta vacía del servidor al cobrar el pendiente");
  return row as {
    payment_collection_id: string;
    payment_id: string;
    new_status: string;
    new_collected_amount: number;
    new_pending_amount: number;
  };
}

export type PaymentCollectionHistoryItem = {
  id: string;
  amount: number;
  method: string | null;
  collected_at: string;
  collected_by_name: string | null;
  observations: string | null;
  receipt_path: string | null;
  // Reversión (ver reverse_payment_collection) — nunca se borra/edita el
  // renglón original, se marca acá para que el historial muestre "cobro
  // revertido" en vez de ocultarlo o dejarlo ambiguo.
  reverses_id: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
};

// Historial completo (todos los cobros, incluidas reversiones) de UNA
// venta puntual — se pide on-demand al desplegar una fila agrupada en
// Movimientos de caja, nunca precargado: una venta puede tener semanas de
// cobros parciales acumulados que no hace falta traer si nadie despliega
// el detalle.
export async function getPaymentCollectionHistory(paymentId: string): Promise<PaymentCollectionHistoryItem[]> {
  const { data, error } = await supabase
    .from("payment_collections")
    .select("id,amount,method,collected_at,collected_by_name,observations,receipt_path,reverses_id,reversed_at,reversal_reason")
    .eq("payment_id", paymentId)
    .order("collected_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    amount: Number(r.amount ?? 0),
    method: (r.method as string | null) ?? null,
    collected_at: String(r.collected_at),
    collected_by_name: (r.collected_by_name as string | null) ?? null,
    observations: (r.observations as string | null) ?? null,
    receipt_path: (r.receipt_path as string | null) ?? null,
    reverses_id: (r.reverses_id as string | null) ?? null,
    reversed_at: (r.reversed_at as string | null) ?? null,
    reversal_reason: (r.reversal_reason as string | null) ?? null,
  }));
}

function StatusChip({ status }: { status: string }) {
  const isParcial = status === "parcial";
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
        isParcial ? "bg-amber-400/15 text-amber-200" : "bg-rose-400/15 text-rose-200",
      )}
    >
      {isParcial ? "Parcial" : "Pendiente"}
    </span>
  );
}

function DebtRow({
  debt,
  employeeName,
  onClick,
}: {
  debt: PendingDebt;
  employeeName: string;
  onClick: () => void;
}) {
  const saldo = Math.max(0, debt.total - debt.collected_amount);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5 text-left transition hover:border-violet-400/40"
      style={{ background: CARD_LUZ }}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-semibold text-white">{debt.client_name || "Cliente del mostrador"}</p>
        <p className="truncate text-xs text-white/60">{debt.service_name || "Venta"}</p>
        <p className="text-[11px] text-white/45">
          {fmtDate(debt.created_at)} · {employeeName}
          {debt.collected_amount > 0 && <> · ya abonado {fmtMoney(debt.collected_amount)}</>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex flex-col items-end gap-1">
          <span className="text-base font-semibold tabular-nums text-amber-200">{fmtMoney(saldo)}</span>
          <StatusChip status={debt.status} />
        </div>
        <ChevronRight className="size-4 text-white/30" />
      </div>
    </button>
  );
}

export function CollectForm({
  debt,
  employeeName,
  businessId,
  branchId,
  collectedBy,
  collectedByName,
  onDone,
  onBack,
}: {
  debt: PendingDebt;
  employeeName: string;
  businessId: string;
  branchId: string | null;
  collectedBy: string;
  collectedByName?: string | null;
  onDone: (result: { newStatus: string; amount: number }) => void;
  onBack: () => void;
}) {
  const saldo = Math.max(0, debt.total - debt.collected_amount);
  const [amountStr, setAmountStr] = React.useState(String(Math.round(saldo)));
  const [method, setMethod] = React.useState<PayMethod>("cash");
  const [fundsSource, setFundsSource] = React.useState<"caja" | "externo">("caja");
  const [observations, setObservations] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyKeyRef = React.useRef<string>(crypto.randomUUID());

  const amount = Number(amountStr.replace(/\D/g, "")) || 0;
  const isTotal = amount >= Math.round(saldo);

  async function handleConfirm() {
    if (amount <= 0) {
      toast.error("Ingresá un importe mayor a $0.");
      return;
    }
    if (amount > saldo + 0.5) {
      toast.error(`No podés cobrar más del saldo pendiente (${fmtMoney(saldo)}).`);
      return;
    }
    setSubmitting(true);
    try {
      const result = await collectPendingPayment({
        businessId,
        branchId,
        paymentId: debt.id,
        amount,
        method,
        collectedBy,
        collectedByName,
        observations: observations.trim() || null,
        receiptPath: null,
        idempotencyKey: idempotencyKeyRef.current,
        fundsSource,
      });
      toast.success(
        result.new_status === "cobrado"
          ? `Pendiente cobrado por completo · ${fmtMoney(amount)}`
          : `Cobro parcial registrado · ${fmtMoney(amount)} · saldo ${fmtMoney(result.new_pending_amount)}`,
      );
      onDone({ newStatus: result.new_status, amount });
    } catch (e) {
      toast.error((e as Error).message || "No se pudo registrar el cobro");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3.5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-sm font-semibold text-white/80 hover:bg-white/10"
      >
        <ArrowLeft className="size-3.5" /> Volver a la lista
      </button>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-1" style={{ background: CARD_LUZ }}>
        <p className="text-sm font-semibold text-white">{debt.client_name || "Cliente del mostrador"}</p>
        <p className="text-xs text-white/55">{debt.service_name || "Venta"}</p>
        <p className="text-[11px] text-white/35">
          {fmtDate(debt.created_at)} · {employeeName}
        </p>
        <div className="mt-1.5 flex items-center justify-between border-t border-white/10 pt-1.5 text-xs">
          <span className="text-white/60">Total venta</span>
          <span className="font-semibold text-white">{fmtMoney(debt.total)}</span>
        </div>
        {debt.collected_amount > 0 && (
          <div className="flex items-center justify-between text-xs">
            <span className="text-white/45">Ya abonado</span>
            <span className="font-semibold text-emerald-300">{fmtMoney(debt.collected_amount)}</span>
          </div>
        )}
        <div className="flex items-center justify-between text-xs">
          <span className="text-white/60">Saldo pendiente</span>
          <span className="font-bold text-amber-200">{fmtMoney(saldo)}</span>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-sm font-semibold text-white">Importe a cobrar</p>
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-white/55">
            $
          </span>
          <input
            value={amount ? amount.toLocaleString("es-AR") : ""}
            onChange={(e) => setAmountStr(e.target.value.replace(/\D/g, "").slice(0, 9))}
            inputMode="numeric"
            className="h-11 w-full rounded-lg border border-emerald-300/30 bg-black/45 pl-8 pr-20 text-left text-lg font-extrabold tabular-nums text-white outline-none focus:border-emerald-300/65 focus:ring-2 focus:ring-emerald-400/20"
          />
          <button
            type="button"
            onClick={() => setAmountStr(String(Math.round(saldo)))}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs font-semibold text-white/70 hover:bg-white/[0.1]"
          >
            TOTAL
          </button>
        </div>
        {!isTotal && amount > 0 && (
          <p className="mt-1 text-[11px] text-amber-200/70">
            Queda ${Math.round(saldo - amount).toLocaleString("es-AR")} pendiente después de este cobro.
          </p>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-sm font-semibold text-white">Medio de pago</p>
        <div className="grid grid-cols-3 gap-1.5">
          {ACTIVE_PAY_METHODS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMethod(m.id)}
              className={cn(
                "h-11 rounded-full border px-2 text-sm font-semibold transition",
                method === m.id
                  ? "border-violet-400/50 bg-violet-500/20 text-violet-100"
                  : "border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/[0.08]",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-sm font-semibold text-white">Dinero en</p>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ["caja", "Ingresa a caja"],
              ["externo", "No ingresa a caja"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFundsSource(id)}
              className={cn(
                "h-11 rounded-full border px-2 text-sm font-semibold transition",
                fundsSource === id
                  ? "border-violet-400/50 bg-violet-500/20 text-violet-100"
                  : "border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/[0.08]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {fundsSource === "externo" && (
          <p className="mt-1.5 text-xs text-white/55">Cuenta como venta, pero no suma al efectivo ni al dinero en cuenta de la caja.</p>
        )}
      </div>

      <div>
        <label className="text-sm font-semibold text-white">Observación (opcional)</label>
        <input
          value={observations}
          onChange={(e) => setObservations(e.target.value)}
          placeholder="Nota interna"
          className="mt-1.5 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm text-white outline-none focus:border-violet-400/50"
        />
      </div>

      <button
        type="button"
        onClick={handleConfirm}
        disabled={submitting || amount <= 0}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#34D399,#10B981)] px-5 text-sm font-bold text-white shadow-[0_0_30px_rgba(16,185,129,0.25)] transition-all hover:brightness-110 disabled:opacity-40"
      >
        {submitting ? (
          <>
            <Loader2 className="size-4 animate-spin" /> Registrando…
          </>
        ) : (
          <>
            {isTotal ? "Confirmar cobro total" : "Confirmar cobro parcial"} <Check className="size-4" />
          </>
        )}
      </button>
    </div>
  );
}

const CARD_LUZ =
  "radial-gradient(110% 90% at 100% 0%, rgba(79,125,255,.16), transparent 62%), radial-gradient(90% 80% at 0% 100%, rgba(139,92,246,.12), transparent 65%)";

export function CobrarPendienteModal({
  businessId,
  branchId,
  employees,
  collectedBy,
  collectedByName,
  onClose,
  onCollected,
  clientId,
  clientName,
  soloIds,
}: {
  businessId: string;
  branchId: string | null;
  employees: Employee[];
  collectedBy: string;
  collectedByName?: string | null;
  onClose: () => void;
  onCollected: () => void;
  /** Si se pasa, la lista muestra solo las deudas de ese cliente (ficha del cliente). */
  clientId?: string | null;
  clientName?: string | null;
  /** Si se pasa, la lista muestra solo esas ventas (aviso de deuda o cobro de un turno). */
  soloIds?: string[];
}) {
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"todos" | "pendiente" | "parcial">("todos");
  const [debts, setDebts] = React.useState<PendingDebt[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selected, setSelected] = React.useState<PendingDebt | null>(null);

  const employeeNameById = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const e of employees) map[e.id] = e.name;
    return map;
  }, [employees]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const rows = await searchPendingDebts({
        businessId,
        branchId,
        query,
        employeeId: null,
        clientId,
        clientName,
        status: statusFilter,
      });
      setDebts(soloIds ? rows.filter((r) => soloIds.includes(r.id)) : rows);
    } catch (e) {
      toast.error((e as Error).message || "No se pudieron cargar los pendientes");
    } finally {
      setLoading(false);
    }
  }, [businessId, branchId, query, statusFilter, clientId, clientName, soloIds]);

  // Debounced — mismo criterio que ClientAutocomplete (250ms).
  React.useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  if (typeof document === "undefined") return null;

  return (
    <VentanaClippr
      titulo={
        <span className="flex items-center gap-2">
          <Clock className="size-4 text-amber-300" /> Cobrar pendiente
        </span>
      }
      onClose={onClose}
    >
      <div>
          {selected ? (
            <CollectForm
              debt={selected}
              employeeName={employeeNameById[selected.employee_id ?? ""] ?? "—"}
              businessId={businessId}
              branchId={branchId}
              collectedBy={collectedBy}
              collectedByName={collectedByName}
              onBack={() => setSelected(null)}
              onDone={() => {
                setSelected(null);
                onCollected();
                load();
              }}
            />
          ) : (
            <div className="space-y-3">
              {!clientId && !soloIds && (
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/38" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar por cliente…"
                  className="h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] pl-10 pr-4 text-sm text-white outline-none placeholder:text-white/35 focus:border-violet-400/50"
                />
              </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {(["todos", "pendiente", "parcial"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={cn(
                      "h-9 rounded-full px-4 text-sm font-semibold transition",
                      statusFilter === s
                        ? "bg-amber-400/20 text-amber-100 ring-1 ring-amber-400/40"
                        : "border border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/[0.08]",
                    )}
                  >
                    {s === "todos" ? "Todos" : s === "pendiente" ? "Pendiente" : "Parcial"}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-10 text-white/40">
                  <Loader2 className="size-5 animate-spin" />
                </div>
              ) : debts.length === 0 ? (
                <div className="py-10 text-center text-sm text-white/40">
                  No hay pagos pendientes {query || statusFilter !== "todos" ? "con ese filtro" : ""}.
                </div>
              ) : (
                <div className="space-y-2">
                  {debts.map((d) => (
                    <DebtRow
                      key={d.id}
                      debt={d}
                      employeeName={employeeNameById[d.employee_id ?? ""] ?? "—"}
                      onClick={() => setSelected(d)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
      </div>
    </VentanaClippr>
  );
}
