import * as React from "react";
import { conPuntos, soloDigitos } from "@/lib/monto-input";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ChevronRight, CheckCircle2, FileText, Layers, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { DevolucionSenaForm } from "@/components/senas/devolucion-sena";
import { DestinoSena } from "@/components/senas/destino-sena";
import { VistaComprobante } from "@/components/senas/vista-comprobante";
import { useAutorizacionActiva, pedirAutorizacionFondos } from "@/lib/autorizaciones";
import { AuthorizationModal } from "@/components/cash-register/authorization-modal";
import { useAuth } from "@/hooks/use-auth";
import { leerSenasConfig } from "@/lib/config-sucursal";

type DepositRow = {
  id: string;
  status: "pending" | "review" | "paid" | "applied" | "to_decide" | "returned" | "retained" | "rejected" | "expired";
  amount: number;
  paid_amount: number;
  method: string | null;
  proof_path: string | null;
  proof_uploaded_at: string | null;
  expires_at?: string | null;
  suggested_action: "refund" | "retain" | null;
  refund_amount: number;
  retained_prof_amount: number;
  retained_local_amount: number;
  decision_note: string | null;
  prof_share_paid_at: string | null;
  prof_share_method: string | null;
};

const STATUS_LABEL: Record<DepositRow["status"], { text: string; cls: string }> = {
  pending: { text: "🟡 Seña pendiente de pago", cls: "text-amber-300" },
  review: { text: "🟠 Comprobante a revisar", cls: "text-orange-300" },
  paid: { text: "🟢 Seña recibida", cls: "text-emerald-300" },
  applied: { text: "🟢 Seña aplicada al cobro", cls: "text-emerald-300" },
  to_decide: { text: "⚠️ Seña a decidir", cls: "text-amber-300" },
  returned: { text: "🔵 Seña reembolsada", cls: "text-sky-300" },
  retained: { text: "🔴 Seña retenida", cls: "text-rose-300" },
  rejected: { text: "🔴 Comprobante rechazado", cls: "text-rose-300" },
  expired: { text: "⚪ Seña vencida", cls: "text-muted-foreground" },
};

// Última seña leída de cada turno: al volver a abrir un turno el panel aparece al instante y se
// refresca por detrás (la lectura nueva siempre pisa a la guardada).
const depositMemo = new Map<string, DepositRow | null>();

const money = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;

type Dist = "local" | "professional" | "split" | "custom";

/**
 * Seña de un turno dentro de la ficha de la Agenda: ver el comprobante, aprobar o
 * rechazar, registrar una seña recibida en el local y decidir qué pasa con una seña
 * de un turno cancelado / que no asistió. Todo pasa por las funciones de la base
 * (permisos y reglas se validan allá).
 */
// Estilo Clippr: luz suave de las tarjetas (celeste arriba a la derecha, violeta abajo a la izquierda).
const LUZ_TARJETA =
  "radial-gradient(110% 90% at 100% 0%, rgba(79,125,255,.16), transparent 62%), radial-gradient(90% 80% at 0% 100%, rgba(139,92,246,.12), transparent 65%)";

// Formulario para registrar una seña recibida: monto, medio (dos botones en vez de un menú del sistema) y píldoras para volver o guardar.
function FormSenaRecibida({
  amount,
  setAmount,
  method,
  setMethod,
  busy,
  onVolver,
  onGuardar,
}: {
  amount: string;
  setAmount: (v: string) => void;
  method: "cash" | "transfer";
  setMethod: (m: "cash" | "transfer") => void;
  busy: boolean;
  onVolver: () => void;
  onGuardar: () => void;
}) {
  const medio = (activo: boolean) =>
    `h-11 rounded-full border px-3 text-sm font-semibold transition ${
      activo ? "border-amber-300/60 bg-amber-400/15 text-amber-100" : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/[0.08]"
    }`;
  return (
    <div className="space-y-3">
      <input
        type="text"
        inputMode="numeric"
        value={conPuntos(amount)}
        onChange={(e) => setAmount(soloDigitos(e.target.value))}
        placeholder="Monto ($)"
        className="h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm text-white outline-none placeholder:text-white/40 focus:border-violet-400/50"
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={medio(method === "cash")} aria-pressed={method === "cash"} onClick={() => setMethod("cash")}>
          Efectivo
        </button>
        <button type="button" className={medio(method === "transfer")} aria-pressed={method === "transfer"} onClick={() => setMethod("transfer")}>
          Transferencia
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onVolver}
          className="h-11 rounded-full border border-white/10 bg-white/[0.04] text-sm font-semibold text-white/85 transition hover:bg-white/[0.08]"
        >
          Volver
        </button>
        <button
          type="button"
          disabled={busy || !(Number(amount) > 0)}
          onClick={onGuardar}
          className="h-11 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-sm font-semibold text-background transition hover:brightness-110 disabled:opacity-40"
        >
          Guardar
        </button>
      </div>
    </div>
  );
}

const horaAr = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

export function DepositPanel({
  appointmentId,
  status,
  isPast,
  onChanged,
  onCancelAppointment,
  businessId,
  senasConfig,
  depositStatusHint,
  abrirComprobante = 0,
}: {
  appointmentId: string;
  status: string;
  isPast: boolean;
  onChanged: () => void;
  /** Cancela el turno con el motivo indicado (ej. comprobante rechazado). */
  onCancelAppointment?: (reason: string) => void;
  /** Negocio del turno: con esto se evita una consulta extra para averiguarlo. */
  businessId?: string | null;
  /** Configuración de señas que la Agenda ya tiene cargada: se usa tal cual, sin pedirla de nuevo. */
  senasConfig?: Record<string, any> | null;
  /** Estado de seña que ya trae el turno: permite reservar el lugar del panel mientras carga. */
  depositStatusHint?: string | null;
  /** Cada vez que cambia (y es mayor a 0) abre el comprobante: lo usa «Cobrar turno» con la seña por revisar. */
  abrirComprobante?: number;
}) {
  const [dep, setDep] = React.useState<DepositRow | null>(() => depositMemo.get(appointmentId) ?? null);
  const [loaded, setLoaded] = React.useState(() => depositMemo.has(appointmentId));
  const [senasEnabled, setSenasEnabled] = React.useState(() => !!senasConfig?.enabled);
  const [defaultDist, setDefaultDist] = React.useState<{ dist: Dist; prof: number }>({ dist: "local", prof: 0 });
  const [busy, setBusy] = React.useState(false);
  const [proof, setProof] = React.useState<{ mime: string; data: string } | null>(null);
  const [showProof, setShowProof] = React.useState(false);
  const [rejecting, setRejecting] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState<"cash" | "transfer">("cash");
  const [recording, setRecording] = React.useState(false);
  const [dist, setDist] = React.useState<Dist>("local");
  const [customProf, setCustomProf] = React.useState(50);
  const [shareMethod, setShareMethod] = React.useState<"cash" | "transfer">("cash");
  // Reembolso: primero se elige de dónde sale la plata (caja o fondos externos).
  const [refunding, setRefunding] = React.useState(false);
  // Revertir una aprobación hecha por error: pide la contraseña de autorización (la valida la base).
  // Seña aprobada: "modificar" (vuelve a revisión para corregir el importe) o "anular" (vuelve a revisión y se rechaza).
  const [revirtiendo, setRevirtiendo] = React.useState<false | "modificar" | "anular">(false);
  // Importe nuevo al modificar una seña ya aprobada (se escribe primero y se confirma con contraseña).
  const [nuevoMonto, setNuevoMonto] = React.useState<string | null>(null);
  const nuevoMontoNum = Number(nuevoMonto ?? "");
  const nuevoMontoOk = nuevoMonto !== null && Number.isFinite(nuevoMontoNum) && nuevoMontoNum > 0;
  const { profile, businessId: negocioActual } = useAuth();
  const pideClaveAnular = useAutorizacionActiva(businessId ?? negocioActual, "void") !== false;
  const puedeRevertir = Boolean(profile?.role) && profile?.role !== "profesional";
  // Monto realmente recibido al aprobar (el cliente puede mandar menos o más que la seña pedida).
  const [recibido, setRecibido] = React.useState("");
  // Sin carga predeterminada: se escribe el monto que figura en el comprobante.
  React.useEffect(() => {
    setRecibido("");
  }, [dep?.id]);
  const recibidoNum = Number(recibido);
  const montoValido = recibidoNum > 0;
  // null = el monto pedido (sin cambios); si lo editó, se aprueba con el monto recibido.
  const montoAprobado = dep && montoValido && Math.round(recibidoNum) !== Math.round(dep.amount) ? recibidoNum : null;
  const campoMonto = dep ? (
    <label className="block space-y-1.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-bold text-white">Importe recibido</span>
        <span className="text-[11px] text-white/55">
          Seña solicitada: <span className="tabular-nums">{money(dep.amount)}</span>
        </span>
      </span>
      <span className="flex h-12 items-center gap-1.5 rounded-xl bg-white/5 px-3 ring-1 ring-white/15 focus-within:ring-violet-400/60">
        <span className="text-lg font-bold text-white/60">$</span>
        <input
          type="text"
          inputMode="numeric"
          placeholder="0"
          value={conPuntos(recibido)}
          onChange={(e) => setRecibido(soloDigitos(e.target.value))}
          className="h-full w-full min-w-0 bg-transparent text-lg font-bold tabular-nums text-white outline-none placeholder:text-white/30"
        />
      </span>
    </label>
  ) : null;

  const load = React.useCallback(async () => {
    // Todo en paralelo: la seña del turno y (solo si la Agenda no la trajo) la configuración de señas.
    const depositQuery = (supabase.from("appointment_deposits" as any) as any)
      .select("id,status,amount,paid_amount,method,proof_path,proof_uploaded_at,expires_at,suggested_action,refund_amount,retained_prof_amount,retained_local_amount,decision_note,prof_share_paid_at,prof_share_method")
      .eq("appointment_id", appointmentId)
      .maybeSingle();
    const settingsQuery = senasConfig
      ? Promise.resolve(null)
      : (async () => {
          const biz =
            businessId ??
            ((await supabase.from("appointments").select("business_id").eq("id", appointmentId).maybeSingle()).data?.business_id as string | undefined);
          if (!biz) return null;
          return leerSenasConfig(biz);
        })();
    const [{ data: row }, settingsRes] = await Promise.all([depositQuery, settingsQuery]);
    const found = (row as DepositRow | null) ?? null;
    depositMemo.set(appointmentId, found);
    setDep(found);
    const cfg = (senasConfig ?? ((settingsRes as any)?.data?.senas_config ?? null)) as Record<string, any> | null;
    if (cfg) {
      setSenasEnabled(!!cfg.enabled);
      const d: Dist = ["local", "professional", "split", "custom"].includes(cfg.lost_dist) ? cfg.lost_dist : "local";
      setDefaultDist({ dist: d, prof: Number(cfg.lost_prof) || 0 });
      setDist(d);
      setCustomProf(d === "custom" ? Number(cfg.lost_prof) || 0 : 50);
    }
    setLoaded(true);
  }, [appointmentId, businessId, senasConfig]);

  React.useEffect(() => {
    // Con una lectura anterior guardada, el panel se ve ya y se refresca por detrás.
    setLoaded(depositMemo.has(appointmentId));
    setDep(depositMemo.get(appointmentId) ?? null);
    setProof(null);
    setShowProof(false);
    setRejecting(false);
    setRecording(false);
    void load();
  }, [load]);
  // Esperando el comprobante: se vuelve a leer sola para que aparezca apenas el cliente lo manda.
  const esperaComprobante = dep?.status === "pending" && !dep.proof_path;
  React.useEffect(() => {
    if (!esperaComprobante) return;
    const leer = () => {
      if (document.visibilityState === "visible") void load();
    };
    const t = window.setInterval(leer, 20_000);
    document.addEventListener("visibilitychange", leer);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", leer);
    };
  }, [esperaComprobante, load]);
  React.useEffect(() => {
    if (abrirComprobante > 0) setShowProof(true);
  }, [abrirComprobante]);

  React.useEffect(() => {
    if (!showProof || !dep?.id || proof) return;
    void (async () => {
      const { data } = await (supabase.from("appointment_deposit_proofs" as any) as any)
        .select("mime,data")
        .eq("deposit_id", dep.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) setProof(data as { mime: string; data: string });
      else toast.error("No hay comprobante guardado para esta seña.");
    })();
  }, [showProof, dep?.id, proof]);

  const [reaprobar, setReaprobar] = React.useState<{ params: Record<string, unknown>; okMsg: string } | null>(null);
  const run = async (fn: string, params: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    try {
      const { data, error } = await (supabase.rpc as any)(fn, params);
      if (error) throw error;
      // Seña ya revertida: volver a aprobarla pide la clave y un motivo.
      if (data?.code === "auth_required") {
        setReaprobar({ params, okMsg });
        return;
      }
      if (!data?.ok) throw new Error(data?.error ?? "No se pudo completar la acción.");
      toast.success(okMsg);
      setShowProof(false);
      setRejecting(false);
      setRecording(false);
      setNote("");
      await load();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) {
    // Mientras carga se reserva el lugar si se espera mostrar el panel (así lo de abajo no salta).
    const expected = !!depositStatusHint && depositStatusHint !== "none";
    return expected ? <div className="h-16 animate-pulse superficie-clippr rounded-2xl bg-white/[0.04]" aria-hidden /> : null;
  }

  // Sin seña no se muestra nada: la seña se deja al crear el turno (ver AppointmentDialog).
  if (!dep) return null;

  const info = STATUS_LABEL[dep.status];
  const prof = dist === "professional" ? 100 : dist === "split" ? 50 : dist === "custom" ? customProf : 0;

  return (
    <div
      className="rounded-2xl p-3 text-sm space-y-2.5"
      style={{
        background: "linear-gradient(180deg, rgba(139,92,246,0.10), rgba(255,255,255,0.025))",
        boxShadow: "inset 0 0 0 1px rgba(167,139,250,0.34), 0 18px 36px -28px rgba(139,92,246,0.9)",
      }}
    >
      <div className="flex items-center gap-3">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-amber-300"
          style={{ background: "rgba(251,191,36,0.16)", boxShadow: "inset 0 0 0 1px rgba(251,191,36,0.4)" }}
        >
          <Layers className="h-4 w-4" />
        </span>
        <div className={`text-lg font-bold tracking-tight text-white`}>{info.text.replace(/^\S+\s/, "")}</div>
        {dep.status === "paid" && (
          <div className="ml-auto text-lg font-bold tabular-nums text-emerald-300">{money(dep.paid_amount || dep.amount)}</div>
        )}
      </div>
      {dep.status !== "paid" && (
      <div className="text-muted-foreground">
        Seña solicitada: <span className="font-medium text-foreground">{money(dep.amount)}</span>
        {/* «Recibida» solo una vez aprobada: por revisar todavía no se recibió nada. */}
        {dep.paid_amount > 0 && dep.status !== "review" && dep.status !== "pending" && (
          <>
            {" · "}Recibida: <span className="font-medium text-foreground">{money(dep.paid_amount)}</span>
          </>
        )}
      </div>
      )}

      {esperaComprobante && (
        <div className="cj-tarjeta px-3 py-2.5 text-[13px] leading-snug">
          <p className="cj-texto font-semibold">No se envió el comprobante</p>
          <p className="cj-suave">
            {dep.expires_at &&
              (new Date(dep.expires_at).getTime() > Date.now()
                ? `El cliente tiene tiempo hasta las ${horaAr(dep.expires_at)}. `
                : `El plazo venció a las ${horaAr(dep.expires_at)}. `)}
            Cuando lo mande, vas a poder verlo y aprobar la seña.
          </p>
        </div>
      )}

      {dep.proof_path && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowProof(true)}
            className="flex h-11 w-full items-center justify-between gap-2 rounded-2xl px-4 text-[14px] font-semibold text-violet-200 transition hover:brightness-125 active:scale-[0.99]"
            style={{
              background: "rgba(139,92,246,0.14)",
              boxShadow: "inset 0 0 0 1px rgba(167,139,250,0.5), 0 10px 22px -18px rgba(139,92,246,0.9)",
            }}
          >
            <span className="flex items-center gap-3"><FileText className="h-5 w-5" /> Ver comprobante</span>
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      )}

      {(dep.status === "review" || dep.status === "pending") && dep.proof_path && !showProof && (
        <DestinoSena appointmentId={appointmentId} method={dep.method} proofUploadedAt={dep.proof_uploaded_at} />
      )}

      {(dep.status === "review" || dep.status === "pending") && !rejecting && !dep.proof_path && !esperaComprobante && campoMonto}
      {(dep.status === "review" || dep.status === "pending") && !rejecting && !dep.proof_path && !esperaComprobante && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="flex h-11 items-center justify-center rounded-2xl text-[14px] font-semibold text-white/85 transition hover:brightness-125 active:scale-[0.99] disabled:opacity-60"
            style={{
              background: "linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02))",
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.16)",
            }}
          >
            Rechazar seña
          </button>
          <button
            type="button"
            disabled={busy || !montoValido}
            onClick={() => run("review_deposit_v1", { p_deposit_id: dep.id, p_approve: true, p_amount: montoAprobado, p_note: null }, "Seña aprobada")}
            className="texto-sobre-color flex h-11 items-center justify-center gap-2 rounded-2xl text-[14px] font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            style={{
              background: "linear-gradient(135deg, #7c5cff, #4f7dff)",
              boxShadow: "0 0 24px rgba(99,102,241,.6), inset 0 0 0 1px rgba(255,255,255,.28)",
            }}
          >
            <CheckCircle2 className="h-5 w-5" /> Aprobar seña
          </button>
        </div>
      )}
      {rejecting && !dep.proof_path && (
        <div className="space-y-2">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Motivo (lo ve el cliente)"
            className="w-full resize-none rounded-lg bg-white/5 px-2.5 py-2 text-xs ring-1 ring-white/10 outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-9" onClick={() => setRejecting(false)}>Volver</Button>
            <Button variant="destructive" className="h-9" disabled={busy || !note.trim()} onClick={() => run("review_deposit_v1", { p_deposit_id: dep.id, p_approve: false, p_amount: null, p_note: note.trim() }, "Comprobante rechazado")}>
              Rechazar
            </Button>
          </div>
        </div>
      )}

      {showProof && dep.proof_path && typeof document !== "undefined" && createPortal(
        <div className="pointer-events-auto fixed inset-0 z-[200] flex flex-col bg-[#08070f]">
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
            <div className="text-lg font-semibold text-white">Comprobante de la seña</div>
            <button
              type="button"
              onClick={() => { setShowProof(false); setRejecting(false); }}
              aria-label="Cerrar"
              className="grid h-11 w-11 place-items-center rounded-full text-white transition active:scale-95"
              style={{ background: "rgba(255,255,255,0.06)", boxShadow: "inset 0 0 0 1.5px rgba(96,165,250,0.7), 0 0 16px rgba(96,165,250,0.35)" }}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3">
            {!proof ? (
              <div className="text-sm text-white/60">Cargando comprobante…</div>
            ) : (
              <VistaComprobante mime={proof.mime} data={proof.data} />
            )}
          </div>
          <div className="space-y-2.5 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-sm">
            {/* Seña ya aprobada: anularla o corregir el monto (vuelve a quedar por revisar; pide contraseña). */}
            {dep.status === "paid" && puedeRevertir && (
              <div className="flex items-baseline justify-between gap-3 px-1">
                <span className="text-sm text-white/70">Seña recibida</span>
                <span className="text-lg font-bold tabular-nums text-emerald-300">{money(dep.paid_amount || dep.amount)}</span>
              </div>
            )}
            {dep.status === "paid" && puedeRevertir && (
              nuevoMonto !== null ? (
              <div className="space-y-2.5">
                <label className="block">
                  <span className="text-xs text-white/60">Importe recibido correcto ($)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={conPuntos(nuevoMonto)}
                    onChange={(e) => setNuevoMonto(soloDigitos(e.target.value))}
                    className="mt-1 h-12 w-full rounded-xl bg-white/5 px-3 text-lg font-semibold tabular-nums text-white ring-1 ring-white/15 outline-none focus:ring-violet-400/60"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button type="button" onClick={() => setNuevoMonto(null)} className="h-12 w-full rounded-full text-base font-semibold text-white/80 ring-1 ring-white/15">
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={busy || !nuevoMontoOk}
                    onClick={() => { setShowProof(false); setRevirtiendo("modificar"); }}
                    className="h-12 w-full rounded-full bg-violet-600 text-base font-semibold text-white transition active:scale-[0.98] disabled:opacity-50"
                  >
                    Confirmar
                  </button>
                </div>
              </div>
              ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setNuevoMonto(String(Math.round(dep.paid_amount || dep.amount)))}
                  className="h-12 w-full rounded-full text-base font-semibold text-violet-200 ring-1 ring-violet-400/40 transition active:scale-[0.98] disabled:opacity-50"
                >
                  Modificar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setShowProof(false); setRevirtiendo("anular"); }}
                  className="h-12 w-full rounded-full text-base font-semibold text-rose-300 ring-1 ring-rose-400/40 transition active:scale-[0.98] disabled:opacity-50"
                >
                  Anular
                </button>
              </div>
              )
            )}
{(dep.status === "review" || dep.status === "pending") && !rejecting && (
              <DestinoSena appointmentId={appointmentId} method={dep.method} proofUploadedAt={dep.proof_uploaded_at} />
            )}
{(dep.status === "review" || dep.status === "pending") && !rejecting && campoMonto}
{(dep.status === "review" || dep.status === "pending") && !rejecting && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="flex h-11 items-center justify-center rounded-2xl text-[14px] font-semibold text-white/85 transition hover:brightness-125 active:scale-[0.99] disabled:opacity-60"
            style={{
              background: "linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02))",
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.16)",
            }}
          >
            Rechazar seña
          </button>
          <button
            type="button"
            disabled={busy || !montoValido}
            onClick={() => run("review_deposit_v1", { p_deposit_id: dep.id, p_approve: true, p_amount: montoAprobado, p_note: null }, "Seña aprobada")}
            className="texto-sobre-color flex h-11 items-center justify-center gap-2 rounded-2xl text-[14px] font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            style={{
              background: "linear-gradient(135deg, #7c5cff, #4f7dff)",
              boxShadow: "0 0 24px rgba(99,102,241,.6), inset 0 0 0 1px rgba(255,255,255,.28)",
            }}
          >
            <CheckCircle2 className="h-5 w-5" /> Aprobar seña
          </button>
        </div>
      )}
{rejecting && (
        <div className="space-y-2">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Motivo (lo ve el cliente)"
            className="w-full resize-none rounded-lg bg-white/5 px-2.5 py-2 text-xs ring-1 ring-white/10 outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-9" onClick={() => setRejecting(false)}>Volver</Button>
            <Button variant="destructive" className="h-9" disabled={busy || !note.trim()} onClick={() => run("review_deposit_v1", { p_deposit_id: dep.id, p_approve: false, p_amount: null, p_note: note.trim() }, "Comprobante rechazado")}>
              Rechazar
            </Button>
          </div>
        </div>
      )}
          </div>
        </div>,
        document.body,
      )}

      <AuthorizationModal
        open={Boolean(revirtiendo)}
        tone="danger"
        requierePassword={pideClaveAnular}
        title={revirtiendo === "anular" ? `Anular seña de ${money(dep.paid_amount || dep.amount)}` : `Cambiar la seña de ${money(dep.paid_amount || dep.amount)} a ${money(nuevoMontoNum || 0)}`}
        description={
          revirtiendo === "anular"
            ? "Se anula la aprobación y su ingreso se saca de los reportes. La seña vuelve a quedar por revisar, como cuando el cliente envía el comprobante: después la aceptás o la rechazás. No devuelve plata."
            : "La seña queda aprobada con el importe nuevo y los reportes se actualizan."
        }
        confirmLabel={revirtiendo === "anular" ? "Anular" : "Confirmar"}
        onCancel={() => setRevirtiendo(false)}
        onSubmit={async (password, reason) => {
          const { data, error } = await (supabase.rpc as any)("reverse_deposit_approval_v1", {
            p_deposit_id: dep.id,
            p_password: password,
            p_reason: reason,
          });
          if (error) throw error;
          if (!data?.ok) throw new Error(data?.error ?? "No se pudo revertir la aprobación.");
          const modo = revirtiendo;
          if (modo === "modificar") {
            const r = await (supabase.rpc as any)("review_deposit_v1", { p_deposit_id: dep.id, p_approve: true, p_amount: nuevoMontoNum, p_note: reason, p_password: password });
            if (r.error) throw r.error;
            if (r.data && r.data.ok === false) throw new Error(r.data.error ?? "No se pudo guardar el importe.");
          }
          setRevirtiendo(false);
          toast.success(modo === "anular" ? "Aprobación anulada: la seña quedó por revisar." : "Importe de la seña modificado.");
          setNuevoMonto(null);
          await load();
          onChanged();
        }}
      />

      <AuthorizationModal
        open={Boolean(reaprobar)}
        requierePassword
        title="Volver a aprobar la seña"
        description="Esta seña ya fue revertida. Volver a aprobarla pide la clave de autorización y queda registrado quién y por qué."
        confirmLabel="Aprobar"
        onCancel={() => setReaprobar(null)}
        onSubmit={async (password, reason) => {
          if (!reaprobar) return;
          const { data, error } = await (supabase.rpc as any)("review_deposit_v1", { ...reaprobar.params, p_note: reason, p_password: password });
          if (error) throw error;
          if (!data?.ok) throw new Error(data?.error ?? "No se pudo aprobar la seña.");
          toast.success(reaprobar.okMsg);
          setReaprobar(null);
          setShowProof(false);
          await load();
          onChanged();
        }}
      />

      {dep.status === "to_decide" && (
        <div className="space-y-2.5 rounded-xl bg-amber-300/10 p-3 ring-1 ring-amber-300/25">
          <div className="text-xs text-amber-100">
            {dep.suggested_action === "refund"
              ? "El cliente canceló dentro del plazo: se sugiere reembolsar la seña."
              : "Se pasó el plazo o el cliente no asistió: se sugiere retener la seña. Elegí qué hacer."}
          </div>
          <div>
            <div className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Si la retenés, ¿para quién es?</div>
            <div className="grid grid-cols-2 gap-1.5">
              {([["local", "Negocio"], ["professional", "Profesional"], ["split", "50% · 50%"], ["custom", "Otro %"]] as const).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDist(k)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-semibold ring-1 ${dist === k ? "bg-violet-500/25 ring-violet-400/60" : "bg-white/5 ring-white/10"}`}
                >
                  {l}
                </button>
              ))}
            </div>
            {dist === "custom" && (
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span>Barbero</span>
                <input type="number" min={0} max={100} value={customProf} onChange={(e) => setCustomProf(Math.min(100, Math.max(0, Number(e.target.value))))} className="w-20 rounded-lg bg-white/5 px-2 py-1.5 ring-1 ring-white/10 outline-none" />
                <span>% · Local {100 - customProf}%</span>
              </div>
            )}
            <div className="mt-1 text-[11px] text-muted-foreground">
              Barbero {money((dep.paid_amount * prof) / 100)} · Local {money(dep.paid_amount - (dep.paid_amount * prof) / 100)}
              {defaultDist.dist !== dist ? " (distinto al reparto configurado)" : ""}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-9" disabled={busy} onClick={() => setRefunding((v) => !v)}>
              Reembolsar seña
            </Button>
            <Button variant="destructive" className="h-9" disabled={busy} onClick={() => run("decide_deposit_v1", { p_deposit_id: dep.id, p_action: "retain", p_prof_pct: prof, p_local_pct: 100 - prof, p_note: null }, "Seña retenida")}>
              Retener seña
            </Button>
          </div>
          {refunding && (
            <DevolucionSenaForm
              monto={dep.paid_amount}
              busy={busy}
              onConfirm={async (d) => {
                const negocio = businessId ?? negocioActual;
                if (d.origen !== "caja" && negocio && !(await pedirAutorizacionFondos({ businessId: negocio, concepto: "Devolución de seña", importe: dep.paid_amount }))) return;
                setRefunding(false);
                void run(
                  "refund_deposit_v1",
                  { p_deposit_id: dep.id, p_reason: d.motivo, p_funds_source: d.origen, p_method: d.medio },
                  d.origen === "caja" ? "Seña devuelta. Quedó como gasto de hoy." : "Seña devuelta sin descontar de caja.",
                );
              }}
            />
          )}
          <div className="text-[11px] text-muted-foreground">La devolución es una salida aparte: el ingreso de la seña se conserva. Retenerla no mueve plata.</div>
        </div>
      )}

      {dep.status === "returned" && <div className="text-xs text-muted-foreground">Reembolso: {money(dep.refund_amount)}</div>}
      {dep.status === "retained" && (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            Retenida: profesional {money(dep.retained_prof_amount)} · negocio {money(dep.retained_local_amount)}
          </div>
          {dep.retained_prof_amount > 0 && !dep.prof_share_paid_at && (
            <div className="rounded-xl bg-white/[0.04] p-3 text-xs ring-1 ring-white/10">
              La parte del profesional ({money(dep.retained_prof_amount)}) entra en su próxima liquidación como «Seña retenida».
            </div>
          )}
          {dep.prof_share_paid_at && (
            <div className="text-xs text-emerald-300">
              ✓ Parte del profesional pagada ({dep.prof_share_method === "cash" ? "efectivo" : "transferencia"}) el{" "}
              {new Date(dep.prof_share_paid_at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}
            </div>
          )}
        </div>
      )}
      {dep.status === "rejected" && (
        <div className="space-y-2.5">
          <div className="text-xs text-muted-foreground">
            El cliente ya no puede volver a subir el comprobante: se comunica con el negocio. Si te confirma el pago, registrá la seña recibida; si no, cancelá el turno.
          </div>
          {!recording && !isPast && onCancelAppointment && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancelAppointment("Comprobante rechazado")}
              className="flex h-11 w-full items-center justify-center rounded-2xl text-[14px] font-semibold transition hover:brightness-125 active:scale-[0.99] disabled:opacity-60"
              style={{ background: "rgba(244,63,94,0.10)", color: "#fb7185", boxShadow: "inset 0 0 0 1.5px rgba(251,113,133,0.7)" }}
            >
              Cancelar turno por comprobante rechazado
            </button>
          )}
          {!recording ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => { setAmount(String(Math.round(dep.amount))); setRecording(true); }}
              className="texto-sobre-color flex h-11 w-full items-center justify-center rounded-2xl text-[14px] font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
              style={{ background: "linear-gradient(135deg, #7c5cff, #4f7dff)", boxShadow: "0 0 24px rgba(99,102,241,.5), inset 0 0 0 1px rgba(255,255,255,.28)" }}
            >
              Registrar seña recibida
            </button>
          ) : (
            <FormSenaRecibida
              amount={amount}
              setAmount={setAmount}
              method={method}
              setMethod={setMethod}
              busy={busy}
              onVolver={() => setRecording(false)}
              onGuardar={() => run("record_deposit_received_v1", { p_appointment_id: appointmentId, p_amount: Number(amount), p_method: method, p_note: null }, "Seña registrada")}
            />
          )}
        </div>
      )}
    </div>
  );
}
