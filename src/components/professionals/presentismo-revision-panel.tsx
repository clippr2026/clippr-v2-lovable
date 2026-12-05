import * as React from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Camera, Check, Clock3, Loader2, Pencil, UserX, X } from "lucide-react";
import { getFichasDeAdministradores, getFichajesDeFecha, type FichajeHoyPersona } from "@/lib/fichaje";
import { FichajeEvidenciaModal } from "@/components/dashboard/fichaje-evidencia-modal";
import { supabase } from "@/integrations/supabase/client";
import { puntualidadMessage } from "@/lib/puntualidad-text";
import { dayWindowBA, fetchBusinessClosingTime, horaBA, saveManualSession, saveSessionExit } from "@/lib/work-session-exit";
import { latenessMinutes, pickLatenessRule } from "@/lib/lateness-penalty";
import {
  confirmAttendance,
  getAttendanceConfirmationsForDate,
  getScheduledProfessionalsForDate,
  previewAttendance,
  previewAttendanceAt,
  type AttendanceAction,
  type AttendanceConfirmation,
  type AttendancePreview,
} from "@/lib/presentismo";
import type { LatenessRule } from "@/lib/fichaje";

// Siempre en 24 horas y hora de Buenos Aires (sin «a. m.»).
function horaCorta(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });
}

// HH:MM de un instante en hora de Buenos Aires, para precargar el input de
// hora (type="time" necesita exactamente ese formato).
function horaBuenosAires(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function money(v: number) {
  return `${v < 0 ? "-" : ""}$${Math.round(Math.abs(v)).toLocaleString("es-AR")}`;
}

// Jornada del día. Salida manual = cargada por el negocio (clock_out_method «admin» o jornada manual), no fichada.
type Sesion = { id: string; clock_in_at: string; clock_out_at: string | null; salidaManual: boolean };

type Row = {
  employeeId: string;
  name: string;
  expectedStartAt: string | null;
  confirmation: AttendanceConfirmation | null; // ya confirmado, estado congelado
  preview: AttendancePreview | null; // sin confirmar todavía, estado en vivo
};

const STATUS_LABEL: Record<string, string> = { a_tiempo: "A tiempo", tarde: "Tarde", ausente: "Ausente" };
const STATUS_CLASS: Record<string, string> = {
  a_tiempo: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  tarde: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  ausente: "bg-zinc-400/10 text-zinc-300 ring-zinc-400/25",
};

function PenaltyChoice({
  selected,
  onSelect,
  disableAplicar,
}: {
  selected: "aplicar" | "anular" | null;
  onSelect: (choice: "aplicar" | "anular") => void;
  disableAplicar?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {(["aplicar", "anular"] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          disabled={choice === "aplicar" && disableAplicar}
          onClick={() => onSelect(choice)}
          className={`rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40 ${
            selected === choice ? "asis-lote" : "asis-sec"
          }`}
        >
          {choice === "aplicar" ? "Sí, aplicar" : "No, anular"}
        </button>
      ))}
    </div>
  );
}

// Panel de revisión de presentismo de UNA jornada (fecha + sucursal) — el
// paso obligatorio antes de poder cerrar esa caja (ver trigger
// check_attendance_confirmed_before_close en la migración de presentismo).
// Lista a TODOS los profesionales programados ese día (get_scheduled_
// professionals_for_date), muestre o no fichaje real, y para cada uno
// permite: Confirmar A tiempo/Tarde, Marcar ausente, Corregir hora,
// Ajustar/anular la penalización — todas con motivo obligatorio, todas
// pasan por confirm_attendance (nunca un UPDATE directo).
// Salida de un profesional: la hora si ya la fichó, o el campo para cargarla
// si quedó sin fichar (se guarda como cargada al cerrar la caja).
function SalidaRow({
  session,
  defaultOut,
  date,
  editedBy,
  onSaved,
  manual,
}: {
  session: { id: string | null; clock_in_at: string; clock_out_at: string | null };
  defaultOut: string;
  date: string;
  editedBy: string;
  onSaved: () => void;
  // Entrada cargada a mano (sin jornada fichada): al guardar se crea la jornada con su salida.
  manual?: { businessId: string; branchId: string; employeeId: string };
}) {
  const [time, setTime] = React.useState(defaultOut);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setTime(defaultOut), [defaultOut]);

  if (session.clock_out_at) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        <span>
          Entrada <span className="tabular-nums text-foreground/80">{horaBA(session.clock_in_at)}</span>
        </span>
        <span>
          Salida <span className="tabular-nums text-foreground/80">{horaBA(session.clock_out_at)}</span>
        </span>
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
      <span className="w-full text-sm text-amber-200/90">No fichó la salida: cargá la hora</span>
      <input
        type="time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        className="h-11 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.04] px-4 text-base text-white"
      />
      <button
        type="button"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          const r =
            session.id || !manual
              ? await saveSessionExit({ sessionId: session.id as string, clockInAt: session.clock_in_at, date, hhmm: time, editedBy })
              : await saveManualSession({ ...manual, clockInAt: session.clock_in_at, date, hhmm: time, editedBy });
          setSaving(false);
          if (!r.ok) return toast.error(r.error);
          toast.success("Salida guardada");
          onSaved();
        }}
        className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
      >
        {saving ? <Loader2 className="size-3.5 animate-spin" /> : null} Guardar salida
      </button>
    </div>
  );
}

export function PresentismoRevisionPanel({
  businessId,
  branchId,
  date,
  confirmedBy,
  confirmedByName,
  onPendingChange,
  showSalida = false,
  onSalidasPendingChange,
  onScheduledIdsChange,
}: {
  businessId: string;
  branchId: string;
  date: string; // YYYY-MM-DD
  confirmedBy: string;
  confirmedByName: string;
  // Muestra, en cada profesional, su salida (y permite cargarla si quedó sin
  // fichar): entrada y salida en el mismo lugar al cerrar la caja.
  showSalida?: boolean;
  // Nombres de quienes ficharon entrada pero no salida (para bloquear el cierre).
  onSalidasPendingChange?: (pendingNames: string[]) => void;
  // Ids de los profesionales programados ese día (para no repetirlos abajo).
  onScheduledIdsChange?: (ids: string[]) => void;
  // Se llama después de cada carga (inicial y tras cada confirmación) con
  // los nombres de quienes TODAVÍA no tienen presentismo confirmado —
  // array vacío = todos confirmados, cierre de caja habilitado.
  onPendingChange?: (pendingNames: string[]) => void;
}) {
  const [rows, setRows] = React.useState<Row[] | null>(null);
  // Profesionales con TODA su jornada bloqueada en la agenda (sin fichaje ni confirmación):
  // se muestran como ausentes de entrada; "Desmarcar" los saca de ahí solo en esta pantalla.
  const [bloqueadoIds, setBloqueadoIds] = React.useState<Set<string>>(new Set());
  const [desmarcadoIds, setDesmarcadoIds] = React.useState<Set<string>>(new Set());
  // Profesionales con ventas ese día: si no ficharon, no se pueden marcar ausentes; hay que cargar su entrada y salida.
  const [trabajoIds, setTrabajoIds] = React.useState<Set<string>>(new Set());
  // Fotos del fichaje de cada persona (solo lectura), para verlas junto a su entrada y salida.
  const [fichajes, setFichajes] = React.useState<Map<string, FichajeHoyPersona>>(new Map());
  const [fotosDe, setFotosDe] = React.useState<FichajeHoyPersona | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    void getFichajesDeFecha(businessId, branchId, date)
      .then((r) => !cancelled && setFichajes(new Map(r.map((p) => [p.id, p]))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [businessId, branchId, date]);
  const [sessionByEmp, setSessionByEmp] = React.useState<Map<string, Sesion>>(new Map());
  const [defaultOut, setDefaultOut] = React.useState("20:00");
  // Hora de salida escrita en cada tarjeta (si no fichó la salida). Vacío = la del cierre del local.
  const [salidaDe, setSalidaDe] = React.useState<Record<string, string>>({});
  // Revisión previa de «Confirmar todas las salidas»: lista abierta y las que se dejan afuera.
  const [revisarSalidas, setRevisarSalidas] = React.useState(false);
  // Salida que se está cargando o corrigiendo a mano (id del profesional).
  const [editSalida, setEditSalida] = React.useState<string | null>(null);
  const [salidasExcluidas, setSalidasExcluidas] = React.useState<Set<string>>(new Set());
  const [rules, setRules] = React.useState<LatenessRule[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [actionFor, setActionFor] = React.useState<{ employeeId: string; action: AttendanceAction } | null>(null);
  const [reason, setReason] = React.useState("");
  const [correctedTime, setCorrectedTime] = React.useState("");
  const [penaltyChoice, setPenaltyChoice] = React.useState<"aplicar" | "anular" | null>(null);
  const [saving, setSaving] = React.useState(false);
  // Resultado REAL (calculado por el servidor, preview_attendance_at) de la hora
  // que se está escribiendo. `key` evita mostrar el de una hora anterior.
  const [livePreview, setLivePreview] = React.useState<{
    key: string;
    lateMinutes: number;
    status: "tarde" | "a_tiempo";
    ruleId: string | null;
    discount: number;
  } | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [programados, confirmations, employeesRes, rulesRes, administradores] = await Promise.all([
        getScheduledProfessionalsForDate(businessId, branchId, date),
        getAttendanceConfirmationsForDate(businessId, branchId, date),
        supabase.from("employees").select("id,full_name").eq("business_id", businessId).eq("branch_id", branchId),
        supabase.from("lateness_rules" as any).select("*").eq("branch_id", branchId),
        getFichasDeAdministradores(businessId),
      ]);
      // El dueño / administrador general no ficha: no aparece en la revisión.
      const scheduled = programados.filter((x) => !administradores.has(x.employeeId));
      const nameById = new Map(
        ((employeesRes.data ?? []) as { id: string; full_name: string | null }[]).map((e) => [e.id, e.full_name ?? "Profesional"]),
      );
      const confirmationByEmployee = new Map(confirmations.map((c) => [c.employeeId, c]));

      const built: Row[] = await Promise.all(
        scheduled.map(async (s) => {
          const confirmation = confirmationByEmployee.get(s.employeeId) ?? null;
          const preview = confirmation ? null : await previewAttendance(businessId, s.employeeId, branchId, date);
          return {
            employeeId: s.employeeId,
            name: nameById.get(s.employeeId) ?? "Profesional",
            expectedStartAt: s.expectedStartAt,
            confirmation,
            preview,
          };
        }),
      );
      built.sort((a, b) => a.name.localeCompare(b.name));
      if (showSalida) {
        const win = dayWindowBA(date);
        const [{ data: sess }, closing] = await Promise.all([
          supabase
            .from("work_sessions" as any)
            .select("id,employee_id,clock_in_at,clock_out_at,clock_out_method,source")
            .eq("business_id", businessId)
            .eq("branch_id", branchId)
            .gte("clock_in_at", win.start.toISOString())
            .lt("clock_in_at", win.end.toISOString())
            .order("clock_in_at", { ascending: true }),
          fetchBusinessClosingTime(businessId, date),
        ]);
        const map = new Map<string, Sesion>();
        for (const s of (sess ?? []) as { id: string; employee_id: string; clock_in_at: string; clock_out_at: string | null; clock_out_method: string | null; source: string | null }[]) {
          map.set(s.employee_id, {
            id: s.id,
            clock_in_at: s.clock_in_at,
            clock_out_at: s.clock_out_at,
            salidaManual: Boolean(s.clock_out_at) && (s.clock_out_method === "admin" || s.source === "manual"),
          });
        }
        setSessionByEmp(map);
        setDefaultOut(closing);
        // Las salidas son opcionales: nunca cuentan como pendientes para cerrar la caja.
        onSalidasPendingChange?.([]);
      }
      onScheduledIdsChange?.(built.map((r) => r.employeeId));
      try {
        const winV = dayWindowBA(date);
        const { data: ventasDia } = await supabase
          .from("payments" as any)
          .select("employee_id")
          .eq("business_id", businessId)
          .not("status", "in", "(anulado,reembolsado)")
          .gte("created_at", winV.start.toISOString())
          .lt("created_at", winV.end.toISOString());
        setTrabajoIds(new Set(((ventasDia ?? []) as any[]).map((v) => v.employee_id).filter(Boolean)));
      } catch {
        setTrabajoIds(new Set());
      }
      try {
        const win = dayWindowBA(date);
        const [{ data: bloqs }, closing] = await Promise.all([
          supabase
            .from("appointments")
            .select("employee_id,starts_at,ends_at,duration_min")
            .eq("business_id", businessId)
            .eq("status", "blocked")
            .gte("starts_at", win.start.toISOString())
            .lt("starts_at", win.end.toISOString()),
          fetchBusinessClosingTime(businessId, date),
        ]);
        const [ch, cm] = closing.split(":").map(Number);
        const closeMs = win.start.getTime() + ((ch || 0) * 60 + (cm || 0)) * 60_000;
        const tol = 15 * 60_000;
        const ids = new Set<string>();
        for (const r of built) {
          if (!r.expectedStartAt || r.confirmation || r.preview?.status) continue;
          const startMs = new Date(r.expectedStartAt).getTime();
          const ranges = ((bloqs ?? []) as any[])
            .filter((b) => b.employee_id === r.employeeId)
            .map((b) => {
              const st = new Date(b.starts_at).getTime();
              const en = b.ends_at ? new Date(b.ends_at).getTime() : st + Number(b.duration_min ?? 30) * 60_000;
              return { st, en };
            })
            .sort((a, b) => a.st - b.st);
          if (ranges.length === 0) continue;
          // Cubre de corrido desde el horario de entrada hasta el cierre (con 15 min de margen).
          let cursor = startMs;
          for (const g of ranges) {
            if (g.st <= cursor + tol) cursor = Math.max(cursor, g.en);
          }
          if (cursor >= closeMs - tol) ids.add(r.employeeId);
        }
        setBloqueadoIds(ids);
      } catch {
        setBloqueadoIds(new Set());
      }
      setRows(built);
      setRules((rulesRes.data ?? []) as unknown as LatenessRule[]);
      // Se reporta en CADA carga, no solo cuando queda todo confirmado —
      // así el aviso "X sin confirmar" de quien use este panel (ej. el
      // botón "Cerrar caja") nunca queda con un número viejo mientras se
      // va confirmando de a uno.
      onPendingChange?.(built.filter((r) => !r.confirmation).map((r) => r.name));
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
      setRows([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, branchId, date]);

  React.useEffect(() => {
    load();
  }, [load]);

  // Consulta al servidor el resultado de la hora que se está escribiendo.
  React.useEffect(() => {
    if (!actionFor || actionFor.action !== "correct_time" || !correctedTime) {
      setLivePreview(null);
      return;
    }
    const employeeId = actionFor.employeeId;
    const key = `${employeeId}|${correctedTime}`;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const iso = new Date(`${date}T${correctedTime}:00.000-03:00`).toISOString();
      const p = await previewAttendanceAt(businessId, employeeId, branchId, date, iso);
      if (cancelled || !p) return;
      setLivePreview({
        key,
        lateMinutes: p.lateMinutes,
        status: p.status === "tarde" ? "tarde" : "a_tiempo",
        ruleId: p.ruleId,
        discount: p.discountAmountRequested,
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [actionFor, correctedTime, businessId, branchId, date]);

  function ruleLabel(ruleId: string | null) {
    if (!ruleId) return "—";
    const r = rules.find((x) => x.id === ruleId);
    if (!r) return "—";
    return `Desde ${r.min_minutes} min → ${r.discount_type === "percent" ? `−${r.discount_value}%` : money(Number(r.discount_value))}`;
  }

  function startAction(employeeId: string, action: AttendanceAction) {
    setActionFor({ employeeId, action });
    setReason("");
    const row = rows?.find((r) => r.employeeId === employeeId);
    const currentClockIn = row?.confirmation?.effectiveClockInAt ?? row?.preview?.effectiveClockInAt ?? null;
    setCorrectedTime(action === "correct_time" ? horaBuenosAires(currentClockIn) : "");
    setPenaltyChoice(null);
  }

  // Vista previa de una hora de llegada corregida. La penalización la calcula
  // el SERVIDOR (preview_attendance_at): la misma cuenta que se guarda al
  // confirmar, con la tasa propia de cada servicio. Mientras llega la
  // respuesta (o si esa función todavía no existe en la base) se muestran
  // estado y minutos calculados acá, sin importe (discount = null).
  function liveFor(row: Row, time: string) {
    if (!time || !row.expectedStartAt) return null;
    const iso = `${date}T${time}:00.000-03:00`;
    if (livePreview && livePreview.key === `${row.employeeId}|${time}`) {
      return { iso, lateMinutes: livePreview.lateMinutes, status: livePreview.status, ruleId: livePreview.ruleId, discount: livePreview.discount as number | null };
    }
    const lateMinutes = latenessMinutes(row.expectedStartAt, iso);
    const rule = pickLatenessRule(rules, lateMinutes);
    return {
      iso,
      lateMinutes,
      status: (lateMinutes > 0 ? "tarde" : "a_tiempo") as "tarde" | "a_tiempo",
      ruleId: rule?.id ?? null,
      discount: null as number | null,
    };
  }

  async function submitAction() {
    if (!actionFor || !rows) return;
    if (!reason.trim()) return toast.error("El motivo es obligatorio");
    const row = rows.find((r) => r.employeeId === actionFor.employeeId);
    if (!row) return;

    if (actionFor.action === "correct_time" && !correctedTime) {
      return toast.error("Ingresá la hora corregida");
    }
    if (actionFor.action === "override_penalty" && !penaltyChoice) {
      return toast.error("Elegí si se aplica o no la penalización");
    }
    // "Sí" mantiene la penalización calculada; "No" la anula (importe 0).
    const requestedPenalty = row.confirmation?.discountAmountRequested ?? row.preview?.discountAmountRequested ?? 0;

    // confirm_attendance recalcula todo desde la hora que recibe: para ajustar
    // la penalización hay que reenviar la hora vigente, o volvería a la
    // fichada original y desharía una corrección anterior.
    const currentClockIn = row.confirmation?.effectiveClockInAt ?? row.preview?.effectiveClockInAt ?? null;
    const correctedIso =
      actionFor.action === "correct_time" ? new Date(`${date}T${correctedTime}:00.000-03:00`).toISOString() : null;
    const live = actionFor.action === "correct_time" ? liveFor(row, correctedTime) : null;

    setSaving(true);
    try {
      await confirmAttendance({
        businessId,
        employeeId: actionFor.employeeId,
        branchId,
        date,
        action: actionFor.action,
        correctedClockInAt: correctedIso ?? (actionFor.action === "override_penalty" ? currentClockIn : null),
        overrideDiscountAmount:
          actionFor.action === "override_penalty" ? (penaltyChoice === "aplicar" ? requestedPenalty : 0) : null,
        reason: reason.trim(),
        confirmedBy,
        confirmedByName,
      });
      // Hora corregida que deja tarde con penalización: si se eligió "No", se
      // anula en un segundo paso (queda registrado como ajuste aparte).
      if (live && live.lateMinutes > 0 && live.ruleId && penaltyChoice === "anular") {
        await confirmAttendance({
          businessId,
          employeeId: actionFor.employeeId,
          branchId,
          date,
          action: "override_penalty",
          correctedClockInAt: correctedIso,
          overrideDiscountAmount: 0,
          reason: reason.trim(),
          confirmedBy,
          confirmedByName,
        });
      }
      toast.success(`Puntualidad de ${row.name} actualizada`);
      setActionFor(null);
      await load();
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
    } finally {
      setSaving(false);
    }
  }

  // Confirmar de un clic, sin abrir el recuadro: la base exige un motivo en
  // toda acción, así que se registra uno automático (queda en la auditoría,
  // junto con quién confirmó).
  async function confirmDirect(row: Row, action: "confirm_on_time" | "confirm_late" | "mark_absent", motivo?: string) {
    setSaving(true);
    try {
      await confirmAttendance({
        businessId,
        employeeId: row.employeeId,
        branchId,
        date,
        action,
        correctedClockInAt: null,
        overrideDiscountAmount: null,
        reason: motivo ?? "Confirmado sin cambios",
        confirmedBy,
        confirmedByName,
      });
      toast.success(`Puntualidad de ${row.name} actualizada`);
      setActionFor(null);
      await load();
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
    } finally {
      setSaving(false);
    }
  }

  if (loading || !rows) {
    return (
      <div className="flex items-center gap-2 py-8 justify-center text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Cargando puntualidad…
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Ningún profesional tenía jornada programada este día — no hace falta confirmar nada para cerrar la caja.
      </div>
    );
  }

  // El tilde de cada persona confirma su entrada (o su ausencia). La salida se carga aparte, si se quiere.
  async function confirmarFila(r: Row, opts?: { motivo?: string; accion?: "confirm_on_time" | "confirm_late" | "mark_absent" }) {
    const status = r.confirmation?.status ?? r.preview?.status ?? null;
    if (!r.confirmation && (opts?.accion || status)) {
      const accion = opts?.accion ?? (status === "tarde" ? "confirm_late" : status === "ausente" ? "mark_absent" : "confirm_on_time");
      await confirmAttendance({
        businessId,
        employeeId: r.employeeId,
        branchId,
        date,
        action: accion,
        correctedClockInAt: null,
        overrideDiscountAmount: null,
        reason: opts?.motivo ?? "Confirmado sin cambios",
        confirmedBy,
        confirmedByName,
      });
    }
    // La salida es opcional: nunca se registra sola al confirmar la entrada.
  }
  async function confirmarUna(r: Row, opts?: { motivo?: string; accion?: "confirm_on_time" | "confirm_late" | "mark_absent" }) {
    setSaving(true);
    try {
      await confirmarFila(r, opts);
      toast.success(`${r.name}: entrada confirmada`);
      setActionFor(null);
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
    } finally {
      setSaving(false);
      await load();
    }
  }
  // Guarda la salida escrita (o la sugerida) como MANUAL: nunca figura como fichada.
  async function guardarSalida(r: Row) {
    const clockIn = r.confirmation?.effectiveClockInAt ?? r.preview?.effectiveClockInAt ?? null;
    const ses = sessionByEmp.get(r.employeeId);
    if (!clockIn) return;
    const hhmm = salidaDe[r.employeeId] || defaultOut;
    const res = ses
      ? await saveSessionExit({ sessionId: ses.id, clockInAt: ses.clock_in_at, date, hhmm, editedBy: confirmedByName })
      : await saveManualSession({ businessId, branchId, employeeId: r.employeeId, clockInAt: clockIn, date, hhmm, editedBy: confirmedByName });
    if (!res.ok) throw new Error(`${r.name}: ${res.error}`);
  }
  async function guardarSalidaUna(r: Row) {
    setSaving(true);
    try {
      await guardarSalida(r);
      toast.success(`${r.name}: salida guardada como manual`);
      setEditSalida(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
      await load();
    }
  }
  // «Confirmar todas las entradas»: solo la entrada de quienes ficharon (a tiempo o tarde, con la penalización
  // que marca la regla). No toca ninguna salida.
  async function confirmarEntradas() {
    setSaving(true);
    let ok = 0;
    try {
      for (const r of entradasLote) {
        const st = r.preview?.status;
        await confirmAttendance({
          businessId,
          employeeId: r.employeeId,
          branchId,
          date,
          action: st === "tarde" ? "confirm_late" : "confirm_on_time",
          correctedClockInAt: null,
          overrideDiscountAmount: null,
          reason: "Confirmado sin cambios",
          confirmedBy,
          confirmedByName,
        });
        ok += 1;
      }
      toast.success(ok === 1 ? "1 entrada confirmada" : `${ok} entradas confirmadas`);
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
    } finally {
      setSaving(false);
      await load();
    }
  }
  // «Confirmar todas las salidas»: las sugeridas que quedaron incluidas en la revisión. No toca ninguna entrada.
  async function confirmarSalidas() {
    const incluidas = salidasLote.filter((r) => !salidasExcluidas.has(r.employeeId));
    setSaving(true);
    let ok = 0;
    try {
      for (const r of incluidas) {
        await guardarSalida(r);
        ok += 1;
      }
      toast.success(ok === 1 ? "1 salida guardada como manual" : `${ok} salidas guardadas como manuales`);
      setRevisarSalidas(false);
      setSalidasExcluidas(new Set());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
      await load();
    }
  }

  // Estado de cada fila, calculado una vez (lo usan la lista y el agrupado).
  const infoDe = (row: Row) => {
    const trabajo = trabajoIds.has(row.employeeId) && !row.confirmation && !row.preview?.status;
    const bloqueado = !trabajo && bloqueadoIds.has(row.employeeId) && !desmarcadoIds.has(row.employeeId) && !row.confirmation && !row.preview?.status;
    const status = bloqueado ? "ausente" : (row.confirmation?.status ?? row.preview?.status ?? null);
    const clockIn = row.confirmation?.effectiveClockInAt ?? row.preview?.effectiveClockInAt ?? null;
    const ses = sessionByEmp.get(row.employeeId);
    const faltaSalida = showSalida && status !== "ausente" && Boolean(clockIn) && !ses?.clock_out_at;
    // Pasa a Confirmados con la entrada (o la ausencia) confirmada. La salida es opcional y no bloquea.
    const listo = Boolean(row.confirmation);
    return { trabajo, bloqueado, status, clockIn, ses, faltaSalida, listo };
  };
  // Lote de entradas: quienes ficharon y todavía no tienen la entrada confirmada. Quedan afuera las excepciones
  // (sin fichar, día bloqueado, la que se está corrigiendo): esas se resuelven en su fila.
  const entradasLote = rows.filter(
    (r) => !r.confirmation && (r.preview?.status === "a_tiempo" || r.preview?.status === "tarde") && actionFor?.employeeId !== r.employeeId,
  );
  const tardesLote = entradasLote.filter((r) => r.preview?.status === "tarde");
  // Lote de salidas: quienes no ficharon la salida y tienen una hora sugerida (con jornada fichada, o con la
  // entrada ya confirmada si fue cargada a mano).
  const salidasLote = rows.filter((r) => {
    const i = infoDe(r);
    return i.faltaSalida && (Boolean(i.ses) || Boolean(r.confirmation)) && actionFor?.employeeId !== r.employeeId;
  });
  const salidasIncluidas = salidasLote.filter((r) => !salidasExcluidas.has(r.employeeId));

  return (
    <div className="space-y-3 pb-4">
      {(() => {
        const renderRow = (row: Row) => {
        const { trabajo, bloqueado, status, ses, faltaSalida, listo } = infoDe(row);
        const lateMinutes = row.confirmation?.lateMinutes ?? row.preview?.lateMinutes ?? 0;
        const discount = row.confirmation?.discountAmountApplied ?? row.preview?.discountAmountRequested ?? 0;
        const ruleId = row.confirmation?.ruleId ?? row.preview?.ruleId ?? null;
        const effectiveClockIn = row.confirmation?.effectiveClockInAt ?? row.preview?.effectiveClockInAt ?? null;
        const requestedPenalty = row.confirmation?.discountAmountRequested ?? row.preview?.discountAmountRequested ?? 0;
        const isConfirmed = Boolean(row.confirmation);
        const esTarde = status === "tarde";
        const editingThis = actionFor?.employeeId === row.employeeId;

        const live = editingThis && actionFor!.action === "correct_time" ? liveFor(row, correctedTime) : null;
        const liveDecision = penaltyChoice ?? "aplicar";
        const shownStatus = live?.status ?? status;
        const shownLate = live ? live.lateMinutes : lateMinutes;
        const shownRuleId = live ? live.ruleId : ruleId;
        const shownDiscount = live ? (live.ruleId && liveDecision === "aplicar" ? (live.discount ?? 0) : 0) : discount;
        const shownClockIn = live ? live.iso : effectiveClockIn;
        const f = fichajes.get(row.employeeId);
        const tieneFotos = Boolean(f && (f.inSelfiePath || f.outSelfiePath));

        const iconBtn = "asis-icono inline-flex size-8 items-center justify-center rounded-full";
        const estadoTxt = shownStatus
          ? shownStatus === "tarde"
            ? `Tarde · ${shownLate} min`
            : shownStatus === "ausente"
              ? bloqueado ? "Ausente · día bloqueado en la agenda" : "Ausente"
              : "A tiempo"
          : trabajo ? "Trabajó sin fichar" : "Sin fichar";
        const estadoCls = shownStatus === "tarde" ? "cj-rojo" : shownStatus === "a_tiempo" ? "cj-verde" : trabajo ? "cj-amarillo" : "cj-suave";
        const regla = shownRuleId ? rules.find((x) => x.id === shownRuleId) : null;
        const puedeTilde = Boolean(status) && !isConfirmed;

        const salidaTexto = ses?.clock_out_at ? `${horaCorta(ses.clock_out_at)}${ses.salidaManual ? " · manual" : ""}` : null;
        const editandoSalida = editSalida === row.employeeId;
        const puedeSalida = showSalida && status !== "ausente" && Boolean(shownClockIn) && (Boolean(ses) || isConfirmed);
        // Carga o corrección manual de la salida (opcional).
        const editorSalida = editandoSalida ? (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="time"
              aria-label={`Hora de salida de ${row.name}`}
              value={salidaDe[row.employeeId] || (ses?.clock_out_at ? horaCorta(ses.clock_out_at) : defaultOut)}
              onChange={(e) => setSalidaDe((cur) => ({ ...cur, [row.employeeId]: e.target.value }))}
              className="asis-campo h-10 w-[6.5rem] rounded-lg px-2 text-[15px] font-semibold tabular-nums outline-none"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void guardarSalidaUna(row)}
              className="asis-lote inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold disabled:opacity-50"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar salida
            </button>
            <button type="button" aria-label="Cancelar" onClick={() => setEditSalida(null)} className="asis-icono inline-flex size-9 items-center justify-center rounded-full">
              <X className="size-4" />
            </button>
          </div>
        ) : null;
        const abrirSalida = () => {
          if (!puedeSalida) return;
          if (ses?.clock_out_at && !salidaDe[row.employeeId]) setSalidaDe((cur) => ({ ...cur, [row.employeeId]: horaCorta(ses.clock_out_at) }));
          setEditSalida(row.employeeId);
        };

        // Ya validado: una línea, con la salida (o «Sin fichar») que se puede cargar o corregir.
        if (listo && !editingThis) {
          return (
            <div key={row.employeeId} className="asis-fila px-4 py-2.5">
              <div className="flex items-center gap-3">
                <Check className="cj-verde size-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="cj-texto truncate text-[15px] font-semibold">{row.name}</div>
                  {status === "ausente" ? (
                    <div className="cj-suave text-[13px]">Ausente</div>
                  ) : (
                    <>
                      {/* Primera línea: puntualidad y penalización. Segunda: entrada y salida. */}
                      <div className={cn("text-[13px] tabular-nums", shownStatus === "tarde" ? "cj-rojo" : "cj-verde")}>
                        {shownStatus === "tarde" ? `Tarde · ${shownLate} min` : "A tiempo"}
                        {shownDiscount > 0 ? ` · −${money(shownDiscount)}` : ""}
                      </div>
                      <div className="cj-suave text-[13px] tabular-nums">
                        Entrada {horaCorta(shownClockIn)} · Salida{" "}
                        {puedeSalida ? (
                          <button type="button" onClick={abrirSalida} className="underline decoration-dotted underline-offset-2">
                            {salidaTexto ?? "sin fichar"}
                          </button>
                        ) : (
                          salidaTexto ?? "sin fichar"
                        )}
                      </div>
                    </>
                  )}
                </div>
                <button type="button" aria-label={`Corregir ${row.name}`} onClick={() => startAction(row.employeeId, status === "ausente" ? "mark_absent" : "correct_time")} className={iconBtn}>
                  <Pencil className="size-4" />
                </button>
              </div>
              {editorSalida}
            </div>
          );
        }

        return (
          <div key={row.employeeId} className="asis-fila px-4 py-3">
            {/* Nombre y estado a la izquierda; fotos, corregir y el tilde a la derecha. */}
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="cj-texto truncate text-[15px] font-semibold">{row.name}</div>
                <div className={cn("text-[13px] font-medium", estadoCls)}>{estadoTxt}</div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {tieneFotos && (
                  <button type="button" aria-label={`Fotos de ${row.name}`} onClick={() => setFotosDe(f!)} className={iconBtn}>
                    <Camera className="size-4" />
                  </button>
                )}
                {!status && !trabajo && !editingThis && (
                  <button type="button" aria-label={`Marcar ausente a ${row.name}`} onClick={() => startAction(row.employeeId, "mark_absent")} className={iconBtn}>
                    <UserX className="size-4" />
                  </button>
                )}
                {status !== "ausente" && !editingThis && (
                  <button type="button" aria-label={`Corregir entrada de ${row.name}`} onClick={() => startAction(row.employeeId, "correct_time")} className={iconBtn}>
                    <Pencil className="size-4" />
                  </button>
                )}
                {puedeTilde && !editingThis && (
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`Confirmar la entrada de ${row.name}`}
                    onClick={() => void confirmarUna(row, { motivo: bloqueado ? "Día completo bloqueado en la agenda" : undefined, accion: bloqueado ? "mark_absent" : undefined })}
                    className="asis-tilde ml-1 inline-flex size-8 items-center justify-center rounded-full disabled:opacity-40"
                  >
                    <Check className="size-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Entrada y salida en una misma línea, separadas por una línea vertical. */}
            {status !== "ausente" && (shownClockIn || ses?.clock_out_at) && (
              <div className="asis-horas mt-2 grid grid-cols-2">
                <div className="px-3 py-1.5">
                  <div className="cj-suave text-[11px] font-medium uppercase tracking-wide">Entrada</div>
                  <div className="cj-texto text-[15px] font-semibold tabular-nums">
                    {shownClockIn ? horaCorta(shownClockIn) : "—"}
                    {isConfirmed && <span className="cj-verde"> ✓</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={abrirSalida}
                  disabled={!puedeSalida}
                  aria-label={`Cargar o corregir la salida de ${row.name}`}
                  className="asis-sep px-3 py-1.5 text-left disabled:cursor-default"
                >
                  <div className="cj-suave text-[11px] font-medium uppercase tracking-wide">Salida</div>
                  {salidaTexto ? (
                    <div className="cj-texto text-[15px] font-semibold tabular-nums">
                      {horaCorta(ses!.clock_out_at)}
                      {ses!.salidaManual && <span className="cj-suave text-xs font-medium"> · manual</span>}
                    </div>
                  ) : (
                    <div className="cj-gris text-[15px] font-semibold">Sin fichar</div>
                  )}
                </button>
              </div>
            )}
            {editorSalida}
            {shownDiscount > 0 && (
              <div className="cj-rojo mt-1.5 text-[13px]">
                Penalización: −{money(shownDiscount)}
                {regla ? ` (desde ${regla.min_minutes} min tarde)` : ""}
              </div>
            )}
            {trabajo && !shownClockIn && <div className="cj-amarillo mt-1.5 text-[13px]">Tuvo ventas: cargá su entrada con el lápiz.</div>}
            {bloqueado && (
              <button type="button" onClick={() => setDesmarcadoIds((cur) => new Set(cur).add(row.employeeId))} className="cj-violeta mt-1.5 text-[13px] font-medium underline-offset-2 hover:underline">
                Vino igual
              </button>
            )}

            {editingThis && (
              <div className="asis-editor mt-2.5 space-y-2.5 rounded-xl p-3">
                <div className="flex items-center justify-between">
                  <div className="cj-texto text-sm font-semibold">
                    {actionFor!.action === "mark_absent" && "Marcar ausente"}
                    {actionFor!.action === "correct_time" && "Hora de entrada"}
                    {actionFor!.action === "override_penalty" && "Penalización"}
                    {(actionFor!.action === "confirm_late" || actionFor!.action === "confirm_on_time") && "Confirmar entrada"}
                  </div>
                  <button type="button" aria-label="Cerrar" onClick={() => setActionFor(null)} className="asis-icono inline-flex size-8 items-center justify-center rounded-full">
                    <X className="size-4" />
                  </button>
                </div>
                {actionFor!.action === "correct_time" && (
                  <input
                    type="time"
                    value={correctedTime}
                    onChange={(e) => setCorrectedTime(e.target.value)}
                    className="asis-campo h-11 w-full rounded-xl px-3 text-base outline-none"
                  />
                )}
                {live && (
                  <div className="space-y-1.5">
                    {live.lateMinutes === 0 ? (
                      <div className="cj-verde text-sm">Con esa hora llega a tiempo.</div>
                    ) : !live.ruleId ? (
                      <div className="cj-suave text-sm">Llega {live.lateMinutes} min tarde, sin penalización.</div>
                    ) : (
                      <>
                        <div className="cj-suave text-sm">
                          Llega {live.lateMinutes} min tarde. ¿Aplicar penalización{live.discount !== null ? ` de ${money(live.discount)}` : ""}?
                        </div>
                        <PenaltyChoice selected={liveDecision} onSelect={setPenaltyChoice} />
                      </>
                    )}
                  </div>
                )}
                {actionFor!.action === "override_penalty" && (
                  <div className="space-y-1.5">
                    <div className="cj-suave text-sm">
                      {requestedPenalty > 0 ? `Penalización calculada: ${money(requestedPenalty)}. ¿Se aplica?` : "No hay penalización calculada."}
                    </div>
                    <PenaltyChoice selected={penaltyChoice} onSelect={setPenaltyChoice} disableAplicar={requestedPenalty <= 0} />
                  </div>
                )}
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Motivo (obligatorio)"
                  className="asis-campo h-11 w-full rounded-xl px-3 text-base outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={submitAction}
                    className="asis-lote inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar
                  </button>
                  {esTarde && actionFor!.action !== "override_penalty" && (
                    <button
                      type="button"
                      onClick={() => startAction(row.employeeId, "override_penalty")}
                      className="asis-sec inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium"
                    >
                      <Clock3 className="size-4" /> Penalización
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
        };
        const pendientes = rows.filter((r) => !infoDe(r).listo);
        const confirmados = rows.filter((r) => infoDe(r).listo);
        return (
          <>
            {/* Dos lotes, cada uno con su parte: las excepciones quedan pendientes en su fila. */}
            {(entradasLote.length > 0 || salidasLote.length > 0) && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={saving || entradasLote.length === 0}
                  onClick={() => void confirmarEntradas()}
                  className="asis-lote flex min-h-11 flex-col items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold leading-tight disabled:opacity-40"
                >
                  <span>Confirmar todas las entradas</span>
                  <span className="text-xs font-medium opacity-85">
                    {entradasLote.length === 1 ? "1 registro" : `${entradasLote.length} registros`}
                    {tardesLote.length > 0 ? ` · ${tardesLote.length} tarde` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={saving || salidasLote.length === 0}
                  onClick={() => {
                    setSalidasExcluidas(new Set());
                    setRevisarSalidas((v) => !v);
                  }}
                  className={cn(
                    "flex min-h-11 flex-col items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold leading-tight disabled:opacity-40",
                    revisarSalidas ? "asis-lote-activo" : "asis-lote",
                  )}
                >
                  <span>Confirmar todas las salidas</span>
                  <span className="text-xs font-medium opacity-85">{salidasLote.length === 1 ? "1 registro" : `${salidasLote.length} registros`}</span>
                </button>
              </div>
            )}
            {tardesLote.length > 0 && entradasLote.length > 0 && (
              <p className="cj-suave -mt-1 px-1 text-xs">
                Incluye llegadas tarde con su penalización: {tardesLote.map((r) => `${r.name} ${r.preview?.lateMinutes ?? 0} min${(r.preview?.discountAmountRequested ?? 0) > 0 ? ` (−${money(r.preview?.discountAmountRequested ?? 0)})` : ""}`).join(", ")}.
              </p>
            )}

            {/* Antes de guardar: qué salidas sugeridas se confirman. Se puede corregir la hora o dejar alguna afuera. */}
            {revisarSalidas && salidasLote.length > 0 && (
              <div className="asis-revision space-y-2 rounded-2xl p-3">
                <div className="cj-texto text-sm font-semibold">Salidas a confirmar</div>
                <p className="cj-suave text-xs">Es opcional. Se guardan como manuales (no fichadas): corregí la hora o destildá la que no corresponda.</p>
                <div>
                  {salidasLote.map((r) => {
                    const incl = !salidasExcluidas.has(r.employeeId);
                    return (
                      <div key={r.employeeId} className="asis-fila flex items-center gap-3 py-2">
                        <input
                          type="checkbox"
                          checked={incl}
                          aria-label={`Incluir la salida de ${r.name}`}
                          onChange={() =>
                            setSalidasExcluidas((cur) => {
                              const n = new Set(cur);
                              if (n.has(r.employeeId)) n.delete(r.employeeId);
                              else n.add(r.employeeId);
                              return n;
                            })
                          }
                          className="size-5 shrink-0 accent-violet-500"
                        />
                        <span className={cn("min-w-0 flex-1 truncate text-sm font-medium", incl ? "cj-texto" : "cj-gris line-through")}>{r.name}</span>
                        <input
                          type="time"
                          aria-label={`Hora de salida de ${r.name}`}
                          disabled={!incl}
                          value={salidaDe[r.employeeId] || defaultOut}
                          onChange={(e) => setSalidaDe((cur) => ({ ...cur, [r.employeeId]: e.target.value }))}
                          className="asis-campo h-9 w-[5.5rem] shrink-0 rounded-lg px-2 text-sm font-semibold tabular-nums outline-none disabled:opacity-40"
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRevisarSalidas(false)}
                    className="asis-sec h-10 rounded-full px-4 text-sm font-medium"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={saving || salidasIncluidas.length === 0}
                    onClick={() => void confirmarSalidas()}
                    className="asis-lote inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-40"
                  >
                    {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                    Guardar {salidasIncluidas.length === 1 ? "1 salida" : `${salidasIncluidas.length} salidas`}
                  </button>
                </div>
              </div>
            )}

            {pendientes.length > 0 && (
              <div className="asis-lista overflow-hidden">{pendientes.map(renderRow)}</div>
            )}
            {confirmados.length > 0 && (
              <div>
                <div className="cj-suave px-1 pb-1.5 text-xs font-semibold uppercase tracking-wide">Confirmados</div>
                <div className="asis-lista overflow-hidden">{confirmados.map(renderRow)}</div>
              </div>
            )}
            {fotosDe && <FichajeEvidenciaModal persona={fotosDe} onClose={() => setFotosDe(null)} />}
          </>
        );
      })()}
    </div>
  );
}
