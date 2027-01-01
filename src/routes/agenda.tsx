import { precioDelTurno } from "@/lib/precio-turnos";
import { usePuedeVerWhatsapp } from "@/hooks/use-ver-whatsapp";
import { mensajeErrorBloqueo } from "@/lib/bloqueo-horario";
import { AvatarCliente } from "@/components/clientes/avatar-cliente";
import { ocupacionLocal, OCUPACION_AGENDADA_TEXTO, type OcupacionLocal } from "@/lib/ocupacion";
import { textoReservaCreada } from "@/lib/origen-reserva";
import { cambioElServicio } from "@/lib/cobro-del-turno";
import { useCobroDelTurno } from "@/components/agenda/use-cobro-del-turno";
import { useServedMinutesByEmployee } from "@/components/agenda/use-served-minutes";
import { AccessDenied, usePermGuard } from "@/hooks/use-perm-guard";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { whatsappHref as armarWhatsappHref } from "@/lib/contacto-valido";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import {
  createFileRoute,
  useNavigate } from "@tanstack/react-router"; import * as React from "react"; import { createPortal } from "react-dom"; import { supabase } from "@/integrations/supabase/client"; import { toast } from "sonner"; import { ClientesNoAtendidosButton } from "@/components/agenda/clientes-no-atendidos"; import { AgendaLista, TurnosDeEstado } from "@/components/agenda/agenda-lista"; import { AppShell } from "@/components/app-shell"; import { SelectorEstados } from "@/components/agenda/selector-estados"; import { BarraSucursal } from "@/components/branch-selector"; import {   ChevronLeft, Check, LayoutGrid, List, DoorOpen,
  ChevronRight,
  Plus,
  Calendar as CalendarIcon,
  X,
  DollarSign,
  Pencil,
  CheckCircle2,
  UserRound,
  Clock3,
  Scissors,
  Mail,
  Repeat2,
  CalendarOff,
  ChevronDown,
  Users,
  CalendarSync,
  Trash2,
  CreditCard,
  Coffee,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AvisoDeudaEnCobro, deudasDelNegocio } from "@/components/clients/deuda-clientes-banner";
import { applyPromotionDiscount, precioTurnoConPromo, resolvePromotionBadgeLabel, resolveServicePricing, type Promotion } from "@/lib/service-pricing";
import { appendHistorialCobro, readHistorialCobro, syncHistorialFromDB, attributionLabel } from "@/lib/cobro-historial";
import { ServiceImage } from "@/components/ui/service-image";
import { DepositPanel } from "@/components/agenda/deposit-panel";
import { useAuth } from "@/hooks/use-auth";
import {
  useAgendaData,
  cancelAppointment,
  setAppointmentStatus,
  checkDaySchedule,
  resolveDaySchedule,
  resolveSingleDay,
  parseTime,
  toDateKey,
  type Appointment,
  type ApptStatus,
  type DaySchedule,
  getScheduleForDate,
  getVisibleRange,
  parseScheduleTime,
  notifyRescheduleEmail,
} from "@/components/agenda/use-agenda-data";
import { AppointmentDialog } from "@/components/agenda/appointment-dialog";
import { SlotScaleSelect } from "@/components/agenda/slot-scale-select";
import { AbrirDiaVentana } from "@/components/agenda/abrir-dia";
import { SpecialDayEditor, findScheduleConflict } from "@/components/settings/special-hours-editor";
import { AgendaCenteredModal, AgendaDrawer } from "@/components/agenda/agenda-drawer";
import { atencionDelDia } from "@/components/clima/horario-atencion";
import { ahoraDe, combinarGoogle, combinarSmn, useClimaGoogle, useClimaSmn } from "@/components/clima/clima-inicio";
import { ClimaDiaAgenda, claveDia, climaPorHora, horasDelDia, iconosPorDia, rangoMes, useClimaRango } from "@/components/clima/clima-agenda";
import { DarkCalendar } from "@/components/agenda/dark-calendar";
import { ClosuresModal } from "@/components/agenda/closures-button";
import { useClosures, type Closure } from "@/hooks/use-closures";
import { Button } from "@/components/ui/button";
import { SenaAlCancelar, useSenaEnRevision } from "@/components/senas/sena-al-cancelar";
import type { DecisionSena } from "@/lib/sena-al-cancelar";
import { cancelarConSenaPorRevisar } from "@/components/agenda/appointment-actions";
import { DevolucionSenaForm, devolverSena, type DevolucionSena } from "@/components/senas/devolucion-sena";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { estiloEstado } from "@/lib/estado-visual";
import { leerSenasConfig } from "@/lib/config-sucursal";

/**
 * Stable callback identity that always invokes the latest closure.
 * Lets us pass handlers to memoized children without breaking React.memo
 * and without dependency-array juggling (the "useEvent" pattern).
 */
function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
  const ref = React.useRef(fn);
  React.useLayoutEffect(() => {
    ref.current = fn;
  });
  return React.useCallback(((...args: any[]) => ref.current(...args)) as T, []);
}



export const Route = createFileRoute("/agenda")({
  // `date` ("YYYY-MM-DD"): permite volver a Agenda desde otra pantalla (ej.
  // "Ficha" de un turno, ver handleFicha) conservando el día que se estaba
  // viendo en vez de resetear siempre a hoy.
  // `turno` (id): abre directamente el detalle de ese turno (ej. desde "Reembolsos por revisar").
  validateSearch: (search: Record<string, unknown>): { date?: string; turno?: string } => ({
    date: typeof search.date === "string" ? search.date : undefined,
    turno: typeof search.turno === "string" ? search.turno : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Agenda — Clippr" },
      { name: "description", content: "Agenda diaria y semanal con turnos reales." },
    ],
  }),
  component: AgendaPageGuarded,
});

// "YYYY-MM-DD" → Date a medianoche LOCAL (no usar `new Date("YYYY-MM-DD")`
// directo: eso lo interpreta como UTC y corre el día según la zona horaria
// del dispositivo).
function parseDateKey(value: string | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Status visuals (mismos buckets que app.js)
// ---------------------------------------------------------------------------
const STATUS_META: Record<ApptStatus, { label: string; bg: string; border: string; dot: string }> =
  {
    pending: {
      label: "Reservado",
      bg: "oklch(0.38 0.2 220 / 0.4)",
      border: "oklch(0.72 0.2 210)",
      dot: "oklch(0.82 0.18 210)",
    },
    confirmed: {
      label: "Confirmado",
      bg: "rgba(124, 58, 237, 0.24)",
      border: "#A78BFA",
      dot: "#C4B5FD",
    },
    completed: {
      label: "Confirmado",
      bg: "oklch(0.42 0.18 80 / 0.5)",
      border: "oklch(0.82 0.2 75)",
      dot: "oklch(0.88 0.2 75)",
    },
    charged: {
      label: "Cobrado",
      bg: "oklch(0.38 0.2 150 / 0.55)",
      border: "oklch(0.76 0.2 150)",
      dot: "oklch(0.76 0.2 150)",
    },
    cancelled: {
      label: "Cancelado",
      bg: "oklch(0.3 0.02 270 / 0.38)",
      border: "oklch(0.62 0.03 270)",
      dot: "oklch(0.76 0.02 270)",
    },
    no_show: {
      label: "No asistió",
      bg: "oklch(0.34 0.2 25 / 0.58)",
      border: "oklch(0.68 0.22 25)",
      dot: "oklch(0.68 0.22 25)",
    },
    blocked: {
      label: "Bloqueado",
      bg: "oklch(0.46 0.02 270 / 0.55)",
      border: "oklch(0.72 0.02 270)",
      dot: "oklch(0.82 0.02 270)",
    },
  };

// Turno con seña por pagar: es un estado propio (amarillo) hasta que se aprueba la seña.
const DEPOSIT_PENDING_META = {
  label: "Seña pendiente",
  bg: "oklch(0.88 0.18 95 / 0.3)",
  border: "oklch(0.93 0.19 95)",
  dot: "oklch(0.93 0.19 95)",
};
function isDepositPendingAppt(a: { status?: string | null; deposit_status?: string | null }) {
  return a.deposit_status === "pending" && (a.status === "pending" || a.status === "confirmed");
}
// «Se fueron»: clientes que entraron y se fueron sin atenderse (tabla clientes_no_atendidos).
type SeFueRegistro = {
  id: string;
  occurred_at: string;
  requested_employee_id: string | null;
  preferencia: string | null;
  servicio: string | null;
};
const SE_FUERON_META = {
  label: "Se fue",
  bg: "oklch(0.45 0.2 25 / 0.35)",
  border: "oklch(0.7 0.19 25)",
  dot: "oklch(0.75 0.17 25)",
};
// Los muestra en la grilla como bloques de 30 min a la hora en que se fueron, en la columna del profesional
// que pedían (o en la primera si les daba igual). Son solo para ver: no son turnos.
function seFueronComoTurnos(lista: SeFueRegistro[], primeraColumna: string | null, nombre: (id: string) => string): Appointment[] {
  return lista.map((r) => {
    const ini = new Date(r.occurred_at);
    const detalle =
      r.preferencia === "precio"
        ? `Por el precio${r.servicio ? ` · ${r.servicio}` : ""}`
        : r.requested_employee_id
          ? `Quería a ${nombre(r.requested_employee_id) || "un profesional"}`
          : "Con cualquiera";
    return {
      id: `sefue-${r.id}`,
      client_name: "Se fue un cliente",
      service_name: detalle,
      starts_at: ini.toISOString(),
      ends_at: new Date(ini.getTime() + 30 * 60_000).toISOString(),
      duration_min: 30,
      status: "se_fueron",
      employee_id: r.requested_employee_id ?? primeraColumna,
    } as unknown as Appointment;
  });
}

// Los estados que se pueden elegir, iguales en la Agenda y en Mi Agenda.
export function filtrosDeEstado() {
  const STATUS_FILTERS: [string, string, string, string, string][] = [
    ["pending", "Reservados", STATUS_META.pending.dot, STATUS_META.pending.border, STATUS_META.pending.bg],
    ["deposit", "Seña pendiente", DEPOSIT_PENDING_META.dot, DEPOSIT_PENDING_META.border, DEPOSIT_PENDING_META.bg],
    ["confirmed", "Confirmados", STATUS_META.confirmed.dot, STATUS_META.confirmed.border, STATUS_META.confirmed.bg],
    ["charged", "Cobrados", STATUS_META.charged.dot, STATUS_META.charged.border, STATUS_META.charged.bg],
    ["cancelled", "Cancelados", STATUS_META.cancelled.dot, STATUS_META.cancelled.border, STATUS_META.cancelled.bg],
    ["no_show", "No asistió", STATUS_META.no_show.dot, STATUS_META.no_show.border, STATUS_META.no_show.bg],
  ];
  return STATUS_FILTERS;
}

// Grupo de estado de un turno, el mismo de los filtros de arriba. Los bloqueos de horario se ven siempre.
export function grupoEstado(a: { status: string; deposit_status?: string | null }): string {
  if (a.status === "blocked") return "blocked";
  if (a.status === "se_fueron") return "se_fueron";
  if (isDepositPendingAppt(a as { status?: string | null; deposit_status?: string | null })) return "deposit";
  if (a.status === "pending") return "pending";
  if (a.status === "charged" || a.status === "cancelled" || a.status === "no_show") return a.status;
  return "confirmed";
}

export function metaForAppt(a: { status: ApptStatus; deposit_status?: string | null }) {
  if ((a.status as string) === "se_fueron") return SE_FUERON_META;
  if (isDepositPendingAppt(a)) return DEPOSIT_PENDING_META;
  return STATUS_META[a.status] ?? STATUS_META.pending;
}

// Neón de un estado: mismo relleno, borde y color de texto que el bloque del turno en el
// calendario (meta.bg / meta.border / meta.dot). Borde fino y definido, con un brillo exterior
// suave que sale del color del borde (así no invade a los turnos vecinos).
// color-mix sirve para cualquier formato de color (oklch, rgba o hex).
// Ocupación: rojo de 0 a 49, amarillo de 50 a 69 y verde de 70 a 100.
const occupancyColor = (pct: number) =>
  pct >= 70
    ? { fill: "#22c55e", glow: "rgba(34,197,94,0.9)" }
    : pct >= 50
      ? { fill: "#facc15", glow: "rgba(250,204,21,0.9)" }
      : { fill: "#ef4444", glow: "rgba(239,68,68,0.9)" };
// Bloque de descanso en la grilla: celeste agua, para no confundirse con un estado de turno.
const BREAK_META = { bg: "oklch(0.36 0.09 200 / 0.5)", border: "oklch(0.78 0.12 200)", dot: "oklch(0.88 0.1 200)" };
const mixAlpha = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
// Letras del turno en el calendario: la hora y PROMO van en el color del estado; el cliente en
// blanco y el servicio en un gris azulado apagado, para que el nombre sea lo más destacado.
const TURNO_NAME_COLOR = "var(--turno-nombre, #fbffff)";
const TURNO_SERVICE_COLOR = "var(--turno-servicio, #c3c8dc)";
const statusNeonStyle = (dot: string, border: string, _bg: string) => estiloEstado(dot, border);

// ---------------------------------------------------------------------------
// Helpers de fechas
// ---------------------------------------------------------------------------
const DAY_MS = 86_400_000;
const ROW_PX = 88;
// Alto FIJO de cada bloque de 1 hora (no se achica para meter más horas) y alto
// del header de profesionales. La grilla muestra ~11 bloques y, si el día tiene
// más horas visibles, scrollea verticalmente en vez de comprimir las filas.
// Alto de 1 hora. 94 hace que un turno de 30 min mida ~45 px y entren 3 líneas con letra grande;
// los de 40 y 60 se estiran en proporción, siguiendo la escala de horas de la izquierda.
const AGENDA_ROW_PX = 94;
// Alto de la ventana de la grilla en desktop/tablet: se mantiene igual que antes (11 bloques de 64 px).
const AGENDA_WINDOW_ROW_PX = 64;
const AGENDA_HEADER_PX = 62;
const AGENDA_VISIBLE_ROWS = 11;
const AGENDA_SLOT_OPTIONS = [20, 30, 40, 45, 50, 60] as const;
const AGENDA_SLOT_STORAGE_KEY = "clippr-agenda-slot-minutes";

// Un casillero/horario está en el pasado si su instante ya ocurrió. Se usa SOLO
// para impedir la CREACIÓN de turnos/bloqueos nuevos en el pasado; nunca para
// limitar acciones sobre turnos ya existentes (abrir, editar, cancelar, liberar).
const isPastSlot = (date: Date) => date.getTime() < Date.now();
const PAST_SLOT_MESSAGE = "No podés crear turnos en horarios que ya pasaron.";

// Un turno está en el pasado cuando ya terminó (ends_at, o start + duración).
// Los turnos pasados no se editan, mueven ni cancelan (se marcan "No asistió"
// en su lugar) — pero sí se pueden cobrar, igual que uno del día actual.
// Sin aviso: las restricciones se aplican en silencio, sin toast. `getApptEnd`
// está declarado más abajo (función hoisteada).
const isPastAppointment = (a: Appointment) => getApptEnd(a).getTime() < Date.now();
// Ya arrancó la hora de inicio del turno (aunque todavía no haya terminado).
// starts_at es timestamptz — comparar instantes absolutos (.getTime()) es
// correcto sin importar la zona horaria del negocio o de quien mira la
// pantalla, no hace falta convertir a hora local de nadie. Se usa
// específicamente para la acción "Confirmar turno": a partir de que arranca
// el horario, ya no tiene sentido "confirmar" — la única acción de estado
// que queda es "No asistió", elegida a mano por el usuario (nunca se cambia
// el estado solo).
const hasAppointmentStarted = (a: Appointment) => new Date(a.starts_at).getTime() <= Date.now();
const AGENDA_EMPLOYEE_COL_PX = 160;
const AGENDA_VIRTUALIZE_AFTER = 12;
const AGENDA_VIRTUAL_OVERSCAN = 4;

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
function startOfWeek(d: Date) {
  // lunes
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - dow);
  return x;
}
function fmtDate(d: Date) {
  return d.toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
function fmtShortDow(d: Date) {
  return d.toLocaleDateString("es-AR", { weekday: "short" });
}
function fmtTime(d: Date) {
  return `${d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}hs`;
}

// AppShell envuelve el contenido de la página en un <div className="relative
// z-10">, que crea su propio stacking context. Cualquier "fixed" adentro
// queda atrapado compitiendo solo contra sus hermanos DENTRO de ese
// contexto, nunca contra la barra inferior de navegación (fixed, z-40, pero
// hermana de <main> en el árbol raíz) — sin importar cuánto z-index se le
// ponga. Portalear a document.body saca el elemento de ese contenedor por
// completo. Mismo bug y misma solución ya usada en AgendaCenteredModal
// (agenda-drawer.tsx).
function MobileSafePortal({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

// Altura de la barra inferior fija de Clippr (56px, h-14) + margen para el
// home indicator / safe-area-inset-bottom de iPhone. Se usa para que los
// popovers posicionados cerca del punto de tap (ej. menú de casillero) nunca
// calculen un "top" que deje su borde inferior por detrás de esa barra.
const MOBILE_BOTTOM_NAV_CLEARANCE = 96;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
// Sin el permiso de esta sección (por ejemplo, una cuenta Profesional), no se muestra aunque entre por el link.
function AgendaPageGuarded() {
  const hasAccess = usePermGuard("agenda");
  if (!hasAccess) return <AccessDenied />;
  return <AgendaPage />;
}

function AgendaPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { session, profile, loading: authLoading, permissions: permisosAgenda } = useAuth();
  // Mismo criterio que cambiar el horario en Configuración: dueño, administrador general o permiso de Configuración.
  const puedeAbrirDia = !profile?.role || profile.role === "owner" || profile.role === "admin_general" || permisosAgenda?.configuracion === true;
  const [view, setView] = React.useState<"day" | "week" | "month">("day");
  const [cursor, setCursor] = React.useState<Date>(
    () => parseDateKey(search.date) ?? startOfDay(new Date()),
  );

  React.useEffect(() => {
    if (!authLoading && !session) navigate({ to: "/login", replace: true });
  }, [authLoading, session, navigate]);

  const range = React.useMemo(() => {
    if (view === "day") return { start: startOfDay(cursor), end: endOfDay(cursor) };
    if (view === "month") {
      const s = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const e = endOfDay(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
      return { start: s, end: e };
    }
    const s = startOfWeek(cursor);
    const e = endOfDay(new Date(s.getTime() + 6 * DAY_MS));
    return { start: s, end: e };
  }, [view, cursor]);

  const data = useAgendaData(range.start, range.end);

  // Días cerrados (Fase 5) — de la sucursal activa. `closedToday` es el
  // cierre (si existe) que cubre el día que se está viendo ahora mismo
  // (`cursor`); maneja tanto el bloqueo visual de la grilla como el de
  // "Agregar turno" para ese día.
  const closuresQuery = useClosures(data.businessId, data.activeBranchId);
  const closedToday: Closure | null = React.useMemo(() => {
    const key = toDateKey(cursor);
    return (closuresQuery.data ?? []).find((c) => key >= c.start_date && key <= c.end_date) ?? null;
  }, [closuresQuery.data, cursor]);

  // Filtro de Agenda por profesional (Fase 6) — "recordado por sesión"
  // (sessionStorage, no localStorage: se resetea al cerrar el navegador),
  // clave por negocio + sucursal activa para no mezclar el filtro de una
  // sucursal con otra. Solo filtra la grilla (columnas de profesionales),
  // no los conteos de estado de arriba.
  const [profFilterId, setProfFilterId] = React.useState<string | null>(null);
  // Estados que se ven en la grilla (celular, desde el desplegable «Todos»). null = todos.
  const [estadosVisibles, setEstadosVisibles] = React.useState<string[] | null>(null);
  // Clientes que se fueron sin atender en el día elegido (para «Se fueron» en estados y en la grilla).
  const [seFueronDia, setSeFueronDia] = React.useState<SeFueRegistro[]>([]);
  const [seFueronTick, setSeFueronTick] = React.useState(0);
  // «Se fue un cliente» desde el menú de un horario: hora tocada.
  const [seFueHorario, setSeFueHorario] = React.useState<Date | null>(null);
  // Estado cuyos turnos se ven en la ventana de encima (celular).
  const [estadoAbierto, setEstadoAbierto] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!data.businessId) return setSeFueronDia([]);
    let vigente = true;
    const desde = startOfDay(cursor);
    const hasta = new Date(desde.getTime() + DAY_MS);
    let q = (supabase.from("clientes_no_atendidos" as any) as any)
      .select("id,occurred_at,requested_employee_id,preferencia,servicio")
      .eq("business_id", data.businessId)
      .gte("occurred_at", desde.toISOString())
      .lt("occurred_at", hasta.toISOString());
    if (data.activeBranchId) q = q.eq("branch_id", data.activeBranchId);
    void q.then(({ data: filas, error }: any) => {
      if (vigente && !error) setSeFueronDia((filas ?? []) as SeFueRegistro[]);
    });
    return () => {
      vigente = false;
    };
  }, [data.businessId, data.activeBranchId, cursor, seFueronTick]);
  // Vista del celular: calendario (grilla) o lista de turnos. Se recuerda por usuario en este dispositivo.
  const claveVista = session?.user?.id ? `clippr_agenda_vista_${session.user.id}` : null;
  const [vistaAgenda, setVistaAgenda] = React.useState<"calendario" | "lista">("calendario");
  React.useEffect(() => {
    if (!claveVista) return;
    setVistaAgenda(window.localStorage.getItem(claveVista) === "lista" ? "lista" : "calendario");
  }, [claveVista]);
  const cambiarVista = (v: "calendario" | "lista") => {
    setVistaAgenda(v);
    if (claveVista) window.localStorage.setItem(claveVista, v);
  };
  const [esCelular, setEsCelular] = React.useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);
  React.useEffect(() => {
    const mql = window.matchMedia("(max-width: 639px)");
    const cambio = () => setEsCelular(mql.matches);
    cambio();
    mql.addEventListener("change", cambio);
    return () => mql.removeEventListener("change", cambio);
  }, []);
  const [profFilterOpen, setProfFilterOpen] = React.useState(false);
  // Ocupación de todo el local en el día (la calcula la grilla del día).
  // Servicios del catálogo (no productos) para registrar por cuál se fue un cliente por el precio.
  const serviciosSeFue = React.useMemo(
    () => (data.services as Array<{ id: string; name: string; duration?: number | null; active?: boolean }>).filter((x) => x.active !== false && x.duration != null).map((x) => ({ id: x.id, name: x.name })),
    [data.services],
  );
  const [localOccupancy, setLocalOccupancy] = React.useState<OcupacionLocal | null>(null);
  const [ocupacionInfoOpen, setOcupacionInfoOpen] = React.useState(false);
  const profFilterKey = data.businessId
    ? `agenda_prof_filter_${data.businessId}_${data.activeBranchId ?? "none"}`
    : null;
  React.useEffect(() => {
    if (!profFilterKey) return;
    setProfFilterId(window.sessionStorage.getItem(profFilterKey));
  }, [profFilterKey]);
  const selectProfFilter = (id: string | null) => {
    setProfFilterId(id);
    if (!profFilterKey) return;
    if (id) window.sessionStorage.setItem(profFilterKey, id);
    else window.sessionStorage.removeItem(profFilterKey);
  };
  // Si el profesional filtrado deja de existir en la lista (ej. se
  // desactivó), no se queda mostrando una grilla vacía sin explicación.
  React.useEffect(() => {
    if (profFilterId && !data.employees.some((e) => e.id === profFilterId)) {
      selectProfFilter(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profFilterId, data.employees]);

  // Trae de Supabase (cobro_events) el historial de los turnos cancelados
  // que están en pantalla, para poder mostrar "Cancelado por X" también acá
  // aunque la cancelación se haya hecho desde otro dispositivo/sesión —
  // readHistorialCobro solo lee de localStorage, así que sin este sync la
  // Agenda web nunca vería cancelaciones hechas en otro lado.
  const cancelledAppointmentIds = React.useMemo(
    () => data.appointments.filter((a) => a.status === "cancelled").map((a) => a.id),
    [data.appointments],
  );
  React.useEffect(() => {
    if (cancelledAppointmentIds.length > 0) syncHistorialFromDB(cancelledAppointmentIds);
  }, [cancelledAppointmentIds]);

  const [senasConfig, setSenasConfig] = React.useState<{
    enabled: boolean;
    services: string[];
    amount_type: "fixed" | "percent";
    amount_value: number;
    lost_dist: "local" | "prof" | "custom";
    lost_local: number;
    lost_prof: number;
  } | null>(null);

  const { businessId, activeBranchId } = useAuth();

  React.useEffect(() => {
    if (!businessId) return;
    leerSenasConfig(businessId)
      .then(({ data: bsData }) => {
        setSenasConfig((bsData?.senas_config ?? null) as typeof senasConfig);
      });
  }, [businessId, activeBranchId]);

  const serviceRequiresDeposit = (serviceName: string | null) => {
    if (!senasConfig?.enabled || !serviceName) return false;
    return data.services.some((s) => senasConfig.services.includes(s.id) && s.name === serviceName);
  };

  const calcDeposit = (price: number) => {
    if (!senasConfig) return 0;
    if (senasConfig.amount_type === "fixed") return senasConfig.amount_value;
    return Math.round((price * senasConfig.amount_value) / 100);
  };

  // Single source of truth: only ONE lateral drawer can be active at a time.
  // Opening any drawer switches this; closing sets it to null. No stacking.
  const [activeDrawer, setActiveDrawer] = React.useState<
    "detail" | "new" | "edit" | "block" | "filter" | null
  >(null);
  const [selected, setSelected] = React.useState<Appointment | null>(null);
  // Si el turno abierto cambió en los datos (ej. se aprobó la seña y pasó a confirmado), el detalle lo refleja sin cerrarlo.
  React.useEffect(() => {
    setSelected((current) => {
      if (!current) return current;
      const fresh = data.appointments.find((x) => x.id === current.id);
      return fresh && (fresh.status !== current.status || fresh.deposit_status !== current.deposit_status) ? fresh : current;
    });
  }, [data.appointments]);
  // Solo para forzar el recálculo de "Confirmar/No asistió/Cancelar" en
  // AppointmentDetailDialog (memoizado) mientras el drawer sigue abierto y
  // el reloj cruza la hora de inicio del turno — sin esto, el panel queda
  // con el botón viejo hasta cerrar y reabrir. Nadie lee el valor de `now`
  // dentro del diálogo: alcanza con que la referencia cambie cada minuto
  // para que el memo deje pasar el re-render y hasStarted/isPast (que usan
  // Date.now() internamente) se vuelvan a evaluar con la hora real.
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    if (activeDrawer !== "detail") return;
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, [activeDrawer]);
  const [editing, setEditing] = React.useState<Appointment | null>(null);
  const [dlgDefaults, setDlgDefaults] = React.useState<{
    employeeId?: string | null;
    startsAt?: Date | null;
  }>({});
  const [filterModal, setFilterModal] = React.useState<string | null>(null);
  const [slotMenu, setSlotMenu] = React.useState<{
    employeeId: string | null;
    startsAt: Date;
    x: number;
    y: number;
    restricted?: boolean;
    // Por qué está restringido: el día entero no está disponible, o solo ese horario cae fuera del turno.
    restrictedReason?: "day" | "hours";
  } | null>(null);
  const [blockDialog, setBlockDialog] = React.useState<{
    employeeId: string | null;
    startsAt: Date;
    endsAt?: Date | null;
    appointment?: Appointment | null;
  } | null>(null);
  const [newMenu, setNewMenu] = React.useState(false);
  const [closuresOpen, setClosuresOpen] = React.useState(false);
  // «Abrir este día»: un día que el horario semanal tiene cerrado, abierto solo en esa fecha.
  const [abrirDia, setAbrirDia] = React.useState<Date | null>(null);
  // Descansos habilitados temporalmente (solo en esta sesión, sin tocar la
  // config permanente). Clave: `${employeeId}|${YYYY-MM-DD}`.
  const [enabledBreaks, setEnabledBreaks] = React.useState<Set<string>>(() => new Set());
  // Modal al tocar el bloque DESCANSO ya visible en la grilla (gestionarlo).
  const [breakModal, setBreakModal] = React.useState<{
    employeeId: string | null;
    date: Date;
    breakStart: string;
    breakEnd: string;
  } | null>(null);
  // Advertencia al clickear un casillero VACÍO que cae dentro de un descanso
  // (intención de agendar ahí). Distinta de breakModal: no persiste nada, solo
  // habilita el slot para ESTA sesión vía `enabledBreaks`.
  const [breakConfirm, setBreakConfirm] = React.useState<{
    employeeId: string | null;
    startsAt: Date;
    x: number;
    y: number;
  } | null>(null);
  // Editor de horario especial para (profesional, fecha) desde la Agenda.
  const [specialEditor, setSpecialEditor] = React.useState<{
    employeeId: string | null;
    date: Date;
    startsAt: Date;
    available: boolean;
    start: string;
    end: string;
    breakStart: string;
    breakEnd: string;
    saving: boolean;
    // Bloqueo que se está editando (abre el editor con "Bloquear horas" activado).
    editBlock?: { id: string; start: string; end: string; label: string };
  } | null>(null);
  // Confirmación "el horario del local está cerrado en este rango — ¿habilitar
  // igual?" — solo aparece cuando el horario especial elegido para ESE
  // profesional/fecha queda total o parcialmente fuera del horario del
  // negocio ese día (negocio cerrado, o abre/cierra en otro horario).
  const [specialOverrideConfirm, setSpecialOverrideConfirm] = React.useState<{ day: DaySchedule } | null>(null);
  const newBtnRef = React.useRef<HTMLButtonElement>(null);
  const newBtnRefMobile = React.useRef<HTMLButtonElement>(null);
  // En mobile el menú se centra horizontalmente debajo de la barra en vez de
  // anclarse al borde exacto del botón "+": ese anclaje fino es frágil en
  // pantallas chicas (el menú podía terminar fuera de la vista, mostrando
  // solo la primera opción "flotando"). En desktop se mantiene el anclaje
  // preciso de siempre, pegado al botón.
  const [newMenuPos, setNewMenuPos] = React.useState<
    { top: number; right: number; centered?: false } | { top: number; centered: true }
  >({ top: 0, right: 0 });
  const [calOpen, setCalOpen] = React.useState(false);
  // Clima (solo lectura de lo guardado en la base): sucursal elegida o, con «todas», la principal.
  const { branches: climaSucursales } = useAuth();
  const climaBranchId =
    data.activeBranchId ?? climaSucursales.find((b) => b.is_principal)?.id ?? climaSucursales.find((b) => b.is_active)?.id ?? null;
  const climaSucursal = climaSucursales.find((b) => b.id === climaBranchId)?.name ?? null;
  const climaMesKey = `${cursor.getFullYear()}-${cursor.getMonth()}`;
  const [climaDesde, climaHasta] = React.useMemo(() => rangoMes(cursor), [climaMesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const climaSmn = useClimaSmn(climaBranchId);
  const climaMesMet = useClimaRango(climaBranchId, climaDesde, climaHasta);
  const climaGoogle = useClimaGoogle(climaBranchId);
  const climaMes = React.useMemo(
    () => combinarGoogle(combinarSmn(climaMesMet, climaSmn?.bloques, climaSmn?.horas, climaSmn?.metar), climaGoogle),
    [climaMesMet, climaSmn, climaGoogle],
  );
  const climaAhora = React.useMemo(() => ahoraDe(climaGoogle, climaSmn), [climaGoogle, climaSmn]);
  const climaDiaFilas = React.useMemo(() => horasDelDia(climaMes, claveDia(cursor)), [climaMes, cursor]);
  const climaHoras = React.useMemo(() => (climaDiaFilas.length ? climaPorHora(climaDiaFilas) : null), [climaDiaFilas]);
  const climaAtencion = React.useMemo(
    () => atencionDelDia(data.schedule, closuresQuery.data, cursor),
    [data.schedule, closuresQuery.data, cursor],
  );
  const [calMes, setCalMes] = React.useState<Date | null>(null);
  const calRango = React.useMemo(() => (calMes ? rangoMes(calMes) : [null, null]), [calMes]);
  const climaCal = useClimaRango(calOpen ? climaBranchId : null, calRango[0], calRango[1]);
  const iconosCal = React.useMemo(
    () => iconosPorDia(combinarGoogle(combinarSmn(climaCal, climaSmn?.bloques, climaSmn?.horas, climaSmn?.metar), climaGoogle)),
    [climaCal, climaSmn, climaGoogle],
  );
  const dateBtnRef = React.useRef<HTMLButtonElement>(null);
  const [calPos, setCalPos] = React.useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const openCalendar = (desde?: HTMLElement | null) => {
    const r = (desde ?? dateBtnRef.current)?.getBoundingClientRect();
    if (r) {
      const centered = r.left + r.width / 2;
      // Mantener el popover (≈280px) dentro de la pantalla en móvil.
      const left = Math.min(Math.max(centered, 180), window.innerWidth - 180);
      setCalPos({ top: r.bottom + 6, left });
    }
    setCalOpen(true);
  };
  // Recibe el ref del botón que disparó el menú — hay dos triggers físicos
  // (barra desktop y barra compacta de mobile) que abren el mismo popover.
  const toggleNewMenu = (
    triggerRef: React.RefObject<HTMLButtonElement | null>,
    mobile: boolean,
  ) => {
    setNewMenu((v) => {
      const next = !v;
      if (next && triggerRef.current) {
        const r = triggerRef.current.getBoundingClientRect();
        if (mobile) {
          setNewMenuPos({ top: r.bottom + 8, centered: true });
        } else {
          setNewMenuPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
        }
      }
      return next;
    });
  };

  const openNew = (employeeId?: string | null, startsAt?: Date | null) => {
    const target = startsAt ?? cursor;
    // Día cerrado (Fase 5) — nunca se abre el formulario de turno nuevo
    // para un día dentro de un cierre de la sucursal activa. saveAppointment
    // ya lo rechaza del lado del servidor igual, pero acá se corta antes de
    // mostrar el diálogo, mismo criterio que "Negocio cerrado este día".
    if (closedToday && toDateKey(target) >= closedToday.start_date && toDateKey(target) <= closedToday.end_date) {
      toast.error("Este día está cerrado. No se pueden crear turnos.");
      return;
    }
    // El casillero tocado solo preselecciona una hora inicial en el
    // formulario — no decide por sí solo que el turno es inválido. El
    // usuario puede cambiar la hora dentro de "Agregar turno" antes de
    // guardar; la validación de "horario que ya pasó" se hace recién al
    // confirmar, contra la hora FINAL elegida (ver `submit` en
    // appointment-dialog.tsx), no acá.
    const schedule = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, target);
    if (!schedule?.enabled) {
      toast.error("Negocio cerrado este día.");
      return;
    }
    setSlotMenu(null);
    setEditing(null);
    setDlgDefaults({ employeeId, startsAt });
    setActiveDrawer("new");
  };

  const openSlotMenu = (employeeId: string | null, startsAt: Date, event: React.MouseEvent) => {
    // Día cerrado (Fase 5): ni siquiera se abre el menú del casillero — no
    // hay "disponibilidad" que ofrecer ese día. Mismo corte que openNew,
    // pero acá ataja el camino de "tocar un casillero vacío" (el otro
    // camino hacia crear un turno, además del botón "+").
    if (closedToday && toDateKey(startsAt) >= closedToday.start_date && toDateKey(startsAt) <= closedToday.end_date) {
      toast.error("Este día está cerrado. No se pueden crear turnos.");
      return;
    }
    // Casillero vacío en el pasado: el menú (Agregar turno / Horario especial)
    // se abre igual que en un horario futuro, sin toast
    // ni bloqueo acá — cada opción valida lo que corresponda puertas adentro.
    // Los turnos YA existentes no pasan por acá (usan openDetail), así que se
    // siguen pudiendo abrir/cancelar/eliminar/liberar.
    // Bloqueo de creación fuera del horario real, resolviendo la prioridad de
    // horarios (especial profesional → normal profesional → especial negocio →
    // normal negocio). (Fase posterior: convertir en confirmación con override.)
    const resolvedDay = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      employeeId,
      startsAt,
    );
    const breakKey = `${employeeId ?? "__none__"}|${toDateKey(startsAt)}`;
    const breakEnabled = enabledBreaks.has(breakKey);
    const guardErr = checkDaySchedule(resolvedDay, startsAt, 1);
    if (guardErr) {
      // Descanso: si no está habilitado para esta sesión, mostrar la
      // advertencia (Cancelar / Continuar). Si ya se confirmó, dejar pasar
      // (cae al setSlotMenu de abajo).
      if (guardErr.includes("descanso") && !breakEnabled) {
        setBreakConfirm({
          employeeId,
          startsAt,
          x: event.clientX,
          y: event.clientY,
        });
        return;
      }
      if (!guardErr.includes("descanso")) {
        // Día no disponible / fuera de horario. No bloqueamos del todo: si hay
        // un profesional en la columna, abrimos un menú reducido para poder
        // entrar a "Horario especial" y volver a habilitar el día (ej. 08:00–
        // 22:00). La validación de turnos queda intacta: en este modo no se
        // ofrece "Agregar turno".
        if (employeeId) {
          setSlotMenu({
            employeeId,
            startsAt,
            x: event.clientX,
            y: event.clientY,
            restricted: true,
            restrictedReason: resolvedDay && resolvedDay.enabled ? "hours" : "day",
          });
        } else {
          toast.error("Seleccioná un profesional para editar el horario especial de este día.");
        }
        return;
      }
      // (guardErr es descanso pero breakEnabled === true) → continúa.
    }

    setSlotMenu({
      employeeId,
      startsAt,
      x: event.clientX,
      y: event.clientY,
      restricted: false,
    });
  };

  const openBlockDialog = (
    employeeId: string | null,
    startsAt: Date,
    appointment?: Appointment | null,
    endsAt?: Date | null,
  ) => {
    setSlotMenu(null);
    setBlockDialog({ employeeId, startsAt, endsAt: endsAt ?? null, appointment });
    setActiveDrawer("block");
  };

  const buildSpecialEditorState = (employeeId: string | null, date: Date) => {
    if (!employeeId) {
      return {
        employeeId: null,
        date,
        startsAt: date,
        available: true,
        start: "11:00",
        end: "20:00",
        breakStart: "",
        breakEnd: "",
        saving: false,
      };
    }

    const day = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      employeeId,
      date,
    );

    // Precarga con el horario PROPIO del profesional (especial → semanal),
    // sin intersectar con el negocio — así, si negocio y profesional tienen
    // descansos distintos ese día, el formulario muestra y guarda el del
    // profesional, no el del negocio (que ganaba por orden en el `breaks[]`
    // combinado de resolveDaySchedule). Si el profesional no tiene nada
    // propio configurado, cae al horario del negocio como sugerencia inicial.
    const empOwn = resolveSingleDay(
      data.employeeSchedules[employeeId] ?? null,
      data.employeeSpecialDates?.[employeeId] ?? {},
      date,
    );
    const bizOwn = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, date);
    const base = empOwn ?? bizOwn ?? day;

    return {
      employeeId,
      date,
      startsAt: date,
      available: day?.enabled !== false,
      start: base?.start ?? "11:00",
      end: base?.end ?? "20:00",
      breakStart: base?.breakStart ?? "",
      breakEnd: base?.breakEnd ?? "",
      saving: false,
    };
  };

  const changeSpecialEmployee = (employeeId: string) => {
    setSpecialEditor((current) => {
      if (!current) return current;
      return buildSpecialEditorState(employeeId || null, current.date);
    });
  };

  // "Bloquear horas" es una acción independiente del switch Descanso — no
  // requiere que Descanso esté prendido ni un rango cargado ahí. Si Descanso
  // sí tiene un rango válido, se usa como sugerencia inicial (conveniencia:
  // si el usuario ya tipeó 13:00-14:00 ahí, arrancar el diálogo de bloqueo
  // en ese mismo rango); si no, arranca desde el horario laboral del día. En
  // ambos casos el usuario ajusta el rango final en el diálogo que se abre a
  // continuación (BlockHoursDialog, con selects de hora/minuto editables) —
  // acá solo se define un punto de partida, nunca el valor final guardado.
  const openBlockFromSpecial = (breakStart: string, breakEnd: string) => {
    if (!specialEditor?.employeeId) {
      toast.error("Seleccioná un profesional para bloquear horario.");
      return;
    }
    const employeeId = specialEditor.employeeId;
    const dateKey = toDateKey(specialEditor.date);
    const hasBreakRange = Boolean(breakStart && breakEnd && breakEnd > breakStart);
    const [startHour, startMinute] = (hasBreakRange ? breakStart : specialEditor.start).split(":");
    const start = combineLocalDateTime(dateKey, startHour, startMinute);
    let end: Date | null = null;
    if (hasBreakRange) {
      const [endHour, endMinute] = breakEnd.split(":");
      end = combineLocalDateTime(dateKey, endHour, endMinute);
    }
    setSpecialEditor(null);
    openBlockDialog(employeeId, start, null, end);
  };

  // "Bloquear horas" dentro de Horario especial: uno o varios tramos del día que se está editando.
  const saveBlocksFromSpecial = async (ranges: { start: string; end: string }[], label: string) => {
    if (!specialEditor?.employeeId || !data.businessId) {
      toast.error("Seleccioná un profesional para bloquear horario.");
      return false;
    }
    if (specialEditor.editBlock) {
      const r = ranges[0];
      const dk = toDateKey(specialEditor.date);
      const [sh, sm] = r.start.split(":");
      const [eh, em] = r.end.split(":");
      const startsAt = combineLocalDateTime(dk, sh, sm);
      const endsAt = combineLocalDateTime(dk, eh, em);
      const { error } = await supabase
        .from("appointments")
        .update({
          client_name: label || "Horario bloqueado",
          employee_id: specialEditor.employeeId,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          duration_min: Math.max(15, Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000)),
          notes: label ? `Horario bloqueado: ${label}` : "Horario bloqueado desde Agenda",
          updated_at: new Date().toISOString(),
        })
        .eq("id", specialEditor.editBlock.id);
      if (error) {
        toast.error("No se pudo actualizar el bloqueo. Probá de nuevo.");
        return false;
      }
      data.refresh();
      return true;
    }
    const dateKey = toDateKey(specialEditor.date);
    const rows = [];
    for (const r of ranges) {
      const [sh, sm] = r.start.split(":");
      const [eh, em] = r.end.split(":");
      const startsAt = combineLocalDateTime(dateKey, sh, sm);
      const endsAt = combineLocalDateTime(dateKey, eh, em);
      if (isPastSlot(startsAt)) {
        toast.error(PAST_SLOT_MESSAGE);
        return false;
      }
      rows.push({
        business_id: data.businessId,
        branch_id: data.activeBranchId,
        client_id: null,
        client_name: label || "Horario bloqueado",
        employee_id: specialEditor.employeeId,
        service_name: "Bloqueo de horario",
        service_price: 0,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        duration_min: Math.max(15, Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000)),
        status: "blocked",
        notes: label ? `Horario bloqueado: ${label}` : "Horario bloqueado desde Agenda",
        created_by_name: profile?.full_name ?? null,
        created_by_role: profile?.role ?? null,
        updated_at: new Date().toISOString(),
      });
    }
    const { error } = await supabase.from("appointments").insert(rows);
    if (error) {
      toast.error(mensajeErrorBloqueo(error));
      return false;
    }
    // Mostrarlo ya en la Agenda, aunque el guardado del horario pida confirmación o falle.
    data.refresh();
    return true;
  };

  const openSpecialFromBreak = () => {
    if (!breakModal || !breakModal.employeeId) {
      setBreakModal(null);
      return;
    }
    // No se puede editar un día que ya pasó.
    const today = new Date();
    if (toDateKey(breakModal.date) < toDateKey(today)) {
      toast.error("No podés editar un horario que ya pasó.");
      return;
    }
    const day = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      breakModal.employeeId,
      breakModal.date,
    );
    // Mismo criterio que buildSpecialEditorState: precargar con el horario
    // PROPIO del profesional, no el intersectado con el negocio.
    const empOwn = resolveSingleDay(
      data.employeeSchedules[breakModal.employeeId] ?? null,
      data.employeeSpecialDates?.[breakModal.employeeId] ?? {},
      breakModal.date,
    );
    const bizOwn = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, breakModal.date);
    const base = empOwn ?? bizOwn ?? day;
    setSpecialEditor({
      employeeId: breakModal.employeeId,
      date: breakModal.date,
      startsAt: breakModal.date,
      available: day?.enabled !== false,
      start: base?.start ?? "11:00",
      end: base?.end ?? "20:00",
      breakStart: base?.breakStart ?? "",
      breakEnd: base?.breakEnd ?? "",
      saving: false,
    });
    setBreakModal(null);
  };
  const openSpecialFromSlot = (employeeId: string | null, date: Date) => {
    setSpecialEditor(buildSpecialEditorState(employeeId, date));
    setSlotMenu(null);
    setNewMenu(false);
  };

  // Persiste el DaySchedule de (profesional, fecha) en
  // business_settings.schedule._employeeSpecialDates. Única fuente de verdad
  // de "horario especial"/"descanso" a nivel agenda — la usan tanto guardar
  // desde el editor como el borrado directo de un descanso.
  const persistEmployeeSpecialDay = async (employeeId: string, dateKey: string, day: DaySchedule) => {
    if (!data.businessId) return false;
    const { data: row, error: errorLectura } = await supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (errorLectura) throw errorLectura;
    const sched = (row?.schedule ?? {}) as Record<string, any>;
    const empSpecial = (sched._employeeSpecialDates ?? {}) as Record<string, Record<string, unknown>>;
    const forEmp = (empSpecial[employeeId] ?? {}) as Record<string, unknown>;
    const next = {
      ...sched,
      _employeeSpecialDates: {
        ...empSpecial,
        [employeeId]: { ...forEmp, [dateKey]: day },
      },
    };
    const { error } = await supabase
      .from("business_settings")
      .upsert({ business_id: data.businessId, schedule: next }, { onConflict: "business_id" });
    if (error) throw error;
    return true;
  };

  const saveSpecialFromAgenda = async (day: DaySchedule, confirmedOverride = false) => {
    if (!specialEditor || !data.businessId) return;
    if (!specialEditor.employeeId) {
      toast.error("Seleccioná un profesional para guardar el horario especial.");
      return;
    }

    // Si el profesional queda disponible en un rango que el negocio tiene
    // cerrado (o fuera de SU horario ese día), no se guarda directo: se
    // pide confirmación explícita primero ("¿habilitar igual?"). Una vez
    // confirmado, resolveDaySchedule ya respeta esta excepción puntual sin
    // recortarla al horario del negocio (ver src/lib/availability.ts).
    if (day.enabled && !confirmedOverride) {
      const bizDay = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, specialEditor.date);
      const bizClosed = !bizDay || bizDay.enabled === false;
      const dayStart = parseTime(day.start);
      const dayEnd = parseTime(day.end);
      const outOfBizHours =
        !bizClosed && bizDay != null && (dayStart < parseTime(bizDay.start) || dayEnd > parseTime(bizDay.end));
      if (bizClosed || outOfBizHours) {
        setSpecialOverrideConfirm({ day });
        return;
      }
    }

    setSpecialOverrideConfirm(null);
    setSpecialEditor((s) => (s ? { ...s, saving: true } : s));
    try {
      await persistEmployeeSpecialDay(specialEditor.employeeId, toDateKey(specialEditor.date), day);
      toast.success("Horario especial guardado.");
      setSpecialEditor(null);
      data.refresh();
    } catch {
      toast.error("No se pudo guardar el horario especial. Probá de nuevo.");
      setSpecialEditor((s) => (s ? { ...s, saving: false } : s));
    }
  };

  // Elimina el descanso de (profesional, fecha) directamente desde el modal
  // de la grilla, sin pasar por el editor de horario especial. Conserva el
  // horario disponible propio del profesional (start/end), solo borra
  // breakStart/breakEnd.
  const deleteBreakFromAgenda = async () => {
    if (!breakModal?.employeeId || !data.businessId) {
      setBreakModal(null);
      return;
    }
    const employeeId = breakModal.employeeId;
    const dateKey = toDateKey(breakModal.date);
    const day = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      employeeId,
      breakModal.date,
    );
    const empOwn = resolveSingleDay(
      data.employeeSchedules[employeeId] ?? null,
      data.employeeSpecialDates?.[employeeId] ?? {},
      breakModal.date,
    );
    const bizOwn = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, breakModal.date);
    const base = empOwn ?? bizOwn ?? day;
    const next: DaySchedule = {
      enabled: base?.enabled !== false,
      start: base?.start ?? "11:00",
      end: base?.end ?? "20:00",
    };
    setBreakModal(null);
    try {
      await persistEmployeeSpecialDay(employeeId, dateKey, next);
      toast.success("Descanso eliminado.");
      data.refresh();
    } catch {
      toast.error("No se pudo eliminar el descanso. Probá de nuevo.");
    }
  };

  const saveBlock = async (payload: {
    appointmentId?: string | null;
    employeeId: string | null;
    startsAt: Date;
    endsAt: Date;
    label: string;
    repeatEnabled: boolean;
    repeatEvery: number;
    repeatCount: number;
  }) => {
    if (!data.businessId) {
      toast.error("No se encontró el negocio.");
      return;
    }

    const durationMin = Math.max(
      15,
      Math.round((payload.endsAt.getTime() - payload.startsAt.getTime()) / 60_000),
    );
    if (durationMin <= 0) {
      toast.error("La hora de fin debe ser posterior a la hora de inicio.");
      return;
    }

    try {
      if (payload.appointmentId) {
        const { error } = await supabase
          .from("appointments")
          .update({
            client_name: payload.label || "Horario bloqueado",
            employee_id: payload.employeeId,
            service_name: "Bloqueo de horario",
            service_price: 0,
            starts_at: payload.startsAt.toISOString(),
            ends_at: payload.endsAt.toISOString(),
            duration_min: durationMin,
            status: "blocked",
            notes: payload.label
              ? `Horario bloqueado: ${payload.label}`
              : "Horario bloqueado desde Agenda",
            updated_at: new Date().toISOString(),
          })
          .eq("id", payload.appointmentId);
        if (error) throw new Error(error.message);
      } else {
        // Bloqueo NUEVO: no se permite en el pasado (la edición de un bloqueo
        // existente sí, porque payload.appointmentId está presente y entra por
        // la rama de arriba).
        if (isPastSlot(payload.startsAt)) {
          toast.error(PAST_SLOT_MESSAGE);
          return;
        }
        const repeatTotal = payload.repeatEnabled ? Math.max(1, payload.repeatCount) : 1;
        const repeatEvery = Math.max(1, payload.repeatEvery);
        const rows = Array.from({ length: repeatTotal }, (_, index) => {
          const startsAt = new Date(payload.startsAt);
          startsAt.setDate(startsAt.getDate() + index * repeatEvery);
          const endsAt = new Date(payload.endsAt);
          endsAt.setDate(endsAt.getDate() + index * repeatEvery);
          return {
            business_id: data.businessId,
            branch_id: data.activeBranchId,
            client_id: null,
            client_name: payload.label || "Horario bloqueado",
            employee_id: payload.employeeId,
            service_name: "Bloqueo de horario",
            service_price: 0,
            starts_at: startsAt.toISOString(),
            ends_at: endsAt.toISOString(),
            duration_min: durationMin,
            status: "blocked",
            notes: payload.label
              ? `Horario bloqueado: ${payload.label}`
              : "Horario bloqueado desde Agenda",
            created_by_name: profile?.full_name ?? null,
            created_by_role: profile?.role ?? null,
            updated_at: new Date().toISOString(),
          };
        });

        const { error } = await supabase.from("appointments").insert(rows);
        if (error) throw new Error(error.message);
      }

      setActiveDrawer(null);
      data.refresh();
      toast.success(payload.appointmentId ? "Bloqueo actualizado" : "Horario bloqueado");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const releaseBlock = async (a: Appointment) => {
    try {
      const { error } = await supabase.from("appointments").delete().eq("id", a.id);
      if (error) throw new Error(error.message);
      setActiveDrawer(null);
      data.refresh();
      toast.success("Horario liberado");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const openDetail = (a: Appointment) => {
    setSelected(a);
    setActiveDrawer("detail");
  };
  // Llegada con ?turno=<id>: abre ese turno una sola vez, cuando ya cargó el día.
  const turnoAbiertoRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!search.turno || turnoAbiertoRef.current === search.turno) return;
    const a = data.appointments.find((x) => x.id === search.turno);
    if (!a) return;
    turnoAbiertoRef.current = search.turno;
    openDetail(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.turno, data.appointments]);
  const openEdit = (a: Appointment) => {
    if (a.status === "blocked") {
      // Editar un bloqueo abre Horario especial con "Bloquear horas" activado y los datos de ese bloqueo.
      const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      const startD = new Date(a.starts_at);
      const endD = a.ends_at ? new Date(a.ends_at) : new Date(startD.getTime() + Math.max(15, Number(a.duration_min ?? 60)) * 60_000);
      const label = (a.client_name ?? "").trim();
      setActiveDrawer(null);
      setSpecialEditor({
        ...buildSpecialEditorState(a.employee_id ?? null, startD),
        editBlock: { id: a.id, start: hhmm(startD), end: hhmm(endD), label: label === "Horario bloqueado" ? "" : label },
      });
      return;
    }
    // Turno pasado: no editable (sin aviso).
    if (isPastAppointment(a)) {
      return;
    }
    setEditing(a);
    setDlgDefaults({});
    setActiveDrawer("edit");
  };

  const onChangeStatus = async (a: Appointment, status: ApptStatus, reason?: string) => {
    // Turno pasado (ya terminó): no se cancela ni confirma; se marca como
    // "No asistió" para conservar historial (sin aviso).
    // Un turno pasado admite "No asistió" o cancelarlo (sin avisar por correo); no confirmarlo ni otros cambios.
    if (a.status !== "blocked" && isPastAppointment(a) && status !== "no_show" && status !== "cancelled") {
      return;
    }
    // Desde que ARRANCA el turno (aunque todavía no haya terminado) ya no se
    // puede "Confirmar" — el botón correspondiente ya está oculto en la UI
    // (ver showConfirm en AppointmentDetailDialog), esto es el respaldo del
    // lado de la escritura.
    if (a.status !== "blocked" && hasAppointmentStarted(a) && status === "confirmed") {
      return;
    }
    // Un turno cobrado es estado final: no se permite ningún cambio de estado.
    if (a.status === "charged" && status !== "charged") {
      toast.error("Este turno ya está cobrado. No se puede cambiar el estado.");
      return;
    }
    try {
      if (status === "cancelled") {
        await cancelAppointment(a.id, {
          userId: session?.user.id,
          name: profile?.full_name,
          role: profile?.role,
          reason,
          silent: isPastAppointment(a),
        });
      } else {
        await setAppointmentStatus(a.id, status);
      }
      toast.success("Turno actualizado");
      setSelected((current) => (current && current.id === a.id ? { ...current, status } : current));
      data.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const onMarkDeposit = (a: Appointment) => {
    if (isPastAppointment(a)) {
      return;
    }
    if (a.deposit_status === "paid") {
      toast.info("Este turno ya tiene seña pagada.");
      return;
    }
    const depositAmount = a.deposit_amount ?? calcDeposit(precioTurnoConPromo(a));
    navigate({
      to: "/cash-register",
      search: {
        depositAppointmentId: a.id,
        depositAmount: String(depositAmount),
        clientName: a.client_name ?? "",
        serviceName: a.service_name ?? "",
        employeeId: a.employee_id ?? "",
      } as never,
    });
  };

  const goToCobro = async (a: Appointment) => {
    // El cobro no depende de si el turno ya pasó: un turno pasado y todavía
    // no cobrado se cobra igual que uno del día actual.
    if (a.status === "cancelled") {
      toast.error("No se puede cobrar un turno cancelado.");
      return;
    }
    if (a.status === "no_show") {
      toast.error("No se puede cobrar un turno marcado como no asistió.");
      return;
    }
    const depositPaid = Number(a.deposit_paid ?? 0);
    // Con promo, lo que paga el cliente es el precio ya descontado (la Caja aplica la promo del turno).
    const totalPrice = Number(a.service_price ?? 0);
    const aPagar = precioTurnoConPromo(a);
    const remainder = depositPaid > 0 ? Math.max(0, aPagar - depositPaid) : totalPrice;
    navigate({
      to: "/cash-register",
      search: {
        appointmentId: a.id,
        finalAmount: String(remainder),
        depositPaid: String(depositPaid),
        totalPrice: String(totalPrice),
        clientName: a.client_name ?? "",
        serviceName: a.service_name ?? "",
        employeeId: a.employee_id ?? "",
        // Entra al Paso 3 (Servicios) con el servicio del turno ya
        // precargado en el carrito, no directo al Paso 4 (Pago) — así se
        // puede agregar/quitar ítems, aplicar descuento y cargar propina
        // antes de cobrar. Mismo mecanismo que ya usa professionals.tsx.
        chargeStep: "3",
      } as never,
    });
  };

  // Turno con seña pagada que NO asistió: se marca "No asistió" (la base deja la seña "a decidir")
  // y se aplica la decisión elegida acá mismo: retenerla o reembolsarla.
  const onNoShowWithDeposit = async (
    a: Appointment,
    action: "keep" | "return",
    devolucion?: DevolucionSena,
  ) => {
    try {
      await setAppointmentStatus(a.id, "no_show");
      setSelected((current) => (current && current.id === a.id ? { ...current, status: "no_show" } : current));
      const { data: ledger } = await (supabase.from("appointment_deposits" as any) as any)
        .select("id")
        .eq("appointment_id", a.id)
        .maybeSingle();
      if (!ledger?.id) {
        toast.info("Marcado como No asistió. Esta seña es de un registro anterior: resolvela desde Caja.");
        return;
      }
      if (action === "return") {
        if (!devolucion) throw new Error("Faltan los datos de la devolución.");
        const r = await devolverSena(ledger.id, devolucion);
        if (!r.ok) throw new Error(`Quedó marcado como No asistió, pero la seña no se devolvió: ${r.error} Resolvela desde el turno.`);
      } else {
        const { data: res, error } = await (supabase.rpc as any)("decide_deposit_v1", {
          p_deposit_id: ledger.id,
          p_action: "retain",
          p_prof_pct: null,
          p_local_pct: null,
          p_note: "No asistió",
        });
        if (error) throw error;
        if (!res?.ok) throw new Error(res?.error ?? "No se pudo registrar la decisión de la seña.");
      }
      toast.success(
        action === "keep"
          ? "Marcado como No asistió. Seña retenida."
          : "Marcado como No asistió. Seña devuelta.",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      data.refresh();
    }
  };

  const onCancelWithDeposit = async (
    a: Appointment,
    action: "keep" | "return",
    reason: string,
    devolucion?: DevolucionSena,
  ) => {
    // Seña registrada en el sistema nuevo: se cancela el turno (la base la deja "a decidir")
    // y se aplica la decisión elegida. Por ahora no escribe en Caja.
    const { data: ledger } = await (supabase.from("appointment_deposits" as any) as any)
      .select("id")
      .eq("appointment_id", a.id)
      .maybeSingle();
    if (ledger?.id) {
      try {
        await cancelAppointment(a.id, { userId: profile?.id ?? null, name: profile?.full_name ?? null, role: profile?.role ?? null, reason, silent: isPastAppointment(a) });
        if (action === "return") {
          if (!devolucion) throw new Error("Faltan los datos de la devolución.");
          const r = await devolverSena(ledger.id, devolucion);
          if (!r.ok) throw new Error(`El turno quedó cancelado, pero la seña no se devolvió: ${r.error} Resolvela desde el turno.`);
        } else {
          const { data: res, error } = await (supabase.rpc as any)("decide_deposit_v1", {
            p_deposit_id: ledger.id,
            p_action: "retain",
            p_prof_pct: null,
            p_local_pct: null,
            p_note: reason || null,
          });
          if (error) throw error;
          if (!res?.ok) throw new Error(res?.error ?? "No se pudo registrar la decisión de la seña.");
        }
        toast.success(action === "keep" ? "Turno cancelado. Seña retenida." : "Turno cancelado. Seña devuelta.");
      } catch (e) {
        toast.error((e as Error).message);
        return;
      } finally {
        setActiveDrawer(null);
        data.refresh();
      }
      return;
    }
    if (action === "return") {
      try {
        // Register refund in expenses
        await supabase.from("expenses").insert({
          business_id: a.business_id,
          branch_id: activeBranchId,
          description: `Reembolso de seña – ${a.client_name ?? "cliente"} – ${a.service_name ?? ""}${reason ? " – " + reason : ""}`,
          amount: Number(a.deposit_paid ?? 0),
          type: "devolucion_sena",
          date: new Date().toISOString().slice(0, 10),
        });
        // Update appointment
        await supabase
          .from("appointments")
          .update({
            deposit_status: "returned",
            status: "cancelled",
          })
          .eq("id", a.id);
        // Este cancel bypasea cancelAppointment (tiene su lógica propia de
        // seña), así que el registro de "quién canceló" hay que escribirlo
        // acá a mano — mismo mecanismo que usa cancelAppointment.
        if (profile?.full_name) {
          appendHistorialCobro(a.id, {
            time: new Date().toTimeString().slice(0, 5),
            user: profile.full_name,
            role: profile?.role === "profesional" ? "profesional" : "recepcion",
            action: "Canceló",
            reason: reason.trim() || undefined,
          }).catch(() => {});
        }
        toast.success("Seña reembolsada y egreso registrado en Caja");
      } catch (e) {
        toast.error((e as Error).message);
        return;
      }
    } else {
      // Keep seña — mark as lost, apply distribution
      try {
        await supabase
          .from("appointments")
          .update({
            deposit_status: "lost",
            status: "cancelled",
          })
          .eq("id", a.id);
        if (profile?.full_name) {
          appendHistorialCobro(a.id, {
            time: new Date().toTimeString().slice(0, 5),
            user: profile.full_name,
            role: profile?.role === "profesional" ? "profesional" : "recepcion",
            action: "Canceló",
            reason: reason.trim() || undefined,
          }).catch(() => {});
        }
        // If prof share > 0, register compensation
        // (senasConfig is loaded at page level)
        toast.success("Seña marcada como perdida");
      } catch (e) {
        toast.error((e as Error).message);
        return;
      }
    }
    setActiveDrawer(null);
    data.refresh();
  };

  // ── Performance: stable references so memoized children (DayView, drawer)
  //    don't re-render when unrelated state (e.g. opening a turno) changes.
  //    NOTE: these hooks MUST run before the auth guard below — otherwise the
  //    hook count changes between renders (React error #310).
  // useAgendaData returns a fresh object every render but its arrays are
  // stable (useState); memoize the wrapper so identity only changes on real data.
  const memoData = React.useMemo(
    () => data,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      data.loading,
      data.appointments,
      data.employees,
      data.services,
      data.clients,
      data.schedule,
      data.employeeSchedules,
      data.businessSpecialDates,
      data.employeeSpecialDates,
      data.realtimeStatus,
      data.businessId,
      data.refresh,
    ],
  );
  const daySchedule = React.useMemo(() => {
    // Rango visible derivado de horarios individuales (local como fallback) y
    // expandido solo por turnos reales. Se devuelve como DaySchedule sintético
    // para alimentar HOUR_START/HOUR_END/isClosed del grid.
    const range = getVisibleRange(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      data.employees,
      cursor,
      data.appointments,
    );
    if (!range) return null;
    return { enabled: true, start: range.start, end: range.end };
  }, [
    data.schedule,
    data.employeeSchedules,
    data.businessSpecialDates,
    data.employeeSpecialDates,
    data.employees,
    cursor,
    data.appointments,
  ]);

  // Stable handlers passed to the (memoized) DayView grid.
  const handleSlotClick = useStableCallback(openSlotMenu);
  const handleApptClick = useStableCallback((a: Appointment) => {
    // Los bloques de «Se fueron» no son turnos: no abren detalle.
    if (String(a.id).startsWith("sefue-")) {
      toast(`${a.client_name} · ${a.service_name ?? ""}`.trim());
      return;
    }
    openDetail(a);
  });
  const handleChangeStatus = useStableCallback(onChangeStatus);
  const handleCobrar = useStableCallback(goToCobro);

  // Stable handlers passed to the (memoized) detail drawer.
  const handleEdit = useStableCallback(openEdit);
  // El motivo (obligatorio, ver AppointmentDetailDialog) ya funciona como
  // confirmación deliberada — no hace falta un window.confirm() más encima.
  const handleCancel = useStableCallback((a: Appointment, reason: string) => {
    onChangeStatus(a, "cancelled", reason);
  });
  // Abre directamente la ficha del cliente de ESE turno (nunca el listado
  // general) — usa client_id, el identificador estable, nunca el nombre
  // (puede haber homónimos). Sin client_id (turno viejo o mal cargado, ej.
  // "Horario bloqueado") no hay ningún ID confiable para abrir una ficha
  // puntual: cae al listado general en vez de arriesgar abrir la de otra
  // persona. Al cerrar la ficha en /clients, si llegó desde acá, vuelve a
  // Agenda con la misma fecha que se estaba viendo (ver validateSearch de
  // esta ruta y el onClose de ClientDetailModal en clients.tsx).
  const handleFicha = useStableCallback((a: Appointment) => {
    if (!a.client_id) {
      // Sin ID confiable: cae al listado general (nunca se adivina una
      // ficha por nombre), pero al menos precarga la búsqueda con el
      // nombre del turno para no obligar a tipearlo de nuevo.
      navigate({ to: "/clients", search: (a.client_name ? { q: a.client_name } : {}) as never });
      return;
    }
    navigate({
      to: "/clients",
      search: { clientId: a.client_id, agendaDate: toDateKey(cursor) } as never,
    });
  });
  const handleMarkDeposit = useStableCallback(onMarkDeposit);
  const handleCancelWithDeposit = useStableCallback(onCancelWithDeposit);
  const handleCancelWithReview = useStableCallback(async (a: Appointment, senaId: string, decision: DecisionSena, reason: string) => {
    await cancelarConSenaPorRevisar(a, senaId, decision, reason, profile, isPastAppointment(a));
    setActiveDrawer(null);
    data.refresh();
  });
  const handleNoShowWithDeposit = useStableCallback(onNoShowWithDeposit);
  const handleReleaseBlock = useStableCallback(releaseBlock);
  // "Ver recurrencia" — misma navegación que handleFicha, pero directo a la
  // sección "Reservas recurrentes" (ver openRecurring en clients.tsx). Sin
  // client_id no hay ficha confiable a la que ir — el botón ni se muestra
  // en ese caso (ver AppointmentDetailDialog).
  const handleViewRecurring = useStableCallback((a: Appointment) => {
    if (!a.client_id || !a.recurring_series_id) return;
    navigate({
      to: "/clients",
      search: { clientId: a.client_id, agendaDate: toDateKey(cursor), openRecurring: a.recurring_series_id } as never,
    });
  });

  if (authLoading || !session) {
    return (
      <AppShell>
        <div className="grid place-items-center py-32">
          <ClipprLoader size="screen" delayMs={130} />
        </div>
      </AppShell>
    );
  }

  const counts = {
    pending: data.appointments.filter((a) => a.status === "pending" && !isDepositPendingAppt(a)).length,
    deposit: data.appointments.filter((a) => isDepositPendingAppt(a)).length,
    confirmed: data.appointments.filter((a) => a.status === "confirmed").length,
    seña: data.appointments.filter((a) => /se(ñ|n)a/i.test(a.notes || "")).length,
    charged: data.appointments.filter((a) => a.status === "charged").length,
    cancelled: data.appointments.filter((a) => a.status === "cancelled").length,
    no_show: data.appointments.filter((a) => a.status === "no_show").length,
  };

  // Compartido entre la barra de estados de desktop (fila con scroll) y la
  // grilla fija de mobile (3 arriba + 2 abajo, sin scroll).
  const STATUS_FILTERS = filtrosDeEstado();

  // Always day view — navigation via the banner arrows
  const move = (delta: number) => {
    setCursor((c) => new Date(c.getTime() + delta * DAY_MS));
  };

  // Full date label for the unified banner — "Sábado, 20 de Junio" (sin
  // año: agenda de uso diario, casi siempre es el año actual y no aporta
  // nada ocupando espacio en el header).
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const fullDate = `${cap(cursor.toLocaleDateString("es-AR", { weekday: "long" }))}, ${cursor.getDate()} de ${cap(cursor.toLocaleDateString("es-AR", { month: "long" }))}`;
  const isCursorToday = startOfDay(cursor).getTime() === startOfDay(new Date()).getTime();
  // Estados del día para el desplegable «Todos» (celular y web).
  // Contadores del día; con un profesional elegido, solo los suyos. Tocar un estado abre sus turnos encima.
  const delProf = (a: Appointment) => !profFilterId || a.employee_id === profFilterId;
  const cuenta = (k: string) => data.appointments.filter((a) => delProf(a) && grupoEstado(a) === k).length;
  const opciones: Array<[string, string, string, number]> = [
    ...STATUS_FILTERS.map(([k, label, color]) => [k, label, color, cuenta(k)] as [string, string, string, number]),
    [
      "se_fueron",
      "Se fueron",
      SE_FUERON_META.dot,
      seFueronDia.filter((r) => !profFilterId || r.requested_employee_id === profFilterId).length,
    ],
  ];
  const total = opciones.slice(0, STATUS_FILTERS.length).reduce((t, o) => t + o[3], 0);
  const profElegido = profFilterId ? data.employees.find((e) => e.id === profFilterId) : null;
  const elegirEstado = (k: string | null) => {
    setEstadosVisibles(null);
    setEstadoAbierto(k);
  };

  return (
    <AppShell fullWidth>
      <div className="app-premium-shell -mt-1 sm:-mt-2 space-y-0">
        <div className="pointer-events-none absolute left-1/2 top-[-120px] z-[-1] h-[620px] w-screen -translate-x-1/2 bg-[radial-gradient(circle_at_17%_4%,rgb(139_92_246_/_0.34),transparent_38%),radial-gradient(circle_at_76%_0%,rgb(79_125_255_/_0.30),transparent_36%),radial-gradient(circle_at_46%_96%,rgb(255_123_229_/_0.14),transparent_50%)] blur-[16px]" />
        {/* Unified glass banner — compact control bar (counts · Hoy · date nav · Nuevo turno).
            En mobile (sm-) queda solo Hoy + navegación de fecha + el botón "+" (en el lugar
            del indicador de tiempo real) — sin scroll horizontal. Los conteos de estado se
            ocultan acá y reaparecen debajo, en su propio bloque. */}
        {/* Celular: encabezado simple. Botón «Hoy» a la izquierda, mes y año grandes (tocar abre el calendario),
            debajo el día con flechas para ir al anterior o al siguiente, y a la derecha el cambio de vista y el +. */}
        {/* La fecha queda centrada en la pantalla: a la derecha hay un hueco igual al botón «Hoy». */}
        <BarraSucursal className="mb-2 pt-1.5 sm:hidden" />
        <div className="encabezado-agenda mb-2.5 grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 px-2 pt-1.5 sm:hidden">
          <button
            type="button"
            onClick={() => setCursor(startOfDay(new Date()))}
            disabled={isCursorToday}
            className="boton-hoy grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-[#15131f] text-xs font-bold text-white transition active:scale-95 disabled:text-white/45"
          >
            Hoy
          </button>
          <div className="flex min-w-0 flex-col items-center">
            <button
              type="button"
              onClick={(e) => openCalendar(e.currentTarget)}
              aria-label="Elegir fecha"
              className="titulo-mes block max-w-full whitespace-nowrap text-center text-[min(24px,6vw)] font-extrabold leading-tight tracking-tight"
            >
              {cap(cursor.toLocaleDateString("es-AR", { month: "long", year: "numeric" }))}
            </button>
            <div className="mt-0.5 flex items-center justify-center gap-1.5">
              <button type="button" onClick={() => move(-1)} aria-label="Día anterior" className="grid h-8 w-8 place-items-center rounded-full text-white/55 active:bg-white/10">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="subtitulo-dia min-w-[8.5rem] whitespace-nowrap text-center text-[13px] font-bold uppercase tracking-[0.08em]">
                {cap(cursor.toLocaleDateString("es-AR", { weekday: "long" }))} {cursor.getDate()}
              </span>
              <button type="button" onClick={() => move(1)} aria-label="Día siguiente" className="grid h-8 w-8 place-items-center rounded-full text-white/55 active:bg-white/10">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
        {view === "day" && <ClimaDiaAgenda filas={climaDiaFilas} fecha={cursor} sucursal={climaSucursal} atencion={climaAtencion} ahora={climaAhora} branchId={climaBranchId} className="mb-2.5 sm:hidden" />}

        <div
          // relative + z-index alto: ".glass" usa backdrop-filter, que crea su
          // propio stacking context — sin esto, el menú del "+" (adentro, con
          // z-[61]) queda atrapado dentro de este contexto y esa barra entera
          // se ordena por posición en el DOM contra la grilla de la agenda
          // (que viene después en el markup), terminando pintada por detrás.
          // Mismo bug y misma solución que el selector de fecha del Dashboard.
          className="relative z-[100] glass mb-2 hidden rounded-xl px-2.5 py-1 animate-fade-up sm:flex items-center gap-2.5 flex-nowrap sm:overflow-x-auto"
          style={{ scrollbarWidth: "none" }}
        >
          {/* Hoy */}
          <button
            onClick={() => setCursor(startOfDay(new Date()))}
            disabled={isCursorToday}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary/80 transition shrink-0 disabled:opacity-40 disabled:hover:text-primary sm:gap-1 sm:text-xs sm:font-medium"
          >
            <CalendarIcon className="h-[18px] w-[18px] sm:h-3.5 sm:w-3.5" />
            Hoy
          </button>

          <div className="h-5 w-px bg-white/10 shrink-0" />

          {/* Date navigation — prev/next one day, fecha abre calendario.
              min-w-0 + flex-1 en mobile (donde este grupo es el único
              elemento elástico de la fila): el nombre del día varía mucho
              de ancho ("Martes" vs "Miércoles", "Junio" vs "Septiembre") y
              antes empujaba/tapaba la flecha derecha y el "+" en días
              largos, porque el botón de fecha crecía sin límite
              (whitespace-nowrap) dentro de un grupo shrink-0. Ahora el
              grupo se estira/encoge con el espacio disponible y el texto
              trunca con ellipsis en vez de forzar overflow horizontal —
              las flechas quedan shrink-0 así nunca se comprimen. En sm+
              (donde el ancho sobra) se vuelve al comportamiento original:
              ancho fijo por contenido, sin truncar. */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none">
            <button
              onClick={() => move(-1)}
              aria-label="Día anterior"
              className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition sm:h-6 sm:w-6 sm:rounded-md"
            >
              <ChevronLeft className="h-5 w-5 sm:h-4 sm:w-4" />
            </button>
            <button
              ref={dateBtnRef}
              onClick={() => openCalendar()}
              aria-label="Elegir fecha"
              className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-base sm:text-sm font-semibold sm:min-w-[205px] sm:flex-none sm:overflow-visible text-center rounded-md px-1 py-0.5 hover:bg-white/[0.06] transition"
            >
              {fullDate}
            </button>
            <button
              onClick={() => move(1)}
              aria-label="Día siguiente"
              className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition sm:h-6 sm:w-6 sm:rounded-md"
            >
              <ChevronRight className="h-5 w-5 sm:h-4 sm:w-4" />
            </button>
          </div>

          {view === "day" && climaDiaFilas.length > 0 && (
            <div className="hidden min-w-60 max-w-[26rem] sm:block">
              <ClimaDiaAgenda filas={climaDiaFilas} fecha={cursor} sucursal={climaSucursal} atencion={climaAtencion} ahora={climaAhora} branchId={climaBranchId} className="!py-1" />
            </div>
          )}

          {/* Calendario oscuro — popover para saltar a cualquier fecha */}
          {calOpen && (
            <MobileSafePortal>
              <div className="fixed inset-0 z-[60]" onClick={() => setCalOpen(false)} />
              <div
                className="fixed z-[61]"
                style={{ top: calPos.top, left: calPos.left, transform: "translateX(-50%)" }}
              >
                <DarkCalendar
                  grande
                  value={cursor}
                  onMesVisible={setCalMes}
                  iconoDia={(d) => iconosCal.get(claveDia(d)) ?? null}
                  onSelect={(d) => {
                    setCursor(startOfDay(d));
                    setCalOpen(false);
                  }}
                />
              </div>
            </MobileSafePortal>
          )}

          {data.loading && (
            <span className="hidden sm:grid h-7 w-7 shrink-0 place-items-center">
              <ClipprLoader size="sm" />
            </span>
          )}

          {/* Realtime sync indicator — solo desktop/tablet (no altera el layout, ocupa el hueco vacío) */}
          <div
            className="hidden sm:flex items-center gap-1.5 shrink-0 text-[11px] text-muted-foreground select-none"
            title="La agenda se actualiza sola en tiempo real"
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                data.realtimeStatus === "connected" && "bg-emerald-400 animate-pulse",
                data.realtimeStatus === "connecting" && "bg-amber-400 animate-pulse",
                data.realtimeStatus === "disconnected" && "bg-rose-400",
              )}
            />
            {/* Conectado: el texto solo en pantallas anchas (el punto verde ya lo dice). Si hay un problema, siempre se ve. */}
            <span className={cn("whitespace-nowrap", data.realtimeStatus === "connected" ? "hidden 2xl:inline" : "hidden sm:inline")}>
              {data.realtimeStatus === "connected"
                ? "Actualizado en tiempo real"
                : data.realtimeStatus === "connecting"
                  ? "Conectando…"
                  : "Sin conexión"}
            </span>
          </div>

          {/* "+" en mobile — mismo lugar donde en desktop está el puntito verde de sync.
              Fuera de cualquier contenedor con scroll horizontal, para que el tap responda bien. */}


          {/* Status counts (clickable filters) — pushed right, solo desktop/tablet */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0 ml-auto">
            {/* Ocupación del local (como en el celular): nombre, barra corta, porcentaje y ⓘ. */}
            {localOccupancy !== null && localOccupancy.agendada != null && (
              <div className="relative mr-1 flex shrink-0 items-center gap-2" title={OCUPACION_AGENDADA_TEXTO}>
                <span className="whitespace-nowrap text-sm font-semibold text-white/75">Ocupación del local</span>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full" style={{ width: `${localOccupancy.agendada}%`, background: occupancyColor(localOccupancy.agendada).fill }} />
                </div>
                <span className="text-sm font-bold tabular-nums text-white">{localOccupancy.agendada}%</span>
                <button
                  type="button"
                  aria-label="Qué significa la ocupación agendada"
                  aria-expanded={ocupacionInfoOpen}
                  onClick={() => setOcupacionInfoOpen((v) => !v)}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/20 text-[12px] font-bold text-white/70 hover:text-white"
                >
                  i
                </button>
                {ocupacionInfoOpen && (
                  <div className="absolute right-0 top-9 z-50 w-[320px] rounded-2xl border border-violet-400/40 bg-[#08070f] p-3.5 text-xs leading-relaxed text-white/80 shadow-[0_20px_60px_-20px_rgba(0,0,0,.9)]">
                    <p>{OCUPACION_AGENDADA_TEXTO}</p>
                  </div>
                )}
              </div>
            )}
            {/* Estados: el mismo filtro que en el celular (incluye «Se fueron»; tocar uno abre sus turnos). */}
            <span className="hidden sm:inline-flex">
              <SelectorEstados compacto opciones={opciones} total={total} elegido={estadoAbierto} onElegir={elegirEstado} />
            </span>
          </div>

          <div className="hidden sm:block h-5 w-px bg-white/10 shrink-0" />

          {/* Nuevo — square button with menu (Agregar turno / Horario especial / Día cerrado), solo desktop/tablet */}
          <Button
            ref={newBtnRef}
            className="hidden sm:inline-flex h-7 w-7 p-0 shrink-0"
            aria-label="Nuevo"
            onClick={() => toggleNewMenu(newBtnRef, false)}
          >
            <Plus className="h-4 w-4" />
          </Button>

          {/* Menú del "+" — un solo popover, compartido por el trigger de desktop y el de mobile. */}
          {newMenu && (
            <MobileSafePortal>
              <div className="fixed inset-0 z-[60]" onClick={() => setNewMenu(false)} />
              <div
                className={cn(
                  "menu-estados fixed z-[61] w-64 overflow-hidden rounded-2xl border border-white/10 bg-[#15131f] py-1 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)] animate-fade-up",
                  newMenuPos.centered && "left-1/2 -translate-x-1/2",
                )}
                style={
                  newMenuPos.centered
                    ? { top: newMenuPos.top }
                    : { top: newMenuPos.top, right: newMenuPos.right }
                }
              >
                <button
                  disabled={!!closedToday}
                  className={cn(
                    "w-full text-left text-sm font-medium px-4 py-3 transition flex items-center gap-3",
                    closedToday ? "cursor-not-allowed opacity-35" : "hover:bg-white/[0.06]",
                  )}
                  title={closedToday ? "Este día está cerrado" : undefined}
                  onClick={() => {
                    if (closedToday) return;
                    setNewMenu(false);
                    openNew(null, cursor);
                  }}
                >
                  <CalendarIcon className="h-4 w-4 shrink-0 text-primary" /> <span className="whitespace-nowrap">Agregar turno</span>
                </button>
                <button
                  className="w-full text-left text-sm font-medium px-4 py-3 hover:bg-white/[0.06] transition flex items-center gap-3"
                  onClick={() => openSpecialFromSlot(null, cursor)}
                >
                  <Pencil className="h-4 w-4 shrink-0 text-violet-300" /> <span className="whitespace-nowrap">Horario especial</span>
                </button>
                <button
                  className="w-full text-left text-sm font-medium px-4 py-3 hover:bg-white/[0.06] transition flex items-center gap-3"
                  onClick={() => {
                    setNewMenu(false);
                    setClosuresOpen(true);
                  }}
                >
                  <CalendarOff className="h-4 w-4 shrink-0 text-rose-300" /> <span className="whitespace-nowrap">Día cerrado</span>
                </button>
                {/* Las mismas opciones que al tocar un horario de la grilla. */}
                <button
                  className="w-full text-left text-sm font-medium px-4 py-3 hover:bg-white/[0.06] transition flex items-center gap-3"
                  onClick={() => {
                    setNewMenu(false);
                    setSeFueHorario(new Date());
                  }}
                >
                  <DoorOpen className="h-4 w-4 shrink-0 text-[#ff8f86]" /> <span className="whitespace-nowrap">Se fue un cliente</span>
                </button>
              </div>
            </MobileSafePortal>
          )}
        </div>

        {/* Controles del celular en una sola fila: profesionales (ícono con desplegable), «Todos» (desplegable de
            estados con contadores: elige uno solo, o Todos; incluye «Se fueron») y el botón para cambiar de vista
            (calendario ↔ lista). «Se fue un cliente» se registra tocando un horario de la grilla. En desktop esta fila no existe. */}
        {(() => {
          return (
            <div className="encabezado-agenda relative z-[110] px-2 sm:hidden">
              <div className="mb-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setProfFilterOpen((v) => !v);
                  }}
                  aria-label={profElegido ? `Profesional: ${profElegido.full_name}` : "Todos los profesionales"}
                  aria-expanded={profFilterOpen}
                  data-activo={profElegido ? true : undefined}
                  className="filtro-estado inline-flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-full pl-3 pr-2 text-sm font-semibold"
                  style={{ ["--c" as string]: "#94a3b8" } as React.CSSProperties}
                >
                  {profElegido?.avatar_url ? (
                    <img src={profElegido.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" />
                  ) : profElegido ? (
                    <UserRound className="h-4 w-4" />
                  ) : (
                    <Users className="h-4 w-4" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-left">{profElegido ? profElegido.full_name : "Todos"}</span>
                  <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 opacity-70 transition-transform", profFilterOpen && "rotate-180")} />
                </button>
              <button
                type="button"
                onClick={() => cambiarVista(vistaAgenda === "lista" ? "calendario" : "lista")}
                aria-label={vistaAgenda === "lista" ? "Ver calendario" : "Ver lista de turnos"}
                title={vistaAgenda === "lista" ? "Ver calendario" : "Ver lista de turnos"}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-violet-300 active:bg-white/10"
              >
                {vistaAgenda === "lista" ? <LayoutGrid className="h-6 w-6" /> : <List className="h-6 w-6" />}
              </button>
                <SelectorEstados opciones={opciones} total={total} elegido={estadoAbierto} onElegir={elegirEstado} onAbrir={() => setProfFilterOpen(false)} />
              <button
                ref={newBtnRefMobile}
                type="button"
                aria-label="Nuevo"
                onClick={() => toggleNewMenu(newBtnRefMobile, false)}
                className="boton-mas grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-500/20 text-violet-200 transition active:scale-95"
              >
                <Plus className="h-6 w-6" />
              </button>
              </div>
              {profFilterOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfFilterOpen(false)} />
                  <div className="menu-estados absolute left-2 top-12 z-50 max-h-72 w-60 overflow-y-auto rounded-2xl border border-white/10 bg-[#15131f] p-1.5 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)] animate-fade-up">
                    <button
                      type="button"
                      onClick={() => {
                        selectProfFilter(null);
                        setProfFilterOpen(false);
                      }}
                      className={cn(
                        "w-full text-left text-sm px-3 py-2 rounded-lg hover:bg-white/[0.06] transition",
                        !profFilterId && "text-primary font-medium",
                      )}
                    >
                      Todos los profesionales
                    </button>
                    {data.employees.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => {
                          selectProfFilter(e.id);
                          setProfFilterOpen(false);
                        }}
                        className={cn(
                          "w-full text-left text-sm px-3 py-2 rounded-lg hover:bg-white/[0.06] transition truncate",
                          profFilterId === e.id && "text-primary font-medium",
                        )}
                      >
                        {e.full_name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* Ocupación de todo el local: dos líneas finas entre los estados y el calendario (celular) */}
        {localOccupancy !== null && (
          <div className="mb-2.5 px-1 sm:hidden">
            {/* Una sola línea: «Ocupación», barra corta con el color según el nivel, porcentaje y la ⓘ. */}
            <div className="flex items-center justify-center gap-2.5">
              <span className="whitespace-nowrap text-[13px] font-semibold text-white/75">Ocupación del local</span>
              <div className="ocupacion-pista h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${localOccupancy.agendada ?? 0}%`, background: occupancyColor(localOccupancy.agendada ?? 0).fill }}
                />
              </div>
              <span className="text-[13px] font-bold tabular-nums text-white">{localOccupancy.agendada ?? 0}%</span>
              <button
                type="button"
                aria-label="Qué significa la ocupación agendada"
                aria-expanded={ocupacionInfoOpen}
                onClick={() => setOcupacionInfoOpen((v) => !v)}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/20 text-[12px] font-bold text-white/70"
              >
                i
              </button>
            </div>
            {ocupacionInfoOpen && (
              <div className="mt-2 rounded-2xl border border-violet-400/40 bg-[#08070f] p-3 text-xs leading-relaxed text-white/80">
                <p>{OCUPACION_AGENDADA_TEXTO}</p>
              </div>
            )}
          </div>
        )}

        {/* Filter modal */}
        {filterModal &&
          (() => {
            const statusMap: Record<string, ApptStatus> = {
              pending: "pending",
              confirmed: "confirmed",
              charged: "charged",
              cancelled: "cancelled",
              no_show: "no_show",
            };
            const labels: Record<string, string> = {
              pending: "Reservados",
              deposit: "Seña pendiente",
              confirmed: "Confirmados",
              charged: "Cobrados",
              cancelled: "Cancelados",
              no_show: "No asistió",
            };
            const descriptions: Record<string, string> = {
              pending: "Espera confirmación.",
              deposit: "Reservaron y todavía no pagaron la seña. Si no la pagan a tiempo, el turno se cancela solo.",
              confirmed: "Turnos confirmados.",
              charged: "Servicios finalizados y cobrados.",
              cancelled: "Turnos cancelados antes de ser atendidos.",
              no_show: "El cliente tenía turno pero no se presentó.",
            };
            const filtered =
              filterModal === "seña"
                ? data.appointments.filter((a) => /se(ñ|n)a/i.test(a.notes || ""))
                : filterModal === "deposit"
                  ? data.appointments.filter((a) => isDepositPendingAppt(a))
                  : filterModal === "pending"
                    ? data.appointments.filter((a) => a.status === "pending" && !isDepositPendingAppt(a))
                    : data.appointments.filter((a) => a.status === statusMap[filterModal]);
            return (
              <AgendaDrawer
                open={activeDrawer === "filter"}
                onOpenChange={(open) => {
                  if (!open) setActiveDrawer(null);
                }}
                lockOutside={false}
                title={`${labels[filterModal] ?? "Turnos"} (${filtered.length})`}
              >
                <div className="mb-3 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-[12px] text-white/60">
                  {descriptions[filterModal] ?? "Turnos del estado seleccionado."}
                </div>
                <div className="space-y-1">
                  {filtered.length === 0 ? (
                    <div className="text-center text-sm text-muted-foreground py-8">
                      Sin turnos en este estado.
                    </div>
                  ) : (
                    filtered.map((a) => {
                      const m = metaForAppt(a);
                      const emp = data.employees.find((e) => e.id === a.employee_id);
                      // Cancelados: motivo guardado en el turno (seña vencida, comprobante rechazado, motivo escrito
                      // al cancelar) o, en turnos viejos, el del historial.
                      const cancelReasonText =
                        a.status === "cancelled"
                          ? (a.cancel_reason?.trim() || readHistorialCobro(a.id).find((e) => e.action === "Canceló")?.reason?.trim() || null)
                          : null;
                      return (
                        <button
                          key={a.id}
                          onClick={() => openDetail(a)}
                          className="w-full text-left flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.05] transition"
                        >
                          {/* El aro conserva el color del estado del turno. */}
                          <span className="grid size-9 shrink-0 place-items-center rounded-full border-2" style={{ borderColor: m.dot }}>
                            <AvatarCliente className="size-full" />
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">
                              {a.client_name || "Sin cliente"}
                            </div>
                            <div className="text-xs text-muted-foreground truncate">
                              {emp?.full_name ?? emp?.name ?? "—"} · {a.service_name || "—"}
                            </div>
                            {cancelReasonText && (
                              <div
                                className="mt-1 inline-block max-w-full truncate rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                                style={{ background: "rgba(244,63,94,0.12)", color: "#fb7185", boxShadow: "inset 0 0 0 1px rgba(251,113,133,0.3)" }}
                              >
                                {cancelReasonText}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs tabular-nums">
                              {fmtHM(new Date(a.starts_at))}
                            </div>
                            {a.service_price ? (
                              <div className="text-xs text-muted-foreground">
                                ${Number(a.service_price).toLocaleString("es-AR")}
                              </div>
                            ) : null}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </AgendaDrawer>
            );
          })()}

        {abrirDia && data.businessId && (
          <AbrirDiaVentana
            businessId={data.businessId}
            date={abrirDia}
            schedule={data.schedule}
            employees={data.employees}
            onClose={() => setAbrirDia(null)}
            onGuardado={() => data.refresh()}
          />
        )}

        {/* Modal "Días cerrados" — se abre desde el "+" (opción "Día cerrado") */}
        {closuresOpen && (
          <ClosuresModal
            businessId={data.businessId}
            branchId={data.activeBranchId}
            createdByName={profile?.full_name ?? null}
            onClose={() => setClosuresOpen(false)}
          />
        )}

        {/* Always day view */}
        {data.loading && !(esCelular && vistaAgenda === "lista") ? (
          <div className="grid min-h-[330px] place-items-center rounded-3xl border border-white/10 bg-white/[0.03]">
            <ClipprLoader size="screen" delayMs={130} />
          </div>
        ) : esCelular && vistaAgenda === "lista" ? (
          <AgendaLista
            conSemana={false}
            fecha={cursor}
            onFecha={(d) => setCursor(startOfDay(d))}
            turnos={[
              ...data.appointments,
              ...(estadosVisibles?.[0] === "se_fueron"
                ? seFueronComoTurnos(seFueronDia, null, (id) => (data.employees.find((x) => x.id === id)?.full_name ?? "").trim())
                : []),
            ].filter(
              (a) =>
                a.status !== "blocked" &&
                (!profFilterId || a.employee_id === profFilterId || (!a.employee_id && (a.status as string) === "se_fueron")) &&
                (estadosVisibles ? estadosVisibles.includes(grupoEstado(a)) : a.status !== "cancelled"),
            )}
            empleados={data.employees}
            metaDe={(a) => metaForAppt(a)}
            onTurno={handleApptClick}
          />
        ) : (
          <DayView
            date={cursor}
            data={memoData}
            climaHoras={climaHoras}
            schedule={daySchedule}
            closure={closedToday}
            profFilterId={profFilterId}
            estadosVisibles={estadosVisibles}
            seFueron={seFueronDia}
            enabledBreaks={enabledBreaks}
            onSlotClick={handleSlotClick}
            onApptClick={handleApptClick}
            onChangeStatus={handleChangeStatus}
            onCobrar={handleCobrar}
            onLocalOccupancy={setLocalOccupancy}
            onAbrirDia={puedeAbrirDia ? () => setAbrirDia(cursor) : undefined}
            onBreakClick={(item) => {
              setBreakModal({
                employeeId: item.employeeId === "__none__" ? null : item.employeeId,
                date: cursor,
                breakStart: minToHHMM(item.startMin),
                breakEnd: minToHHMM(item.endMin),
              });
            }}
          />
        )}

        {slotMenu ? (
          <MobileSafePortal>
            <button
              type="button"
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setSlotMenu(null)}
              aria-label="Cerrar opciones de casillero"
            />
            <div
              className="fixed z-50 w-64 overflow-hidden rounded-2xl border border-white/10 bg-background/95 shadow-2xl backdrop-blur-xl"
              style={{
                left: Math.min(slotMenu.x, window.innerWidth - 272),
                top: Math.max(8, Math.min(slotMenu.y, window.innerHeight - 130 - MOBILE_BOTTOM_NAV_CLEARANCE)),
              }}
            >
              {/* Siempre las mismas opciones, aunque el horario esté fuera del horario de atención: al agendar ahí
                  la app avisa y deja «Habilitar igual», como siempre. */}
              <button
                type="button"
                onClick={() => openNew(slotMenu.employeeId, slotMenu.startsAt)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-foreground transition hover:bg-white/[0.06]"
              >
                <CalendarIcon className="h-4 w-4 shrink-0 text-primary" />
                <span className="whitespace-nowrap">Agregar turno</span>
              </button>
              <button
                type="button"
                onClick={() => openSpecialFromSlot(slotMenu.employeeId, slotMenu.startsAt)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-foreground transition hover:bg-white/[0.06]"
              >
                <Pencil className="h-4 w-4 shrink-0 text-violet-300" />
                <span className="whitespace-nowrap">Horario especial</span>
              </button>
            </div>
          </MobileSafePortal>
        ) : null}

        {/* Turnos del estado elegido en «Todos», en una ventana encima de la Agenda. */}
        {estadoAbierto && (() => {
          const nombre = (id: string | null | undefined) => (data.employees.find((x) => x.id === id)?.full_name ?? "").trim();
          const etiquetas: Record<string, [string, string]> = {
            pending: ["Reservados", "No hay turnos reservados"],
            deposit: ["Seña pendiente", "No hay turnos con seña pendiente"],
            confirmed: ["Confirmados", "No hay turnos confirmados"],
            charged: ["Cobrados", "No hay turnos cobrados"],
            cancelled: ["Cancelados", "No hay turnos cancelados"],
            no_show: ["No asistió", "No hay turnos con «No asistió»"],
            se_fueron: ["Se fueron", "No se fue ningún cliente"],
          };
          const [titulo, vacio] = etiquetas[estadoAbierto] ?? ["Turnos", "No hay turnos"];
          const lista =
            estadoAbierto === "se_fueron"
              ? seFueronComoTurnos(
                  seFueronDia.filter((r) => !profFilterId || r.requested_employee_id === profFilterId),
                  null,
                  nombre,
                )
              : data.appointments.filter((a) => (!profFilterId || a.employee_id === profFilterId) && grupoEstado(a) === estadoAbierto);
          return (
            <TurnosDeEstado
              titulo={titulo}
              vacio={vacio}
              turnos={lista}
              metaDe={(a) => metaForAppt(a)}
              nombreDe={nombre}
              onTurno={(a) => {
                if (!String(a.id).startsWith("sefue-")) setEstadoAbierto(null);
                handleApptClick(a);
              }}
              onCerrar={() => setEstadoAbierto(null)}
            />
          );
        })()}

        {/* «Se fue un cliente» desde un horario de la grilla: misma ventana que el botón de siempre. */}
        <ClientesNoAtendidosButton
          sinBoton
          abierto={seFueHorario !== null}
          ocurrio={seFueHorario}
          onCerrar={() => setSeFueHorario(null)}
          onRegistrado={() => setSeFueronTick((t) => t + 1)}
          businessId={data.businessId}
          branchId={data.activeBranchId}
          createdByName={(profile as any)?.full_name ?? null}
          employees={data.employees}
          servicios={serviciosSeFue}
        />

        {/* Modal al tocar el bloque DESCANSO ya visible en la grilla. */}
        {breakModal ? (
          <MobileSafePortal>
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3"
            onClick={() => setBreakModal(null)}
          >
            <div
              className="relative w-full max-w-md rounded-[28px] border border-violet-400/45 bg-[#08070f] p-5 shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_30px_90px_-20px_rgba(0,0,0,0.9),0_0_60px_-18px_rgba(139,92,246,0.55)] [background-image:radial-gradient(120%_45%_at_85%_0%,rgba(79,125,255,0.20),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.22),transparent_62%)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-display text-[22px] font-semibold leading-tight tracking-tight">Horario de descanso</div>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setBreakModal(null)}
                  className="-mr-1 -mt-1 rounded-full p-2 text-muted-foreground transition hover:bg-white/10 hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  onClick={openSpecialFromBreak}
                  className="w-full rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 text-white font-semibold px-4 py-2.5 text-sm"
                >
                  Editar horario
                </button>
                <button
                  onClick={deleteBreakFromAgenda}
                  className="w-full rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-300 hover:bg-red-500/20"
                >
                  Eliminar descanso
                </button>
              </div>
            </div>
          </div>
          </MobileSafePortal>
        ) : null}

        {/* Advertencia al agendar manualmente dentro de un descanso (click en
          casillero vacío). No persiste nada — "Continuar" solo habilita el
          slot para esta sesión (enabledBreaks) y abre el menú normal. */}
        {breakConfirm ? (
          <MobileSafePortal>
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setBreakConfirm(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-[#15161c] ring-1 ring-white/10 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-lg font-semibold">Horario de descanso</div>
              <p className="mt-2 text-sm text-muted-foreground">
                Estás agendando en un horario de descanso. ¿Querés continuar?
              </p>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBreakConfirm(null)}
                  className="h-11 flex-1 rounded-xl bg-white/5 ring-1 ring-white/10 px-4 text-sm text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!breakConfirm) return;
                    const key = `${breakConfirm.employeeId ?? "__none__"}|${toDateKey(breakConfirm.startsAt)}`;
                    setEnabledBreaks((prev) => new Set(prev).add(key));
                    setSlotMenu({
                      employeeId: breakConfirm.employeeId,
                      startsAt: breakConfirm.startsAt,
                      x: breakConfirm.x,
                      y: breakConfirm.y,
                      restricted: false,
                    });
                    setBreakConfirm(null);
                  }}
                  className="h-11 flex-1 rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 text-white font-semibold px-4 text-sm"
                >
                  Continuar
                </button>
              </div>
            </div>
          </div>
          </MobileSafePortal>
        ) : null}

        {/* "El local está cerrado en este rango — ¿habilitar igual a este
          profesional?" — nunca se guarda en silencio un horario especial que
          excede el del negocio; siempre pide esta confirmación primero. */}
        {specialOverrideConfirm && specialEditor ? (
          <MobileSafePortal>
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setSpecialOverrideConfirm(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-[#15161c] ring-1 ring-white/10 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-lg font-semibold">El local está cerrado en ese horario</div>
              <p className="mt-2 text-sm text-muted-foreground">
                {(() => {
                  const emp = data.employees.find((e) => e.id === specialEditor.employeeId);
                  return emp?.full_name ?? emp?.name ?? "Este profesional";
                })()} quedaría
                disponible de {specialOverrideConfirm.day.start} a {specialOverrideConfirm.day.end}, un horario en el
                que el negocio está cerrado (o tiene un horario distinto) ese día. ¿Querés habilitarlo igual?
              </p>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSpecialOverrideConfirm(null)}
                  className="h-11 flex-1 rounded-xl bg-white/5 ring-1 ring-white/10 px-4 text-sm text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!specialOverrideConfirm) return;
                    saveSpecialFromAgenda(specialOverrideConfirm.day, true);
                  }}
                  className="h-11 flex-1 rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 text-white font-semibold px-4 text-sm"
                >
                  Habilitar igual
                </button>
              </div>
            </div>
          </div>
          </MobileSafePortal>
        ) : null}

        {/* Editor de horario especial para (profesional, fecha) — mismo editor que
          Configuración → Equipo → Horario especial (campos compartidos). */}
        {specialEditor ? (
          <SpecialDayEditor
            date={specialEditor.date}
            value={{
              enabled: specialEditor.available,
              start: specialEditor.start,
              end: specialEditor.end,
              breakStart: specialEditor.breakStart || undefined,
              breakEnd: specialEditor.breakEnd || undefined,
            }}
            allowBreak
            closedLabel="No disponible"
            saving={specialEditor.saving}
            professionals={data.employees}
            selectedEmployeeId={specialEditor.employeeId}
            onSelectEmployee={changeSpecialEmployee}
            onBlocks={saveBlocksFromSpecial}
            editBlock={specialEditor.editBlock ?? null}
            checkConflict={(day) =>
              findScheduleConflict(
                day,
                data.appointments.filter(
                  (a) =>
                    a.employee_id === specialEditor.employeeId &&
                    toDateKey(new Date(a.starts_at)) === toDateKey(specialEditor.date) &&
                    a.id !== specialEditor.editBlock?.id,
                ),
              )
            }
            onSave={saveSpecialFromAgenda}
            onCancel={() => setSpecialEditor(null)}
          />
        ) : null}

        <AppointmentDetailDialog
          open={activeDrawer === "detail"}
          onOpenChange={(open) => {
            if (!open) setActiveDrawer(null);
          }}
          appointment={selected}
          now={now}
          employees={memoData.employees}
          clients={memoData.clients}
          services={memoData.services}
          employeeServiceOverrides={memoData.employeeServiceOverrides}
          onEdit={handleEdit}
          onCancel={handleCancel}
          onCobrar={handleCobrar}
          onFicha={handleFicha}
          onViewRecurring={handleViewRecurring}
          onChangeStatus={handleChangeStatus}
          onMarkDeposit={handleMarkDeposit}
          onCancelWithDeposit={handleCancelWithDeposit}
          onCancelWithReview={handleCancelWithReview}
          onNoShowWithDeposit={handleNoShowWithDeposit}
          onDepositChanged={() => data.refresh()}
          onReleaseBlock={handleReleaseBlock}
          senasConfigRaw={senasConfig as unknown as Record<string, any> | null}
        />

        <BlockHoursDialog
          open={activeDrawer === "block"}
          onOpenChange={(open) => {
            if (!open) setActiveDrawer(null);
          }}
          employees={data.employees}
          initialEmployeeId={blockDialog?.employeeId ?? null}
          initialStartsAt={blockDialog?.startsAt ?? cursor}
          initialEndsAt={blockDialog?.endsAt ?? null}
          appointment={blockDialog?.appointment ?? null}
          onSave={saveBlock}
        />
      </div>

      {data.businessId && (
        <AppointmentDialog
          open={activeDrawer === "new" || activeDrawer === "edit"}
          onOpenChange={(open) => {
            if (!open) setActiveDrawer(null);
          }}
          appointment={editing}
          defaultEmployeeId={dlgDefaults.employeeId}
          defaultStartsAt={dlgDefaults.startsAt}
          employees={data.employees}
          services={data.services}
          clients={data.clients}
          businessId={data.businessId}
          createdByName={profile?.full_name}
          createdByRole={profile?.role}
          onSaved={data.refresh}
          schedule={data.schedule}
          employeeSchedules={data.employeeSchedules}
          businessSpecialDates={data.businessSpecialDates}
          employeeSpecialDates={data.employeeSpecialDates}
          employeeServiceOverrides={data.employeeServiceOverrides}
          promotions={data.promotions}
          presentation="premium"
        />
      )}
    </AppShell>
  );
}

type ApptLayout = { lane: number; laneCount: number };

// Drag & drop tuning + helpers (shared by the grid and cards).
// NOTE: drag snapping is NOT a fixed value anymore. It follows the live
// `slotMinutes` selector (20/30/40/45/50/60) via `snapToSlot` inside the grid
// component, anchored to HOUR_START so drops land exactly on the visible cuts.
const fmtHM = (d: Date) =>
  d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
// Tracks the appointment currently being dragged so onDragOver (which cannot
// read dataTransfer for security reasons) knows its duration for the preview.
const draggedApptRef: { current: Appointment | null } = { current: null };
const draggedBreakRef: {
  current: { employeeId: string; startMin: number; endMin: number } | null;
} = { current: null };

function getApptEnd(a: Appointment) {
  if (a.ends_at) return new Date(a.ends_at);
  return new Date(new Date(a.starts_at).getTime() + Number(a.duration_min ?? 30) * 60_000);
}

// Suma la duración total cubierta por una lista de rangos [start, end] en ms,
// fusionando los que se superponen (para no contar dos veces el tramo
// compartido por turnos solapados). Devuelve el total en milisegundos.
function unionRangeMinutes(ranges: { start: number; end: number }[]): number {
  if (ranges.length === 0) return 0;
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  let total = 0;
  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;
  for (let i = 1; i < sorted.length; i++) {
    const r = sorted[i];
    if (r.start <= curEnd) {
      curEnd = Math.max(curEnd, r.end);
    } else {
      total += curEnd - curStart;
      curStart = r.start;
      curEnd = r.end;
    }
  }
  total += curEnd - curStart;
  return total;
}

function computeOverlapLayouts(appts: Appointment[]) {
  const sorted = [...appts].sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at));
  const result = new Map<string, ApptLayout>();
  let group: Appointment[] = [];
  let groupEnd = 0;

  const flush = () => {
    if (!group.length) return;
    const laneEnds: number[] = [];
    const laneById = new Map<string, number>();

    for (const appt of group) {
      const start = +new Date(appt.starts_at);
      let lane = laneEnds.findIndex((end) => end <= start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(0);
      }
      laneEnds[lane] = +getApptEnd(appt);
      laneById.set(appt.id, lane);
    }

    const laneCount = Math.max(1, laneEnds.length);
    for (const appt of group) result.set(appt.id, { lane: laneById.get(appt.id) ?? 0, laneCount });
    group = [];
    groupEnd = 0;
  };

  for (const appt of sorted) {
    const start = +new Date(appt.starts_at);
    const end = +getApptEnd(appt);
    if (!group.length || start < groupEnd) {
      group.push(appt);
      groupEnd = Math.max(groupEnd, end);
    } else {
      flush();
      group = [appt];
      groupEnd = end;
    }
  }
  flush();
  return result;
}

// ---------------------------------------------------------------------------
// Day view: columnas por profesional
// ---------------------------------------------------------------------------

// Todos los descansos del día en minutos (negocio + profesional cuando
// difieren el mismo día — resolveDaySchedule ya los combina en `breaks[]`).
// Antes solo se leía breakStart/breakEnd (el primero de la combinación), lo
// que dejaba sin pintar/bloquear el segundo descanso cuando negocio y
// profesional tenían horarios de descanso distintos ese día.
function breakRangesMin(
  day:
    | { enabled?: boolean; breakStart?: string; breakEnd?: string; breaks?: Array<{ start: string; end: string }> }
    | null
    | undefined,
): { startMin: number; endMin: number }[] {
  if (!day || day.enabled === false) return [];
  const raw =
    day.breaks && day.breaks.length > 0
      ? day.breaks
      : day.breakStart && day.breakEnd
        ? [{ start: day.breakStart, end: day.breakEnd }]
        : [];
  return raw
    .map((b) => ({
      startMin: Math.round(parseScheduleTime(b.start) * 60),
      endMin: Math.round(parseScheduleTime(b.end) * 60),
    }))
    .filter((b) => b.endMin > b.startMin);
}

// Minutos del día → "HH:MM".
function minToHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
const DayView = React.memo(function DayView({
  date,
  data,
  schedule,
  closure,
  profFilterId,
  estadosVisibles = null,
  seFueron = [],
  enabledBreaks,
  onSlotClick,
  onApptClick,
  onChangeStatus,
  onCobrar,
  onBreakClick,
  onLocalOccupancy,
  onAbrirDia,
  climaHoras = null,
}: {
  /** Si se pasa, el aviso de día cerrado ofrece «Abrir este día» (solo esa fecha). */
  onAbrirDia?: () => void;
  date: Date;
  data: ReturnType<typeof useAgendaData>;
  /** Clima por hora (0–23) del día; null = sin datos (no se muestra nada). */
  climaHoras?: Map<number, { icono: string; label: string; temp: number | null }> | null;
  schedule: ReturnType<typeof getScheduleForDate>;
  closure: Closure | null;
  // Solo tiene efecto en mobile (ver isMobileForProfFilter más abajo) — en
  // desktop esta prop se ignora a propósito, siempre se ven todos.
  profFilterId: string | null;
  // Estados elegidos en «Todos» (null = todos). Solo cambia qué turnos se dibujan: la ocupación no cambia.
  estadosVisibles?: string[] | null;
  // Clientes que se fueron ese día: se dibujan solo con el estado «Se fueron» elegido.
  seFueron?: SeFueRegistro[];
  enabledBreaks: Set<string>;
  onSlotClick: (employeeId: string | null, startsAt: Date, event: React.MouseEvent) => void;
  onApptClick: (a: Appointment) => void;
  onChangeStatus: (a: Appointment, s: ApptStatus) => void;
  onCobrar: (a: Appointment) => void;
  onBreakClick: (item: { employeeId: string; startMin: number; endMin: number }) => void;
  // Avisa a la página el % de ocupación de todo el local (null si no hay horario ese día).
  onLocalOccupancy?: (ocupacion: OcupacionLocal | null) => void;
}) {
  const [now, setNow] = React.useState(() => new Date());
  const [hoverTime, setHoverTime] = React.useState<{
    top: number;
    label: string;
  } | null>(null);

  React.useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isClosed = !schedule?.enabled;
  // Día desactivado en Horarios pero con turnos ya cargados: se siguen viendo. La grilla abarca solo las
  // horas de esos turnos y todas las columnas quedan bloqueadas (no se pueden crear turnos nuevos).
  const horasTurnosDiaCerrado = React.useMemo(() => {
    if (!isClosed) return null;
    let desde = Infinity;
    let hasta = -Infinity;
    for (const a of data.appointments) {
      if (a.status === "cancelled") continue;
      const ini = new Date(a.starts_at);
      if (ini.getFullYear() !== date.getFullYear() || ini.getMonth() !== date.getMonth() || ini.getDate() !== date.getDate()) continue;
      const fin = a.ends_at ? new Date(a.ends_at) : new Date(ini.getTime() + 30 * 60_000);
      desde = Math.min(desde, ini.getHours());
      hasta = Math.max(hasta, fin.getHours() + (fin.getMinutes() > 0 ? 1 : 0), ini.getHours() + 1);
    }
    return Number.isFinite(desde) ? { desde, hasta: Math.min(24, hasta) } : null;
  }, [isClosed, data.appointments, date]);
  const verGrillaCerrada = isClosed && horasTurnosDiaCerrado != null;
  const HOUR_START = !isClosed ? (schedule ? Math.floor(parseScheduleTime(schedule.start)) : 0) : horasTurnosDiaCerrado?.desde ?? 0;
  const HOUR_END = !isClosed ? (schedule ? Math.ceil(parseScheduleTime(schedule.end)) : 0) : horasTurnosDiaCerrado?.hasta ?? 0;
  const HOURS = !isClosed || verGrillaCerrada
    ? Array.from({ length: Math.max(0, HOUR_END - HOUR_START) }, (_, i) => HOUR_START + i)
    : [];

  // El rango operable por columna lo resuelve effectiveWindowFor vía
  // resolveDaySchedule (prioridad de horarios + especiales por fecha).

  // Filtro por profesional (Fase 6): exclusivo de mobile — en desktop
  // siempre se ven TODAS las columnas, sin selector ni filtro aplicado
  // (ahí sí entra el scroll horizontal completo de profesionales). Mismo
  // breakpoint que `isMobileViewport` más abajo (max-width: 639px);
  // detección propia acá porque `employees` se arma antes de esa
  // declaración y el filtro NUNCA debe aplicarse en desktop aunque
  // `profFilterId` tenga algo guardado de una sesión mobile anterior.
  const [isMobileForProfFilter, setIsMobileForProfFilter] = React.useState(false);
  React.useEffect(() => {
    const mql = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobileForProfFilter(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  const allEmployees = data.employees.length
    ? data.employees
    : [{ id: "__none__", full_name: "Sin asignar" }];
  const employees =
    isMobileForProfFilter && profFilterId
      ? allEmployees.filter((e) => e.id === profFilterId)
      : allEmployees;

  // ── Alto de fila FIJO. Antes se calculaba para llenar el viewport (achicaba
  //    las filas). Ahora cada bloque mide AGENDA_ROW_PX y, si hay muchas horas,
  //    la grilla scrollea (no se comprime).
  const gridBodyRef = React.useRef<HTMLDivElement>(null);
  // `rowPx` representa 1 hora completa. El selector tipo AgendaPro cambia
  // cada cuánto se dibujan los cortes/casilleros sin deformar la escala de los turnos.
  const rowPx = AGENDA_ROW_PX;
  const [slotMinutes, setSlotMinutes] = React.useState<(typeof AGENDA_SLOT_OPTIONS)[number]>(() => {
    if (typeof window === "undefined") return 60;
    const stored = Number(window.localStorage.getItem(AGENDA_SLOT_STORAGE_KEY));
    return AGENDA_SLOT_OPTIONS.includes(stored as (typeof AGENDA_SLOT_OPTIONS)[number])
      ? (stored as (typeof AGENDA_SLOT_OPTIONS)[number])
      : 60;
  });

  React.useEffect(() => {
    window.localStorage.setItem(AGENDA_SLOT_STORAGE_KEY, String(slotMinutes));
  }, [slotMinutes]);

  // Scroll horizontal de profesionales: detecta si hay más columnas a los
  // lados para mostrar el fade/sombra. Además, con equipos grandes virtualiza
  // columnas: mantiene el mismo ancho real, pero solo renderiza las visibles
  // + un margen. Esto evita la sensación pesada al arrastrar lateralmente con
  // 20, 25 o más profesionales cargados.
  const gridScrollRef = React.useRef<HTMLDivElement>(null);
  const horizontalScrollRafRef = React.useRef<number | null>(null);
  const shouldVirtualizeColumns = employees.length > AGENDA_VIRTUALIZE_AFTER;
  const [scrollEdges, setScrollEdges] = React.useState({ left: false, right: false });
  const [visibleColumnRange, setVisibleColumnRange] = React.useState(() => ({
    start: 0,
    end: Math.min(employees.length, AGENDA_VIRTUALIZE_AFTER + AGENDA_VIRTUAL_OVERSCAN),
  }));

  const updateHorizontalScrollState = React.useCallback(() => {
    const el = gridScrollRef.current;
    if (!el) return;

    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));

    if (!shouldVirtualizeColumns) {
      setVisibleColumnRange((prev) =>
        prev.start === 0 && prev.end === employees.length
          ? prev
          : { start: 0, end: employees.length },
      );
      return;
    }

    const scrollLeftInsideEmployees = Math.max(0, el.scrollLeft - 58);
    const start = Math.max(
      0,
      Math.floor(scrollLeftInsideEmployees / AGENDA_EMPLOYEE_COL_PX) - AGENDA_VIRTUAL_OVERSCAN,
    );
    const end = Math.min(
      employees.length,
      Math.ceil((scrollLeftInsideEmployees + el.clientWidth) / AGENDA_EMPLOYEE_COL_PX) +
        AGENDA_VIRTUAL_OVERSCAN,
    );
    setVisibleColumnRange((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end },
    );
  }, [employees.length, shouldVirtualizeColumns]);

  const onGridScroll = React.useCallback(() => {
    if (horizontalScrollRafRef.current !== null) return;
    horizontalScrollRafRef.current = requestAnimationFrame(() => {
      horizontalScrollRafRef.current = null;
      updateHorizontalScrollState();
    });
  }, [updateHorizontalScrollState]);

  React.useLayoutEffect(() => {
    const raf = requestAnimationFrame(updateHorizontalScrollState);
    window.addEventListener("resize", updateHorizontalScrollState);
    return () => {
      cancelAnimationFrame(raf);
      if (horizontalScrollRafRef.current !== null)
        cancelAnimationFrame(horizontalScrollRafRef.current);
      horizontalScrollRafRef.current = null;
      window.removeEventListener("resize", updateHorizontalScrollState);
    };
  }, [employees.length, rowPx, updateHorizontalScrollState]);

  // En mobile, el alto fijo (AGENDA_HEADER_PX + AGENDA_VISIBLE_ROWS * rowPx)
  // deja la grilla más chica que la pantalla, y la página tiene que scrollear
  // ADEMÁS del scroll interno de la grilla — dos scrolls anidados es lo que en
  // iOS hace que el gesto se "trabe" y haga falta arrastrar varias veces para
  // que el swipe se lo quede la grilla en vez de la página.
  //
  // Un intento anterior le daba a la grilla el alto restante del viewport
  // (vía visualViewport) para que "llenara" la pantalla — pero un max-height
  // nunca puede agrandar una caja más allá de su contenido real, así que ese
  // cálculo no generaba el espacio vacío. El espacio vacío venía de otro
  // lado: al dejar la grilla con su propio scroll interno, la página seguía
  // teniendo su propio scroll por separado, y el contenedor exterior
  // (min-h-dvh en AppShell) se estiraba de más. La solución real es no
  // limitarle el alto a la grilla en mobile: sin max-height, mide EXACTO lo
  // que ocupa su contenido (header + horas configuradas, ni una más), y el
  // único scroll vertical que existe pasa a ser el de la página — sin
  // scrolls anidados, sin espacio de sobra, terminando justo en la última
  // hora configurada. El scroll horizontal (para ver todas las columnas de
  // profesionales) se mantiene igual, ya que solo se limita el eje vertical.
  const [isMobileViewport, setIsMobileViewport] = React.useState(false);

  React.useEffect(() => {
    const mql = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobileViewport(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  // Drag preview ghost (target time range while dragging). Lightweight: only
  // stored in state, no Supabase calls, no grid recompute.
  const [dragPreview, setDragPreview] = React.useState<{
    empId: string;
    top: number;
    height: number;
    label: string;
  } | null>(null);
  React.useEffect(() => {
    const clear = () => {
      draggedApptRef.current = null;
      draggedBreakRef.current = null;
      setDragPreview(null);
    };
    window.addEventListener("dragend", clear);
    return () => window.removeEventListener("dragend", clear);
  }, []);
  const persistMovedBreak = async (args: {
    employeeId: string;
    startMin: number;
    endMin: number;
  }) => {
    if (!data.businessId) {
      toast.error("No se encontró el negocio.");
      return;
    }

    const targetEmpId = args.employeeId === "__none__" ? null : args.employeeId;
    if (!targetEmpId) {
      toast.error("Seleccioná un profesional para mover el descanso.");
      return;
    }

    const day = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      targetEmpId,
      date,
    );

    if (!day || !day.enabled) {
      toast.error("El profesional no trabaja este día.");
      return;
    }

    const openMin = Math.round(parseScheduleTime(day.start) * 60);
    const closeMin = Math.round(parseScheduleTime(day.end) * 60);
    if (args.startMin < openMin || args.endMin > closeMin) {
      toast.error("El descanso debe quedar dentro del horario del profesional.");
      return;
    }

    const newStart = new Date(date);
    newStart.setHours(Math.floor(args.startMin / 60), args.startMin % 60, 0, 0);
    if (isPastSlot(newStart)) {
      toast.error("No podés mover un descanso a un horario que ya pasó.");
      return;
    }

    const newEnd = new Date(date);
    newEnd.setHours(Math.floor(args.endMin / 60), args.endMin % 60, 0, 0);

    const conflict = data.appointments.find((o) => {
      if (o.status === "cancelled" || o.status === "no_show") return false; // no ocupan el horario
      if (o.employee_id !== targetEmpId) return false;
      const oStart = new Date(o.starts_at);
      const oEnd = getApptEnd(o);
      return oStart < newEnd && oEnd > newStart;
    });

    if (conflict) {
      const t = new Date(conflict.starts_at).toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
      });
      toast.error(
        conflict.status === "blocked"
          ? `Horario bloqueado (${t}).`
          : `Profesional ocupado: ya tiene un turno a las ${t}${conflict.client_name ? ` · ${conflict.client_name}` : ""}.`,
      );
      return;
    }

    try {
      const { data: row, error: readError } = await supabase
        .from("business_settings")
        .select("schedule")
        .eq("business_id", data.businessId)
        .maybeSingle();

      if (readError) throw readError;

      const sched = (row?.schedule ?? {}) as Record<string, any>;
      const empSpecial = (sched._employeeSpecialDates ?? {}) as Record<
        string,
        Record<string, unknown>
      >;
      const forEmp = (empSpecial[targetEmpId] ?? {}) as Record<string, unknown>;
      const key = toDateKey(date);

      // No spreadear `day` (el día RESUELTO/intersectado negocio∩profesional,
      // que puede traer start/end ya recortados y un `breaks[]` residual de
      // dos entradas) — reconstruir con el horario PROPIO del profesional
      // como base, igual que buildSpecialEditorState/openSpecialFromBreak.
      const empOwn = resolveSingleDay(
        data.employeeSchedules[targetEmpId] ?? null,
        data.employeeSpecialDates?.[targetEmpId] ?? {},
        date,
      );
      const bizOwn = resolveSingleDay(data.schedule, data.businessSpecialDates ?? {}, date);
      const base = empOwn ?? bizOwn ?? day;

      const nextDay: DaySchedule = {
        enabled: true,
        start: base.start,
        end: base.end,
        breakStart: minToHHMM(args.startMin),
        breakEnd: minToHHMM(args.endMin),
      };

      const nextSchedule = {
        ...sched,
        _employeeSpecialDates: {
          ...empSpecial,
          [targetEmpId]: {
            ...forEmp,
            [key]: nextDay,
          },
        },
      };

      const { error } = await supabase.from("business_settings").upsert(
        { business_id: data.businessId, schedule: nextSchedule },
        { onConflict: "business_id" },
      );

      if (error) throw error;

      data.refresh();
      toast.success("Descanso movido");
    } catch (ex) {
      toast.error(`Error al guardar: ${(ex as Error).message}`);
    }
  };

  // Snap a raw minute-of-day to the interval chosen in the slot selector.
  // Anchored to HOUR_START (the same anchor the grid lines use) so the result
  // always lands on a visible cut — this matters for 40/45/50, which don't
  // divide 60. For 20/30/60 it's identical to a midnight-anchored snap.
  const snapToSlot = React.useCallback(
    (rawMin: number) => {
      const base = HOUR_START * 60;
      return base + Math.round((rawMin - base) / slotMinutes) * slotMinutes;
    },
    [HOUR_START, slotMinutes],
  );

  // Drop is handled at the COLUMN level (not per hour-cell) so it works whether
  // you release over an empty slot or on top of another card. The minute is
  // derived from the cursor's Y within the column, snapped to the active
  // `slotMinutes` selector via snapToSlot.
  const handleDrop = async (e: React.DragEvent, empId: string) => {
    e.preventDefault();
    setDragPreview(null);

    const breakDrag = draggedBreakRef.current;
    const droppedEmpId = empId === "__none__" ? null : empId;
    if (breakDrag) {
      draggedBreakRef.current = null;
      draggedApptRef.current = null;

      if (!droppedEmpId || droppedEmpId !== breakDrag.employeeId) {
        toast.error("El descanso solo se puede mover dentro del mismo profesional.");
        return;
      }

      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const y = e.clientY - rect.top;
      const rawMin = HOUR_START * 60 + (rowPx > 0 ? (y / rowPx) * 60 : 0);
      const dur = breakDrag.endMin - breakDrag.startMin;
      const { openMin, closeMin } = effectiveWindowFor(empId);
      const maxStart = closeMin - dur;
      const snappedMin = Math.max(
        openMin,
        Math.min(maxStart, snapToSlot(rawMin)),
      );

      await persistMovedBreak({
        employeeId: breakDrag.employeeId,
        startMin: snappedMin,
        endMin: snappedMin + dur,
      });
      return;
    }

    const apptId = e.dataTransfer.getData("apptId") || draggedApptRef.current?.id || "";
    draggedApptRef.current = null;
    if (!apptId) return;
    const appt = data.appointments.find((a) => a.id === apptId);
    if (!appt) return;
    // Un turno pasado no se puede mover/reprogramar (sin aviso).
    if (appt.status !== "blocked" && isPastAppointment(appt)) {
      return;
    }
    if (appt.status === "charged") {
      toast.error("Los turnos cobrados no se pueden mover.");
      return;
    }
    if (isClosed) {
      toast.error("Negocio cerrado este día.");
      return;
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = e.clientY - rect.top;
    const rawMin = HOUR_START * 60 + (rowPx > 0 ? (y / rowPx) * 60 : 0);
    const dur = Number(appt.duration_min ?? 30);
    // Keep the appointment inside the grid; checkSchedule validates real hours.
    const maxStart = HOUR_END * 60 - dur;
    const snappedMin = Math.max(
      HOUR_START * 60,
      Math.min(maxStart, snapToSlot(rawMin)),
    );

    const newStart = new Date(date);
    newStart.setHours(Math.floor(snappedMin / 60), snappedMin % 60, 0, 0);
    const newEnd = new Date(newStart.getTime() + dur * 60000);
    const targetEmpId = empId === "__none__" ? null : empId;

    // No se puede reprogramar hacia el pasado.
    if (isPastSlot(newStart)) {
      toast.error(PAST_SLOT_MESSAGE);
      return;
    }

    // 1) Horario disponible del profesional destino (prioridad de horarios).
    const dropDay = resolveDaySchedule(
      data.schedule,
      data.employeeSchedules ?? {},
      data.businessSpecialDates ?? {},
      data.employeeSpecialDates ?? {},
      targetEmpId,
      newStart,
    );
    const schedErr = checkDaySchedule(dropDay, newStart, dur);
    if (schedErr) {
      toast.error(schedErr);
      return;
    }

    // 2) Real-range overlap against the SAME in-memory data the grid shows, in
    //    the SAME column. Consistent by construction: if the slot looks free,
    //    the move is allowed. Touching endpoints (11:30 end vs 11:30 start) are OK.
    const conflict = data.appointments.find((o) => {
      if (o.id === apptId) return false; // never compare against itself
      if (o.status === "cancelled" || o.status === "no_show") return false; // cancelled / no_show don't occupy
      const sameColumn = targetEmpId ? o.employee_id === targetEmpId : !o.employee_id;
      if (!sameColumn) return false;
      const oStart = new Date(o.starts_at);
      const oEnd = getApptEnd(o);
      return oStart < newEnd && oEnd > newStart;
    });
    if (conflict) {
      const t = new Date(conflict.starts_at).toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
      });
      toast.error(
        conflict.status === "blocked"
          ? `Horario bloqueado (${t}).`
          : `Profesional ocupado: ya tiene un turno a las ${t}${conflict.client_name ? ` · ${conflict.client_name}` : ""}.`,
      );
      return;
    }

    // 3) Persist
    try {
      const { error } = await supabase
        .from("appointments")
        .update({
          starts_at: newStart.toISOString(),
          ends_at: newEnd.toISOString(),
          employee_id: targetEmpId,
        })
        .eq("id", apptId);
      if (error) throw new Error(error.message);
      data.refresh();
      toast.success("Turno movido");
      const moved = data.appointments.find((x) => x.id === apptId);
      if (moved && moved.status !== "blocked") {
        void notifyRescheduleEmail(apptId, moved.business_id, moved.starts_at, newStart.toISOString());
      }
    } catch (ex) {
      toast.error(`Error al guardar: ${(ex as Error).message}`);
    }
  };

  const dayAppts = React.useMemo(
    () =>
      data.appointments.filter((a) => {
        const d = new Date(a.starts_at);
        return (
          d.getFullYear() === date.getFullYear() &&
          d.getMonth() === date.getMonth() &&
          d.getDate() === date.getDate() &&
          a.status !== "cancelled"
        );
      }),
    [data.appointments, date],
  );
  // Día cerrado: los turnos y bloqueos ya cargados se siguen viendo en la
  // grilla (el cierre solo agrega el aviso y la capa rayada).
  const visibleDayAppts = dayAppts;
  // Lo que se dibuja: los turnos de siempre y, según el estado elegido arriba, también los cancelados de ese
  // día o los clientes que se fueron. No cambia la ocupación (que usa visibleDayAppts).
  const elegidoEstado = estadosVisibles?.[0] ?? null;
  const turnosParaDibujar = React.useMemo(() => {
    if (elegidoEstado === "cancelled") {
      const cancelados = data.appointments.filter((a) => {
        const d = new Date(a.starts_at);
        return a.status === "cancelled" && d.getFullYear() === date.getFullYear() && d.getMonth() === date.getMonth() && d.getDate() === date.getDate();
      });
      return [...visibleDayAppts, ...cancelados];
    }
    if (elegidoEstado === "se_fueron") {
      const nombres = new Map(data.employees.map((x) => [x.id, (x.full_name ?? "").trim()]));
      return [...visibleDayAppts, ...seFueronComoTurnos(seFueron, employees.find((x) => x.id !== "__none__")?.id ?? null, (id) => nombres.get(id) ?? "")];
    }
    return visibleDayAppts;
  }, [visibleDayAppts, elegidoEstado, data.appointments, data.employees, date, seFueron, employees]);
  // Precompute each column's appointments + overlap layout once per data/day,
  // so dragging (which only updates dragPreview state) never recomputes this.
  const columnRender = React.useMemo(
    () =>
      employees.map((e) => {
        const columnAppts = turnosParaDibujar.filter(
          (a) =>
            (e.id === "__none__" ? !a.employee_id : a.employee_id === e.id) &&
            (!estadosVisibles || grupoEstado(a) === "blocked" || estadosVisibles.includes(grupoEstado(a))),
        );
        return { e, columnAppts, layouts: computeOverlapLayouts(columnAppts) };
      }),
    [employees, turnosParaDibujar, estadosVisibles],
  );
  const isToday = startOfDay(now).getTime() === startOfDay(date).getTime();
  const nowHour = now.getHours() + now.getMinutes() / 60;
  const showNowLine = isToday && !isClosed && nowHour >= HOUR_START && nowHour <= HOUR_END;
  const nowLineTop = (nowHour - HOUR_START) * rowPx;
  const timeSlots = React.useMemo(() => {
    const startMin = HOUR_START * 60;
    const endMin = HOUR_END * 60;
    const slots: number[] = [];
    for (let min = startMin; min < endMin; min += slotMinutes) slots.push(min);
    return slots;
  }, [HOUR_START, HOUR_END, slotMinutes]);
  const slotHeightPx = (slotMinutes / 60) * rowPx;

  // Reuse the same snap math as the drop, off the cursor Y within the column.
  const previewFromColumn = (col: HTMLElement, clientY: number, empId: string) => {
    const appt = draggedApptRef.current;
    const br = draggedBreakRef.current;
    if (!appt && !br) return;

    const durMin = br ? br.endMin - br.startMin : Number(appt?.duration_min ?? 30);
    const rect = col.getBoundingClientRect();
    const y = clientY - rect.top;
    const rawMin = HOUR_START * 60 + (rowPx > 0 ? (y / rowPx) * 60 : 0);

    const bounds = br && br.employeeId === empId ? effectiveWindowFor(empId) : null;
    const minStart = bounds ? bounds.openMin : HOUR_START * 60;
    const maxStart = (bounds ? bounds.closeMin : HOUR_END * 60) - durMin;

    const snappedMin = Math.max(
      minStart,
      Math.min(maxStart, snapToSlot(rawMin)),
    );
    const top = (snappedMin / 60 - HOUR_START) * rowPx;
    const height = Math.max((durMin / 60) * rowPx, 18);
    const s = new Date(date);
    s.setHours(Math.floor(snappedMin / 60), snappedMin % 60, 0, 0);
    const label = `${br ? "Descanso · " : ""}${fmtHM(s)} - ${fmtHM(new Date(s.getTime() + durMin * 60000))}`;
    setDragPreview((prev) =>
      prev && prev.empId === empId && prev.top === top && prev.label === label
        ? prev
        : { empId, top, height, label },
    );
  };

  const renderedColumns = shouldVirtualizeColumns
    ? columnRender.slice(visibleColumnRange.start, visibleColumnRange.end)
    : columnRender;
  const leftVirtualSpacer = shouldVirtualizeColumns
    ? visibleColumnRange.start * AGENDA_EMPLOYEE_COL_PX
    : 0;
  const rightVirtualSpacer = shouldVirtualizeColumns
    ? Math.max(0, (employees.length - visibleColumnRange.end) * AGENDA_EMPLOYEE_COL_PX)
    : 0;
  const gridTemplateColumns = shouldVirtualizeColumns
    ? `58px ${leftVirtualSpacer}px repeat(${renderedColumns.length}, ${AGENDA_EMPLOYEE_COL_PX}px) ${rightVirtualSpacer}px`
    : `58px repeat(${employees.length}, minmax(160px,1fr))`;
  const gridWidth = shouldVirtualizeColumns
    ? 58 + employees.length * AGENDA_EMPLOYEE_COL_PX
    : undefined;
  const gridBodyHeight = Math.max(0, HOUR_END - HOUR_START) * rowPx;

  const updateHoverTimeFromColumn = React.useCallback(
    (col: HTMLElement, clientY: number) => {
      if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) return;

      const rect = col.getBoundingClientRect();
      const y = Math.max(0, Math.min(gridBodyHeight, clientY - rect.top));

      const startMin = HOUR_START * 60;
      const endMin = HOUR_END * 60;

      // El hover usa EXACTAMENTE el mismo paso visual que la columna izquierda.
      // Si la agenda está en 50 min, salta 11:00 → 11:50 → 12:40.
      // Si está en 30 min, salta 11:00 → 11:30 → 12:00.
      const slotIndex = Math.max(
        0,
        Math.min(
          Math.max(0, timeSlots.length - 1),
          Math.round(y / Math.max(1, slotHeightPx)),
        ),
      );

      const snappedMin = Math.max(
        startMin,
        Math.min(endMin, startMin + slotIndex * slotMinutes),
      );

      // Misma fórmula de render que usan los slots:
      // índice de slot * alto de slot. Así queda alineado al píxel.
      const top = slotIndex * slotHeightPx;
      const label = minToHHMM(snappedMin);

      setHoverTime((prev) =>
        prev && prev.top === top && prev.label === label ? prev : { top, label },
      );
    },
    [HOUR_START, HOUR_END, slotMinutes, slotHeightPx, gridBodyHeight, timeSlots.length],
  );

  const clearHoverTime = React.useCallback(() => {
    setHoverTime(null);
  }, []);

  // Franjas bloqueadas (fuera de hora) dentro del rango visible, para una
  // ventana laboral [openMin, closeMin]. Hoy todas las columnas usan el horario
  // del negocio; cuando exista horario por profesional, basta pasar acá su
  // ventana efectiva (intersección con la del negocio) por columna.
  const blockedSegmentsFor = React.useCallback(
    (openMin: number, closeMin: number, breaks: { startMin: number; endMin: number }[] = []) => {
      const gridStart = HOUR_START * 60;
      const gridEnd = HOUR_END * 60;
      const segs: { top: number; height: number }[] = [];
      const push = (aMin: number, bMin: number) => {
        const a = Math.max(gridStart, aMin);
        const b = Math.min(gridEnd, bMin);
        if (b > a)
          segs.push({ top: (a / 60 - HOUR_START) * rowPx, height: ((b - a) / 60) * rowPx });
      };
      push(gridStart, openMin); // antes de abrir
      push(closeMin, gridEnd); // después de cerrar
      // Descansos: bloqueados dentro de la ventana operable (recortados a ella
      // para no duplicar las bandas de apertura/cierre).
      for (const br of breaks) {
        push(Math.max(br.startMin, openMin), Math.min(br.endMin, closeMin));
      }
      return segs;
    },
    [HOUR_START, HOUR_END, rowPx],
  );
  // Ventana operable EFECTIVA de una columna: intersección del horario del
  // negocio con el horario individual del profesional (si tiene configurado).
  // Si el profesional no trabaja ese día, la ventana queda vacía → toda la
  // columna bloqueada. Sin horario propio ("__none__" o no configurado) usa el
  // horario del negocio.
  // Ventana operable EFECTIVA de una columna, resolviendo la prioridad de
  // horarios (especial profesional → normal profesional → especial negocio →
  // normal negocio). Devuelve también los descansos a bloquear.
  const effectiveWindowFor = React.useCallback(
    (empId: string) => {
      const day = resolveDaySchedule(
        data.schedule,
        data.employeeSchedules ?? {},
        data.businessSpecialDates ?? {},
        data.employeeSpecialDates ?? {},
        empId === "__none__" ? null : empId,
        date,
      );
      if (!day || !day.enabled) {
        // No atiende este día (libre / cerrado) → columna entera bloqueada.
        return { openMin: HOUR_START * 60, closeMin: HOUR_START * 60, breaks: [] };
      }
      const breakKey = `${empId}|${toDateKey(date)}`;
      const breaks = enabledBreaks.has(breakKey) ? [] : breakRangesMin(day);
      return {
        openMin: Math.round(parseScheduleTime(day.start) * 60),
        closeMin: Math.round(parseScheduleTime(day.end) * 60),
        breaks,
      };
    },
    [
      data.schedule,
      data.employeeSchedules,
      data.businessSpecialDates,
      data.employeeSpecialDates,
      date,
      HOUR_START,
      enabledBreaks,
    ],
  );

  // Minutos de servicios atendidos y cobrados hoy por profesional (con turno o por orden de llegada).
  const servedMinutes = useServedMinutesByEmployee(
    data.businessId,
    data.activeBranchId,
    toDateKey(date),
    data.services as Array<{ name: string; duration_min?: number | null }>,
    data.appointments as never,
  );

  // Ocupación de TODO el local en dos medidas (ver src/lib/ocupacion.ts): agendada (tiempo reservado, incluidos los
  // que no asistieron; los cancelados liberan el horario) y atendida (servicios cobrados). Ambas sobre el horario
  // disponible sin descansos ni bloqueos, de los profesionales que se están viendo (respeta el filtro), con el tope
  // de 100% por profesional antes de sumar.
  const localOccupancyPct = React.useMemo(() => {
    if (closure) return null;
    const filas = [];
    for (const emp of employees) {
      const win = effectiveWindowFor(emp.id);
      const working = win.closeMin - win.openMin;
      if (working <= 0) continue;
      const breakMin = win.breaks.reduce((sum, b) => sum + Math.max(0, b.endMin - b.startMin), 0);
      const mine = visibleDayAppts.filter((a) => a.employee_id === emp.id);
      const range = (a: Appointment) => ({ start: new Date(a.starts_at).getTime(), end: getApptEnd(a).getTime() });
      const blocked = unionRangeMinutes(mine.filter((a) => a.status === "blocked").map(range)) / 60_000;
      const busy =
        unionRangeMinutes(
          mine.filter((a) => a.status === "pending" || a.status === "confirmed" || a.status === "completed" || a.status === "charged" || a.status === "no_show").map(range),
        ) / 60_000;
      filas.push({
        disponible: Math.max(0, working - breakMin - blocked),
        agendado: busy,
        atendido: servedMinutes.data?.get(emp.id) ?? 0,
      });
    }
    const r = ocupacionLocal(filas);
    return r.agendada == null ? null : r;
  }, [closure, employees, effectiveWindowFor, visibleDayAppts, servedMinutes.data]);
  React.useEffect(() => {
    onLocalOccupancy?.(localOccupancyPct);
  }, [localOccupancyPct, onLocalOccupancy]);

  // Día cerrado (Fase 5): la grilla sigue mostrándose normal (horarios,
  // profesionales, descansos, turnos existentes) — esto es solo un aviso
  // arriba + una capa sutil sobre la grilla, nunca la reemplaza. Turnos ya
  // agendados antes del cierre nunca se cancelan ni se ocultan solos.
  const closureBanner = closure ? (
    <div className="mb-2 rounded-2xl bg-rose-500/10 ring-1 ring-rose-400/25 px-4 py-3 flex flex-wrap items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
        <CalendarOff className="h-4.5 w-4.5" />
      </span>
      <div className="min-w-0">
        <div className="text-sm font-bold tracking-wide text-rose-200">CERRADO</div>
        <div className="text-xs text-rose-200/70">{closure.reason?.trim() || "Día cerrado"}</div>
      </div>
    </div>
  ) : null;

  if (isClosed && !verGrillaCerrada) {
    return (
      <>
        {closureBanner}
        <section className="glass rounded-2xl p-8 min-h-[360px] grid place-items-center text-center">
          <div>
            <div className="text-sm font-semibold">Negocio cerrado este día</div>
            <div className="text-xs text-muted-foreground mt-1">
              Este día está desactivado en Configuración &gt; Horarios.
            </div>
            {onAbrirDia && (
              <button type="button" onClick={onAbrirDia} className="mt-4 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 py-2.5 text-sm font-semibold text-background">
                Abrir este día
              </button>
            )}
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {closureBanner}
      {verGrillaCerrada && (
        <div className="mb-2 rounded-2xl bg-white/[0.04] px-4 py-2.5 text-xs text-muted-foreground ring-1 ring-white/10">
          Negocio cerrado este día: se muestran los turnos que ya estaban cargados.
        </div>
      )}
      <section className="agenda-grilla rounded-2xl p-2 sm:p-3 relative border border-white/10 shadow-[0_18px_60px_-34px_rgba(0,0,0,0.95)]" style={{ background: "radial-gradient(120% 55% at 100% 0%, rgba(79,125,255,0.17), transparent 62%), radial-gradient(110% 50% at 0% 100%, rgba(139,92,246,0.15), transparent 65%), #111323" }}>
      {closure && (
        <div
          className="pointer-events-none absolute inset-0 z-0 rounded-2xl"
          style={{
            background:
              "repeating-linear-gradient(135deg, oklch(0.55 0.22 25 / 0.05) 0px, oklch(0.55 0.22 25 / 0.05) 10px, transparent 10px, transparent 20px)",
          }}
        />
      )}
      <div
        ref={gridScrollRef}
        onScroll={onGridScroll}
        className="relative z-[1] overflow-auto agenda-hscroll"
        style={{
          // En mobile no se limita el alto: la grilla mide exactamente su
          // contenido (header + horas configuradas) y el scroll vertical lo
          // maneja la página. En desktop/tablet se mantiene la ventana fija
          // de AGENDA_VISIBLE_ROWS con su propio scroll interno.
          maxHeight: isMobileViewport ? undefined : AGENDA_HEADER_PX + AGENDA_VISIBLE_ROWS * AGENDA_WINDOW_ROW_PX,
          // En el celular la grilla solo se desliza de costado: si también fuera desplazable en vertical, iPhone puede
          // quedarse con el gesto y la página no se mueve.
          overflowY: isMobileViewport ? "hidden" : undefined,
        }}
      >
        <div
          // Un solo profesional visible (filtro por profesional en mobile, o
          // un negocio de un solo barbero) — la grilla ocupa el ancho
          // disponible entero, sin el min-width pensado para varias columnas
          // (que generaba scroll horizontal y espacio vacío a la derecha con
          // una sola columna).
          className={cn("grid", employees.length > 1 ? "min-w-[860px]" : "min-w-full")}
          style={{
            gridTemplateColumns,
            width: gridWidth,
            // Safe-area real del dispositivo únicamente — nada de padding
            // extra inventado, que es lo que dejaba espacio vacío después
            // del último horario.
            paddingBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          <div
            className={cn(
              "sticky left-0 z-40 bg-[#111323] border-b border-r border-white/10 px-1.5 flex items-center justify-center",
              !isMobileViewport && "top-0",
            )}
            style={{ height: AGENDA_HEADER_PX }}
          >
            <SlotScaleSelect value={slotMinutes} onChange={setSlotMinutes} />
          </div>
          {shouldVirtualizeColumns && <div aria-hidden="true" />}
          {renderedColumns.map(({ e }) => {
            // % de ocupación del día: minutos ocupados por turnos válidos
            // (por confirmar/confirmado/completado/cobrado/no asistió: el horario
            // estaba reservado aunque el cliente no viniera) sobre minutos
            // disponibles reales (horario laboral menos descansos y menos
            // bloqueos de horario — un bloqueo resta del disponible, no
            // cuenta como "ocupado"). Los cancelados liberan el horario: no
            // restan ni ocupan.
            const empDayAppts = visibleDayAppts.filter((a) => a.employee_id === e.id);
            const dayWindow = effectiveWindowFor(e.id);
            const workingMinutes = dayWindow.closeMin - dayWindow.openMin;
            const breakMinutes = dayWindow.breaks.reduce(
              (sum, b) => sum + Math.max(0, b.endMin - b.startMin),
              0,
            );
            // Unión de rangos (no suma naive): dos turnos superpuestos para
            // el mismo profesional no deben contar el minuto compartido dos
            // veces, o el % de ocupación queda inflado por encima de lo real
            // (podía llegar a "100% ocupado" con huecos reales en el día).
            const apptRange = (a: Appointment) => ({
              start: new Date(a.starts_at).getTime(),
              end: getApptEnd(a).getTime(),
            });
            const blockedMinutes =
              unionRangeMinutes(empDayAppts.filter((a) => a.status === "blocked").map(apptRange)) / 60_000;
            const occupiedMinutes =
              unionRangeMinutes(
                empDayAppts
                  .filter(
                    (a) =>
                      a.status === "pending" ||
                      a.status === "confirmed" ||
                      a.status === "completed" ||
                      a.status === "charged" ||
                      a.status === "no_show",
                  )
                  .map(apptRange),
              ) / 60_000;
            const hasSchedule = workingMinutes > 0;
            const availableMinutes = Math.max(0, workingMinutes - breakMinutes - blockedMinutes);
            const occupancyPct = !hasSchedule
              ? null
              : availableMinutes > 0
                ? Math.min(100, Math.round((occupiedMinutes / availableMinutes) * 100))
                : occupiedMinutes > 0
                  ? 100
                  : 0;
            // Ocupación atendida del profesional: servicios cobrados hoy (con o sin turno) sobre su horario disponible, con
            // tope de 100%.
            const servedMin = servedMinutes.data?.get(e.id) ?? 0;
            const atendidaPct = !hasSchedule
              ? null
              : availableMinutes > 0
                ? Math.min(100, Math.round((servedMin / availableMinutes) * 100))
                : servedMin > 0
                  ? 100
                  : 0;
            const initials = (e.full_name || e.name || "?")
              .split(/\s+/)
              .map((s) => s[0])
              .slice(0, 2)
              .join("")
              .toUpperCase();
            return (
              <div
                key={e.id}
                className={cn(
                  "z-20 px-2.5 border-l border-b border-white/10 bg-[#111323] flex items-center gap-2",
                  !isMobileViewport && "sticky top-0",
                )}
                style={{ height: AGENDA_HEADER_PX }}
              >
                {e.avatar_url ? (
                  <img
                    src={e.avatar_url}
                    alt={e.full_name ?? ""}
                    className="h-10 w-10 rounded-full object-cover ring-1 ring-white/15 shrink-0"
                  />
                ) : (
                  <div
                    className="h-10 w-10 rounded-full grid place-items-center text-xs font-semibold text-white ring-1 ring-white/15 shrink-0"
                    style={{
                      background:
                        "linear-gradient(135deg, oklch(0.7 0.22 245), oklch(0.65 0.27 305))",
                    }}
                  >
                    {initials || "?"}
                  </div>
                )}
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-[15px] font-semibold truncate leading-none">
                    {e.full_name ?? e.name}
                  </div>
                  {occupancyPct === null ? (
                    <div className="mt-1 text-xs leading-none text-muted-foreground">Sin horario</div>
                  ) : (
                    <div className="mt-1.5 space-y-1">
                      {/* Solo la ocupación agendada: la atendida se ve en el Asesor IA. */}
                      {(
                        [
                          ["Ocupación", occupancyPct],
                        ] as const
                      ).map(([nombre, valor]) => (
                        <div key={nombre}>
                          <div className="flex items-center justify-between text-[10px] leading-none text-muted-foreground">
                            <span>{nombre}</span>
                            <span className="font-semibold tabular-nums text-white/80">{valor}%</span>
                          </div>
                          <div className="mt-0.5 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full transition-[width] duration-500"
                              style={{ width: `${valor}%`, background: occupancyColor(valor).fill, boxShadow: `0 0 6px ${occupancyColor(valor).glow}` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {shouldVirtualizeColumns && <div aria-hidden="true" />}

          <div
            ref={gridBodyRef}
            className="relative sticky left-0 z-30 bg-[#111323] border-r border-white/15 shadow-[2px_0_8px_rgba(0,0,0,0.35)]"
          >
            {timeSlots.map((min, i) => {
              // Clima de la hora en que cae cada horario, en todos los horarios.
              const h = Math.floor(min / 60);
              const paso = i > 0 ? min - timeSlots[i - 1] : (timeSlots[1] ?? min + 60) - min;
              const clima = climaHoras ? climaHoras.get(h) : undefined;
              return (
                <div
                  key={min}
                  className="text-[11px] font-medium text-foreground/70 pr-2.5 pt-1 text-right select-none border-t border-white/[0.04]"
                  style={{ height: slotHeightPx }}
                >
                  {/* Horarios bajos: solo el ícono, en la misma línea que la hora (la temperatura queda en el título). */}
                  {clima && slotHeightPx < 40 && clima.icono ? (
                    <span className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                      <span>{minToHHMM(min)}</span>
                      <span className="clima-hora text-[11px] leading-none" title={clima.temp != null ? `${clima.label} · ${Math.round(clima.temp)}°` : clima.label}>
                        {clima.icono}
                      </span>
                    </span>
                  ) : (
                    <span>{minToHHMM(min)}</span>
                  )}
                  {clima && slotHeightPx >= 40 && (
                    <span className={cn("clima-hora flex items-center justify-end gap-0.5 leading-none", paso >= 40 && slotHeightPx >= 58 ? "ml-auto mt-1 w-fit flex-col items-center gap-1" : "mt-0.5")} title={clima.label}>
                      {clima.icono && <span className="text-sm leading-none">{clima.icono}</span>}
                      {clima.temp != null && <span className="text-[10px] tabular-nums text-foreground/60">{Math.round(clima.temp)}°</span>}
                    </span>
                  )}
                </div>
              );
            })}
            {hoverTime && (
              <div
                className="pointer-events-none absolute right-1 z-50 rounded-full border border-violet-300/25 bg-[#111323]/95 px-2 py-0.5 text-[11px] font-bold tabular-nums text-violet-100 shadow-[0_0_24px_rgba(139,92,246,0.24)]"
                style={{ top: hoverTime.top + 4 }}
              >
                {hoverTime.label}
              </div>
            )}
          </div>

          {shouldVirtualizeColumns && <div aria-hidden="true" style={{ height: gridBodyHeight }} />}

          {renderedColumns.map(({ e, columnAppts, layouts }) => {
            // Ventana operable de ESTA columna (horario del profesional, o del
            // local como fallback). Fuera de hora = franja rayada; el descanso
            // se muestra como un bloque "DESCANSO" propio.
            const {
              openMin: colOpenMin,
              closeMin: colCloseMin,
              breaks: colBreaks,
            } = effectiveWindowFor(e.id);
            const oohSegments = blockedSegmentsFor(colOpenMin, colCloseMin);
            const gridStartMin = HOUR_START * 60;
            const gridEndMin = HOUR_END * 60;
            const breakBlocks = colBreaks
              .map((br) => {
                const a = Math.max(br.startMin, gridStartMin, colOpenMin);
                const b = Math.min(br.endMin, gridEndMin, colCloseMin);
                if (b <= a) return null;
                return {
                  top: (a / 60 - HOUR_START) * rowPx,
                  height: ((b - a) / 60) * rowPx,
                  label: `${minToHHMM(br.startMin)} - ${minToHHMM(br.endMin)}`,
                  startMin: br.startMin,
                  endMin: br.endMin,
                };
              })
              .filter(
                (x): x is {
                  top: number;
                  height: number;
                  label: string;
                  startMin: number;
                  endMin: number;
                } => x !== null,
              );
            return (
              <div
                key={e.id}
                className="relative border-l border-white/[0.055] bg-white/[0.006]"
                onMouseMove={(ev) =>
                  updateHoverTimeFromColumn(ev.currentTarget as HTMLElement, ev.clientY)
                }
                onMouseLeave={clearHoverTime}
                onDragOver={(ev) => {
                  ev.preventDefault();
                  ev.dataTransfer.dropEffect = "move";
                  previewFromColumn(ev.currentTarget as HTMLElement, ev.clientY, e.id);
                  updateHoverTimeFromColumn(ev.currentTarget as HTMLElement, ev.clientY);
                }}
                onDrop={(ev) => handleDrop(ev, e.id)}
              >
                {timeSlots.map((min) => {
                  // Una celda queda bloqueada si cae fuera de la ventana efectiva
                  // (negocio o profesional) o si toca un descanso configurado.
                  const cellStart = min;
                  const cellEnd = min + slotMinutes;
                  const cellBlocked =
                    cellEnd <= colOpenMin ||
                    cellStart >= colCloseMin ||
                    colBreaks.some((br) => cellStart < br.endMin && cellEnd > br.startMin);
                  return (
                    <div
                      key={min}
                      className={cn(
                        "border-t border-white/[0.055] bg-white/[0.012] transition-colors",
                        cellBlocked ? "cursor-not-allowed" : "hover:bg-white/[0.035] cursor-pointer",
                      )}
                      style={{ height: slotHeightPx }}
                      onClick={(event) => {
                        const dt = new Date(date);
                        dt.setHours(Math.floor(min / 60), min % 60, 0, 0);
                        onSlotClick(e.id === "__none__" ? null : e.id, dt, event);
                      }}
                    />
                  );
                })}

                {/* Fuera del horario (profesional o local): franja rayada,
                  visible pero no operable. Los turnos previos se pintan encima.
                  pointer-events-none para no romper el drag. */}
                {oohSegments.map((seg, i) => (
                  <div
                    key={`ooh-${i}`}
                    aria-hidden="true"
                    className="ooh-rayado pointer-events-none absolute inset-x-0"
                    style={{
                      top: seg.top,
                      height: seg.height,
                    }}
                  />
                ))}

                {/* Descanso: bloque real "DESCANSO". Ahora se puede tocar y arrastrar
                    igual que un turno, pero solo dentro del mismo profesional. */}
                {breakBlocks.map((b, i) => (
                  <div
                    key={`break-${i}`}
                    draggable
                    onDragStart={(ev) => {
                      ev.dataTransfer.setData("breakMove", `${e.id}:${b.startMin}:${b.endMin}`);
                      ev.dataTransfer.effectAllowed = "move";
                      draggedBreakRef.current = {
                        employeeId: e.id === "__none__" ? "__none__" : e.id,
                        startMin: b.startMin,
                        endMin: b.endMin,
                      };
                    }}
                    onDragEnd={() => {
                      draggedBreakRef.current = null;
                      setDragPreview(null);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onBreakClick({ employeeId: e.id, startMin: b.startMin, endMin: b.endMin });
                    }}
                    className="absolute inset-x-0.5 z-[1] flex cursor-grab flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[6px] px-1 text-center transition hover:z-10 hover:scale-[1.01] active:cursor-grabbing"
                    style={{
                      top: b.top,
                      height: b.height,
                      ...statusNeonStyle(BREAK_META.dot, BREAK_META.border, BREAK_META.bg),
                      background: `repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0, rgba(255,255,255,0.03) 8px, transparent 8px, transparent 16px), ${estiloEstado(BREAK_META.dot, BREAK_META.border).background}`,
                    }}
                    title="Arrastrar descanso"
                  >
                    <Coffee className="h-4 w-4" style={{ color: BREAK_META.dot }} />
                    <span className="text-[11px] font-bold uppercase tracking-wide leading-none" style={{ color: BREAK_META.dot }}>
                      Descanso
                    </span>
                    <span className="text-[11px] tabular-nums leading-none" style={{ color: TURNO_SERVICE_COLOR }}>
                      {b.label}
                    </span>
                  </div>
                ))}

                {showNowLine && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-20 border-t border-red-400/90 shadow-[0_0_10px_rgba(248,113,113,0.75)]"
                    style={{ top: nowLineTop }}
                  >
                    <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-400 shadow-[0_0_10px_rgba(248,113,113,0.9)]" />
                  </div>
                )}

                {hoverTime && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 z-[19] border-t border-violet-300/25"
                    style={{ top: hoverTime.top }}
                  />
                )}

                {/* Drag preview ghost — target time range before dropping */}
                {dragPreview && dragPreview.empId === e.id && (
                  <div
                    className="pointer-events-none absolute left-1 right-1 z-30 rounded-lg border-2 border-dashed border-primary/70 bg-primary/10 backdrop-blur-[1px] px-2 py-0.5 overflow-hidden"
                    style={{ top: dragPreview.top, height: dragPreview.height }}
                  >
                    <span className="text-[10px] font-bold tabular-nums text-primary leading-none">
                      {dragPreview.label}
                    </span>
                  </div>
                )}

                {columnAppts.map((a) => (
                  <ApptCard
                    key={a.id}
                    a={a}
                    layout={layouts.get(a.id)}
                    hourStart={HOUR_START}
                    hourEnd={HOUR_END}
                    rowPx={rowPx}
                    employeeCount={employees.length}
                    services={data.services}
                    onClick={() => onApptClick(a)}
                    onChangeStatus={(s) => onChangeStatus(a, s)}
                    onCobrar={() => onCobrar(a)}
                  />
                ))}
              </div>
            );
          })}

          {shouldVirtualizeColumns && <div aria-hidden="true" style={{ height: gridBodyHeight }} />}
        </div>
      </div>

      {/* Navegación horizontal premium: flechas flotantes que solo aparecen si
          hay overflow real, y se ocultan en cada extremo. */}
      {scrollEdges.left && (
        <button
          type="button"
          aria-label="Profesionales anteriores"
          onClick={() => gridScrollRef.current?.scrollBy({ left: -600, behavior: "smooth" })}
          className="absolute left-[62px] top-1/2 -translate-y-1/2 z-40 h-9 w-9 rounded-full grid place-items-center text-white/85 ring-1 ring-white/15 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.7)] backdrop-blur-md hover:text-white hover:ring-white/30 transition"
          style={{ background: "oklch(0.18 0.03 285 / 0.92)" }}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      {scrollEdges.right && (
        <>
          <div
            className="pointer-events-none absolute top-0 bottom-0 right-0 w-14 z-30 rounded-r-2xl"
            style={{ background: "linear-gradient(to right, transparent, var(--background) 92%)" }}
          />
          <button
            type="button"
            aria-label="Más profesionales"
            onClick={() => gridScrollRef.current?.scrollBy({ left: 600, behavior: "smooth" })}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 z-40 h-9 w-9 rounded-full grid place-items-center text-white/85 ring-1 ring-white/15 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.7)] backdrop-blur-md hover:text-white hover:ring-white/30 transition"
            style={{ background: "oklch(0.18 0.03 285 / 0.92)" }}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
      </section>
    </>
  );
});

function getServiceImageByName(
  serviceName: string | null | undefined,
  services: ReturnType<typeof useAgendaData>["services"],
): string | null {
  const name = serviceName?.trim();
  if (!name) return null;

  const segments = name
    .split("+")
    .map((segment) => segment.trim().toLowerCase())
    .filter(Boolean);

  for (const segment of segments) {
    const match = services.find((service) => service.name.trim().toLowerCase() === segment);
    if (match?.image_url) return match.image_url;
  }

  const loose = services.find((service) =>
    name.toLowerCase().includes(service.name.trim().toLowerCase()),
  );

  return loose?.image_url ?? null;
}

function getServiceImagePositionByName(
  serviceName: string | null | undefined,
  services: ReturnType<typeof useAgendaData>["services"],
): string {
  const name = serviceName?.trim();
  if (!name) return "50% 50%";

  const segments = name
    .split("+")
    .map((segment) => segment.trim().toLowerCase())
    .filter(Boolean);

  for (const segment of segments) {
    const match = services.find((service) => service.name.trim().toLowerCase() === segment);
    if (match?.image_url) return match.image_position ?? "50% 50%";
  }

  const loose = services.find((service) =>
    name.toLowerCase().includes(service.name.trim().toLowerCase()),
  );

  return loose?.image_position ?? "50% 50%";
}

// Mismo matcheo por nombre que getServiceImageByName (el turno no guarda
// service_id), pero devuelve el servicio del catálogo completo para poder
// resolver su "Precio en efectivo" (cash_discount) con resolveServicePricing.
function getServiceMatchByName(
  serviceName: string | null | undefined,
  services: ReturnType<typeof useAgendaData>["services"],
): ReturnType<typeof useAgendaData>["services"][number] | null {
  const name = serviceName?.trim();
  if (!name) return null;

  const segments = name
    .split("+")
    .map((segment) => segment.trim().toLowerCase())
    .filter(Boolean);

  for (const segment of segments) {
    const match = services.find((service) => service.name.trim().toLowerCase() === segment);
    if (match) return match;
  }

  return (
    services.find((service) => name.toLowerCase().includes(service.name.trim().toLowerCase())) ?? null
  );
}

const ApptCard = React.memo(function ApptCard({
  a,
  onClick,
  onChangeStatus,
  onCobrar,
  layout,
  hourStart,
  hourEnd,
  rowPx,
  employeeCount,
  services,
}: {
  a: Appointment;
  onClick: () => void;
  onChangeStatus: (s: ApptStatus) => void;
  onCobrar: () => void;
  layout?: ApptLayout;
  hourStart: number;
  hourEnd: number;
  rowPx: number;
  employeeCount: number;
  services: ReturnType<typeof useAgendaData>["services"];
}) {
  const start = new Date(a.starts_at);
  const end = getApptEnd(a);
  // Nombre del cliente: con hasta 8 profesionales visibles hay ancho de sobra,
  // se muestra completo. Con más de 8, se compacta a nombre + inicial.
  // Bloqueo de horario: un solo título («Horario bloqueado»); si tiene motivo propio, va como subtítulo.
  const esBloqueo = a.status === "blocked";
  const motivoBloqueo = esBloqueo ? /^\s*Horario bloqueado:\s*(.+)/i.exec(a.notes ?? "")?.[1]?.trim() || "" : "";
  const servicioMostrado = esBloqueo ? motivoBloqueo : a.service_name;
  const clientDisplay = (() => {
    if (esBloqueo) return "Horario bloqueado";
    const parts = (a.client_name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "Sin nombre";
    if (parts.length === 1) return parts[0];
    if (employeeCount <= 8) return parts.join(" ");
    return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
  })();
  const startH = start.getHours() + start.getMinutes() / 60;
  const dur = Math.max(0.5, Number(a.duration_min ?? 30) / 60);
  // Gap vertical mínimo (1px arriba + 1px abajo): turnos consecutivos quedan
  // pegados sin montarse, y se gana alto útil para el servicio.
  const top = (startH - hourStart) * rowPx + 1;
  const height = Math.max(18, dur * rowPx - 2);
  if (top < 0 || top > (hourEnd - hourStart) * rowPx) return null;
  const meta = metaForAppt(a);
  const depositPending = isDepositPendingAppt(a);
  const promoLabel = resolvePromotionBadgeLabel(a.promotion_id, a.promotion_snapshot);
  // Con alto suficiente (desde ~40 min): hora / cliente / servicio, cada uno en su línea.
  const threeLines = height >= 38;
  const isMovable = a.status !== "charged" && a.status !== "no_show" && a.status !== "cancelled" && (a.status as string) !== "se_fueron";
  const laneCount = layout?.laneCount ?? 1;
  const lane = layout?.lane ?? 0;
  const gapPx = 10;
  const width = `calc(${100 / laneCount}% - ${gapPx}px)`;
  const left = `calc(${(lane * 100) / laneCount}% + ${gapPx / 2}px)`;

  const handleDragStart = (e: React.DragEvent) => {
    if (!isMovable) {
      e.preventDefault();
      toast.error("Los turnos cobrados no se pueden mover.");
      return;
    }
    e.dataTransfer.setData("apptId", a.id);
    e.dataTransfer.effectAllowed = "move";
    draggedApptRef.current = a;
  };
  const handleDragEnd = () => {
    draggedApptRef.current = null;
  };

  return (
    <div
      className={cn(
        "turno-tarjeta absolute rounded-[10px] py-0.5 pl-3 pr-2 group transition hover:z-10 hover:scale-[1.01] overflow-hidden",
        isMovable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
      )}
      style={{
        top,
        height,
        left,
        width,
        // Mismo color de letras, borde y luz que las tarjetas de estado de arriba.
        ...statusNeonStyle(meta.dot, meta.border, meta.bg),
      }}
      data-bloqueo={a.status === "blocked" ? "true" : undefined}
      draggable={isMovable}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {threeLines ? (
        <>
          {/* Hora arriba, cliente en el medio y servicio abajo */}
          <div className="text-[11px] font-semibold tabular-nums leading-none">
            {fmtHM(start)} • {fmtHM(end)}
          </div>
          <div className="mt-px truncate text-[15px] font-bold leading-none" style={{ color: TURNO_NAME_COLOR }}>
            {clientDisplay}
          </div>
          {servicioMostrado && (
            // PROMO va en la esquina de abajo: solo tapa el servicio si el turno es bajo (~30 min).
            <div className={cn("mt-px flex min-w-0 items-center gap-1.5 leading-none", promoLabel && height < 52 && "pr-12")}>
              <span className="truncate text-[12px]" style={{ color: TURNO_SERVICE_COLOR }}>
                {servicioMostrado}
              </span>
              {appointmentProductsFromNotes(a.notes).length > 0 && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1 py-px text-[9px] font-semibold leading-none text-amber-300">
                  <span aria-hidden>⭐</span>
                  <span>Producto</span>
                </span>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Turno corto: horario + cliente en una línea y el servicio abajo */}
          <div className="flex items-center gap-1 min-w-0 leading-none">
            <span
              className="text-[11px] font-bold tabular-nums shrink-0 leading-none"
              style={{ color: meta.dot }}
            >
              {fmtHM(start)} • {fmtHM(end)}
            </span>
            <span className="text-[10px] opacity-40 shrink-0 leading-none">·</span>
            <span className="text-[14px] font-semibold truncate flex-1 min-w-0 leading-none" style={{ color: TURNO_NAME_COLOR }}>
              {clientDisplay}
            </span>
          </div>
          {servicioMostrado && (
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 leading-none">
              <span className="truncate text-[12px]" style={{ color: TURNO_SERVICE_COLOR }}>
                {servicioMostrado}
              </span>
              {appointmentProductsFromNotes(a.notes).length > 0 && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1 py-px text-[9px] font-semibold leading-none text-amber-300">
                  <span aria-hidden>⭐</span>
                  <span>Producto</span>
                </span>
              )}
            </div>
          )}
        </>
      )}
      {depositPending && (
        <div
          className="text-[8px] font-bold mt-px px-1 rounded w-fit uppercase tracking-wide"
          style={{ background: "oklch(0.9 0.18 92)", color: "#2a2400" }}
        >
          Seña pendiente
        </div>
      )}
      {a.deposit_status === "paid" && (a.status === "pending" || a.status === "confirmed") && (
        <div
          className="chip-sena-paga text-[8px] font-bold mt-px px-1 rounded w-fit uppercase tracking-wide"
          style={{ background: "rgba(139, 92, 246, 0.35)", color: "#DDD6FE" }}
        >
          Seña paga
        </div>
      )}
      {!depositPending && a.deposit_status !== "paid" && /se(ñ|n)a/i.test(a.notes || "") && (
        <div
          className="text-[8px] font-semibold mt-px px-1 rounded w-fit"
          style={{ background: "oklch(0.42 0.18 75 / 0.5)", color: "oklch(0.88 0.2 75)" }}
        >
          Seña
        </div>
      )}

      {/* Quick actions removed — use detail modal instead */}

      {promoLabel && (
        <span
          className="absolute bottom-1 right-1.5 rounded-md px-1.5 py-px text-[10px] font-black uppercase tracking-wide leading-none"
          style={{
            color: meta.dot,
            background: mixAlpha(meta.dot, 18),
            boxShadow: `inset 0 0 0 1px ${mixAlpha(meta.dot, 60)}`,
          }}
          title={promoLabel}
          aria-label={`Turno con promoción: ${promoLabel}`}
        >
          Promo
        </span>
      )}
    </div>
  );
});

function IconBtn({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="h-5 w-5 grid place-items-center rounded-md bg-background/70 ring-1 ring-white/10 hover:bg-background"
    >
      {children}
    </button>
  );
}

function dateInputValue(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function timeParts(date: Date) {
  return {
    hour: String(date.getHours()).padStart(2, "0"),
    minute: String(date.getMinutes()).padStart(2, "0"),
  };
}

function combineLocalDateTime(date: string, hour: string, minute: string) {
  return new Date(`${date}T${hour}:${minute}:00`);
}

export function BlockHoursDialog({
  open,
  onOpenChange,
  employees,
  initialEmployeeId,
  initialStartsAt,
  initialEndsAt,
  appointment,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  employees: ReturnType<typeof useAgendaData>["employees"];
  initialEmployeeId: string | null;
  initialStartsAt: Date;
  initialEndsAt?: Date | null;
  appointment: Appointment | null;
  onSave: (payload: {
    appointmentId?: string | null;
    employeeId: string | null;
    startsAt: Date;
    endsAt: Date;
    label: string;
    repeatEnabled: boolean;
    repeatEvery: number;
    repeatCount: number;
  }) => void;
}) {
  const start = appointment ? new Date(appointment.starts_at) : initialStartsAt;
  const end = appointment?.ends_at
    ? new Date(appointment.ends_at)
    : (initialEndsAt ?? new Date(start.getTime() + 60 * 60_000));
  const startTime = timeParts(start);
  const endTime = timeParts(end);
  const [label, setLabel] = React.useState(
    appointment?.client_name === "Horario bloqueado" ? "" : (appointment?.client_name ?? ""),
  );
  const [employeeId, setEmployeeId] = React.useState(initialEmployeeId ?? "");
  const [startDate, setStartDate] = React.useState(dateInputValue(start));
  const [startHour, setStartHour] = React.useState(startTime.hour);
  const [startMinute, setStartMinute] = React.useState(startTime.minute);
  const [endDate, setEndDate] = React.useState(dateInputValue(end));
  const [endHour, setEndHour] = React.useState(endTime.hour);
  const [endMinute, setEndMinute] = React.useState(endTime.minute);
  const [repeatEnabled, setRepeatEnabled] = React.useState(false);
  const [repeatEvery, setRepeatEvery] = React.useState("1");
  const [repeatCount, setRepeatCount] = React.useState("5");

  React.useEffect(() => {
    if (!open) return;
    const nextStart = appointment ? new Date(appointment.starts_at) : initialStartsAt;
    const nextEnd = appointment?.ends_at
      ? new Date(appointment.ends_at)
      : (initialEndsAt ?? new Date(nextStart.getTime() + 60 * 60_000));
    const nextStartTime = timeParts(nextStart);
    const nextEndTime = timeParts(nextEnd);
    setLabel(
      appointment?.client_name === "Horario bloqueado" ? "" : (appointment?.client_name ?? ""),
    );
    setEmployeeId((appointment?.employee_id ?? initialEmployeeId) || "");
    setStartDate(dateInputValue(nextStart));
    setStartHour(nextStartTime.hour);
    setStartMinute(nextStartTime.minute);
    setEndDate(dateInputValue(nextEnd));
    setEndHour(nextEndTime.hour);
    setEndMinute(nextEndTime.minute);
    setRepeatEnabled(false);
    setRepeatEvery("1");
    setRepeatCount("5");
  }, [open, appointment, initialEmployeeId, initialStartsAt, initialEndsAt]);

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
  const minutes = ["00", "15", "30", "45"];

  const inputClass =
    "h-10 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm outline-none focus:border-primary/50";
  const selectClass =
    "h-10 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm outline-none focus:border-primary/50";

  return (
    <AgendaCenteredModal
      premium
      open={open}
      onOpenChange={onOpenChange}
      title={appointment ? "Editar bloqueo de horas" : "Bloqueo de horas"}
      footer={
        <>
          <Button variant="secondary" className="h-9" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            className="h-9"
            onClick={() =>
              onSave({
                appointmentId: appointment?.id,
                employeeId: employeeId || null,
                startsAt: combineLocalDateTime(startDate, startHour, startMinute),
                endsAt: combineLocalDateTime(endDate, endHour, endMinute),
                label: label.trim(),
                repeatEnabled,
                repeatEvery: Number(repeatEvery || 1),
                repeatCount: Number(repeatCount || 1),
              })
            }
          >
            {appointment ? "Guardar cambios" : "Guardar bloqueo"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="superficie-clippr rounded-2xl bg-white/[0.04] p-4 space-y-4 [background-image:radial-gradient(110%_90%_at_100%_0%,rgba(79,125,255,0.16),transparent_62%),radial-gradient(90%_80%_at_0%_100%,rgba(139,92,246,0.12),transparent_65%)]">
          <label className="block text-sm font-semibold">
            Motivo/Etiqueta
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ej: Almuerzo, trámite, capacitación"
              className={`${inputClass} mt-2 w-full`}
            />
          </label>
          <label className="block text-sm font-semibold">
            Profesional
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className={`${selectClass} mt-2 w-full`}
            >
              <option value="">Sin asignar</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.full_name ?? employee.name ?? "Profesional"}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="superficie-clippr rounded-2xl bg-white/[0.04] p-4 space-y-4 [background-image:radial-gradient(110%_90%_at_100%_0%,rgba(79,125,255,0.16),transparent_62%),radial-gradient(90%_80%_at_0%_100%,rgba(139,92,246,0.12),transparent_65%)]">
          <div className="grid grid-cols-2 gap-2 items-end sm:grid-cols-[1fr_auto_auto]">
            <label className="col-span-2 block text-sm font-semibold sm:col-span-1">
              Fecha de inicio
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${inputClass} mt-2 block w-full min-w-0 max-w-full appearance-none`}
              />
            </label>
            <label className="block text-sm font-semibold">
              Hora
              <select
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                className={`${selectClass} mt-2 w-full`}
              >
                {hours.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold">
              &nbsp;
              <select
                value={startMinute}
                onChange={(e) => setStartMinute(e.target.value)}
                className={`${selectClass} mt-2 w-full`}
              >
                {minutes.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 items-end sm:grid-cols-[1fr_auto_auto]">
            <label className="col-span-2 block text-sm font-semibold sm:col-span-1">
              Fecha de fin
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`${inputClass} mt-2 block w-full min-w-0 max-w-full appearance-none`}
              />
            </label>
            <label className="block text-sm font-semibold">
              Hora
              <select
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                className={`${selectClass} mt-2 w-full`}
              >
                {hours.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold">
              &nbsp;
              <select
                value={endMinute}
                onChange={(e) => setEndMinute(e.target.value)}
                className={`${selectClass} mt-2 w-full`}
              >
                {minutes.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {!appointment && (
          <div className="superficie-clippr rounded-2xl bg-white/[0.04] p-4 space-y-4 [background-image:radial-gradient(110%_90%_at_100%_0%,rgba(79,125,255,0.16),transparent_62%),radial-gradient(90%_80%_at_0%_100%,rgba(139,92,246,0.12),transparent_65%)]">
            <label className="flex items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={repeatEnabled}
                onChange={(e) => setRepeatEnabled(e.target.checked)}
              />
              Repetir bloqueo
            </label>
            {repeatEnabled && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm font-semibold">
                  Cada
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      value={repeatEvery}
                      onChange={(e) => setRepeatEvery(e.target.value)}
                      className={`${inputClass} w-20`}
                    />
                    <span className="text-sm text-muted-foreground">día(s)</span>
                  </div>
                </label>
                <label className="block text-sm font-semibold">
                  Finaliza después de
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      value={repeatCount}
                      onChange={(e) => setRepeatCount(e.target.value)}
                      className={`${inputClass} w-24`}
                    />
                    <span className="text-sm text-muted-foreground">repeticiones</span>
                  </div>
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    </AgendaCenteredModal>
  );
}

/**
 * Show only what the client actually wrote in the notes field. Online bookings
 * pack extra metadata into `notes` (e.g. "Notas del cliente: X  Email: ...  Origen:
 * reserva online"); the email/origin are NOT notes and are shown elsewhere, so we
 * strip them here and keep just the client's text.
 */
type AppointmentProduct = {
  name: string;
  priceLabel?: string;
  image?: string;
};

function appointmentProductsFromNotes(raw?: string | null): AppointmentProduct[] {
  if (!raw) return [];

  const match = raw.match(/Productos agregados:\s*([\s\S]*?)(?:\n\s*\n|$)/i);
  const block = match?.[1]?.trim();
  if (!block) return [];

  return block
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-•]\s*/, ""))
    .filter(Boolean)
    .map((line) => {
      const imageMatch = line.match(/\s*\[img:([^\]]+)\]\s*$/);
      const cleanLine = imageMatch ? line.replace(/\s*\[img:[^\]]+\]\s*$/, "").trim() : line;
      const parsed = cleanLine.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
      return parsed
        ? { name: parsed[1].trim(), priceLabel: parsed[2].trim(), image: imageMatch?.[1]?.trim() }
        : { name: cleanLine.trim(), image: imageMatch?.[1]?.trim() };
    })
    .filter((product) => product.name.length > 0);
}

function clientNoteOnly(raw?: string | null): string {
  if (!raw) return "";
  let s = raw;
  const m = s.match(/Notas del cliente:\s*([\s\S]*)/i);
  if (m) s = m[1];
  // Cut at the first booking-metadata marker.
  s = s.split(/\s*(?:Productos agregados|Email|Origen|Tel[eé]fono)\s*:/i)[0];
  return s.trim();
}

/** Add an alpha channel to an oklch(...) color string. */
function withAlpha(color: string, a: number): string {
  return color.replace(/\)\s*$/, ` / ${a})`);
}

export const AppointmentDetailDialog = React.memo(function AppointmentDetailDialog({
  open,
  onOpenChange,
  appointment,
  now,
  employees,
  clients,
  services,
  employeeServiceOverrides,
  onEdit,
  onCancel,
  onCobrar,
  onFicha,
  onViewRecurring,
  onChangeStatus,
  onMarkDeposit,
  onCancelWithDeposit,
  onCancelWithReview,
  onNoShowWithDeposit,
  senasConfigRaw,
  onReleaseBlock,
  onDepositChanged,
  ocultarFicha = false,
  ocultarEmail = false,
  ocultarWhatsapp = false,
  ocultarRecurrencia = false,
  ocultarAccionesBloqueo = false,
  puedeReprogramar = true,
  puedeCancelar = true,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  appointment: Appointment | null;
  // Solo dispara el re-render del memo cada vez que cambia (ver comentario
  // en AgendaPage) — hasStarted/isPast siguen leyendo Date.now() por su
  // cuenta, no el valor de este prop.
  now: Date;
  employees: ReturnType<typeof useAgendaData>["employees"];
  clients: ReturnType<typeof useAgendaData>["clients"];
  services: ReturnType<typeof useAgendaData>["services"];
  employeeServiceOverrides: ReturnType<typeof useAgendaData>["employeeServiceOverrides"];
  onEdit: (a: Appointment) => void;
  onCancel: (a: Appointment, reason: string) => void;
  onCobrar: (a: Appointment) => void;
  onFicha: (a: Appointment) => void;
  onViewRecurring: (a: Appointment) => void;
  onChangeStatus: (a: Appointment, s: ApptStatus) => void;
  onMarkDeposit: (a: Appointment) => void;
  onCancelWithDeposit: (a: Appointment, action: "keep" | "return", reason: string, devolucion?: DevolucionSena) => void;
  /** Cancelar un turno cuya seña tiene un comprobante sin revisar: se aplica lo elegido (rechazar, aceptar o después). */
  onCancelWithReview: (a: Appointment, senaId: string, decision: DecisionSena, reason: string) => void;
  onNoShowWithDeposit: (a: Appointment, action: "keep" | "return", devolucion?: DevolucionSena) => void;
  /** Configuración de señas ya cargada por la Agenda (evita volver a pedirla al abrir el turno). */
  senasConfigRaw?: Record<string, any> | null;
  onReleaseBlock: (a: Appointment) => void;
  onDepositChanged: () => void;
  /** Mi Agenda no muestra la Ficha del cliente ni el Email. */
  ocultarFicha?: boolean;
  ocultarEmail?: boolean;
  /** Mi Panel: el WhatsApp del cliente solo se muestra si Equipo lo permite para ese profesional. */
  ocultarWhatsapp?: boolean;
  ocultarRecurrencia?: boolean;
  /** Mi Panel: sin «Cambiar su horario» el bloqueo se ve, pero no se edita ni se libera. */
  ocultarAccionesBloqueo?: boolean;
  /** Mi Panel: permisos del profesional sobre sus propios turnos (Equipo). */
  puedeReprogramar?: boolean;
  puedeCancelar?: boolean;
}) {
  // El detalle es un Dialog no modal (modal={false}): sin esto la pantalla de atrás sigue scrolleando.
  useBodyScrollLock(open && !!appointment);
  // Deudas de clientes precargadas: el aviso «Deuda pendiente» aparece apenas se abre el turno.
  const { businessId: bizDeudas, activeBranchId: sucDeudas } = useAuth();
  React.useEffect(() => {
    if (bizDeudas) void deudasDelNegocio(bizDeudas, sucDeudas).catch(() => {});
  }, [bizDeudas, sucDeudas, open]);
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  // Cobrar con seña por revisar: se abre el comprobante para aceptarla o rechazarla primero.
  const [revisarSena, setRevisarSena] = React.useState(0);
  const [cancelReason, setCancelReason] = React.useState("");
  // Reembolso de seña al cancelar: se elige de dónde sale la plata.
  const [refundOrigin, setRefundOrigin] = React.useState(false);
  // "No asistió" con seña pagada: primero se pregunta qué hacer con la seña.
  const [noShowAsk, setNoShowAsk] = React.useState(false);
  const [noShowRefundOrigin, setNoShowRefundOrigin] = React.useState(false);
  React.useEffect(() => {
    setNoShowAsk(false);
    setNoShowRefundOrigin(false);
  }, [appointment?.id]);
  const apptId = appointment?.id;
  React.useEffect(() => {
    setConfirmCancel(false);
    setCancelReason("");
    setRevisarSena(0);
  }, [apptId]);
  const puedeVerWhatsapp = usePuedeVerWhatsapp();
  // Turno cobrado: se muestra lo que se cobró, que puede no ser lo que se había reservado.
  const { cobro, cargando: cargandoCobro } = useCobroDelTurno(apptId, open && appointment?.status === "charged");
  // Al cancelar: si el cliente mandó un comprobante sin revisar, se pregunta qué hacer con esa seña.
  const { sena: senaPorRevisar, cargando: buscandoSena } = useSenaEnRevision(
    apptId,
    open && confirmCancel && appointment?.deposit_status === "pending",
  );
  if (!appointment) return null;
  const servicioCambiado = cambioElServicio(appointment.service_name, cobro);
  const nombreServicio = cobro?.servicios.length ? cobro.servicios.join(" + ") : appointment.service_name;

  const employee = employees.find((e) => e.id === appointment.employee_id);
  const client = clients.find((c) => c.id === appointment.client_id);
  // El turno guarda service_name como texto libre (puede combinar varios
  // servicios con " + "), no hay FK a price_catalog. Resolvemos la imagen
  // buscando el primer servicio del catálogo cuyo nombre matchee alguno de
  // los segmentos del texto guardado.
  const serviceImageUrl = getServiceImageByName(nombreServicio, services);
  const serviceImagePosition = getServiceImagePositionByName(nombreServicio, services);
  const start = new Date(appointment.starts_at);
  const end = appointment.ends_at
    ? new Date(appointment.ends_at)
    : new Date(start.getTime() + Number(appointment.duration_min ?? 30) * 60_000);
  const phone = client?.phone ?? null;
  const email = client?.email ?? null;
  const meta = metaForAppt(appointment);
  const requiresDeposit = Boolean(
    appointment.deposit_status && appointment.deposit_status !== "none",
  );
  const dateText = `${start.toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "")} · ${fmtTime(start)} a ${fmtTime(end)}`;
  const statusLabel =
    isDepositPendingAppt(appointment)
      ? "Seña pendiente"
      : appointment.status === "charged"
      ? "Cobrado"
      : appointment.status === "confirmed"
        ? "Confirmado"
        : appointment.status === "cancelled"
          ? "Cancelado"
          : appointment.status === "no_show"
            ? "No asistió"
          : appointment.status === "in_service"
            ? "En servicio"
            : "Reservado";
  // WhatsApp necesita el código de país: sin él, un número como 1166429042 se leía como +1 (EE.UU.).
  const whatsappHref = puedeVerWhatsapp ? armarWhatsappHref(phone) ?? undefined : undefined;
  const noteText = clientNoteOnly(appointment.notes);
  const appointmentProducts = appointmentProductsFromNotes(appointment.notes);
  const productsSubtotal = appointmentProducts.reduce((sum, product) => {
    const amount = Number(String(product.priceLabel ?? "").replace(/[^0-9,-]/g, "").replace(",", "."));
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
  const serviceTotal = Number(appointment.service_price ?? 0);
  const appointmentTotal = serviceTotal + productsSubtotal;
  // Turno pasado (no bloqueo): solo lectura. Se ocultan todas las acciones.
  const isPast = appointment.status !== "blocked" && isPastAppointment(appointment);
  // Ya arrancó la hora de inicio (aunque todavía no haya terminado). Umbral
  // más temprano que isPast (que usa el FIN): "Confirmar" y "Cancelar"
  // dejan de tener sentido apenas arranca el horario, no recién cuando
  // termina — a partir de ahí la única acción de estado es "No asistió".
  const hasStarted = appointment.status !== "blocked" && hasAppointmentStarted(appointment);
  // Un turno YA COBRADO es un hecho histórico — payments.total es la plata
  // real que entró, y acá solo mostramos lo que quedó congelado en su
  // momento. Nunca se recalcula en vivo (ver sección 4 del pedido: "los
  // cobros históricos deben conservar exactamente el importe que se
  // pagó"). Para cualquier otro estado (pending/confirmed/no_show/
  // cancelled/blocked) el cobro todavía no pasó, así que lo correcto es
  // mostrar EXACTAMENTE lo que Caja → Cobrar turno va a calcular si se
  // cobra ahora mismo — nunca una foto vieja del precio al crear el turno.
  const isAlreadyCharged = appointment.status === "charged";
  // El turno no guarda service_id, se matchea el servicio del catálogo por
  // nombre (getServiceMatchByName, mismo criterio que la imagen).
  const matchedCatalogService = getServiceMatchByName(appointment.service_name, services);
  // Precio de lista + precio en efectivo EN VIVO, con resolveServicePricing
  // — la MISMA función y el MISMO precio de catálogo actual que usa Caja
  // (servicesForEmployee en cash-register.tsx) para armar el carrito de
  // "Cobrar turno". Antes "Precio de lista" mostraba el service_price
  // congelado al crear el turno mientras "Precio en efectivo" ya se
  // resolvía en vivo — si el profesional cambiaba su override de precio
  // después de crear el turno, las dos cifras quedaban contradictorias
  // entre sí Y con lo que Caja termina cobrando (caso real: Maxi Olivera
  // mostraba Lista $21.900 / Efectivo $23.000, con el override vigente de
  // Alan en $25.000 / $23.000 — el efectivo ya era el correcto, la lista
  // había quedado vieja).
  const liveResolved =
    !isAlreadyCharged && matchedCatalogService
      ? resolveServicePricing(
          {
            id: matchedCatalogService.id,
            price: matchedCatalogService.price,
            duration_min: matchedCatalogService.duration,
            cash_discount: matchedCatalogService.cash_discount,
          },
          appointment.employee_id,
          employeeServiceOverrides,
        )
      : null;
  // Igual que Caja: un turno agendado antes de un cambio de precio conserva el precio que tenía.
  const delTurno = liveResolved
    ? precioDelTurno(appointment, {
        price: Number(liveResolved.priceOverridden ? liveResolved.price : matchedCatalogService?.price) || 0,
        cashPrice: liveResolved.effectivePrice,
      })
    : null;
  const listPrice = delTurno ? delTurno.price : liveResolved ? liveResolved.price : serviceTotal;
  const cashPrice = delTurno ? delTurno.cashPrice : liveResolved ? liveResolved.effectivePrice : null;
  // Promoción PREVISTA guardada en el turno (snapshot, no se recalcula acá) —
  // se muestra solo como referencia; el cobro definitivo se decide en Caja.
  // El snapshot solo guarda {name, discountType, discountValue}, que es
  // exactamente lo que applyPromotionDiscount necesita (mismo motor que
  // Caja/Página Pública, sin duplicar la fórmula del descuento). La base
  // sobre la que se aplica es siempre el precio de LISTA del catálogo —
  // nunca el "Precio en efectivo" del profesional ni el congelado — mismo
  // criterio exacto que usa Caja (rawServicePriceById) para que la
  // promoción nunca dependa del medio de pago.
  const promoSnapshot = appointment.promotion_id ? appointment.promotion_snapshot ?? null : null;
  const promoBasePrice =
    !isAlreadyCharged && matchedCatalogService ? matchedCatalogService.price : serviceTotal;
  const promoFinalPrice = promoSnapshot
    ? applyPromotionDiscount(promoBasePrice, promoSnapshot as unknown as Promotion)
    : null;

  const durationMin = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  const isBlocked = appointment.status === "blocked";
  // En un bloqueo la nota se guarda como "Horario bloqueado: <motivo>": se muestra solo el motivo.
  const displayNote = isBlocked ? (noteText ?? "").replace(/^\s*Horario bloqueado:?\s*/i, "").trim() : noteText;
  // Cambios sin guardar: el motivo de cancelación ya escrito. Con eso, Escape o un clic afuera no cierran.
  const pendingChanges = confirmCancel && cancelReason.trim().length > 0;
  const depositBadge =
    appointment.deposit_status === "pending"
      ? { label: "Seña pendiente", color: "#fcd34d", ring: "rgba(251,191,36,0.75)", bg: "rgba(251,191,36,0.10)" }
      : appointment.deposit_status === "paid"
        ? { label: "Seña paga", color: "#c4b5fd", ring: "rgba(167,139,250,0.75)", bg: "rgba(139,92,246,0.14)" }
        : null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal>
        {/* Fondo de la agenda, apenas oscurecido. Un clic acá cierra (salvo que haya algo escrito sin guardar). */}
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1.5px]" aria-hidden />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (pendingChanges) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            // Tocar la ventana de la contraseña, que va por encima, no cierra el turno.
            const enVentana = (e.target as HTMLElement | null)?.closest?.("[data-ventana-seguridad]");
            if (pendingChanges || enVentana) e.preventDefault();
          }}
          className="turno-detalle cj-hoja cj-texto cj-linea fixed left-1/2 top-1/2 z-50 flex max-h-[92dvh] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-3xl border shadow-2xl sm:w-[min(94vw,560px)]"
        >
          <div className={cn("relative px-4 pb-3 pt-4 sm:px-6 sm:pt-5", isBlocked && "h-14 pb-0")}>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={() => onOpenChange(false)}
              className="pr-opcion absolute right-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full"
            >
              <X className="h-5 w-5" />
            </button>
            {isBlocked ? (
              <DialogPrimitive.Title className="sr-only">Horario bloqueado</DialogPrimitive.Title>
            ) : (
              <>
            <div className="relative flex items-center gap-4 pr-12">
              <AvatarCliente className="size-14" />
              <div className="min-w-0 flex-1 space-y-2">
                <DialogPrimitive.Title className="cj-texto truncate font-display text-2xl font-semibold leading-tight">
                  {appointment.status === "blocked"
                    ? "Horario bloqueado"
                    : appointment.client_name || "Sin cliente"}
                </DialogPrimitive.Title>
                <div className="turno-estado inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide" style={{ ["--tono" as string]: meta.dot }}>
                  <span className="size-2 rounded-full" style={{ background: meta.dot }} />
                  {statusLabel}
                </div>
              </div>
            </div>

            <div className="relative mt-3 flex flex-nowrap items-stretch gap-2">
              {[
                { key: "wa", label: "WhatsApp", icon: <WhatsAppIcon className="h-5 w-5" />, color: "#4ade80", href: whatsappHref, show: Boolean(whatsappHref) && !ocultarWhatsapp },
                { key: "mail", label: "Email", icon: <Mail className="h-5 w-5" />, color: "#e5e7eb", href: email ? `mailto:${email}` : undefined, show: Boolean(email) && !ocultarEmail },
                { key: "ficha", label: "Ficha", icon: <UserRound className="h-5 w-5" />, color: "#e5e7eb", onClick: () => onFicha(appointment), show: !ocultarFicha },
                { key: "rec", label: "Recurrencia", icon: <Repeat2 className="h-5 w-5" />, color: "#c4b5fd", onClick: () => onViewRecurring(appointment), show: Boolean(appointment.recurring_series_id) && !ocultarRecurrencia },
              ]
                .filter((b) => b.show)
                .map((b, _i, todos) => {
                  const apilado = todos.length > 3;
                  const cls = cn(
                    "pr-opcion flex min-w-0 flex-1 items-center justify-center font-semibold active:scale-[0.98]",
                    apilado ? "h-14 flex-col gap-1 rounded-2xl px-0.5 text-[11.5px]" : "h-10 gap-1.5 rounded-full px-1 text-[13px]",
                  );
                  const inner = (
                    <>
                      <span style={{ color: b.key === "wa" ? "#16a34a" : undefined }}>{b.icon}</span>
                      <span className="max-w-full truncate leading-tight">{b.label}</span>
                    </>
                  );
                  return b.href ? (
                    <a key={b.key} href={b.href} target="_blank" rel="noreferrer" className={cls}>{inner}</a>
                  ) : (
                    <button key={b.key} type="button" onClick={b.onClick} className={cls}>{inner}</button>
                  );
                })}
            </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2.5 px-4 pb-4 pt-0 sm:px-6">
            {/* Cobros pendientes del cliente (saldos de turnos o ventas anteriores). Solo se ve si debe algo. */}
            {!isBlocked && (appointment.client_id || appointment.client_name) && (
              <AvisoDeudaEnCobro
                enHoja
                clientId={appointment.client_id ?? null}
                clientName={appointment.client_name ?? ""}
                puedeCobrar={!ocultarFicha}
                onCollected={onDepositChanged}
              />
            )}
            {/* Tarjeta del servicio: imagen, nombre y seña a la izquierda; precios a la derecha */}
            <div className="cj-tarjeta p-3" style={{ borderLeft: `4px solid ${meta.dot}` }}>
              <div className={cn("flex items-center gap-3.5 sm:gap-4", isBlocked && "flex-wrap sm:flex-nowrap")}>
                <div className={cn("pr-campo grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl transition-opacity", cargandoCobro && "opacity-0")}>
                  <ServiceImage
                    src={serviceImageUrl}
                    alt={nombreServicio || "Servicio"}
                    position={serviceImagePosition}
                    className="h-full w-full rounded-2xl"
                    fallback={<Scissors className="h-6 w-6 shrink-0" style={{ color: meta.dot }} />}
                  />
                </div>

                <div className={cn("min-w-0 flex-1 space-y-2 transition-opacity", cargandoCobro && "opacity-0")}>
                  <div className="cj-texto break-words font-display text-lg font-semibold leading-tight">
                    {nombreServicio || "Servicio"}
                  </div>
                  {cobro && cobro.productos.length > 0 && (
                    <div className="cj-suave break-words text-xs">Con {cobro.productos.join(", ")}</div>
                  )}
                  {promoSnapshot && (
                    <div className="turno-color truncate text-sm font-semibold" style={{ ["--tono" as string]: meta.dot }}>
                      {promoSnapshot.name}
                    </div>
                  )}
                </div>

                {(isBlocked || !!appointment.service_price) && (
                  <div className="cj-linea hidden h-14 shrink-0 border-l sm:block" aria-hidden />
                )}
                {isBlocked && (
                  <div className="w-full shrink-0 pr-1 text-left leading-tight sm:w-auto sm:text-right">
                    <div className="cj-texto text-lg font-semibold tabular-nums">{fmtTime(start)} – {fmtTime(end)}</div>
                    <div className="cj-suave text-sm">({durationMin} min)</div>
                  </div>
                )}
                {cargandoCobro ? null : cobro ? (
                  <div className="cj-texto shrink-0 text-lg font-display font-semibold tracking-tight tabular-nums">
                    ${cobro.total.toLocaleString("es-AR")}
                  </div>
                ) : appointment.service_price ? (
                  promoSnapshot ? (
                    <div className="shrink-0 text-right leading-none">
                      <div className="cj-suave text-sm line-through tabular-nums">
                        ${promoBasePrice.toLocaleString("es-AR")}
                      </div>
                      <div className="mt-1 text-xl font-display font-semibold tracking-tight">
                        ${(promoFinalPrice ?? promoBasePrice).toLocaleString("es-AR")}
                      </div>
                    </div>
                  ) : cashPrice != null && cashPrice > 0 ? (
                    <div className="shrink-0 text-right leading-none">
                      <div className="text-xl font-display font-semibold tracking-tight">
                        ${listPrice.toLocaleString("es-AR")}
                      </div>
                      <div className="mt-0.5 cj-suave text-[10px] font-medium uppercase tracking-wide">
                        Precio de lista
                      </div>
                      <div className="mt-1.5 cj-verde text-base font-display font-semibold tracking-tight">
                        ${cashPrice.toLocaleString("es-AR")}
                      </div>
                      <div className="mt-0.5 cj-suave text-[10px] font-medium uppercase tracking-wide">
                        Precio en efectivo
                      </div>
                    </div>
                  ) : (
                    <div className="cj-texto shrink-0 text-lg font-display font-semibold tracking-tight tabular-nums">
                      ${listPrice.toLocaleString("es-AR")}
                    </div>
                  )
                ) : null}

              </div>
              {servicioCambiado && (
                <div className="cj-linea cj-suave mt-3 border-t pt-2.5 text-xs">
                  Reservado: {appointment.service_name}
                  {serviceTotal > 0 && ` · $${serviceTotal.toLocaleString("es-AR")}`}
                </div>
              )}
            </div>


            {/* Horario y duración · profesional · fecha de creación (en un bloqueo: profesional · bloqueo creado · creado por) */}
            <div className="cj-tarjeta grid grid-cols-1 gap-y-2.5 px-3.5 py-3 sm:grid-cols-3 sm:gap-x-3">
              {!isBlocked && (
                <div className="order-1 flex items-center gap-3 sm:pr-4">
                  <Clock3 className="turno-color h-5 w-5 shrink-0" style={{ ["--tono" as string]: meta.dot }} />
                  <div className="min-w-0 leading-tight">
                    <div className="cj-texto text-[15px] font-semibold tabular-nums">{fmtTime(start)} – {fmtTime(end)}</div>
                    <div className="cj-suave text-xs">({durationMin} min)</div>
                  </div>
                </div>
              )}
              <div className={cn("flex items-center gap-3", isBlocked ? "sm:pr-4" : "order-3 sm:order-2 sm:px-4")}>
                <UserRound className="turno-color h-5 w-5 shrink-0" style={{ ["--tono" as string]: meta.dot }} />
                <div className="min-w-0 leading-tight">
                  <div className="cj-suave text-xs">Profesional</div>
                  <div className="cj-texto truncate text-[15px] font-semibold">{employee?.full_name ?? employee?.name ?? "Sin asignar"}</div>
                </div>
              </div>
              {appointment.created_at && (
                <div className={cn("flex items-center gap-3", isBlocked ? "sm:px-4" : "order-2 sm:order-3 sm:pl-4")}>
                  <CalendarIcon className="turno-color h-5 w-5 shrink-0" style={{ ["--tono" as string]: meta.dot }} />
                  <div className="min-w-0 leading-tight">
                    <div className="cj-suave text-xs">{isBlocked ? "Bloqueo creado" : textoReservaCreada(appointment.created_by_role, appointment.created_by_name)}</div>
                    <div className="cj-texto text-[15px] font-semibold">
                      {new Date(appointment.created_at).toLocaleDateString("es-AR", { weekday: "short" }).replace(".", "").replace(/^./, (c) => c.toUpperCase())}{" "}
                      {new Date(appointment.created_at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}
                      {" · "}
                      {new Date(appointment.created_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}
                    </div>
                  </div>
                </div>
              )}
              {isBlocked && (
                <div className="flex items-center gap-3 sm:pl-4">
                  <Users className="turno-color h-5 w-5 shrink-0" style={{ ["--tono" as string]: meta.dot }} />
                  <div className="min-w-0 leading-tight">
                    <div className="cj-suave text-xs">Creado por</div>
                    <div className="cj-texto truncate text-[15px] font-semibold">{appointment.created_by_name || "—"}</div>
                  </div>
                </div>
              )}
            </div>

          <DepositPanel
            appointmentId={appointment.id}
            status={appointment.status}
            isPast={isPast}
            onChanged={onDepositChanged}
            onCancelAppointment={puedeCancelar ? (reason) => onCancel(appointment, reason) : undefined}
            businessId={appointment.business_id}
            senasConfig={senasConfigRaw}
            depositStatusHint={appointment.deposit_status}
            abrirComprobante={revisarSena}
          />

{/* Cobrado: los productos y el total ya salen del cobro, no de lo pedido al reservar. */}
          {!cobro && !cargandoCobro && appointmentProducts.length > 0 && (
            <div className="cj-tarjeta p-3">
              <div className="cj-amarillo mb-2 text-xs font-bold uppercase tracking-wide">Productos agregados</div>
              <div className="space-y-2">
                {appointmentProducts.map((product, index) => (
                  <div key={`${product.name}-${index}`} className="flex items-center gap-3">
                    {product.image ? <ServiceImage src={product.image} alt={product.name} className="h-10 w-10 rounded-lg" /> : null}
                    <div className="cj-texto min-w-0 flex-1 truncate text-sm font-semibold">{product.name}</div>
                    {product.priceLabel && <div className="cj-texto shrink-0 text-sm font-semibold">{product.priceLabel}</div>}
                  </div>
                ))}
              </div>
              <div className="cj-linea cj-texto mt-2.5 flex items-center justify-between border-t pt-2.5 text-base font-semibold">
                <span>Total del turno</span>
                <span>${appointmentTotal.toLocaleString("es-AR")}</span>
              </div>
            </div>
          )}

          {appointment.status === "blocked" ? (
            ocultarAccionesBloqueo ? (
              <p className="cj-suave text-center text-sm">Para cambiar o liberar este horario, pedíselo al negocio.</p>
            ) : (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="pr-opcion h-11 rounded-full text-sm font-semibold" onClick={() => onEdit(appointment)}>
                Editar bloqueo
              </button>
              <button type="button" className="pr-opcion cj-rojo h-11 rounded-full text-sm font-bold" onClick={() => onReleaseBlock(appointment)}>
                Liberar horario
              </button>
            </div>
            )
          ) : (
            <div className="space-y-3">
              {(() => {
                const status = appointment.status;
                const depositDecides = appointment.deposit_status === "pending";
                const showConfirm = !hasStarted && status === "pending" && !depositDecides;
                const showNoShow =
                  hasStarted && status !== "cancelled" && status !== "no_show" && status !== "charged";
                const showCobrar = status !== "charged" && status !== "cancelled" && status !== "no_show";
                return (
                  <>
                    {/* Primera fila: Confirmar turno · Cobrar turno (según el estado real del turno) */}
                    {(showConfirm || showCobrar) && (
                      <div className="grid grid-cols-2 gap-3">
                        {showConfirm && (
                          <button
                            onClick={() => onChangeStatus(appointment, "confirmed")}
                            className={cn(
                              "pr-agregar flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold active:scale-[0.99]",
                              !showCobrar && "col-span-2",
                            )}
                          >
                            <CheckCircle2 className="h-5 w-5" />
                            Confirmar turno
                          </button>
                        )}
                        {showCobrar && (
                          <button
                            onClick={async () => {
                              // El turno sigue en «pending» aunque el cliente ya haya mandado el comprobante:
                              // si está por revisar lo dice la seña.
                              let porRevisar = appointment.deposit_status === "review";
                              if (appointment.deposit_status === "pending") {
                                const { data: dep } = await (supabase.from("appointment_deposits" as any) as any)
                                  .select("status")
                                  .eq("appointment_id", appointment.id)
                                  .maybeSingle();
                                porRevisar = dep?.status === "review";
                              }
                              if (porRevisar) {
                                toast.error("Primero aceptá o rechazá la seña. Después cobrás el turno.");
                                setRevisarSena((n) => n + 1);
                                return;
                              }
                              onCobrar(appointment);
                            }}
                            className={cn(
                              "turno-cobrar flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold transition hover:brightness-110 active:scale-[0.99]",
                              !showConfirm && "col-span-2",
                            )}
                          >
                            <DollarSign className="h-5 w-5" />
                            Cobrar turno
                          </button>
                        )}
                      </div>
                    )}

                    {/* No asistió (solo cuando el turno ya empezó): se pregunta por la seña si estaba paga */}
                    {showNoShow && (
                      <div className="space-y-2">
                    {noShowAsk && (
                      <div
                        className="space-y-2 rounded-xl p-2.5"
                        style={{
                          background: withAlpha(STATUS_META.no_show.dot, 0.08),
                          boxShadow: `inset 0 0 0 1px ${withAlpha(STATUS_META.no_show.dot, 0.36)}`,
                        }}
                      >
                        <div className="text-center text-xs" style={{ color: STATUS_META.no_show.dot }}>
                          Tiene seña pagada. ¿Qué hacés con la seña?
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            variant="destructive"
                            className="h-9"
                            onClick={() => {
                              onNoShowWithDeposit(appointment, "keep");
                              setNoShowAsk(false);
                            }}
                          >
                            Perder seña
                          </Button>
                          <Button variant="secondary" className="h-9" onClick={() => setNoShowRefundOrigin((v) => !v)}>
                            Reembolsar seña
                          </Button>
                        </div>
                        {noShowRefundOrigin && (
                          <DevolucionSenaForm
                            monto={Number(appointment.deposit_paid) || null}
                            onConfirm={(d) => {
                              onNoShowWithDeposit(appointment, "return", d);
                              setNoShowRefundOrigin(false);
                              setNoShowAsk(false);
                            }}
                          />
                        )}
                        <button
                          type="button"
                          className="w-full text-center text-xs text-muted-foreground transition hover:text-foreground"
                          onClick={() => {
                            setNoShowAsk(false);
                            setNoShowRefundOrigin(false);
                          }}
                        >
                          Volver
                        </button>
                      </div>
                    )}

                    {!noShowAsk && (
                      <button
                        onClick={() =>
                          appointment.deposit_status === "paid"
                            ? setNoShowAsk(true)
                            : onChangeStatus(appointment, "no_show")
                        }
                        className="pr-opcion turno-color w-full h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-2"
                        style={{ ["--tono" as string]: STATUS_META.no_show.dot }}
                      >
                        No asistió
                      </button>
                    )}

                      </div>
                    )}
                  </>
                );
              })()}

              {/* Segunda fila: Reprogramar turno · Cancelar turno (o el estado final del turno) */}
              <div className="space-y-2">
                {/* Cancelar turno — acción operativa, solo mientras el turno
                    todavía no ARRANCÓ (hasStarted, misma hora de inicio que
                    Confirmar/No asistió — no la hora de fin de isPast): una
                    vez que llegó la hora, cancelar ya no tiene sentido, o se
                    cobra, arriba, o se marca "No asistió" junto al estado.
                    Si ya está cancelado/no asistió, se muestra el estado +
                    quién lo canceló, sin botón. */}
                {(() => {
                  const cancelled = appointment.status === "cancelled";
                  const noShow = appointment.status === "no_show";
                  const dot = STATUS_META[noShow ? "no_show" : "cancelled"].dot;

                  if (cancelled || noShow) {
                    // "Cancelado por X" — mismo historial (cobro_events)
                    // que ya usa Mi Agenda, ahora también escrito desde acá
                    // (ver onChangeStatus/onCancelWithDeposit) y sincronizado
                    // desde Supabase al cargar (ver arriba), no solo un
                    // username/email crudo.
                    const cancelEvent = cancelled
                      ? readHistorialCobro(appointment.id).find((e) => e.action === "Canceló")
                      : null;
                    return (
                      <div className="space-y-1.5">
                        <div
                          className="w-full h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
                          style={{
                            background: withAlpha(dot, 0.12),
                            color: dot,
                            boxShadow: `inset 0 0 0 1px ${withAlpha(dot, 0.38)}`,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ background: dot, boxShadow: `0 0 10px ${dot}` }}
                          />
                          {noShow ? "No asistió" : "Cancelado"}
                        </div>
                        {cancelEvent && (
                          <div className="text-center text-xs text-muted-foreground">
                            Cancelado por <span className="font-semibold text-foreground/85">{attributionLabel(cancelEvent)}</span>
                            {" · "}{cancelEvent.time}
                          </div>
                        )}
                        {cancelEvent?.reason && (
                          <div className="text-center text-xs text-muted-foreground/80">
                            Motivo: {cancelEvent.reason}
                          </div>
                        )}
                        {cancelled && !cancelEvent?.reason && appointment.cancel_reason && (
                          <div className="text-center text-sm font-semibold" style={{ color: dot }}>
                            {appointment.cancel_reason}
                          </div>
                        )}
                      </div>
                    );
                  }

                  // Un turno se puede cancelar también cuando ya empezó o pasó la hora (el cliente no
                  // vino): si tiene seña pagada, ahí se decide qué hacer con ella.

                  // Motivo obligatorio antes de poder confirmar — nada se
                  // cancela con un solo toque. El textarea vacío bloquea los
                  // botones de acción en ambas ramas (con/sin seña).
                  const cancelReasonMissing = !cancelReason.trim();
                  return confirmCancel ? (
                    <div
                      className="rounded-xl p-2.5 space-y-2"
                      style={{
                        background: withAlpha(dot, 0.08),
                        boxShadow: `inset 0 0 0 1px ${withAlpha(dot, 0.36)}`,
                      }}
                    >
                      <div className="text-xs text-center" style={{ color: dot }}>
                        {appointment.deposit_status === "paid"
                          ? "Tiene seña pagada. ¿Qué hacés con la seña?"
                          : "Motivo de cancelación"}
                      </div>
                      <textarea
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Escribí por qué se cancela el turno..."
                        rows={2}
                        className="pr-campo w-full resize-none rounded-xl px-3 py-2 text-sm outline-none"
                      />
                      {appointment.deposit_status === "paid" ? (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              variant="destructive"
                              className="h-9"
                              disabled={cancelReasonMissing}
                              onClick={() => {
                                onCancelWithDeposit(appointment, "keep", cancelReason.trim());
                                setConfirmCancel(false);
                                setCancelReason("");
                              }}
                            >
                              Perder seña
                            </Button>
                            <Button
                              variant="secondary"
                              className="h-9"
                              disabled={cancelReasonMissing}
                              onClick={() => setRefundOrigin((v) => !v)}
                            >
                              Reembolsar seña
                            </Button>
                          </div>
                          {refundOrigin && (
                            <DevolucionSenaForm
                              monto={Number(appointment.deposit_paid) || null}
                              motivoExterno={cancelReason}
                              onConfirm={(d) => {
                                onCancelWithDeposit(appointment, "return", cancelReason.trim(), d);
                                setRefundOrigin(false);
                                setConfirmCancel(false);
                                setCancelReason("");
                              }}
                            />
                          )}
                          <button
                            type="button"
                            className="w-full text-center text-xs text-muted-foreground hover:text-foreground transition"
                            onClick={() => {
                              setConfirmCancel(false);
                              setCancelReason("");
                            }}
                          >
                            Volver
                          </button>
                        </>
                      ) : senaPorRevisar ? (
                        <SenaAlCancelar
                          sena={senaPorRevisar}
                          motivo={cancelReason}
                          onConfirm={(d) => {
                            onCancelWithReview(appointment, senaPorRevisar.id, d, cancelReason.trim());
                            setConfirmCancel(false);
                            setCancelReason("");
                          }}
                          onVolver={() => {
                            setConfirmCancel(false);
                            setCancelReason("");
                          }}
                        />
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            variant="secondary"
                            className="h-9"
                            onClick={() => {
                              setConfirmCancel(false);
                              setCancelReason("");
                            }}
                          >
                            Volver
                          </Button>
                          <Button
                            variant="destructive"
                            className="h-9"
                            disabled={cancelReasonMissing || buscandoSena}
                            onClick={() => {
                              onCancel(appointment, cancelReason.trim());
                              setConfirmCancel(false);
                              setCancelReason("");
                            }}
                          >
                            Confirmar cancelación
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : appointment.status !== "charged" && (puedeCancelar || (puedeReprogramar && !isPast)) ? (
                    <div className="grid grid-cols-2 gap-3">
                      {!isPast && puedeReprogramar && (
                        <button
                          onClick={() => onEdit(appointment)}
                          className={cn("pr-opcion flex h-12 items-center justify-center gap-2 rounded-full text-sm font-semibold active:scale-[0.99]", !puedeCancelar && "col-span-2")}
                        >
                          <CalendarSync className="h-[18px] w-[18px]" />
                          Reprogramar
                        </button>
                      )}
                      {puedeCancelar && (
                      <button
                        onClick={() => setConfirmCancel(true)}
                        className={cn(
                          "pr-opcion cj-rojo flex h-12 items-center justify-center gap-2 rounded-full text-sm font-semibold active:scale-[0.99]",
                          (isPast || !puedeReprogramar) && "col-span-2",
                        )}
                      >
                        <Trash2 className="h-[18px] w-[18px]" />
                        Cancelar
                      </button>
                      )}
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
          )}

          {displayNote && (
            <div className="space-y-2 text-sm">
              <div className="cj-tarjeta px-3.5 py-2.5">
                <div className="cj-suave mb-1 text-[10px] uppercase tracking-wide">
                  Notas
                </div>
                <div className="cj-texto whitespace-pre-wrap break-words text-sm">
                  {displayNote}
                </div>
              </div>
            </div>
          )}
        </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
});

function WeekView({
  start,
  appointments,
  schedule,
  onApptClick,
  onSlotClick,
}: {
  start: Date;
  appointments: Appointment[];
  schedule: ReturnType<typeof useAgendaData>["schedule"];
  onApptClick: (a: Appointment) => void;
  onSlotClick: (date: Date) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const openDays = days
    .map((d) => getScheduleForDate(schedule, d))
    .filter((day): day is NonNullable<typeof day> => Boolean(day?.enabled));
  const hourStart = openDays.length
    ? Math.floor(Math.min(...openDays.map((day) => parseScheduleTime(day.start))))
    : 0;
  const hourEnd = openDays.length
    ? Math.ceil(Math.max(...openDays.map((day) => parseScheduleTime(day.end))))
    : 0;
  const HOURS = openDays.length
    ? Array.from({ length: Math.max(0, hourEnd - hourStart) }, (_, i) => hourStart + i)
    : [];

  return (
    <section className="glass rounded-2xl p-2 sm:p-3">
      <div className="overflow-x-auto">
        <div
          className="grid min-w-[900px]"
          style={{ gridTemplateColumns: `64px repeat(7, minmax(120px,1fr))` }}
        >
          <div />
          {days.map((d) => {
            const isToday = startOfDay(new Date()).getTime() === startOfDay(d).getTime();
            const daySchedule = getScheduleForDate(schedule, d);
            const isClosed = !daySchedule?.enabled;
            return (
              <div
                key={d.toISOString()}
                className={cn(
                  "px-2 pb-2 pt-1 border-l border-white/[0.04] text-center",
                  isClosed && "opacity-50",
                )}
              >
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {fmtShortDow(d)}
                </div>
                <div className={cn("text-sm font-semibold", isToday && "text-primary")}>
                  {d.getDate()}
                </div>
              </div>
            );
          })}

          <div className="relative sticky left-0 z-30 bg-[#111323] border-r border-white/[0.06]">
            {HOURS.map((h) => (
              <div
                key={h}
                className="text-[11px] text-muted-foreground pr-2 text-right select-none"
                style={{ height: ROW_PX }}
              >
                <span className="relative -top-2">{String(h).padStart(2, "0")}:00</span>
              </div>
            ))}
          </div>

          {days.map((d) => {
            const daySchedule = getScheduleForDate(schedule, d);
            const isClosed = !daySchedule?.enabled;
            const dayAppts = appointments.filter((a) => {
              const ad = new Date(a.starts_at);
              return (
                a.status !== "cancelled" &&
                ad.getFullYear() === d.getFullYear() &&
                ad.getMonth() === d.getMonth() &&
                ad.getDate() === d.getDate()
              );
            });
            return (
              <div key={d.toISOString()} className="relative border-l border-white/[0.055] bg-white/[0.006]">
                {isClosed ? (
                  <div className="absolute inset-0 grid place-items-center bg-black/10 text-[11px] text-muted-foreground text-center px-2">
                    Negocio cerrado
                  </div>
                ) : (
                  HOURS.map((h) => (
                    <div
                      key={h}
                      className="border-t border-white/[0.04] hover:bg-white/[0.02] transition cursor-pointer"
                      style={{ height: ROW_PX }}
                      onClick={() => {
                        const dt = new Date(d);
                        dt.setHours(h, 0, 0, 0);
                        onSlotClick(dt);
                      }}
                    />
                  ))
                )}
                {dayAppts.map((a) => {
                  const start = new Date(a.starts_at);
                  const startH = start.getHours() + start.getMinutes() / 60;
                  const dur = Math.max(0.5, Number(a.duration_min ?? 30) / 60);
                  const top = (startH - hourStart) * ROW_PX + 2;
                  const height = Math.max(18, dur * ROW_PX - 4);
                  if (top < 0 || top > (hourEnd - hourStart) * ROW_PX) return null;
                  const meta = metaForAppt(a);
                  return (
                    <div
                      key={a.id}
                      className="absolute left-1 right-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:z-10 hover:scale-[1.01] transition overflow-hidden"
                      style={{
                        top,
                        height,
                        ...statusNeonStyle(meta.dot, meta.border, meta.bg),
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onApptClick(a);
                      }}
                    >
                      <div
                        className="text-[8px] font-semibold leading-none truncate"
                        style={{ color: meta.dot }}
                      >
                        {fmtTime(start)}
                        {a.duration_min
                          ? ` – ${fmtTime(new Date(start.getTime() + Number(a.duration_min) * 60000))}`
                          : ""}
                      </div>
                      <div className="text-[10px] font-semibold truncate leading-[1.05] mt-0.5" style={{ color: TURNO_NAME_COLOR }}>
                        {a.client_name || "—"}
                      </div>
                      <div className="text-[9px] truncate leading-[1.05] mt-0.5" style={{ color: TURNO_SERVICE_COLOR }}>
                        {a.service_name}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Month view: grilla mensual con conteo de turnos por día
// ---------------------------------------------------------------------------
function MonthView({
  cursor,
  appointments,
  onApptClick,
  onPickDay,
}: {
  cursor: Date;
  appointments: Appointment[];
  onApptClick: (a: Appointment) => void;
  onPickDay: (d: Date) => void;
}) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const leading = (first.getDay() + 6) % 7; // lunes = 0
  const totalCells = Math.ceil((leading + last.getDate()) / 7) * 7;
  const cells = Array.from({ length: totalCells }, (_, i) => {
    const dayNum = i - leading + 1;
    if (dayNum < 1 || dayNum > last.getDate()) return null;
    return new Date(year, month, dayNum);
  });
  const today = startOfDay(new Date()).getTime();

  const apptByDay = new Map<string, Appointment[]>();
  appointments.forEach((a) => {
    const k = new Date(a.starts_at).toLocaleDateString("sv-SE");
    if (!apptByDay.has(k)) apptByDay.set(k, []);
    apptByDay.get(k)!.push(a);
  });

  return (
    <section className="glass rounded-2xl p-2 sm:p-3">
      <div className="grid grid-cols-7 gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => (
          <div key={d} className="px-2 py-1.5 text-center">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((d, i) => {
          if (!d) return <div key={i} className="h-24 rounded-xl bg-white/[0.015]" />;
          const k = d.toLocaleDateString("sv-SE");
          const items = apptByDay.get(k) ?? [];
          const isToday = startOfDay(d).getTime() === today;
          return (
            <button
              key={i}
              onClick={() => onPickDay(d)}
              className={cn(
                "h-24 rounded-xl p-2 text-left transition border",
                isToday
                  ? "border-primary/40 bg-primary/10"
                  : "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.05]",
              )}
            >
              <div
                className={cn(
                  "text-xs font-semibold",
                  isToday ? "text-primary" : "text-foreground/85",
                )}
              >
                {d.getDate()}
              </div>
              <div className="mt-1 space-y-1">
                {items.slice(0, 2).map((a) => {
                  const meta = metaForAppt(a);
                  return (
                    <div
                      key={a.id}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onApptClick(a);
                      }}
                      className="text-[10px] truncate rounded px-1.5 py-0.5"
                      style={{
                        background: meta.bg,
                        color: meta.dot,
                      }}
                    >
                      {fmtTime(new Date(a.starts_at))} {a.client_name || "—"}
                    </div>
                  );
                })}
                {items.length > 2 && (
                  <div className="text-[10px] text-muted-foreground">+{items.length - 2} más</div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
