import * as React from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { FileText, Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { VistaComprobante } from "@/components/senas/vista-comprobante";
import { getPaymentCollectionHistory } from "@/components/cash-register/cobrar-pendiente";
import { paymentMethodLabel } from "@/components/liquidaciones/movimiento-format";
import { armarDesgloseCobro, type CobroParcial, type FilaCobro, type SenaDelTurno } from "@/lib/desglose-cobro";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const METODO_SENA: Record<string, string> = { transfer: "Transferencia", cash: "Efectivo", mercadopago: "Mercado Pago", other: "Otro" };
const fechaCorta = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", " ·");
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
      <button type="button" onClick={() => setAbierto(true)} className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300 hover:text-sky-200">
        <FileText className="h-3 w-3" /> Ver comprobante
      </button>
      {abierto && typeof document !== "undefined"
        ? createPortal(
            <div className="pointer-events-auto fixed inset-0 z-[200] flex flex-col bg-[#08070f]" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
                <div className="text-lg font-semibold text-white">Comprobante de la seña</div>
                <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {archivo ? <VistaComprobante mime={archivo.mime} data={archivo.data} /> : <div className="text-sm text-white/60">Cargando comprobante…</div>}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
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

  React.useEffect(() => {
    let vigente = true;
    setCargando(true);
    void (async () => {
      const [dep, hist] = await Promise.all([
        turno
          ? (supabase.from("appointment_deposits" as any) as any)
              .select("id,status,paid_amount,method,approved_at,proof_uploaded_at,proof_path,created_at")
              .eq("appointment_id", turno)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        conSaldo ? getPaymentCollectionHistory(payment.id).catch(() => []) : Promise.resolve(null),
      ]);
      if (!vigente) return;
      const d = (dep as { data: Record<string, unknown> | null }).data;
      setSena(
        d && Number(d.paid_amount) > 0 && ["paid", "applied", "retained", "to_decide"].includes(String(d.status))
          ? {
              monto: Number(d.paid_amount),
              metodo: (d.method as string | null) ?? null,
              fecha: (d.approved_at as string | null) ?? (d.proof_uploaded_at as string | null) ?? (d.created_at as string | null) ?? null,
              depositId: (d.id as string) ?? null,
              conComprobante: !!d.proof_path,
            }
          : null,
      );
      setCobros(
        hist
          ? hist.map((h) => ({ id: h.id, monto: h.amount, metodo: h.method, fecha: h.collected_at, comprobante: h.receipt_path, reversa: h.reversal_reason }))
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
    splits: Array.isArray(payment.splits) ? (payment.splits as Array<{ method?: string | null; amount?: number | null; receipt_path?: string | null }>) : null,
    comprobante: (payment.receipt_path as string | null) ?? null,
    cobradoEn: ((payment.charged_at as string | null) ?? (payment.created_at as string)) || new Date().toISOString(),
    cobradoHastaAhora: Number(payment.collected_amount ?? 0) || 0,
    sena,
    cobros,
  });

  return (
    <div className="mt-2 rounded-xl bg-white/[0.03] px-4 py-2.5 ring-1 ring-white/5">
      <p className="mb-1 text-xs font-semibold text-white/80">Detalle del cobro</p>
      {cargando ? (
        <div className="flex items-center gap-2 py-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Cargando pagos…
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06]">
          {desglose.filas.length === 0 ? <div className="py-1.5 text-xs text-muted-foreground">Todavía no se cobró nada de esta venta.</div> : null}
          {desglose.filas.map((f) => {
            const metodo = f.tipo === "sena" ? (f.metodo ? METODO_SENA[f.metodo] ?? f.metodo : null) : paymentMethodLabel(f.metodo);
            const fecha = fechaCorta(f.fecha);
            return (
              <div key={f.key} className="flex items-start justify-between gap-3 py-2 text-xs">
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold text-foreground/90">{f.titulo}</span>
                  <span className="text-muted-foreground">
                    {[metodo, fecha ? (f.tipo === "sena" ? `acreditada ${fecha}` : fecha) : null].filter(Boolean).join(" · ")}
                  </span>
                  {f.tipo === "sena" && f.depositId && f.senaConComprobante ? <ComprobanteSena depositId={f.depositId} /> : f.tipo !== "sena" ? renderComprobante(f) : null}
                </div>
                <span className={cn("shrink-0 font-bold tabular-nums", f.tipo === "sena" ? "text-emerald-300" : f.tipo === "reversa" ? "text-rose-300" : "text-foreground")}>
                  {f.monto < 0 ? "−" : ""}
                  {pesos(Math.abs(f.monto))}
                </span>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-3 pt-2 text-xs">
            <span className="font-semibold text-foreground/90">Total abonado</span>
            <span className="font-bold tabular-nums text-foreground">{pesos(desglose.totalAbonado)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 !border-t-0 pb-0.5 pt-1 text-xs">
            <span className="text-muted-foreground">Saldo pendiente</span>
            <span className={cn("font-bold tabular-nums", desglose.saldo > 0 ? "text-amber-300" : "text-emerald-300")}>{pesos(desglose.saldo)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
