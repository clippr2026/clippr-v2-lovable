import * as React from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Camera, Check, Loader2, Pencil, StickyNote, UserX, X } from "lucide-react";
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
  guardarNotaAsistencia,
  notasDeAsistenciaDisponibles,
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
  // Aplicar en rojo suave, No aplicar en verde; el elegido se rellena para que se note.
  const estilo = (choice: "aplicar" | "anular") => {
    const elegido = selected === choice;
    if (choice === "aplicar") {
      return elegido
        ? "border-rose-500 bg-rose-500 text-white shadow-[0_6px_18px_-8px_rgba(244,63,94,0.8)]"
        : "border-rose-400/60 bg-transparent text-rose-300";
    }
    return elegido
      ? "border-emerald-600 bg-emerald-600 text-white shadow-[0_6px_18px_-8px_rgba(16,185,129,0.8)]"
      : "border-emerald-400/60 bg-transparent text-emerald-300";
  };
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {(["aplicar", "anular"] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={selected === choice}
          disabled={choice === "aplicar" && disableAplicar}
          onClick={() => onSelect(choice)}
          className={cn(
            "inline-flex h-11 items-center justify-center gap-1.5 rounded-full border-[1.5px] px-3 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40",
            estilo(choice),
          )}
        >
          {selected === choice && <Check className="size-4" />}
          {choice === "aplicar" ? "Aplicar" : "No aplicar"}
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
  registrarContinuar,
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
  // «Continuar» del cierre: el panel registra acá la función que confirma lo que falta (y pregunta por las
  // penalizaciones). Devuelve true cuando ya se puede seguir.
  registrarContinuar?: (fn: (() => Promise<boolean>) | null) => void;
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
  // Notas por persona (se guardan en su confirmación; las de quien todavía no está confirmado, al continuar).
  const [notas, setNotas] = React.useState<Record<string, string>>({});
  const [notaAbierta, setNotaAbierta] = React.useState<string | null>(null);
  const [notaTexto, setNotaTexto] = React.useState("");
  const [notasOk, setNotasOk] = React.useState(false);
  React.useEffect(() => {
    void notasDeAsistenciaDisponibles().then(setNotasOk);
  }, []);
  // Ausencias marcadas en esta pantalla (se confirman al continuar).
  const [ausentesLocal, setAusentesLocal] = React.useState<Set<string>>(new Set());
  // Paso final: penalizaciones por tardanza y ausencias, antes de seguir con el cierre.
  const [finalAbierto, setFinalAbierto] = React.useState(false);
  const [decision, setDecision] = React.useState<Record<string, { aplicar: boolean | null; monto: string }>>({});
  const finalResolver = React.useRef<((ok: boolean) => void) | null>(null);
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
      setNotas((cur) => {
        const next = { ...cur };
        for (const r of built) if (r.confirmation?.nota && next[r.employeeId] === undefined) next[r.employeeId] = r.confirmation.nota;
        return next;
      });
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
    const motivo = reason.trim() || "Hora corregida al cerrar la caja";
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
        reason: motivo,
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
          reason: motivo,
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

  // «Continuar» del cierre: el panel le pasa al paso de arriba una función que siempre llama a la versión vigente.
  const continuarRef = React.useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  React.useEffect(() => {
    registrarContinuar?.(() => continuarRef.current());
    return () => registrarContinuar?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // Guarda la salida escrita como MANUAL: nunca figura como fichada.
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

  // Nota de una persona: si ya está confirmada se guarda ahora; si no, al continuar (junto con su asistencia).
  async function guardarNota(r: Row) {
    const texto = notaTexto.trim();
    setNotas((cur) => ({ ...cur, [r.employeeId]: texto }));
    setNotaAbierta(null);
    if (!r.confirmation) return;
    try {
      await guardarNotaAsistencia(businessId, r.employeeId, date, texto);
      toast.success(texto ? "Nota guardada" : "Nota borrada");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // Estado de cada fila.
  const infoDe = (row: Row) => {
    const trabajo = trabajoIds.has(row.employeeId) && !row.confirmation && !row.preview?.status;
    const bloqueado = !trabajo && bloqueadoIds.has(row.employeeId) && !desmarcadoIds.has(row.employeeId) && !row.confirmation && !row.preview?.status;
    const ausenteLocal = !row.confirmation && (ausentesLocal.has(row.employeeId) || bloqueado);
    const status = ausenteLocal ? "ausente" : (row.confirmation?.status ?? row.preview?.status ?? null);
    const clockIn = row.confirmation?.effectiveClockInAt ?? row.preview?.effectiveClockInAt ?? null;
    const ses = sessionByEmp.get(row.employeeId);
    return { trabajo, bloqueado, ausenteLocal, status, clockIn, ses, listo: Boolean(row.confirmation) };
  };

  // Penalización que todavía hay que decidir: tarde con descuento y sin decisión previa.
  // Penalización que calcula la regla para una llegada tarde (0 si no corresponde). Siempre se puede revisar
  // en «Antes de continuar», aunque ya se haya decidido antes.
  const penalizacionPendiente = (r: Row) => {
    if (r.confirmation) {
      return r.confirmation.status === "tarde" ? r.confirmation.discountAmountRequested : 0;
    }
    if (ausentesLocal.has(r.employeeId)) return 0;
    return r.preview?.status === "tarde" ? (r.preview?.discountAmountRequested ?? 0) : 0;
  };
  // Decisión ya guardada (aplicada o anulada) sobre la penalización.
  const decisionGuardada = (r: Row): { aplicar: boolean; monto: string } | null =>
    r.confirmation?.penaltyOverridden
      ? {
          aplicar: r.confirmation.discountAmountApplied > 0,
          monto: String(Math.round(r.confirmation.discountAmountApplied > 0 ? r.confirmation.discountAmountApplied : r.confirmation.discountAmountRequested)),
        }
      : null;
  // Nunca viene nada elegido: siempre hay que tocar «Sí, aplicar» o «No, anular». El importe arranca con lo
  // guardado (si ya se había decidido) o con lo que calcula la regla.
  const decisionInicial = (r: Row): { aplicar: boolean | null; monto: string } => {
    const g = decisionGuardada(r);
    return { aplicar: null, monto: g?.aplicar ? g.monto : String(Math.round(penalizacionPendiente(r))) };
  };

  // Al tocar «Continuar»: si hay tardanzas con penalización, ausencias o entradas por cargar, se muestra el
  // resumen final; si no, se confirma todo directo.
  continuarRef.current = async () => {
    const pendientesSinEntrada = rows.filter((r) => !r.confirmation && infoDe(r).trabajo && !infoDe(r).clockIn);
    const tardes = rows.filter((r) => penalizacionPendiente(r) > 0);
    const ausentes = rows.filter((r) => !r.confirmation && (infoDe(r).status === "ausente" || (!infoDe(r).status && !infoDe(r).trabajo)));
    if (pendientesSinEntrada.length === 0 && tardes.length === 0 && ausentes.length === 0) {
      return aplicarTodo();
    }
    setDecision((cur) => {
      const next = { ...cur };
      for (const r of tardes) next[r.employeeId] = decisionInicial(r);
      return next;
    });
    setFinalAbierto(true);
    return new Promise<boolean>((resolve) => {
      finalResolver.current = resolve;
    });
  };

  // Confirma las entradas y ausencias que faltan, aplica lo decidido sobre las penalizaciones y guarda las notas.
  async function aplicarTodo(): Promise<boolean> {
    setSaving(true);
    try {
      for (const r of rows!) {
        const i = infoDe(r);
        const nota = (notas[r.employeeId] ?? "").trim();
        const motivo = nota || "Confirmado al cerrar la caja";
        const pen = penalizacionPendiente(r);
        const d = decision[r.employeeId];
        if (!r.confirmation) {
          if (i.trabajo && !i.clockIn) continue;
          const accion = i.status === "ausente" || !i.status ? "mark_absent" : i.status === "tarde" ? "confirm_late" : "confirm_on_time";
          await confirmAttendance({
            businessId, employeeId: r.employeeId, branchId, date, action: accion,
            correctedClockInAt: null, overrideDiscountAmount: null,
            reason: accion === "mark_absent" && !nota ? (i.bloqueado ? "Día completo bloqueado en la agenda" : "No fichó: ausente al cerrar la caja") : motivo,
            confirmedBy, confirmedByName,
          });
        }
        // Penalización decidida en el paso final (sobre la hora vigente, para no deshacer una corrección).
        if (pen > 0 && d && d.aplicar !== null) {
          const monto = d.aplicar ? Math.max(0, Math.round(Number(d.monto.replace(/[^\d]/g, "")) || 0)) : 0;
          // Si ya estaba decidida igual, no se vuelve a registrar.
          const previa = r.confirmation?.penaltyOverridden ? Math.round(r.confirmation.discountAmountApplied) : null;
          if (previa === null || previa !== monto) {
            await confirmAttendance({
              businessId, employeeId: r.employeeId, branchId, date, action: "override_penalty",
              correctedClockInAt: i.clockIn, overrideDiscountAmount: monto,
              reason: d.aplicar ? `Penalización aplicada al cerrar la caja${nota ? ` · ${nota}` : ""}` : `Penalización no aplicada al cerrar la caja${nota ? ` · ${nota}` : ""}`,
              confirmedBy, confirmedByName,
            });
          }
        }
        if (notasOk && nota && nota !== (r.confirmation?.nota ?? "")) {
          await guardarNotaAsistencia(businessId, r.employeeId, date, nota);
        }
      }
      await load();
      return true;
    } catch (e) {
      toast.error(puntualidadMessage((e as Error).message));
      await load();
      return false;
    } finally {
      setSaving(false);
    }
  }

  const cerrarFinal = (ok: boolean) => {
    setFinalAbierto(false);
    finalResolver.current?.(ok);
    finalResolver.current = null;
  };

  const renderRow = (row: Row) => {
    const { trabajo, bloqueado, ausenteLocal, status, ses } = infoDe(row);
    const isConfirmed = Boolean(row.confirmation);
    const editingThis = actionFor?.employeeId === row.employeeId;
    const lateMinutes = row.confirmation?.lateMinutes ?? row.preview?.lateMinutes ?? 0;
    const effectiveClockIn = row.confirmation?.effectiveClockInAt ?? row.preview?.effectiveClockInAt ?? null;
    const live = editingThis && actionFor!.action === "correct_time" ? liveFor(row, correctedTime) : null;
    const shownStatus = live?.status ?? status;
    const shownLate = live ? live.lateMinutes : lateMinutes;
    const shownClockIn = live ? live.iso : effectiveClockIn;
    const pen = penalizacionPendiente(row);
    const montoPen = row.confirmation?.penaltyOverridden ? row.confirmation.discountAmountApplied : pen;
    const f = fichajes.get(row.employeeId);
    const tieneFotos = Boolean(f && (f.inSelfiePath || f.outSelfiePath));
    const nota = notas[row.employeeId] ?? "";
    const editandoSalida = editSalida === row.employeeId;
    const puedeSalida = showSalida && status !== "ausente" && Boolean(shownClockIn) && (Boolean(ses) || isConfirmed);
    const lapiz = "asis-icono inline-flex size-7 items-center justify-center rounded-full";

    const estadoTxt = shownStatus
      ? shownStatus === "tarde"
        ? `Tarde · ${shownLate} min`
        : shownStatus === "ausente"
          ? bloqueado ? "Ausente · día bloqueado en la agenda" : "Ausente"
          : "A tiempo"
      : trabajo ? "Trabajó sin fichar" : "Sin fichar";
    const estadoCls = shownStatus === "tarde" ? "cj-rojo" : shownStatus === "a_tiempo" ? "cj-verde" : trabajo ? "cj-amarillo" : "cj-suave";

    const abrirSalida = () => {
      if (!puedeSalida) return;
      if (ses?.clock_out_at && !salidaDe[row.employeeId]) setSalidaDe((cur) => ({ ...cur, [row.employeeId]: horaCorta(ses.clock_out_at) }));
      setEditSalida(row.employeeId);
    };

    return (
      <div key={row.employeeId} className={cn("asis-tarjeta px-3.5 py-2.5", shownStatus === "tarde" && "asis-tarjeta-tarde")}>
        {/* Encabezado: nombre y estado; las fotos del fichaje a la derecha. */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="cj-texto truncate text-base font-bold">{row.name}</span>
            </div>
            {/* Estado: verde a tiempo, rojo tarde (con la penalización a la derecha), amarillo sin fichar. */}
            <div className="mt-0.5 flex items-center justify-between gap-2">
              {shownStatus === "tarde" ? (
                <span className="asis-pill-tarde rounded-full px-2.5 py-0.5 text-[13px] font-semibold">{shownLate} min tarde</span>
              ) : shownStatus === "a_tiempo" ? (
                <span className="cj-verde inline-flex items-center gap-1 text-[13px] font-semibold">
                  <Check className="size-4" /> A tiempo
                </span>
              ) : (
                <span className={cn("text-[13px] font-semibold", estadoCls)}>{estadoTxt}</span>
              )}
              {montoPen > 0 && (
                <span className="text-right leading-tight">
                  <span className="cj-rojo block text-lg font-bold tabular-nums">−{money(montoPen)}</span>
                  {!row.confirmation?.penaltyOverridden && <span className="cj-suave block text-[11px]">Pendiente de aplicar</span>}
                </span>
              )}
            </div>
          </div>
          {tieneFotos && (
            <button type="button" aria-label={`Fotos de ${row.name}`} onClick={() => setFotosDe(f!)} className="asis-icono inline-flex size-8 items-center justify-center rounded-full">
              <Camera className="size-4" />
            </button>
          )}
        </div>

        {/* Entrada y Salida, cada una con su lápiz. */}
        {status !== "ausente" ? (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className={cn("flex items-start justify-between gap-1 rounded-xl px-3 py-1.5", shownClockIn ? "asis-hora" : "asis-hora-pendiente")}>
              <div>
                <div className="cj-suave text-[11px] font-medium uppercase tracking-wide">Entrada</div>
                {shownClockIn ? (
                  <div className="cj-texto text-[15px] font-semibold tabular-nums">{horaCorta(shownClockIn)}</div>
                ) : (
                  <div className="cj-amarillo text-[15px] font-semibold">Sin fichar</div>
                )}
              </div>
              {!editingThis && (
                <button type="button" aria-label={`Editar la entrada de ${row.name}`} onClick={() => startAction(row.employeeId, "correct_time")} className={lapiz}>
                  <Pencil className="size-3.5" />
                </button>
              )}
            </div>
            <div className={cn("flex items-start justify-between gap-1 rounded-xl px-3 py-1.5", ses?.clock_out_at ? "asis-hora" : "asis-hora-pendiente")}>
              <div>
                <div className="cj-suave text-[11px] font-medium uppercase tracking-wide">Salida{ses?.salidaManual ? " · manual" : ""}</div>
                {ses?.clock_out_at ? (
                  <div className="cj-texto text-[15px] font-semibold tabular-nums">{horaCorta(ses.clock_out_at)}</div>
                ) : (
                  <div className="cj-amarillo text-[15px] font-semibold">Sin fichar</div>
                )}
              </div>
              {puedeSalida && !editandoSalida && (
                <button type="button" aria-label={`Editar la salida de ${row.name}`} onClick={abrirSalida} className={lapiz}>
                  <Pencil className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : null}

        {/* Editor de la entrada */}
        {editingThis && actionFor!.action === "correct_time" && (
          <div className="asis-editor mt-2 space-y-2 rounded-xl p-3">
            <div className="cj-texto text-sm font-semibold">Hora de entrada</div>
            <input type="time" value={correctedTime} onChange={(e) => setCorrectedTime(e.target.value)} className="asis-campo h-10 w-full rounded-lg px-3 text-base outline-none" />
            {live && (
              <div className={cn("text-[13px]", live.lateMinutes === 0 ? "cj-verde" : "cj-suave")}>
                {live.lateMinutes === 0 ? "Con esa hora llega a tiempo." : `Llega ${live.lateMinutes} min tarde. La penalización se decide al continuar.`}
              </div>
            )}
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo (opcional)" className="asis-campo h-10 w-full rounded-lg px-3 text-sm outline-none" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setActionFor(null)} className="asis-sec h-9 rounded-full px-4 text-sm font-medium">Cancelar</button>
              <button type="button" disabled={saving} onClick={() => void submitAction()} className="asis-lote inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-50">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar entrada
              </button>
            </div>
          </div>
        )}

        {/* Editor de la salida (se guarda como manual) */}
        {editandoSalida && (
          <div className="asis-editor mt-2 space-y-2 rounded-xl p-3">
            <div className="cj-texto text-sm font-semibold">Hora de salida</div>
            <input
              type="time"
              aria-label={`Hora de salida de ${row.name}`}
              value={salidaDe[row.employeeId] || (ses?.clock_out_at ? horaCorta(ses.clock_out_at) : defaultOut)}
              onChange={(e) => setSalidaDe((cur) => ({ ...cur, [row.employeeId]: e.target.value }))}
              className="asis-campo h-10 w-full rounded-lg px-3 text-base outline-none"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditSalida(null)} className="asis-sec h-9 rounded-full px-4 text-sm font-medium">Cancelar</button>
              <button type="button" disabled={saving} onClick={() => void guardarSalidaUna(row)} className="asis-lote inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-50">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar salida
              </button>
            </div>
          </div>
        )}

        {trabajo && !shownClockIn && <div className="cj-amarillo mt-1.5 text-[13px]">Tuvo ventas: cargá su entrada con el lápiz.</div>}

        {/* Ausencia: marcar / deshacer (solo quien no fichó y no tuvo ventas) */}
        {!isConfirmed && !trabajo && !row.preview?.status && (
          <div className="mt-1.5">
            {ausenteLocal ? (
              <button
                type="button"
                onClick={() => {
                  setAusentesLocal((cur) => {
                    const n = new Set(cur);
                    n.delete(row.employeeId);
                    return n;
                  });
                  if (bloqueado) setDesmarcadoIds((cur) => new Set(cur).add(row.employeeId));
                }}
                className="cj-violeta text-[13px] font-medium"
              >
                Vino igual
              </button>
            ) : (
              <button type="button" onClick={() => setAusentesLocal((cur) => new Set(cur).add(row.employeeId))} className="cj-suave inline-flex items-center gap-1 text-[13px] font-medium">
                <UserX className="size-3.5" /> Marcar ausente
              </button>
            )}
          </div>
        )}

        {/* Nota */}
        {notaAbierta === row.employeeId ? (
          <div className="mt-2 flex items-center gap-2">
            <input
              autoFocus
              value={notaTexto}
              maxLength={300}
              onChange={(e) => setNotaTexto(e.target.value)}
              placeholder="Ej: Se retiró antes"
              className="asis-campo h-10 min-w-0 flex-1 rounded-lg px-3 text-sm outline-none"
            />
            <button type="button" onClick={() => void guardarNota(row)} className="asis-lote inline-flex h-10 items-center rounded-full px-3.5 text-sm font-semibold">
              Guardar
            </button>
            <button type="button" aria-label="Cancelar" onClick={() => setNotaAbierta(null)} className="asis-icono inline-flex size-9 items-center justify-center rounded-full">
              <X className="size-4" />
            </button>
          </div>
        ) : nota ? (
          <button
            type="button"
            onClick={() => {
              setNotaTexto(nota);
              setNotaAbierta(row.employeeId);
            }}
            className="cj-suave mt-2 flex w-full items-start gap-1.5 text-left text-[13px]"
          >
            <StickyNote className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{nota}</span>
            <Pencil className="mt-0.5 size-3.5 shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setNotaTexto("");
              setNotaAbierta(row.employeeId);
            }}
            className="cj-violeta mt-2 inline-flex items-center gap-1 text-[13px] font-medium"
          >
            <StickyNote className="size-3.5" /> Agregar nota
          </button>
        )}
      </div>
    );
  };

  // Resumen del paso final.
  const tardesFinal = rows.filter((r) => penalizacionPendiente(r) > 0);
  const ausentesFinal = rows.filter((r) => !r.confirmation && (infoDe(r).status === "ausente" || (!infoDe(r).status && !infoDe(r).trabajo)));
  const faltaEntrada = rows.filter((r) => !r.confirmation && infoDe(r).trabajo && !infoDe(r).clockIn);
  // Hay que elegir «Sí, aplicar» o «No, anular» en cada tardanza antes de seguir.
  const sinDecidir = tardesFinal.filter((r) => (decision[r.employeeId] ?? decisionInicial(r)).aplicar === null).length;
  const totalPenalizaciones = tardesFinal.reduce((t, r) => {
    const d = decision[r.employeeId] ?? decisionInicial(r);
    return t + (d.aplicar ? Number(d.monto || 0) : 0);
  }, 0);

  return (
    <div className="space-y-3 pb-4">
      <div className="space-y-2">{rows.map(renderRow)}</div>
      {fotosDe && <FichajeEvidenciaModal persona={fotosDe} onClose={() => setFotosDe(null)} />}

      {finalAbierto &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/70 sm:items-center" onClick={() => cerrarFinal(false)}>
            <div className="cj-hoja asis-lista max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
              <div className="cj-texto text-xl font-bold leading-tight">
                {tardesFinal.length > 0 ? "Penalizaciones por tardanza" : "Confirmar asistencia"}
              </div>
              {tardesFinal.length > 0 && (
                <div className="cj-suave mt-1 text-sm">Seleccioná a quiénes querés aplicarles la penalización.</div>
              )}

              {faltaEntrada.length > 0 && (
                <div className="cj-amarillo mt-3 text-sm">
                  Falta cargar la entrada de {faltaEntrada.map((r) => r.name).join(", ")} (tuvo ventas ese día). Cargala con el lápiz de Entrada.
                </div>
              )}

              {tardesFinal.length > 0 && (
                <div className="mt-4 space-y-3">
                  {tardesFinal.length > 1 && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button type="button" className="asis-sec h-10 rounded-full px-3 text-sm font-semibold" onClick={() => setDecision((cur) => Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, { ...v, aplicar: true }])))}>
                        Aplicar a todos
                      </button>
                      <button type="button" className="asis-sec h-10 rounded-full px-3 text-sm font-semibold" onClick={() => setDecision((cur) => Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, { ...v, aplicar: false }])))}>
                        No aplicar a ninguno
                      </button>
                    </div>
                  )}
                  {tardesFinal.map((r) => {
                    const d = decision[r.employeeId] ?? decisionInicial(r);
                    const minutos = r.confirmation?.lateMinutes ?? r.preview?.lateMinutes ?? 0;
                    const montoNum = Number(d.monto || 0);
                    return (
                      <div key={r.employeeId} className="asis-tarjeta asis-tarjeta-tarde space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="cj-texto truncate text-base font-bold">{r.name}</div>
                            <div className="cj-rojo text-sm font-medium">
                              {minutos} {minutos === 1 ? "minuto" : "minutos"} de tardanza
                            </div>
                          </div>
                          {/* Importe editable, con separador de miles. */}
                          <label className={cn("flex w-32 shrink-0 items-center justify-end gap-0.5", d.aplicar === false && "opacity-40")}>
                            <span className="cj-rojo shrink-0 text-xl font-bold">−$</span>
                            <input
                              inputMode="numeric"
                              aria-label={`Importe de la penalización de ${r.name}`}
                              disabled={d.aplicar === false}
                              value={montoNum ? montoNum.toLocaleString("es-AR") : ""}
                              placeholder="0"
                              onChange={(e) => setDecision((cur) => ({ ...cur, [r.employeeId]: { ...d, monto: e.target.value.replace(/[^\d]/g, "") } }))}
                              className="cj-rojo w-full min-w-0 border-b border-dashed border-rose-400/40 bg-transparent text-right text-xl font-bold tabular-nums outline-none focus:border-rose-400"
                            />
                          </label>
                        </div>
                        <PenaltyChoice selected={d.aplicar === null ? null : d.aplicar ? "aplicar" : "anular"} onSelect={(c) => setDecision((cur) => ({ ...cur, [r.employeeId]: { ...d, aplicar: c === "aplicar" } }))} />
                      </div>
                    );
                  })}
                  <div className="cj-linea flex items-center justify-between border-t pt-3">
                    <span className="cj-texto text-base font-bold">Total de penalizaciones</span>
                    <span className="cj-rojo text-xl font-bold tabular-nums">−{money(totalPenalizaciones)}</span>
                  </div>
                </div>
              )}

              {ausentesFinal.length > 0 && (
                <div className="mt-4">
                  <div className="cj-texto text-[15px] font-semibold">Se confirman como ausentes</div>
                  <div className="cj-suave mt-0.5 text-sm">{ausentesFinal.map((r) => r.name).join(", ")}</div>
                </div>
              )}

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  disabled={saving || faltaEntrada.length > 0 || sinDecidir > 0}
                  onClick={async () => {
                    const ok = await aplicarTodo();
                    if (ok) cerrarFinal(true);
                  }}
                  className="inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#8b5cf6,#6d28d9)] text-[#ffffff] px-4 text-base font-bold text-white shadow-[0_10px_28px_-10px_rgba(139,92,246,0.9)] transition hover:brightness-110 disabled:opacity-40"
                >
                  {saving ? <Loader2 className="size-4 animate-spin" /> : null} Confirmar y continuar
                </button>
                {sinDecidir > 0 && (
                  <div className="cj-suave text-center text-xs">Elegí Aplicar o No aplicar en cada profesional.</div>
                )}
                <button type="button" onClick={() => cerrarFinal(false)} className="cj-texto h-10 w-full rounded-full text-sm font-semibold">
                  Volver a revisar
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
