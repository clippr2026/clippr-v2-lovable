import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, ChevronRight, History, KeyRound, Loader2, Lock, Pencil, ShieldCheck, ShieldX, SlidersHorizontal, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveStatus } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { Toggle } from "@/components/settings/shared";
import { Ventana, CampoClave, verificarIdentidad } from "@/components/seguridad/ventanas-seguridad";
import {
  hasCajaAuthorizationPassword,
  setCajaAuthorizationPassword,
  disableCajaAuthorization,
  getActivityLog,
  type CajaAuthorizationActionType,
  type PaymentAuthorizationLogAction,
  type PaymentAuthorizationLogRow,
} from "@/components/cash-register/caja-authorization";

// Configuración → Seguridad → «Autorizaciones del negocio»: corregir cobros, anular ventas y usar fondos del negocio.
// Cada una tiene su interruptor (activa = tiene contraseña propia, distinta de la de acceso). Para activar, cambiar o
// desactivar se confirma la identidad de quien lo hace; el servidor exige que sea propietario o socio.
// La contraseña de la cuenta se cambia desde Mi perfil. El historial es de solo lectura.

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

// ───────────── Autorizaciones de Caja ─────────────

const CAJA: Record<CajaAuthorizationActionType, { titulo: string; ventana: string; detalle: string }> = {
  correction: { titulo: "Corregir cobros", ventana: "Contraseña para corregir cobros", detalle: "Se pedirá cada vez que alguien intente corregir un cobro en Caja." },
  void: { titulo: "Anular ventas", ventana: "Contraseña para anular ventas", detalle: "Se pedirá cada vez que alguien intente anular una venta en Caja." },
  fondos: { titulo: "Usar fondos del negocio", ventana: "Contraseña para usar fondos del negocio", detalle: "Se pedirá al registrar un gasto, adelanto, liquidación u otro pago con origen «Fondos del negocio». Al dueño y a los socios no se les pide." },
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
      toast.success(configurada ? "Contraseña actualizada" : "Protección activada");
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
    <Ventana titulo={configurada ? `Cambiar contraseña · ${CAJA[accion].titulo}` : `Activar · ${CAJA[accion].titulo}`} onCerrar={onCerrar} onGuardar={() => void guardar()} guardando={guardando} textoGuardar={configurada ? "Guardar contraseña" : "Activar protección"}>
      <p className="text-sm text-white/60">{CAJA[accion].detalle}</p>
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

type AccionHistorial = PaymentAuthorizationLogAction | "uso_fondos" | "proteccion_activada" | "proteccion_desactivada" | "contrasena_cambiada";
type FilaHistorial = Omit<PaymentAuthorizationLogRow, "actionType"> & { actionType: AccionHistorial; evento?: { concepto: string | null; importe: number | null; protegida: string | null } };
const PROTEGIDA: Record<string, string> = { correction: "Corregir cobros", void: "Anular ventas", fondos: "Usar fondos del negocio" };

const ACCION: Record<AccionHistorial, { label: string; tono: string; icono: typeof Pencil }> = {
  uso_fondos: { label: "Uso de fondos del negocio", tono: "cj-amarillo", icono: Lock },
  proteccion_activada: { label: "Protección activada", tono: "cj-verde", icono: ShieldCheck },
  proteccion_desactivada: { label: "Protección desactivada", tono: "cj-rojo", icono: ShieldX },
  contrasena_cambiada: { label: "Contraseña cambiada", tono: "cj-azul", icono: KeyRound },
  correction: { label: "Cobro corregido", tono: "cj-azul", icono: Pencil },
  void: { label: "Venta anulada", tono: "cj-rojo", icono: ShieldX },
  deletion: { label: "Cobro eliminado", tono: "cj-rojo", icono: ShieldX },
  restoration: { label: "Venta restablecida", tono: "cj-verde", icono: History },
  debt_cancel: { label: "Deuda cancelada", tono: "cj-rojo", icono: ShieldX },
  debt_restore: { label: "Deuda reactivada", tono: "cj-verde", icono: History },
};
const METODO: Record<string, string> = { cash: "Efectivo", transfer: "Transferencia", debit: "Débito", credit: "Crédito", qr: "QR", cuenta: "Cuenta" };
const NO_DISPONIBLE = "No disponible";
const pesos = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? `$${Math.round(Number(v)).toLocaleString("es-AR")}` : "—");
const fechaAR = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "long", year: "numeric" });
const horaAR = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit" });
const claveDia = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** Importe nuevo de una corrección (día cerrado: el registro guarda solo la diferencia). */
function totalNuevo(r: FilaHistorial): number | null {
  if (r.actionType !== "correction") return null;
  const a = r.afterSnapshot ?? {};
  const b = r.beforeSnapshot ?? {};
  if (a.total != null) return Number(a.total);
  if (b.total != null && a.delta_total != null) return Number(b.total) + Number(a.delta_total);
  return null;
}

/** Cambios «antes → después» de un registro, solo los campos que cambiaron. */
function cambios(r: FilaHistorial): Array<[string, string, string]> {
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

function DetalleEvento({ r, onCerrar }: { r: FilaHistorial; onCerrar: () => void }) {
  const e = r.evento;
  const dato = (t: string, v: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 border-t border-white/10 py-2 first:border-t-0">
      <span className="shrink-0 text-sm text-white/55">{t}</span>
      <span className="min-w-0 break-words text-right text-sm font-semibold">{v}</span>
    </div>
  );
  return (
    <Ventana titulo={ACCION[r.actionType].label} onCerrar={onCerrar}>
      <div>
        {e?.protegida ? dato("Protección", PROTEGIDA[e.protegida] ?? e.protegida) : null}
        {e?.concepto ? dato("Concepto", e.concepto) : null}
        {e?.importe != null ? dato("Importe", pesos(e.importe)) : null}
        {dato("Realizado por", r.performedByName ?? "Usuario sin nombre registrado")}
        {dato("Fecha y hora", `${fechaAR(r.createdAt)} · ${horaAR(r.createdAt)}`)}
      </div>
      <p className="text-xs text-white/45">Registro de solo lectura. Las contraseñas nunca se guardan en el historial.</p>
    </Ventana>
  );
}

function DetalleRegistro({ r, onCerrar }: { r: FilaHistorial; onCerrar: () => void }) {
  if (r.evento) return <DetalleEvento r={r} onCerrar={onCerrar} />;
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
  const [filas, setFilas] = useState<FilaHistorial[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rango, setRango] = useState<Rango>("este_mes");
  const [tipo, setTipo] = useState<string>("todos");
  const [profesional, setProfesional] = useState<string>("todos");
  const [usuario, setUsuario] = useState<string>("todos");
  const [filtros, setFiltros] = useState(false);
  const [detalle, setDetalle] = useState<FilaHistorial | null>(null);

  useEffect(() => {
    const eventos = (supabase.from("autorizaciones_log" as any) as any)
      .select("id,kind,action_type,concept,amount,performed_by,performed_by_name,created_at")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }: { data: any[] | null }) =>
        (data ?? []).map(
          (e): FilaHistorial => ({
            id: `ev-${e.id}`,
            paymentId: null,
            actionType: e.kind as AccionHistorial,
            reason: "",
            performedBy: e.performed_by ?? null,
            performedByName: e.performed_by_name ?? null,
            authorizedByName: null,
            impactNote: null,
            beforeSnapshot: null,
            afterSnapshot: null,
            adjustmentPaymentId: null,
            createdAt: e.created_at,
            evento: { concepto: e.concept ?? null, importe: e.amount != null ? Number(e.amount) : null, protegida: e.action_type ?? null },
          }),
        ),
      )
      .catch(() => [] as FilaHistorial[]);
    Promise.all([getActivityLog(businessId, { limit: 1000 }), eventos])
      .then(([p, ev]) => setFilas([...(p.rows as FilaHistorial[]), ...ev].sort((x, y) => y.createdAt.localeCompare(x.createdAt))))
      .catch((e) => setError((e as Error).message));
  }, [businessId]);

  const opciones = (f: (r: FilaHistorial) => string | null | undefined, todos: string) => [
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
    const m = new Map<string, FilaHistorial[]>();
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
            opciones={[{ id: "todos", label: "Todos los movimientos" }, ...(Object.keys(ACCION) as AccionHistorial[]).map((k) => ({ id: k, label: ACCION[k].label }))]}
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
            if (r.evento) {
              return (
                <button key={r.id} type="button" onClick={() => setDetalle(r)} className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl! px-3.5 py-2.5 text-left">
                  <A.icono className={cn("size-5 shrink-0", A.tono)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-sm font-semibold", A.tono)}>{A.label}</span>
                      {r.evento.importe != null ? <span className="cj-texto shrink-0 text-sm font-bold tabular-nums">{pesos(r.evento.importe)}</span> : null}
                    </span>
                    <span className="cj-suave block truncate text-xs">
                      {horaAR(r.createdAt)} · {r.evento.concepto ?? PROTEGIDA[r.evento.protegida ?? ""] ?? "Seguridad"} · {r.performedByName ?? "Sin nombre"}
                    </span>
                    <span className="cj-violeta mt-0.5 block text-xs font-semibold">Ver detalle</span>
                  </span>
                  <ChevronRight className="cj-suave size-4 shrink-0" />
                </button>
              );
            }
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

const TARJETAS: Array<{ accion: CajaAuthorizationActionType; icono: typeof Pencil; tono: string; descripcion: string }> = [
  { accion: "correction", icono: Pencil, tono: "cj-azul", descripcion: "Solicitar contraseña al modificar un cobro." },
  { accion: "void", icono: ShieldX, tono: "cj-rojo", descripcion: "Solicitar contraseña al anular una venta." },
  { accion: "fondos", icono: Wallet, tono: "cj-violeta", descripcion: "Solicitar contraseña para realizar pagos o gastos con fondos del negocio. Al dueño y a los socios no se les pide." },
];

/** Desactivar una protección: confirma la identidad de quien lo pide. */
function VentanaDesactivar({ businessId, accion, email, onCerrar, onListo }: { businessId: string; accion: CajaAuthorizationActionType; email: string | null; onCerrar: () => void; onListo: () => void }) {
  const [propia, setPropia] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    if (!email) return setError("No se pudo identificar tu cuenta. Recargá la página e intentá de nuevo.");
    if (!propia) return setError("Ingresá tu contraseña de acceso para confirmar que sos vos.");
    setGuardando(true);
    setError(null);
    try {
      if (!(await verificarIdentidad(email, propia))) return setError("Tu contraseña de acceso no es correcta.");
      await disableCajaAuthorization(businessId, accion);
      toast.success("Protección desactivada");
      onListo();
      onCerrar();
    } catch (e) {
      setError((e as Error).message || "No se pudo desactivar la protección");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana titulo={`Desactivar: ${CAJA[accion].titulo}`} onCerrar={onCerrar} onGuardar={() => void confirmar()} guardando={guardando} textoGuardar="Desactivar protección">
      <p className="text-sm text-white/60">Dejará de pedirse contraseña para esta acción. Podés volver a activarla cuando quieras.</p>
      <div className="space-y-2">
        <div>
          <div className="text-base font-semibold">Confirmá tu identidad</div>
          <p className="text-sm text-white/60">Ingresá la contraseña que usás para iniciar sesión en Clippr.</p>
        </div>
        <CampoClave placeholder="Contraseña de tu cuenta" icono={ShieldCheck} valor={propia} onChange={setPropia} autoComplete="current-password" />
      </div>
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

function TarjetaAutorizacion({
  icono: Icono,
  tono,
  titulo,
  descripcion,
  activa,
  onCambiar,
  onCambiarClave,
}: {
  icono: typeof Pencil;
  tono: string;
  titulo: string;
  descripcion: string;
  activa: boolean | null;
  onCambiar: (encender: boolean) => void;
  onCambiarClave: () => void;
}) {
  return (
    <div className="cj-tarjeta rounded-2xl! px-4 py-3.5">
      <div className="flex items-center gap-3">
        <Icono className={cn("size-5 shrink-0", tono)} />
        <h3 className="cj-texto min-w-0 flex-1 text-base font-semibold leading-tight">{titulo}</h3>
        <div className={activa === null ? "pointer-events-none opacity-40" : undefined}>
          <Toggle on={activa === true} onChange={(v) => onCambiar(v)} />
        </div>
      </div>
      <p className="cj-suave mt-1.5 text-sm">{descripcion}</p>
      {activa ? (
        <div className="cj-linea mt-3 flex items-center justify-between gap-3 border-t pt-3">
          <span className="cj-verde inline-flex items-center gap-1.5 text-sm font-semibold">
            <CheckCircle2 className="size-4" /> Protección habilitada
          </span>
          <button type="button" onClick={onCambiarClave} className="cj-violeta text-sm font-semibold">
            Cambiar contraseña
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function SeguridadSection() {
  const { profile, user, businessId } = useAuth();
  const isAdmin = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const ownEmail = user?.email ?? profile?.email ?? null;
  const [ventana, setVentana] = useState<{ tipo: "activar" | "cambiar" | "desactivar"; accion: CajaAuthorizationActionType } | null>(null);
  const [pantalla, setPantalla] = useState<"inicio" | "historial">("inicio");
  const [activas, setActivas] = useState<Record<CajaAuthorizationActionType, boolean | null>>({ correction: null, void: null, fondos: null });
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    if (!isAdmin || !businessId) return;
    let vigente = true;
    for (const accion of ["correction", "void", "fondos"] as const) {
      hasCajaAuthorizationPassword(businessId, accion)
        .then((v) => vigente && setActivas((c) => ({ ...c, [accion]: v })))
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

      {!isAdmin || !businessId ? (
        <p className="cj-tarjeta cj-suave flex items-center gap-2 rounded-2xl! px-4 py-3 text-sm">
          <Lock className="size-4 shrink-0" /> Las autorizaciones del negocio y el historial los ve solo el dueño o la administración general.
        </p>
      ) : (
        <>
          <section className="space-y-2">
            <div className="cj-suave px-1 text-xs font-semibold uppercase tracking-wider">Autorizaciones del negocio</div>
            {TARJETAS.map((t) => (
              <TarjetaAutorizacion
                key={t.accion}
                icono={t.icono}
                tono={t.tono}
                titulo={CAJA[t.accion].titulo}
                descripcion={t.descripcion}
                activa={activas[t.accion]}
                onCambiar={(encender) => setVentana({ tipo: encender ? "activar" : "desactivar", accion: t.accion })}
                onCambiarClave={() => setVentana({ tipo: "cambiar", accion: t.accion })}
              />
            ))}
          </section>
          <Grupo titulo="Registros">
            <Fila icono={History} tonoIcono="cj-violeta" titulo="Historial de actividad" resumen="Correcciones, anulaciones, uso de fondos y cambios de protección" onClick={() => setPantalla("historial")} />
          </Grupo>
        </>
      )}

      {ventana && ventana.tipo !== "desactivar" && businessId ? (
        <VentanaCaja
          businessId={businessId}
          accion={ventana.accion}
          configurada={ventana.tipo === "cambiar"}
          email={ownEmail}
          onCerrar={() => setVentana(null)}
          onGuardada={() => setRecarga((n) => n + 1)}
        />
      ) : null}
      {ventana && ventana.tipo === "desactivar" && businessId ? (
        <VentanaDesactivar businessId={businessId} accion={ventana.accion} email={ownEmail} onCerrar={() => setVentana(null)} onListo={() => setRecarga((n) => n + 1)} />
      ) : null}
    </div>
  );
}
