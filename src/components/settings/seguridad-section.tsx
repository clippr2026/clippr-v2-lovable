import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, History, KeyRound, Loader2, Lock, Pencil, ShieldCheck, ShieldX, SlidersHorizontal, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Toggle } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { Ventana, CampoClave } from "@/components/seguridad/ventanas-seguridad";
import { useSubpantallaAjuste } from "@/lib/ajuste-subpantalla";
import { nombreCortoSucursal } from "@/lib/sucursales";
import {
  cambiarProteccion,
  estadoSeguridad,
  getActivityLog,
  guardarClaveAutorizacion,
  type CajaAuthorizationActionType,
  type EstadoSeguridad,
  type PaymentAuthorizationLogAction,
  type PaymentAuthorizationLogRow,
} from "@/components/cash-register/caja-authorization";

// Configuración → Seguridad: una sola clave de autorización para el negocio y un interruptor por operación (corregir
// cobros, anular ventas, usar fondos). Solo el propietario la cambia; el servidor confirma su identidad para guardar la
// clave y para desactivar una protección. La clave no reemplaza los permisos. El historial es de solo lectura.

const OPERACIONES: Array<{ accion: CajaAuthorizationActionType; titulo: string; icono: typeof Pencil; tono: string; detalle?: string }> = [
  { accion: "correction", titulo: "Corregir cobros", icono: Pencil, tono: "cj-azul" },
  { accion: "void", titulo: "Anular ventas", icono: ShieldX, tono: "cj-rojo" },
  { accion: "fondos", titulo: "Usar fondos del negocio", icono: Wallet, tono: "cj-violeta", detalle: "Al propietario y a los socios no se les pide." },
];

function VentanaClave({ businessId, nueva: esNueva, separadas, onCerrar, onGuardada }: { businessId: string; nueva: boolean; separadas: boolean; onCerrar: () => void; onGuardada: () => void }) {
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [propia, setPropia] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    if (nueva.trim().length < 4) return setError("La clave debe tener al menos 4 caracteres.");
    if (nueva !== repetir) return setError("Las claves no coinciden.");
    if (!propia) return setError("Ingresá la contraseña de tu cuenta Clippr.");
    if (nueva === propia) return setError("La clave tiene que ser distinta de la contraseña de tu cuenta.");
    setGuardando(true);
    setError(null);
    try {
      await guardarClaveAutorizacion(businessId, nueva, propia);
      toast.success("Clave guardada");
      onGuardada();
      onCerrar();
    } catch (e) {
      setError((e as Error).message || "No se pudo guardar la clave");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana titulo={esNueva ? "Crear clave" : "Cambiar clave"} onCerrar={onCerrar} onGuardar={() => void guardar()} guardando={guardando} textoGuardar="Guardar clave">
      {esNueva && separadas ? <p className="text-sm text-white/65">Reemplaza a las contraseñas que tenía cada operación.</p> : null}
      <CampoClave etiqueta="Nueva clave de autorización" icono={Lock} valor={nueva} onChange={setNueva} autoComplete="off" />
      <CampoClave etiqueta="Repetir nueva clave" icono={Lock} valor={repetir} onChange={setRepetir} autoComplete="off" />
      <CampoClave etiqueta="Contraseña de tu cuenta Clippr" icono={ShieldCheck} valor={propia} onChange={setPropia} autoComplete="current-password" />
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

// ───────────── Historial de actividad ─────────────

type AccionHistorial = PaymentAuthorizationLogAction | "uso_fondos" | "proteccion_activada" | "proteccion_desactivada" | "contrasena_cambiada";
type FilaHistorial = Omit<PaymentAuthorizationLogRow, "actionType"> & { actionType: AccionHistorial; sucursalId?: string | null; evento?: { concepto: string | null; importe: number | null; protegida: string | null } };
const PROTEGIDA: Record<string, string> = { correction: "Corregir cobros", void: "Anular ventas", fondos: "Usar fondos del negocio" };

const ACCION: Record<AccionHistorial, { label: string; tono: string; icono: typeof Pencil }> = {
  uso_fondos: { label: "Uso de fondos del negocio", tono: "cj-amarillo", icono: Lock },
  proteccion_activada: { label: "Protección activada", tono: "cj-verde", icono: ShieldCheck },
  proteccion_desactivada: { label: "Protección desactivada", tono: "cj-rojo", icono: ShieldX },
  contrasena_cambiada: { label: "Clave cambiada", tono: "cj-azul", icono: KeyRound },
  correction: { label: "Cobro corregido", tono: "cj-azul", icono: Pencil },
  void: { label: "Venta anulada", tono: "cj-rojo", icono: ShieldX },
  deletion: { label: "Cobro eliminado", tono: "cj-rojo", icono: ShieldX },
  restoration: { label: "Venta restablecida", tono: "cj-verde", icono: History },
  debt_cancel: { label: "Deuda perdonada", tono: "cj-rojo", icono: ShieldX },
  debt_restore: { label: "Deuda reactivada", tono: "cj-verde", icono: History },
};
const METODO: Record<string, string> = { cash: "Efectivo", transfer: "Transferencia", debit: "Débito", credit: "Crédito", qr: "QR", cuenta: "Cuenta" };
const NO_DISPONIBLE = "No disponible";
const pesos = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? `$${Math.round(Number(v)).toLocaleString("es-AR")}` : "—");
const fechaAR = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "long", year: "numeric" });
const horaAR = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** «Hoy, 15:30», «Ayer, 12:45» o «31 dic, 18:10». */
function cuando(iso: string) {
  const dia = claveDia(iso);
  if (dia === claveDia(new Date().toISOString())) return `Hoy, ${horaAR(iso)}`;
  if (dia === claveDia(new Date(Date.now() - 86_400_000).toISOString())) return `Ayer, ${horaAR(iso)}`;
  const otroAnio = dia.slice(0, 4) !== claveDia(new Date().toISOString()).slice(0, 4);
  return `${new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", ...(otroAnio ? { year: "numeric" } : {}) })}, ${horaAR(iso)}`;
}
/** Sucursal de cada cobro del historial. */
async function sucursalesDeCobros(ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const tandas: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) tandas.push(ids.slice(i, i + 100));
  await Promise.all(
    tandas.map(async (t) => {
      const { data } = await supabase.from("payments").select("id,branch_id").in("id", t);
      for (const p of (data ?? []) as Array<{ id: string; branch_id: string | null }>) out.set(p.id, p.branch_id);
    }),
  );
  return out;
}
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
  for (const [k, t] of [
    ["discount", "Descuento"],
    ["tip_amount", "Propina"],
    ["commission_amount", "Comisión"],
  ] as const) {
    if (a[k] != null && Math.round(Number(a[k])) !== Math.round(Number(b[k] ?? 0))) out.push([t, pesos(b[k]), pesos(a[k])]);
  }
  const estado = (v: unknown) => ({ cobrado: "Cobrado", anulado: "Anulado", pendiente: "Pendiente", parcial: "Pago parcial", reembolsado: "Reembolsado" })[String(v)] ?? String(v ?? "—");
  if (a.status != null && String(a.status) !== String(b.status ?? "")) out.push(["Estado", estado(b.status), estado(a.status)]);
  return out;
}

function DetalleEvento({ r, sucursal, onCerrar }: { r: FilaHistorial; sucursal: string | null; onCerrar: () => void }) {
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
        {sucursal ? dato("Sucursal", sucursal) : null}
        {dato("Realizado por", r.performedByName ?? "Usuario sin nombre registrado")}
        {dato("Fecha y hora", `${fechaAR(r.createdAt)} · ${horaAR(r.createdAt)}`)}
      </div>
      <p className="text-xs text-white/45">Registro de solo lectura. La clave nunca se guarda en el historial.</p>
    </Ventana>
  );
}

function DetalleCobro({ r, sucursal, onCerrar }: { r: FilaHistorial; sucursal: string | null; onCerrar: () => void }) {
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
        const iso = d ? (d.paid_at ?? d.charged_at ?? d.created_at) : null;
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
        {sucursal ? dato("Sucursal", sucursal) : null}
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
        {dato("Autorizó", r.authorizedByName ?? "No registrado")}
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
  useSubpantallaAjuste("Historial de actividad", onVolver);
  const { branches } = useAuth();
  const sucursal = (r: FilaHistorial) => {
    const b = branches.find((x) => x.id === r.sucursalId);
    return b ? nombreCortoSucursal(b.name) : null;
  };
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
      .select("id,branch_id,kind,action_type,concept,amount,performed_by,performed_by_name,created_at")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }: { data: any[] | null }) =>
        (data ?? []).map((e): FilaHistorial => ({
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
          sucursalId: e.branch_id ?? null,
          evento: { concepto: e.concept ?? null, importe: e.amount != null ? Number(e.amount) : null, protegida: e.action_type ?? null },
        })),
      )
      .catch(() => [] as FilaHistorial[]);
    Promise.all([getActivityLog(businessId, { limit: 1000 }), eventos])
      .then(async ([p, ev]) => {
        const rows = p.rows as FilaHistorial[];
        setFilas([...rows, ...ev].sort((x, y) => y.createdAt.localeCompare(x.createdAt)));
        // La sucursal se completa después: si no se pudiera leer, el historial se ve igual.
        const suc = await sucursalesDeCobros([...new Set(rows.map((r) => r.paymentId).filter(Boolean) as string[])]).catch(() => new Map<string, string | null>());
        setFilas((prev) => (prev ?? []).map((r) => (r.paymentId ? { ...r, sucursalId: suc.get(r.paymentId) ?? null } : r)));
      })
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
  const activos = [tipo, profesional, usuario].filter((v) => v !== "todos").length;

  return (
    <div className="space-y-3 pb-6">
      {/* En el celular el título y la flecha son los de Configuración. */}
      <div className="hidden items-center gap-2 lg:flex">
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
      {filas !== null && visibles.length === 0 ? <p className="cj-suave py-8 text-center text-sm">No hay movimientos con estos filtros.</p> : null}

      {visibles.length ? (
        <div className="cj-tarjeta rounded-2xl! px-3.5">
          {visibles.map((r) => {
            const A = ACCION[r.actionType];
            const antes = r.beforeSnapshot?.total;
            const nuevo = totalNuevo(r);
            const cambio = nuevo !== null && Math.round(nuevo) !== Math.round(Number(antes ?? 0));
            const importe = r.evento ? r.evento.importe : cambio ? nuevo : antes;
            const donde = sucursal(r);
            const que = r.evento ? (r.evento.concepto ?? PROTEGIDA[r.evento.protegida ?? ""]) : null;
            return (
              <button key={r.id} type="button" onClick={() => setDetalle(r)} className="cj-linea flex w-full items-center gap-3 border-t py-3 text-left first:border-t-0">
                <A.icono className={cn("size-5 shrink-0", A.tono)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="cj-texto truncate text-base font-semibold leading-tight">{A.label}</span>
                    {importe != null ? <span className="cj-texto shrink-0 text-sm font-semibold tabular-nums">{pesos(importe)}</span> : null}
                  </span>
                  <span className="cj-suave block truncate text-sm">
                    {r.performedByName ?? "Sin nombre"} · {cuando(r.createdAt)}
                  </span>
                  {donde || que ? <span className="cj-suave block truncate text-sm">{[que, donde].filter(Boolean).join(" · ")}</span> : null}
                </span>
                <ChevronRight className="cj-suave size-4 shrink-0" />
              </button>
            );
          })}
        </div>
      ) : null}
      {detalle?.evento ? (
        <DetalleEvento r={detalle} sucursal={sucursal(detalle)} onCerrar={() => setDetalle(null)} />
      ) : detalle ? (
        <DetalleCobro r={detalle} sucursal={sucursal(detalle)} onCerrar={() => setDetalle(null)} />
      ) : null}
    </div>
  );
}

// ───────────── Pantalla principal ─────────────

/** Desactivar una protección: confirma la identidad de quien lo pide. */
function VentanaDesactivar({ businessId, accion, titulo, onCerrar, onListo }: { businessId: string; accion: CajaAuthorizationActionType; titulo: string; onCerrar: () => void; onListo: () => void }) {
  const [propia, setPropia] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    if (!propia) return setError("Ingresá la contraseña de tu cuenta Clippr.");
    setGuardando(true);
    setError(null);
    try {
      await cambiarProteccion(businessId, accion, false, propia);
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
    <Ventana titulo="Desactivar protección" onCerrar={onCerrar} onGuardar={() => void confirmar()} guardando={guardando} textoGuardar="Desactivar">
      <p className="text-base text-white/80">
        Ya no se pedirá la clave para <b className="text-white">{titulo.toLowerCase()}</b>. Cada operación sigue quedando en el historial.
      </p>
      <CampoClave etiqueta="Contraseña de tu cuenta Clippr" icono={ShieldCheck} valor={propia} onChange={setPropia} autoComplete="current-password" />
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

export function SeguridadSection() {
  const { profile, businessId } = useAuth();
  const esPropietario = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [estado, setEstado] = useState<EstadoSeguridad | null>(null);
  const [fallo, setFallo] = useState(false);
  const [ventana, setVentana] = useState<"clave" | CajaAuthorizationActionType | null>(null);
  const [historial, setHistorial] = useState(false);
  const [cambiando, setCambiando] = useState<CajaAuthorizationActionType | null>(null);
  const [recarga, setRecarga] = useState(0);
  const recargar = () => setRecarga((n) => n + 1);

  useEffect(() => {
    if (!esPropietario || !businessId) return;
    let vigente = true;
    setFallo(false);
    estadoSeguridad(businessId)
      .then((e) => vigente && setEstado(e))
      .catch(() => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [businessId, esPropietario, recarga]);

  if (!esPropietario || !businessId) {
    return (
      <p className="cj-tarjeta cj-suave flex items-center gap-2 rounded-2xl! px-4 py-3 text-sm">
        <Lock className="size-4 shrink-0" /> La clave de autorización y el historial los ve solo el propietario.
      </p>
    );
  }
  if (historial) return <HistorialActividad businessId={businessId} onVolver={() => setHistorial(false)} />;

  const protegidas = estado ? OPERACIONES.filter((o) => estado[o.accion]).length : 0;
  // Negocio que todavía tiene una contraseña distinta por operación: siguen valiendo hasta que cree la clave única.
  const separadas = Boolean(estado && !estado.clave && protegidas > 0);

  async function alternar(accion: CajaAuthorizationActionType, activar: boolean) {
    if (!businessId || !estado || cambiando) return;
    if (!activar) return setVentana(accion);
    if (!estado.clave) return setVentana("clave");
    setCambiando(accion);
    try {
      await cambiarProteccion(businessId, accion, true);
      setEstado((e) => (e ? { ...e, [accion]: true } : e));
      toast.success("Protección activada");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCambiando(null);
    }
  }

  const operacion = OPERACIONES.find((o) => o.accion === ventana);
  return (
    <div className="space-y-3">
      <h2 className="hidden font-display text-xl font-semibold lg:block">Seguridad</h2>

      <section className="cj-tarjeta rounded-2xl! px-4 py-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="cj-violeta mt-0.5 size-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="cj-texto text-lg font-semibold leading-tight">Clave de autorización</h3>
            {estado ? <div className={cn("text-sm font-semibold", estado.clave ? "cj-verde" : "cj-amarillo")}>{estado.clave ? "Configurada" : separadas ? "Una contraseña por operación" : "Sin configurar"}</div> : null}
          </div>
        </div>
        <p className="cj-suave mt-2 text-sm">
          {separadas ? "Hoy cada operación tiene su propia contraseña. Creá una sola clave para todas; mientras tanto, siguen valiendo las actuales." : "Protegé las operaciones importantes de tu negocio."}
        </p>
        {fallo ? (
          <button type="button" onClick={recargar} className="cj-violeta mt-3 h-12 w-full rounded-full border border-violet-400/45 text-base font-semibold">
            No se pudo cargar. Reintentar
          </button>
        ) : (
          <button type="button" disabled={!estado} onClick={() => setVentana("clave")} className="cj-violeta mt-3 h-12 w-full rounded-full border border-violet-400/45 text-base font-semibold disabled:opacity-50">
            {!estado || estado.clave ? "Cambiar clave" : separadas ? "Crear clave única" : "Crear clave"}
          </button>
        )}

        <div className="cj-linea mt-4 border-t pt-4">
          <h4 className="cj-texto text-base font-semibold">Solicitar autorización para:</h4>
          {OPERACIONES.map((o) => (
            <div key={o.accion} className="cj-linea flex items-center gap-3 border-t py-3 first-of-type:border-t-0">
              <o.icono className={cn("size-5 shrink-0", o.tono)} />
              <span className="min-w-0 flex-1">
                <span className="cj-texto block text-base leading-tight">{o.titulo}</span>
                {o.detalle ? <span className="cj-suave block text-sm">{o.detalle}</span> : null}
              </span>
              <div aria-label={o.titulo} role="group" className={!estado || cambiando ? "pointer-events-none opacity-40" : undefined}>
                <Toggle on={estado?.[o.accion] === true} onChange={(v) => void alternar(o.accion, v)} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <button type="button" onClick={() => setHistorial(true)} className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl! px-4 py-3.5 text-left">
        <History className="cj-violeta size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-base font-semibold leading-tight">Historial de actividad</span>
          <span className="cj-suave block text-sm">Consultá quién realizó cada operación.</span>
        </span>
        <ChevronRight className="cj-suave size-5 shrink-0" />
      </button>

      {ventana === "clave" && estado ? <VentanaClave businessId={businessId} nueva={!estado.clave} separadas={separadas} onCerrar={() => setVentana(null)} onGuardada={recargar} /> : null}
      {operacion ? <VentanaDesactivar businessId={businessId} accion={operacion.accion} titulo={operacion.titulo} onCerrar={() => setVentana(null)} onListo={recargar} /> : null}
    </div>
  );
}
