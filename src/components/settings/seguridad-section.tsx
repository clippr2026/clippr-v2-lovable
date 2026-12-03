import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, ChevronRight, Eye, EyeOff, History, KeyRound, Loader2, Lock, Pencil, ShieldCheck, ShieldX, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveStatus } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import {
  hasCajaAuthorizationPassword,
  setCajaAuthorizationPassword,
  getActivityLog,
  type CajaAuthorizationActionType,
  type PaymentAuthorizationLogAction,
  type PaymentAuthorizationLogRow,
} from "@/components/cash-register/caja-authorization";

// Configuración → Seguridad. Filas compactas que abren su ventana: contraseña de acceso (la de login) y las dos
// contraseñas de autorización de Caja (corregir cobros y anular ventas), independientes entre sí y de la de acceso.
// set_caja_authorization_password ya exige en el servidor que quien la cambia sea dueño o administración general.
// El historial de actividad (payment_authorization_log) es solo de lectura: acá no hay nada que edite o borre.

const campo = "cj-texto h-12 w-full min-w-0 rounded-xl border border-white/10 bg-white/[0.04] pl-3.5 pr-12 text-base outline-none focus:border-violet-400/60";

function Ventana({
  titulo,
  onCerrar,
  onGuardar,
  guardando,
  textoGuardar,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  onGuardar?: () => void;
  guardando?: boolean;
  /** Con texto: un solo botón a todo el ancho (sin Cancelar; se cierra con la X). */
  textoGuardar?: string;
  children: ReactNode;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-sm"
      onClick={() => !guardando && onCerrar()}
    >
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-[#08070f] text-white shadow-2xl ring-1 ring-violet-400/30" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
          <h3 className="text-lg font-semibold">{titulo}</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {onGuardar && textoGuardar ? (
          <div className="shrink-0 border-t border-white/10 px-5 py-4">
            <button
              type="button"
              disabled={guardando}
              onClick={onGuardar}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
              {guardando ? "Guardando…" : textoGuardar}
            </button>
          </div>
        ) : onGuardar ? (
          <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-4">
            <button type="button" disabled={guardando} onClick={onCerrar} className="h-12 flex-1 rounded-full bg-white/5 px-4 text-base text-white/70 ring-1 ring-white/10 disabled:opacity-50">
              Cancelar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={onGuardar}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function CampoClave({
  etiqueta,
  valor,
  onChange,
  autoComplete,
  placeholder,
  icono: Icono,
}: {
  etiqueta?: string;
  valor: string;
  onChange: (v: string) => void;
  autoComplete: string;
  placeholder?: string;
  icono?: typeof KeyRound;
}) {
  const [ver, setVer] = useState(false);
  return (
    <label className="block space-y-1.5">
      {etiqueta ? <span className={Icono ? "text-sm font-semibold" : "text-sm text-white/60"}>{etiqueta}</span> : null}
      <span className="relative block">
        {Icono ? <Icono className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-violet-300" /> : null}
        <input
          type={ver ? "text" : "password"}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          className={cn(campo, Icono && "pl-10")}
        />
        <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? "Ocultar" : "Mostrar"} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-white/55">
          {ver ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </span>
    </label>
  );
}

/** Verifica la contraseña de acceso de quien está usando la app (sin cambiar la sesión). */
async function verificarIdentidad(email: string | null, clave: string): Promise<boolean> {
  if (!email || !clave) return false;
  const { error } = await supabase.auth.signInWithPassword({ email, password: clave });
  return !error;
}

function Fila({ icono: Icono, tonoIcono, titulo, resumen, tonoResumen, onClick }: { icono: typeof KeyRound; tonoIcono: string; titulo: string; resumen: ReactNode; tonoResumen?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="cj-linea flex w-full items-center gap-3 border-t py-3 text-left first:border-t-0">
      <Icono className={cn("size-5 shrink-0", tonoIcono)} />
      <span className="min-w-0 flex-1">
        <span className="cj-texto block text-base font-semibold leading-tight">{titulo}</span>
        <span className={cn("block text-sm", tonoResumen ?? "cj-suave")}>{resumen}</span>
      </span>
      <ChevronRight className="cj-suave size-5 shrink-0" />
    </button>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <div className="cj-suave mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider">{titulo}</div>
      <div className="cj-tarjeta rounded-2xl! px-3.5">{children}</div>
    </section>
  );
}

// ───────────── Contraseña de acceso ─────────────

function VentanaAcceso({ email, onCerrar }: { email: string | null; onCerrar: () => void }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    if (nueva.length < 8) return setError("La nueva contraseña debe tener al menos 8 caracteres.");
    if (nueva !== repetir) return setError("Las contraseñas no coinciden.");
    if (!actual) return setError("Ingresá tu contraseña actual para confirmar que sos vos.");
    setGuardando(true);
    setError(null);
    try {
      if (!(await verificarIdentidad(email, actual))) return setError("Tu contraseña actual no es correcta.");
      const { error: e } = await supabase.auth.updateUser({ password: nueva });
      if (e) return setError(/same|different/i.test(e.message) ? "La nueva contraseña tiene que ser distinta a la actual." : "No se pudo cambiar la contraseña. Probá de nuevo.");
      toast.success("Contraseña actualizada");
      onCerrar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana titulo="Contraseña de acceso" onCerrar={onCerrar} onGuardar={() => void guardar()} guardando={guardando}>
      <CampoClave etiqueta="Contraseña actual" valor={actual} onChange={setActual} autoComplete="current-password" />
      <CampoClave etiqueta="Nueva contraseña (mínimo 8 caracteres)" valor={nueva} onChange={setNueva} autoComplete="new-password" />
      <CampoClave etiqueta="Repetí la nueva contraseña" valor={repetir} onChange={setRepetir} autoComplete="new-password" />
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
      <p className="text-xs text-white/50">Es la contraseña con la que entrás a Clippr. Solo vos podés cambiarla.</p>
    </Ventana>
  );
}

// ───────────── Autorizaciones de Caja ─────────────

const CAJA: Record<CajaAuthorizationActionType, { titulo: string; ventana: string; detalle: string }> = {
  correction: { titulo: "Corregir cobros", ventana: "Contraseña para corregir cobros", detalle: "Se pedirá cada vez que alguien intente corregir un cobro en Caja." },
  void: { titulo: "Anular ventas", ventana: "Contraseña para anular ventas", detalle: "Se pedirá cada vez que alguien intente anular una venta en Caja." },
};

function VentanaCaja({ businessId, accion, configurada, email, onCerrar, onGuardada }: { businessId: string; accion: CajaAuthorizationActionType; configurada: boolean | null; email: string | null; onCerrar: () => void; onGuardada: () => void }) {
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [propia, setPropia] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    if (!email) return setError("No se pudo identificar tu cuenta. Recargá la página e intentá de nuevo.");
    if (nueva.trim().length < 4) return setError("La contraseña debe tener al menos 4 caracteres.");
    if (nueva !== repetir) return setError("Las contraseñas no coinciden.");
    if (!propia) return setError("Ingresá tu contraseña de acceso para confirmar que sos vos.");
    setGuardando(true);
    setError(null);
    reportSaveStatus("saving");
    try {
      if (!(await verificarIdentidad(email, propia))) {
        setError("Tu contraseña de acceso no es correcta.");
        return;
      }
      await setCajaAuthorizationPassword(businessId, accion, nueva);
      toast.success("Contraseña actualizada");
      reportSaveStatus("saved");
      onGuardada();
      onCerrar();
    } catch (e) {
      setError((e as Error).message || "No se pudo guardar la contraseña");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana titulo={CAJA[accion].ventana} onCerrar={onCerrar} onGuardar={() => void guardar()} guardando={guardando} textoGuardar="Guardar contraseña">
      <p className="text-sm text-white/60">{CAJA[accion].detalle}</p>
      {configurada ? (
        <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300">
          <CheckCircle2 className="size-4" /> Contraseña configurada
        </p>
      ) : null}
      <CampoClave etiqueta="Nueva contraseña de Caja" placeholder="Ingresá la nueva contraseña" icono={Lock} valor={nueva} onChange={setNueva} autoComplete="new-password" />
      <CampoClave etiqueta="Repetir contraseña de Caja" placeholder="Repetí la nueva contraseña" icono={Lock} valor={repetir} onChange={setRepetir} autoComplete="new-password" />
      <div className="space-y-2 border-t border-white/10 pt-3">
        <div>
          <div className="text-base font-semibold">Confirmá tu identidad</div>
          <p className="text-sm text-white/60">Por seguridad, ingresá la contraseña que usás para iniciar sesión en Clippr.</p>
        </div>
        <CampoClave placeholder="Contraseña de tu cuenta" icono={ShieldCheck} valor={propia} onChange={setPropia} autoComplete="current-password" />
      </div>
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

// ───────────── Historial de actividad ─────────────

const ACCION: Record<PaymentAuthorizationLogAction, { label: string; tono: string; icono: typeof Pencil }> = {
  correction: { label: "Cobro corregido", tono: "cj-azul", icono: Pencil },
  void: { label: "Venta anulada", tono: "cj-rojo", icono: ShieldX },
  deletion: { label: "Cobro eliminado", tono: "cj-rojo", icono: ShieldX },
  restoration: { label: "Venta restablecida", tono: "cj-verde", icono: History },
};
const METODO: Record<string, string> = { cash: "Efectivo", transfer: "Transferencia", debit: "Débito", credit: "Crédito", qr: "QR", cuenta: "Cuenta" };
const NO_DISPONIBLE = "No disponible";
const pesos = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? `$${Math.round(Number(v)).toLocaleString("es-AR")}` : "—");
const fechaAR = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "long", year: "numeric" });
const horaAR = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit" });
const claveDia = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** Importe nuevo de una corrección (día cerrado: el registro guarda solo la diferencia). */
function totalNuevo(r: PaymentAuthorizationLogRow): number | null {
  if (r.actionType !== "correction") return null;
  const a = r.afterSnapshot ?? {};
  const b = r.beforeSnapshot ?? {};
  if (a.total != null) return Number(a.total);
  if (b.total != null && a.delta_total != null) return Number(b.total) + Number(a.delta_total);
  return null;
}

/** Cambios «antes → después» de un registro, solo los campos que cambiaron. */
function cambios(r: PaymentAuthorizationLogRow): Array<[string, string, string]> {
  const b = r.beforeSnapshot ?? {};
  const a = r.afterSnapshot ?? {};
  const out: Array<[string, string, string]> = [];
  const nuevo = totalNuevo(r);
  if (nuevo !== null && Math.round(nuevo) !== Math.round(Number(b.total ?? 0))) out.push(["Importe", pesos(b.total), pesos(nuevo)]);
  const metodo = a.method ?? a.new_method;
  if (metodo != null && String(metodo) !== String(b.method ?? "")) out.push(["Medio de pago", METODO[String(b.method)] ?? String(b.method ?? "—"), METODO[String(metodo)] ?? String(metodo)]);
  for (const [k, t] of [["discount", "Descuento"], ["tip_amount", "Propina"], ["commission_amount", "Comisión"]] as const) {
    if (a[k] != null && Math.round(Number(a[k])) !== Math.round(Number(b[k] ?? 0))) out.push([t, pesos(b[k]), pesos(a[k])]);
  }
  const estado = (v: unknown) => ({ cobrado: "Cobrado", anulado: "Anulado", pendiente: "Pendiente", parcial: "Pago parcial", reembolsado: "Reembolsado" })[String(v)] ?? String(v ?? "—");
  if (a.status != null && String(a.status) !== String(b.status ?? "")) out.push(["Estado", estado(b.status), estado(a.status)]);
  return out;
}

function DetalleRegistro({ r, onCerrar }: { r: PaymentAuthorizationLogRow; onCerrar: () => void }) {
  const b = r.beforeSnapshot ?? {};
  const [fechaVenta, setFechaVenta] = useState<string | null>(null);
  useEffect(() => {
    if (!r.paymentId) return;
    void supabase
      .from("payments")
      .select("paid_at,charged_at,created_at")
      .eq("id", r.paymentId)
      .maybeSingle()
      .then(({ data }) => {
        const d = data as { paid_at: string | null; charged_at: string | null; created_at: string } | null;
        const iso = d ? d.paid_at ?? d.charged_at ?? d.created_at : null;
        if (iso) setFechaVenta(`${fechaAR(iso)} · ${horaAR(iso)}`);
      });
  }, [r.paymentId]);
  const lista = cambios(r);
  const dato = (t: string, v: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 border-t border-white/10 py-2 first:border-t-0">
      <span className="shrink-0 text-sm text-white/55">{t}</span>
      <span className="min-w-0 break-words text-right text-sm font-semibold">{v}</span>
    </div>
  );
  return (
    <Ventana titulo={ACCION[r.actionType].label} onCerrar={onCerrar}>
      <div>
        {dato("Cliente", b.client_name ?? NO_DISPONIBLE)}
        {dato("Profesional", b.employee_name ?? NO_DISPONIBLE)}
        {dato("Servicio", b.service_name ?? NO_DISPONIBLE)}
        {dato("Fecha y hora de la venta", fechaVenta ?? NO_DISPONIBLE)}
        {dato("Importe original", pesos(b.total))}
      </div>
      {lista.length ? (
        <div className="rounded-2xl bg-white/[0.04] px-3.5 py-2 ring-1 ring-white/10">
          <div className="pb-1 text-xs font-semibold uppercase tracking-wider text-white/50">Antes → después</div>
          {lista.map(([t, antes, despues]) => (
            <div key={t} className="flex items-baseline justify-between gap-3 py-1 text-sm">
              <span className="text-white/60">{t}</span>
              <span className="text-right font-semibold tabular-nums">
                <span className="text-white/45 line-through">{antes}</span> → {despues}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div>
        {dato("Modificado por", r.performedByName ?? "Usuario sin nombre registrado")}
        {r.authorizedByName ? dato("Autorizó", r.authorizedByName) : null}
        {dato("Registrado", `${fechaAR(r.createdAt)} · ${horaAR(r.createdAt)}`)}
      </div>
      <div className="rounded-2xl bg-white/[0.04] px-3.5 py-2.5 ring-1 ring-white/10">
        <div className="text-xs font-semibold uppercase tracking-wider text-white/50">Motivo</div>
        <p className="mt-1 break-words text-sm">{r.reason || "Sin motivo registrado."}</p>
        {r.impactNote ? <p className="mt-1 break-words text-xs text-white/50">{r.impactNote}</p> : null}
      </div>
      <p className="text-xs text-white/45">Registro de solo lectura: no se puede editar ni eliminar.</p>
    </Ventana>
  );
}

type Rango = "este_mes" | "mes_anterior" | "ultimos_3" | "todo";
const RANGOS: Array<{ id: Rango; label: string }> = [
  { id: "este_mes", label: "Este mes" },
  { id: "mes_anterior", label: "Mes anterior" },
  { id: "ultimos_3", label: "Últimos 3 meses" },
  { id: "todo", label: "Todo" },
];
function enRango(iso: string, r: Rango) {
  if (r === "todo") return true;
  const d = claveDia(iso);
  const hoy = new Date();
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  const k = (yy: number, mm: number) => new Date(yy, mm, 1).toLocaleDateString("en-CA");
  if (r === "este_mes") return d >= k(y, m);
  if (r === "mes_anterior") return d >= k(y, m - 1) && d < k(y, m);
  return d >= k(y, m - 2);
}

function HistorialActividad({ businessId, onVolver }: { businessId: string; onVolver: () => void }) {
  const [filas, setFilas] = useState<PaymentAuthorizationLogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rango, setRango] = useState<Rango>("este_mes");
  const [tipo, setTipo] = useState<string>("todos");
  const [profesional, setProfesional] = useState<string>("todos");
  const [usuario, setUsuario] = useState<string>("todos");
  const [filtros, setFiltros] = useState(false);
  const [detalle, setDetalle] = useState<PaymentAuthorizationLogRow | null>(null);

  useEffect(() => {
    getActivityLog(businessId, { limit: 1000 })
      .then((p) => setFilas(p.rows))
      .catch((e) => setError((e as Error).message));
  }, [businessId]);

  const opciones = (f: (r: PaymentAuthorizationLogRow) => string | null | undefined, todos: string) => [
    { id: "todos", label: todos },
    ...[...new Set((filas ?? []).map(f).filter(Boolean) as string[])].sort((x, y) => x.localeCompare(y, "es")).map((n) => ({ id: n, label: n })),
  ];
  const visibles = useMemo(
    () =>
      (filas ?? []).filter(
        (r) =>
          enRango(r.createdAt, rango) &&
          (tipo === "todos" || r.actionType === tipo) &&
          (profesional === "todos" || r.beforeSnapshot?.employee_name === profesional) &&
          (usuario === "todos" || r.performedByName === usuario),
      ),
    [filas, rango, tipo, profesional, usuario],
  );
  const grupos = useMemo(() => {
    const m = new Map<string, PaymentAuthorizationLogRow[]>();
    for (const r of visibles) {
      const k = claveDia(r.createdAt);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()];
  }, [visibles]);
  const activos = [tipo, profesional, usuario].filter((v) => v !== "todos").length;

  return (
    <div className="space-y-3 pb-6">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onVolver} aria-label="Volver a Seguridad" className="cj-texto -ml-2 grid size-10 place-items-center rounded-full">
          <ArrowLeft className="size-5" />
        </button>
        <h2 className="cj-texto text-lg font-semibold">Historial de actividad</h2>
      </div>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <SelectClippr opciones={RANGOS} valor={rango} onChange={(v) => setRango(v as Rango)} ariaLabel="Fecha" />
        </div>
        <button type="button" onClick={() => setFiltros((v) => !v)} aria-expanded={filtros} className="cj-tarjeta cj-texto flex h-12 shrink-0 items-center gap-1.5 rounded-full! px-4 text-sm font-semibold">
          <SlidersHorizontal className="size-4" /> Filtros{activos ? ` (${activos})` : ""}
        </button>
      </div>
      {filtros ? (
        <div className="grid gap-2">
          <SelectClippr
            opciones={[{ id: "todos", label: "Todos los movimientos" }, ...(Object.keys(ACCION) as PaymentAuthorizationLogAction[]).map((k) => ({ id: k, label: ACCION[k].label }))]}
            valor={tipo}
            onChange={setTipo}
            ariaLabel="Tipo de movimiento"
          />
          <SelectClippr opciones={opciones((r) => r.beforeSnapshot?.employee_name, "Todos los profesionales")} valor={profesional} onChange={setProfesional} ariaLabel="Profesional" />
          <SelectClippr opciones={opciones((r) => r.performedByName, "Todos los usuarios")} valor={usuario} onChange={setUsuario} ariaLabel="Usuario responsable" />
        </div>
      ) : null}

      {error ? <p className="cj-rojo text-sm">{error}</p> : null}
      {filas === null && !error ? (
        <div className="grid place-items-center py-12">
          <Loader2 className="cj-suave size-6 animate-spin" />
        </div>
      ) : null}
      {filas !== null && grupos.length === 0 ? <p className="cj-suave py-8 text-center text-sm">No hay movimientos con estos filtros.</p> : null}

      {grupos.map(([dia, lista]) => (
        <section key={dia} className="space-y-1.5">
          <div className="cj-suave px-1 text-xs font-semibold">{fechaAR(lista[0].createdAt)}</div>
          {lista.map((r) => {
            const A = ACCION[r.actionType];
            const b = r.beforeSnapshot ?? {};
            const nuevo = totalNuevo(r);
            const cambio = nuevo !== null && Math.round(nuevo) !== Math.round(Number(b.total ?? 0));
            return (
              <button key={r.id} type="button" onClick={() => setDetalle(r)} className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl! px-3.5 py-2.5 text-left">
                <A.icono className={cn("size-5 shrink-0", A.tono)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn("truncate text-sm font-semibold", A.tono)}>{A.label}</span>
                    <span className="cj-texto shrink-0 text-sm font-bold tabular-nums">
                      {cambio ? (
                        <>
                          <span className="cj-suave font-medium line-through">{pesos(b.total)}</span> {pesos(nuevo)}
                        </>
                      ) : (
                        pesos(b.total)
                      )}
                    </span>
                  </span>
                  <span className="cj-suave block truncate text-xs">
                    {horaAR(r.createdAt)} · {b.service_name ?? "Venta"} · {r.performedByName ?? "Sin nombre"}
                  </span>
                  <span className="cj-violeta mt-0.5 block text-xs font-semibold">Ver detalle</span>
                </span>
                <ChevronRight className="cj-suave size-4 shrink-0" />
              </button>
            );
          })}
        </section>
      ))}
      {detalle ? <DetalleRegistro r={detalle} onCerrar={() => setDetalle(null)} /> : null}
    </div>
  );
}

// ───────────── Pantalla principal ─────────────

export function SeguridadSection() {
  const { profile, user, businessId } = useAuth();
  const isAdmin = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const ownEmail = user?.email ?? profile?.email ?? null;
  const [ventana, setVentana] = useState<"acceso" | CajaAuthorizationActionType | null>(null);
  const [pantalla, setPantalla] = useState<"inicio" | "historial">("inicio");
  const [configuradas, setConfiguradas] = useState<Record<CajaAuthorizationActionType, boolean | null>>({ correction: null, void: null });
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    if (!isAdmin || !businessId) return;
    let vigente = true;
    for (const accion of ["correction", "void"] as const) {
      hasCajaAuthorizationPassword(businessId, accion)
        .then((v) => vigente && setConfiguradas((c) => ({ ...c, [accion]: v })))
        .catch(() => undefined);
    }
    return () => {
      vigente = false;
    };
  }, [businessId, isAdmin, recarga]);

  if (pantalla === "historial" && businessId && isAdmin) return <HistorialActividad businessId={businessId} onVolver={() => setPantalla("inicio")} />;

  return (
    <div className="space-y-4">
      <h2 className="hidden font-display text-xl font-semibold lg:block">Seguridad</h2>

      <Grupo titulo="Acceso personal">
        <Fila icono={KeyRound} tonoIcono="cj-violeta" titulo="Contraseña de acceso" resumen="Cambiar contraseña" onClick={() => setVentana("acceso")} />
      </Grupo>

      {!isAdmin || !businessId ? (
        <p className="cj-tarjeta cj-suave flex items-center gap-2 rounded-2xl! px-4 py-3 text-sm">
          <Lock className="size-4 shrink-0" /> Las autorizaciones de Caja y el historial los ve solo el dueño o la administración general.
        </p>
      ) : (
        <>
          <Grupo titulo="Autorizaciones de Caja">
            {(["correction", "void"] as const).map((accion) => {
              const c = configuradas[accion];
              return (
                <Fila
                  key={accion}
                  icono={accion === "correction" ? Pencil : ShieldX}
                  tonoIcono={accion === "correction" ? "cj-azul" : "cj-rojo"}
                  titulo={CAJA[accion].titulo}
                  resumen={c === null ? "…" : c ? "Configurada" : "Sin configurar"}
                  tonoResumen={c === null ? undefined : c ? "cj-verde" : "cj-amarillo"}
                  onClick={() => setVentana(accion)}
                />
              );
            })}
          </Grupo>
          <Grupo titulo="Registros">
            <Fila icono={History} tonoIcono="cj-violeta" titulo="Historial de actividad" resumen="Correcciones, anulaciones y eliminaciones" onClick={() => setPantalla("historial")} />
          </Grupo>
        </>
      )}

      {ventana === "acceso" ? <VentanaAcceso email={ownEmail} onCerrar={() => setVentana(null)} /> : null}
      {ventana && ventana !== "acceso" && businessId ? (
        <VentanaCaja
          businessId={businessId}
          accion={ventana}
          configurada={configuradas[ventana]}
          email={ownEmail}
          onCerrar={() => setVentana(null)}
          onGuardada={() => setRecarga((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}
