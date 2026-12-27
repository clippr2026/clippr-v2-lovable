import * as React from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  Banknote,
  CreditCard,
  FileText,
  Loader2,
  QrCode,
  Wallet,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { VistaComprobante } from "@/components/senas/vista-comprobante";
import { CancelarDeuda } from "@/components/cash-register/cancelar-deuda";
import { getPaymentCollectionHistory } from "@/components/cash-register/cobrar-pendiente";
import { paymentMethodLabel } from "@/components/liquidaciones/movimiento-format";
import {
  armarDesgloseCobro,
  type CobroParcial,
  type FilaCobro,
  type SenaDelTurno,
} from "@/lib/desglose-cobro";

const ICONO_METODO: Record<string, React.ComponentType<{ className?: string }>> = {
  cash: Banknote,
  transfer: ArrowLeftRight,
  card: CreditCard,
  debit: CreditCard,
  credit: CreditCard,
  qr: QrCode,
  mp: QrCode,
  cuenta: Wallet,
};
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const METODO_SENA: Record<string, string> = {
  transfer: "Transferencia",
  cash: "Efectivo",
  mercadopago: "Mercado Pago",
  other: "Otro",
};
const fechaCorta = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d
    .toLocaleString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(",", " ·");
};

// Comprobante de la seña (se guarda aparte del cobro, en el turno).
function ComprobanteSena({ depositId }: { depositId: string }) {
  const [abierto, setAbierto] = React.useState(false);
  const [archivo, setArchivo] = React.useState<{ mime: string; data: string } | null>(null);
  React.useEffect(() => {
    if (!abierto || archivo) return;
    void (async () => {
      const { data } = await (supabase.from("appointment_deposit_proofs" as any) as any)
        .select("mime,data")
        .eq("deposit_id", depositId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) setArchivo(data as { mime: string; data: string });
      else {
        toast.error("No hay comprobante guardado para esta seña.");
        setAbierto(false);
      }
    })();
  }, [abierto, archivo, depositId]);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300 hover:text-sky-200"
      >
        <FileText className="h-3 w-3" /> Ver comprobante
      </button>
      {abierto && typeof document !== "undefined"
        ? createPortal(
            <div
              className="pointer-events-auto fixed inset-0 z-[200] flex flex-col bg-[#08070f]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
                <div className="text-lg font-semibold text-white">Comprobante de la seña</div>
                <button
                  type="button"
                  onClick={() => setAbierto(false)}
                  aria-label="Cerrar"
                  className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {archivo ? (
                  <VistaComprobante mime={archivo.mime} data={archivo.data} />
                ) : (
                  <div className="text-sm text-white/60">Cargando comprobante…</div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

// Costo por cobro del medio de pago (costo financiero) del cobro y corrección del importe realmente acreditado.
function ComisionDelCobro({ payment }: { payment: Record<string, unknown> & { id: string } }) {
  const fee = Number(payment.fee_amount ?? 0) || 0;
  const neto = payment.net_amount == null ? null : Number(payment.net_amount);
  const acreditado = payment.settlement_status === "acreditado";
  const [editando, setEditando] = React.useState(false);
  const [valor, setValor] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [local, setLocal] = React.useState<{
    fee: number;
    neto: number;
    acreditado: boolean;
  } | null>(null);
  if (fee <= 0 && neto == null) return null;
  const feeV = local?.fee ?? fee;
  const brutoV = (neto ?? 0) + fee || Number(payment.total ?? 0);
  const netoV = local?.neto ?? neto ?? brutoV - feeV;
  const acredV = local?.acreditado ?? acreditado;
  async function guardar() {
    const n = Number(valor.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > brutoV) {
      toast.error("Poné un importe entre $0 y lo cobrado.");
      return;
    }
    setGuardando(true);
    const { error } = await supabase.rpc(
      "set_payment_credited_amount" as never,
      {
        p_payment_id: payment.id,
        p_business_id: payment.business_id,
        p_credited: n,
      } as never,
    );
    setGuardando(false);
    if (error) {
      toast.error(error.message || "No se pudo guardar el importe acreditado");
      return;
    }
    setLocal({ fee: Math.round((brutoV - n) * 100) / 100, neto: n, acreditado: true });
    setEditando(false);
    toast.success("Importe acreditado guardado");
    window.dispatchEvent(new CustomEvent("clippr:caja-cierre-guardado"));
  }
  return (
    <div className="border-t border-white/10 pt-3">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
        Costo por cobro del medio de pago
      </p>
      <div className="flex items-center justify-between py-1 text-sm">
        <span className="text-muted-foreground">Costo financiero</span>
        <span className="font-semibold tabular-nums text-rose-300">−{pesos(feeV)}</span>
      </div>
      <div className="flex items-center justify-between py-1 text-sm">
        <span className="text-muted-foreground">
          {acredV ? "Acreditado" : "A acreditar (neto)"}
        </span>
        <span className="font-bold tabular-nums text-emerald-300">{pesos(netoV)}</span>
      </div>
      {editando ? (
        <div className="mt-2 flex items-center gap-2">
          <input
            inputMode="decimal"
            autoFocus
            value={valor}
            onChange={(e) => setValor(e.target.value.replace(/[^0-9.,]/g, ""))}
            placeholder="Importe acreditado"
            className="h-10 min-w-0 flex-1 rounded-xl bg-white/[0.06] px-3 text-sm ring-1 ring-white/10"
          />
          <button
            type="button"
            disabled={guardando}
            onClick={guardar}
            className="h-10 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            {guardando ? "…" : "Guardar"}
          </button>
          <button
            type="button"
            onClick={() => setEditando(false)}
            className="h-10 rounded-full px-3 text-sm text-muted-foreground"
          >
            Cancelar
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setValor(String(Math.round(netoV)));
            setEditando(true);
          }}
          className="mt-1 text-[12px] font-semibold text-sky-300 hover:text-sky-200"
        >
          {acredV ? "Corregir importe acreditado" : "Confirmar o corregir lo acreditado"}
        </button>
      )}
    </div>
  );
}

/**
 * «Detalle del cobro»: de qué se compone lo que pagó el cliente (seña, pago al finalizar, varios medios,
 * cobros parciales), con el medio, la fecha y el comprobante de cada uno, el total abonado y el saldo.
 */
export function DetalleCobro({
  payment,
  renderComprobante,
}: {
  payment: Record<string, unknown> & { id: string };
  // Comprobante de un pago de la venta (no de la seña): lo dibuja la caja con sus propios botones.
  renderComprobante: (fila: FilaCobro) => React.ReactNode;
}) {
  const estado = (payment.status as string | null) ?? "cobrado";
  const conSaldo = estado === "pendiente" || estado === "parcial";
  const turno = (payment.appointment_id as string | null) ?? null;
  const [sena, setSena] = React.useState<SenaDelTurno | null>(null);
  const [cobros, setCobros] = React.useState<CobroParcial[] | null>(null);
  const [cargando, setCargando] = React.useState(true);
  // El saldo se canceló: ya no se espera cobrarlo.
  const [cancelada, setCancelada] = React.useState(false);

  React.useEffect(() => {
    let vigente = true;
    setCargando(true);
    void (async () => {
      const [dep, hist, deuda] = await Promise.all([
        turno
          ? (supabase.from("appointment_deposits" as any) as any)
              .select(
                "id,status,paid_amount,method,approved_at,proof_uploaded_at,proof_path,created_at",
              )
              .eq("appointment_id", turno)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        conSaldo ? getPaymentCollectionHistory(payment.id).catch(() => []) : Promise.resolve(null),
        conSaldo
          ? (supabase.from("payments").select("debt_cancelled_at" as any).eq("id", payment.id).maybeSingle() as any)
          : Promise.resolve({ data: null }),
      ]);
      if (!vigente) return;
      setCancelada(!!(deuda as { data: { debt_cancelled_at?: string | null } | null }).data?.debt_cancelled_at);
      const d = (dep as { data: Record<string, unknown> | null }).data;
      setSena(
        d &&
          Number(d.paid_amount) > 0 &&
          ["paid", "applied", "retained", "to_decide"].includes(String(d.status))
          ? {
              monto: Number(d.paid_amount),
              metodo: (d.method as string | null) ?? null,
              fecha:
                (d.approved_at as string | null) ??
                (d.proof_uploaded_at as string | null) ??
                (d.created_at as string | null) ??
                null,
              depositId: (d.id as string) ?? null,
              conComprobante: !!d.proof_path,
            }
          : null,
      );
      setCobros(
        hist
          ? hist.map((h) => ({
              id: h.id,
              monto: h.amount,
              metodo: h.method,
              fecha: h.collected_at,
              comprobante: h.receipt_path,
              reversa: h.reversal_reason,
            }))
          : null,
      );
      setCargando(false);
    })();
    return () => {
      vigente = false;
    };
  }, [payment.id, turno, conSaldo]);

  const total = Number(payment.total ?? payment.amount ?? 0) || 0;
  const desglose = armarDesgloseCobro({
    total,
    propina: Number(payment.tip_amount ?? 0) || 0,
    estado,
    metodo: String(payment.method ?? payment.payment_method ?? "cash"),
    splits: Array.isArray(payment.splits)
      ? (payment.splits as Array<{
          method?: string | null;
          amount?: number | null;
          receipt_path?: string | null;
        }>)
      : null,
    comprobante: (payment.receipt_path as string | null) ?? null,
    cobradoEn:
      ((payment.charged_at as string | null) ?? (payment.created_at as string)) ||
      new Date().toISOString(),
    cobradoHastaAhora: Number(payment.collected_amount ?? 0) || 0,
    sena,
    cobros,
  });

  // Cobro simple (un solo pago, sin seña, sin saldo): se muestra solo el
  // medio y su comprobante; el importe ya está arriba en el detalle.
  const simple =
    !conSaldo &&
    desglose.saldo <= 0 &&
    desglose.filas.length === 1 &&
    desglose.filas[0].tipo === "pago";

  return (
    <>
      <div className="border-t border-white/10 pt-1">
        {cargando ? (
          <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Cargando pagos…
          </div>
        ) : (
          <div>
            {desglose.filas.length === 0 ? (
              <div className="py-2 text-xs text-muted-foreground">
                Todavía no se cobró nada de esta venta.
              </div>
            ) : null}
            {desglose.filas.map((f) => {
              const metodo =
                f.tipo === "sena"
                  ? f.metodo
                    ? (METODO_SENA[f.metodo] ?? f.metodo)
                    : null
                  : paymentMethodLabel(f.metodo);
              const fecha = fechaCorta(f.fecha);
              // Un pago simple se nombra por su medio; la seña y el resto llevan su título y el medio abajo.
              const titulo = f.titulo === "Pago" && metodo ? metodo : f.titulo;
              const detalle = [
                titulo === metodo ? null : metodo,
                fecha && !simple ? (f.tipo === "sena" ? `acreditada ${fecha}` : fecha) : null,
              ]
                .filter(Boolean)
                .join(" · ");
              const Icono = f.tipo === "sena" ? Wallet : (ICONO_METODO[f.metodo ?? ""] ?? Banknote);
              return (
                <div
                  key={f.key}
                  className={cn("flex items-start gap-3 py-2.5", !simple && "border-b border-white/[0.06]")}
                >
                  <span
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                      f.tipo === "sena"
                        ? "bg-emerald-400/10 text-emerald-300"
                        : f.tipo === "reversa"
                          ? "bg-rose-400/10 text-rose-300"
                          : "bg-sky-400/10 text-sky-300",
                    )}
                  >
                    <Icono className="h-4 w-4" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-semibold text-foreground/90">{titulo}</span>
                    {detalle ? (
                      <span className="text-xs tabular-nums text-muted-foreground">{detalle}</span>
                    ) : null}
                    {f.tipo === "sena" && f.depositId && f.senaConComprobante ? (
                      <ComprobanteSena depositId={f.depositId} />
                    ) : f.tipo !== "sena" ? (
                      renderComprobante(f)
                    ) : null}
                  </div>
                  {simple ? null : (
                  <span
                    className={cn(
                      "shrink-0 pt-0.5 text-sm font-bold tabular-nums",
                      f.tipo === "sena"
                        ? "text-emerald-300"
                        : f.tipo === "reversa"
                          ? "text-rose-300"
                          : "text-foreground",
                    )}
                  >
                    {f.monto < 0 ? "−" : ""}
                    {pesos(Math.abs(f.monto))}
                  </span>
                  )}
                </div>
              );
            })}
            {simple ? null : (
              <>
                <div className="flex items-center justify-between gap-3 pt-2.5">
                  <span className="text-sm font-semibold text-foreground/90">Total abonado</span>
                  <span className="text-base font-bold tabular-nums text-emerald-300">
                    {pesos(desglose.totalAbonado)}
                  </span>
                </div>
                {desglose.saldo > 0 && (
                  <div className="flex items-center justify-between gap-3 pb-2.5 pt-1">
                    <span className="text-sm text-muted-foreground">{cancelada ? "Saldo cancelado" : "Saldo pendiente"}</span>
                    <span className={cn("text-sm font-semibold tabular-nums", cancelada ? "text-muted-foreground line-through" : "text-amber-300")}>
                      {pesos(desglose.saldo)}
                    </span>
                  </div>
                )}
                {cancelada && desglose.saldo > 0 && typeof payment.business_id === "string" && (
                  <CancelarDeuda
                    reactivar
                    businessId={payment.business_id}
                    ids={[payment.id]}
                    saldo={desglose.saldo}
                    onDone={() => {
                      setCancelada(false);
                      window.dispatchEvent(new CustomEvent("clippr:caja-cierre-guardado"));
                    }}
                  />
                )}
              </>
            )}
          </div>
        )}
      </div>
      <ComisionDelCobro payment={payment} />
    </>
  );
}
