import { MisResenas } from "@/components/resenas/mis-resenas";
import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { estiloEstado } from "@/lib/estado-visual";
import React, { useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { AppShell } from "@/components/app-shell";
import { FichajeProfesionalCard } from "@/components/professionals/fichaje-profesional-card";
import { FichajeAdminSummaryCard } from "@/components/professionals/fichaje-admin-summary-card";
import { Topbar } from "@/components/topbar";
import {
  Star,
  ClipboardList,
  History,
  Clock,
  ChevronLeft,
  ChevronRight,
  CalendarPlus,
  CreditCard,
  HandCoins,
  Trash2,
  UserRound,
  Coffee,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { ClosedDayBanner } from "@/components/agenda/closed-day-banner";
import { DateRangePicker } from "@/components/date-range-picker";
import { useAuth } from "@/hooks/use-auth";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { registerPayment } from "@/components/cash-register/register-payment";
import { supabase } from "@/integrations/supabase/client";
import { fetchVentasSinComision } from "@/lib/ventas-sin-comision";
import {
  useProfessionals, useProfPayments,
  useProfTurnos,
  useProfSettlementRuns, useProfSettlementRunPayments, useProfAdvances, useProfVentasAnuladas,
  useProfPresentismo,
  useProfCommissionRecords, useProfTipRecords,
  useProfCommissionEvents, useProfTipEvents,
  useConfirmSettlementRun, useObserveSettlementRun,
  fetchSettlementRunServices,
  fetchSettlementRunSales,
  fetchPendingVentasForProfessional,
  type ProfTurno, type SettlementRun,
} from "@/hooks/use-professionals-data";
import {
  buildComprobanteText,
  buildAdvanceComprobanteText,
  buildItemsComprobanteText,
  downloadComprobante,
  shareComprobante,
} from "@/lib/settlement-comprobante";
import {
  buildHistorialMovimientos,
  computeLiquidacionSummary,
  resolveVentaDate,
  type MovimientoAjuste,
  type MovimientoDeduccion,
  type HistorialAdvanceRow,
  type HistorialVentaAnuladaRow,
  type HistorialPresentismoRow,
} from "@/lib/historial-movimientos";
import {
  PagoDetalleContent,
  AdelantoDetalleContent,
  AjusteDetalleContent,
  DeduccionDetalleContent,
  VentaAnuladaDetalleContent,
  PresentismoDetalleContent,
  type PagoDetalleService,
} from "@/components/liquidaciones/movimiento-detalle-content";
import {
  VentaRow,
  MovRow,
  UnifiedMovimientosHeader,
  useDayCollapse,
  renderCollapsibleDays,
  withDayHeaders,
  StatCard,
} from "@/components/liquidaciones/unified-row";
import { money, displayResponsable, liquidacionesCerradas } from "@/components/liquidaciones/movimiento-format";
import { advanceMethodLabel, advanceOriginLabel } from "@/lib/advance-origin";
import { HistorialTabs } from "@/components/professionals/historial-tabs";
import { AgendaCenteredModal } from "@/components/agenda/agenda-drawer";
import { SlotScaleSelect, readStoredSlotMinutes, SLOT_STORAGE_KEY, type SlotMinutes } from "@/components/agenda/slot-scale-select";
import { HorarioEspecialPanel } from "@/components/professionals/horario-especial-panel";
import { applyPromotionDiscount, resolvePromotionBadgeLabel, type EmployeeCommissionMap, type Promotion } from "@/lib/service-pricing";
import { cancelAppointment, type Appointment as AgendaAppointment } from "@/components/agenda/use-agenda-data";
import { crearAccionesTurno } from "@/components/agenda/appointment-actions";
import { AppointmentDetailDialog, BlockHoursDialog } from "@/routes/agenda";
import { usePerfilPropio } from "@/hooks/use-perfil-propio";
import { useAgendaData } from "@/components/agenda/use-agenda-data";
import { resolveDaySchedule } from "@/lib/availability";
import { getPublicVisibility, normalizePublicBooleanMap } from "@/components/settings/shared";
import { type HistorialEvento, readHistorialCobro, appendHistorialCobro, syncHistorialFromDB, attributionLabel } from "@/lib/cobro-historial";
import { AppointmentDialog } from "@/components/agenda/appointment-dialog";
import { useCajaData } from "@/components/cash-register/use-caja-data";
import { NuevaVentaTab } from "@/routes/cash-register";
import { toast } from "sonner";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import {
  resolveServicePricing,
  type EmployeeServiceOverrideMap,
} from "@/lib/service-pricing";

export const Route = createFileRoute("/professionals")({
  // ?tab=resenas&resena=… abre «Mis reseñas» (lo usan los avisos).
  validateSearch: (search: Record<string, unknown>): { tab?: string; resena?: string } => ({
    ...(typeof search.tab === "string" ? { tab: search.tab } : {}),
    ...(typeof search.resena === "string" ? { resena: search.resena } : {}),
  }),
  component: ProfessionalsPage,
});

type TabKey = "turnos" | "historial-pagos" | "historial" | "resenas";
type RangeKey = "hoy" | "semana" | "mes" | "custom";

function toLocalISODate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseLocalISODate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  const fallback = new Date();
  const date = new Date(y || fallback.getFullYear(), (m || fallback.getMonth() + 1) - 1, d || fallback.getDate());
  date.setHours(0, 0, 0, 0);
  return date;
}

function monthLabelEs(date: Date) {
  const label = date.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function sameLocalDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function buildMonthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const firstDayMonday = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(first.getDate() - firstDayMonday);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

function getPresetRange(range: Exclude<RangeKey, "custom">) {
  const now = new Date();
  const today = toLocalISODate(now);

  if (range === "hoy") return { from: today, to: today };

  if (range === "semana") {
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return { from: toLocalISODate(monday), to: toLocalISODate(sunday) };
  }

  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: toLocalISODate(firstDay), to: toLocalISODate(lastDay) };
}



const MANUAL_PENDING_KEY = "clippr_pending_manual_charges";

type ManualPendingCharge = {
  id: string;
  business_id: string;
  employee_id: string | null;
  client_name: string | null;
  service_name: string | null;
  service_price: number | null;
  starts_at: string;
  notes?: string | null;
};

function readManualPendingCharges(): ManualPendingCharge[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(MANUAL_PENDING_KEY) || "[]") as ManualPendingCharge[];
  } catch {
    return [];
  }
}

function saveManualPendingCharge(charge: ManualPendingCharge) {
  if (typeof window === "undefined") return;
  const current = readManualPendingCharges();
  const next = [charge, ...current.filter((item) => item.id !== charge.id)];
  window.localStorage.setItem(MANUAL_PENDING_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent("clippr:manual-pending-updated"));
}

function shortName(email: string | null | undefined): string {
  if (!email) return "Sistema";
  const local = email.split("@")[0];
  return local.split(/[._-]/)[0].charAt(0).toUpperCase() + local.split(/[._-]/)[0].slice(1);
}

// Usuario que cobró/pagó: email completo antes del "@" (ej. alangmelgar).
// Solo cae en "Recepción" si no hay email de sesión.
function emailUsername(email: string | null | undefined): string {
  const raw = String(email ?? "").trim();
  if (!raw) return "Recepción";
  return raw.includes("@") ? raw.split("@")[0] || "Recepción" : raw;
}


const COLORS = [
  { color: "from-cyan-400 to-cyan-600", ring: "ring-cyan-400/60" },
  { color: "from-emerald-300 to-emerald-500", ring: "ring-emerald-400/60" },
  { color: "from-violet-300 to-violet-500", ring: "ring-violet-400/60" },
  { color: "from-sky-300 to-sky-500", ring: "ring-sky-400/60" },
  { color: "from-rose-300 to-rose-500", ring: "ring-rose-400/60" },
  { color: "from-cyan-300 to-cyan-500", ring: "ring-cyan-400/60" },
];

function ProfessionalsPage() {
  const { businessId, profile, permissions, activeBranchId } = useAuth();
  const { data: professionals = [], isLoading } = useProfessionals(businessId, activeBranchId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("turnos");
  const perfilPropio = usePerfilPropio();
  const pestanaPedida = useRouterState({ select: (s) => (s.location.search as { tab?: string; resena?: string }) });
  useEffect(() => {
    if (pestanaPedida.tab === "resenas") setTab("resenas");
  }, [pestanaPedida.tab, pestanaPedida.resena]);
  // Always start on "hoy" — never remember last session's range
  const initialToday = useMemo(() => getPresetRange("hoy"), []);
  const [range, setRange] = useState<RangeKey>("hoy");
  const [fromDate, setFromDate] = useState(initialToday.from);
  const [toDate, setToDate] = useState(initialToday.to);

  function applyRange(nextRange: Exclude<RangeKey, "custom">) {
    const next = getPresetRange(nextRange);
    setRange(nextRange);
    setFromDate(next.from);
    setToDate(next.to);
  }


  const profileEmployeeId = (profile as { employee_id?: string | null } | null)?.employee_id ?? null;
  // Quien tiene un perfil de barbero vinculado (barbero, o un administrador que atiende clientes)
  // ve SOLO su propio panel, nunca la lista completa.
  const hasOwnPanel = !!profileEmployeeId;
  const isProfessional = profile?.role === "profesional" || hasOwnPanel;
  const isProfessionalAccess = isProfessional && hasOwnPanel;
  const conMiPerfil = perfilPropio && isProfessionalAccess;

  const ownProfessional = useMemo(() => {
    if (!isProfessionalAccess || !profileEmployeeId) return null;
    return professionals.find((p) => p.id === profileEmployeeId) ?? null;
  }, [isProfessionalAccess, professionals, profileEmployeeId]);

  // Un profesional SOLO ve su propio perfil (vacío si no tiene uno vinculado).
  // Nunca la lista completa.
  const visibleProfessionals = useMemo(
    () => (isProfessional ? (ownProfessional ? [ownProfessional] : []) : professionals),
    [isProfessional, ownProfessional, professionals],
  );

  const empId = isProfessional
    ? ownProfessional?.id ?? null
    : activeId ?? visibleProfessionals[0]?.id ?? null;

  useEffect(() => {
    if (profile?.role !== "profesional") return;
    console.log(
      "[link] panel profesional →",
      "profile.employee_id:", profileEmployeeId,
      "| employees cargados:", professionals.map((p) => p.id),
      "| employee encontrado:", ownProfessional?.id ?? "NINGUNO (no hay match)",
    );
  }, [profile?.role, profileEmployeeId, professionals, ownProfessional]);

  useEffect(() => {
    if (tab !== "turnos") return;
    if (toDate !== fromDate) setToDate(fromDate);
  }, [tab, fromDate, toDate]);

  const canOperateSelectedPanel = !!empId && (
    isProfessionalAccess ? ownProfessional?.id === empId : true
  );

  // Modo de aprobación de cobros y switches de agenda — todos por profesional
  // (configurados en Equipo → Editar profesional, no por rol de login). Se
  // traen los 4 mapas completos y se deriva el valor del profesional activo.
  const [employeeApprovalEnabledMap, setEmployeeApprovalEnabledMap] = useState<
    Record<string, boolean>
  >({});
  const [employeeApprovalModeMap, setEmployeeApprovalModeMap] = useState<
    Record<string, "auto" | "manual">
  >({});
  const [employeeCanAddTurnoMap, setEmployeeCanAddTurnoMap] = useState<
    Record<string, boolean>
  >({});
  const [employeeShowWhatsappMap, setEmployeeShowWhatsappMap] = useState<Record<string, boolean>>({});
  const [employeeCanEditScheduleMap, setEmployeeCanEditScheduleMap] = useState<Record<string, boolean>>({});
  const [employeeCanCancelTurnoMap, setEmployeeCanCancelTurnoMap] = useState<
    Record<string, boolean>
  >({});
  // Mismo switch "Acepta reservas en línea" que Equipo — no hay un estado
  // "Activo/Inactivo" separado para esto, es literalmente el mismo dato
  // (_publicVisibility.employees, con fallback al key legacy _employeeOnline).
  const [employeeOnlineMap, setEmployeeOnlineMap] = useState<Record<string, boolean>>({});

  // Un admin/recepción viendo esta pantalla siempre puede agregar/cancelar
  // turnos; un profesional viendo la suya solo si tiene el switch activado
  // en Equipo (por profesional, no por rol de login).
  // Un administrador con perfil de barbero conserva sus permisos de administrador.
  const isRoleProfessional = profile?.role === "profesional";
  const canAddTurno = canOperateSelectedPanel && (!isProfessionalAccess || !isRoleProfessional || (!!empId && employeeCanAddTurnoMap[empId] === true));
  const canDeleteTurno = canOperateSelectedPanel && (!isProfessionalAccess || !isRoleProfessional || (!!empId && employeeCanCancelTurnoMap[empId] === true));
  // Cambiar o bloquear su propio horario también es un permiso: apagado hasta que se lo den.
  const canEditOwnSchedule = isProfessionalAccess && (!isRoleProfessional || (!!empId && employeeCanEditScheduleMap[empId] === true));
  useEffect(() => {
    if (isProfessionalAccess && ownProfessional?.id && activeId !== ownProfessional.id) {
      setActiveId(ownProfessional.id);
    }
    // Si cambia la sucursal activa, `visibleProfessionals` cambia y el
    // `activeId` guardado puede quedar apuntando a alguien que ya no está
    // en esa lista — se re-selecciona el primero disponible en vez de
    // dejar un id huérfano (eso rompía `activeColor` más abajo).
    if (!isProfessional) {
      const stillValid = !!activeId && visibleProfessionals.some((p) => p.id === activeId);
      if (!stillValid && visibleProfessionals[0]?.id) {
        setActiveId(visibleProfessionals[0].id);
      }
    }
  }, [activeId, isProfessional, isProfessionalAccess, ownProfessional?.id, visibleProfessionals]);

  // Reset date filter to "hoy" whenever the active professional changes
  const prevEmpIdRef = React.useRef<string | null>(null);
  useEffect(() => {
    const currentEmpId = empId;
    if (prevEmpIdRef.current !== null && prevEmpIdRef.current !== currentEmpId) {
      const today = getPresetRange("hoy");
      setRange("hoy");
      setFromDate(today.from);
      setToDate(today.to);
    }
    prevEmpIdRef.current = currentEmpId;
  }, [empId]);

  useEffect(() => {
    if (!businessId) return;
    supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle()
      .then(({ data }) => {
        const schedule = (data?.schedule as Record<string, unknown> | null) ?? {};
        setEmployeeApprovalEnabledMap(
          (schedule._employeeApprovalEnabled as Record<string, boolean>) ?? {},
        );
        setEmployeeApprovalModeMap(
          (schedule._employeeApprovalMode as Record<string, "auto" | "manual">) ?? {},
        );
        setEmployeeCanAddTurnoMap(
          (schedule._employeeAgendaAdd as Record<string, boolean>) ?? {},
        );
        setEmployeeCanCancelTurnoMap(
          (schedule._employeeAgendaCancel as Record<string, boolean>) ?? {},
        );
        setEmployeeCanEditScheduleMap((schedule._employeeScheduleEdit as Record<string, boolean>) ?? {});
        setEmployeeShowWhatsappMap(
          (schedule._employeeShowWhatsapp as Record<string, boolean>) ?? {},
        );
        const visibility = getPublicVisibility(schedule);
        setEmployeeOnlineMap(
          normalizePublicBooleanMap(visibility.employees ?? schedule._employeeOnline),
        );
      });
  }, [businessId]);
  // "disabled" acá representa "No cobra servicios" para este profesional
  // (nunca aparece el botón Cobrar/Enviar) — mismo criterio que antes tenía
  // el toggle global "Habilitar modo de aprobación" apagado.
  // El propietario en su propio panel tiene todo permitido: no depende de interruptores.
  const propietario = isProfessionalAccess && (!profile?.role || profile.role === "owner" || profile.role === "admin_general");
  const approvalModeEnabled = !!empId && (propietario || employeeApprovalEnabledMap[empId] === true);
  const approvalMode: "auto" | "manual" | "disabled" = !approvalModeEnabled
    ? "disabled"
    : !propietario && employeeApprovalModeMap[empId ?? ""] === "manual"
      ? "manual"
      : "auto";
  const active = useMemo(() => visibleProfessionals.find((p) => p.id === empId) ?? visibleProfessionals[0] ?? null, [visibleProfessionals, empId]);
  // Deriva el color SIEMPRE de `active` (ya resuelto con fallback), nunca
  // de `empId` directo: si `empId` no está en `visibleProfessionals`,
  // `findIndex` da -1 y `COLORS[-1]` es undefined → crash.
  const activeColor = useMemo(() => {
    if (!active) return COLORS[0];
    const idx = visibleProfessionals.findIndex((p) => p.id === active.id);
    return COLORS[idx >= 0 ? idx % COLORS.length : 0];
  }, [visibleProfessionals, active]);
  const initials = (active?.full_name ?? "?").split(/\s+/).map((s: string) => s[0]).slice(0, 2).join("").toUpperCase();

  const selectedDateObj = useMemo(() => parseLocalISODate(fromDate), [fromDate]);
  const selectedDayLabel = useMemo(() => {
    const t = selectedDateObj
      .toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })
      .replace(",", "");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }, [selectedDateObj]);

  const [dayPickerOpen, setDayPickerOpen] = React.useState(false);
  const [visibleMonth, setVisibleMonth] = React.useState(
    () => new Date(selectedDateObj.getFullYear(), selectedDateObj.getMonth(), 1)
  );

  React.useEffect(() => {
    if (tab === "turnos") {
      setVisibleMonth(new Date(selectedDateObj.getFullYear(), selectedDateObj.getMonth(), 1));
    }
  }, [tab, selectedDateObj]);

  const selectSingleDay = React.useCallback((date: Date) => {
    const day = toLocalISODate(date);
    setRange("custom");
    setFromDate(day);
    setToDate(day);
    setDayPickerOpen(false);
  }, []);

  // El selector de fecha de Mi Agenda pasa a modal centrado + portal (ver
  // el JSX más abajo) por el mismo motivo que CobroModal/AgendaCenteredModal:
  // fondo bloqueado mientras está abierto, y cierre con Esc en desktop.
  useBodyScrollLock(dayPickerOpen);
  React.useEffect(() => {
    if (!dayPickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDayPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dayPickerOpen]);

  const calendarDays = useMemo(() => buildMonthDays(visibleMonth), [visibleMonth]);

  // Sin perfil de barbero vinculado (y sin ser un acceso Profesional): esta sección es solo para
  // barberos. Se muestra un aviso en vez del panel.
  if (!hasOwnPanel && profile?.role !== "profesional") {
    const isOwnerLike = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
    const canGoSettings = isOwnerLike || permissions.configuracion === true;
    return (
      <AppShell>
        <Topbar title="Mi Panel" subtitle="Solo para profesionales" />
        <div className="mx-auto mt-6 max-w-md rounded-3xl bg-white/[0.04] p-8 text-center ring-1 ring-white/10">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-violet-400/15 ring-1 ring-violet-300/25">
            <ClipboardList className="h-7 w-7 text-violet-200" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold">Esta sección es solo para profesionales</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Acá cada profesional ve su agenda, ficha su jornada y consulta sus movimientos.
          </p>
          {canGoSettings && (
            <>
              <p className="mt-4 text-sm text-muted-foreground">
                Si vos también atendés clientes, activá <b className="text-foreground">Atiendo clientes</b> en Configuración → Equipo.
              </p>
              <Link
                to="/settings"
                className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-semibold text-white shadow-lg shadow-sky-500/20"
              >
                Ir a Configuración
              </Link>
            </>
          )}
        </div>
      </AppShell>
    );
  }

  if (isLoading) return (
    <AppShell><Topbar title="Mi Panel" subtitle="Tu agenda, fichaje y movimientos" />
      <div className="grid place-items-center py-32">
        <ClipprLoader size="screen" delayMs={130} />
      </div>
    </AppShell>
  );
  if (!active) return (
    <AppShell><Topbar title="Mi Panel" subtitle="Tu agenda, fichaje y movimientos" />
      <div className="glass rounded-3xl p-8 text-center text-sm text-muted-foreground">Sin profesionales configurados.</div>
    </AppShell>
  );

  return (
    <AppShell>
      <Topbar title="Mi Panel" subtitle="Tu agenda, fichaje y movimientos" />
      <div className="app-premium-shell">
      
      <div className="pointer-events-none absolute left-1/2 top-[-120px] z-[-1] h-[620px] w-screen -translate-x-1/2 bg-[radial-gradient(circle_at_17%_4%,rgb(139_92_246_/_0.34),transparent_38%),radial-gradient(circle_at_76%_0%,rgb(79_125_255_/_0.30),transparent_36%),radial-gradient(circle_at_46%_96%,rgb(255_123_229_/_0.14),transparent_50%)] blur-[16px]" />
<div className="space-y-6 animate-fade-up">
      {/* Header card — una cuenta Profesional no lo ve (su foto ya está arriba a
          la derecha y su panel es solo el suyo); queda solo la jornada de hoy. */}
      {!isProfessional && (
      <div className="glass rounded-2xl md:rounded-3xl px-3 py-2 md:p-6 relative overflow-hidden">
        <div className="absolute -top-24 -left-16 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center gap-5 md:gap-6 relative">
          <div className="flex items-center gap-2.5 md:gap-4 flex-1 min-w-0">
            <div
              className={cn(
                "h-9 w-9 md:h-[68px] md:w-[68px] rounded-full overflow-hidden grid place-items-center text-sm md:text-2xl font-display font-semibold text-background bg-gradient-to-br shadow-[0_0_40px_-4px_rgba(251,191,36,0.55)] ring-1 ring-white/10",
                activeColor.color
              )}
            >
              {active.avatar_url ? (
                <img src={active.avatar_url} alt={active.full_name} className="h-full w-full object-cover" loading="lazy" />
              ) : (
                initials
              )}
            </div>
            {/* En celular: nombre y rol uno al lado del otro, en una sola línea;
                en escritorio se mantiene apilado como siempre. */}
            <div className="min-w-0 flex items-baseline gap-x-2 md:block">
              <div className="truncate text-base md:text-[26px] font-display font-semibold tracking-tight leading-tight">
                {active.full_name}
              </div>
              <div className="shrink-0 text-xs md:text-sm text-muted-foreground md:mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-1">
                <span className="md:hidden">·</span>
                <span>{active.role_label?.trim() || "Profesional"}</span>
              </div>
            </div>
          </div>

          {/* Barber selector: solo tiene sentido para cuentas que pueden
              administrar varios profesionales (Admin/Socio/Dueño). Una
              cuenta Profesional ya solo ve su propia ficha arriba (ver
              visibleProfessionals más abajo, que la colapsa a un único
              elemento) — renderizar igual esta fila para ese caso era
              directamente muerto: un solo avatar clickeable que no lleva a
              ningún lado. !isProfessional evita el render por completo (no
              un CSS hidden que deje el hueco), aprovechando mejor el alto
              de la tarjeta. */}
          {!isProfessional && (
            <div className="flex items-center gap-2 flex-wrap">
              {visibleProfessionals.map((p, idx) => {
                const isActive = p.id === empId;
                const isInactive = p.is_active === false;
                const c = COLORS[idx % COLORS.length];
                const ini = (p.full_name ?? "?").split(/\s+/).map((s: string) => s[0]).slice(0,2).join("").toUpperCase();
                return (
                  <button
                    key={p.id}
                    onClick={() => setActiveId(p.id)}
                    title={`${p.full_name ?? "Profesional"}${isInactive ? " · Inactivo" : ""}`}
                    className={cn(
                      "h-9 w-9 rounded-full overflow-hidden grid place-items-center text-[13px] font-semibold transition-all ring-1",
                      isActive
                        ? `bg-gradient-to-br ${c.color} text-background ${c.ring} ring-2 shadow-[0_0_20px_-2px_rgba(251,191,36,0.45)]`
                        : "bg-white/[0.03] text-muted-foreground ring-white/10 hover:ring-white/20",
                      isInactive && "opacity-45 grayscale",
                    )}
                    aria-label={p.full_name ?? ""}
                  >
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt={p.full_name ?? "Profesional"} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      ini
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}

      {isProfessionalAccess && (
        <FichajeProfesionalCard
          businessId={businessId}
          employeeId={profileEmployeeId}
          activeBranchId={activeBranchId}
        />
      )}

      {/* Tabs */}
      {/* pb-3: separación garantizada hacia la fila de fecha/acciones de
          abajo — a diferencia de un margin-top ahí, este padding no puede
          "colapsar" ni perderse, así que asegura el aire pedido sin
          depender de cómo el navegador resuelva márgenes adyacentes. */}
      <div className={cn("grid gap-1.5 sm:gap-3 pb-3", conMiPerfil ? "grid-cols-5 max-sm:gap-1" : "grid-cols-4")}>
        {([
          { key: "turnos",             label: "Mi Agenda",             Icon: ClipboardList, tint: "text-cyan-300" },
          { key: "historial",         label: "Historial",             Icon: History,       tint: "text-sky-300"   },
          { key: "historial-pagos",    label: "Movimientos",           Icon: HandCoins,     tint: "text-amber-300" },
          { key: "resenas",            label: "Mis reseñas",           Icon: Star,          tint: "text-violet-300" },
        ] as const).map(({ key, label, Icon, tint }) => {
          const isActive = tab === key;
          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              data-activo={isActive || undefined}
              className={cn(
                "panel-tab glass rounded-2xl min-w-0 py-4 flex flex-col items-center gap-1.5 transition-all",
                isActive
                  ? "ring-1 ring-primary/40 shadow-[0_0_30px_-10px_var(--neon-blue)] bg-white/[0.04]"
                  : "hover:bg-white/[0.04]"
              )}
            >
              <Icon className={cn("h-5 w-5", isActive ? tint : "text-muted-foreground")} />
              <span className={cn("max-w-full truncate font-medium sm:text-sm", conMiPerfil ? "text-[10px] tracking-tight" : "text-xs", isActive ? "text-foreground" : "text-muted-foreground")}>
                {label}
              </span>
            </button>
          );
        })}
        {/* Datos propios: abre «Mi perfil», igual que en la cuenta sin negocio. */}
        {conMiPerfil ? (
          <Link to="/mi-perfil" className="panel-tab glass rounded-2xl min-w-0 py-4 flex flex-col items-center gap-1.5 transition-all hover:bg-white/[0.04]">
            <UserRound className="h-5 w-5 text-muted-foreground" />
            <span className="max-w-full truncate text-[10px] font-medium tracking-tight text-muted-foreground sm:text-sm">Mi perfil</span>
          </Link>
        ) : null}
      </div>

      {/* Vista admin/dueño: jornada de hoy del barbero seleccionado, con
          botón "Fichar jornada" (mismo flujo Escanear QR / Ingresar
          código que el panel propio, fichando en su nombre) + acceso al
          historial para correcciones manuales auditadas. */}
      {!isProfessional && !!empId && (
        <FichajeAdminSummaryCard
          businessId={businessId}
          employeeId={empId}
          activeBranchId={activeBranchId}
        />
      )}

      {profile?.role === "profesional" && !profileEmployeeId && (
        <div className="rounded-2xl px-4 py-3 text-xs ring-1 bg-cyan-500/8 ring-cyan-400/15 text-cyan-300">
          Este acceso profesional no tiene un profesional asociado. Asignalo desde Configuración → Equipo → Accesos para ver su panel.
        </div>
      )}

      {tab !== "turnos" && tab !== "historial-pagos" && tab !== "historial" && tab !== "resenas" && (
        <div className="flex justify-end -mt-3">
          <DateRangePicker
            from={fromDate}
            to={toDate}
            onChange={({ from, to }) => {
              setRange("custom");
              setFromDate(from);
              setToDate(to);
            }}
          />
        </div>
      )}

      {/* Content */}
      {tab === "turnos" && (
        <TurnosView
          businessId={businessId}
          empId={empId}
          showWhatsapp={!!empId && (propietario || employeeShowWhatsappMap[empId] === true)}
          fromDate={fromDate}
          toDate={fromDate}
          approvalMode={approvalMode}
          approvalModeEnabled={approvalModeEnabled}
          profile={profile}
          canOperate={canOperateSelectedPanel}
          equipoEnabled={approvalModeEnabled}
          canAddTurno={canAddTurno}
          canDeleteTurno={canDeleteTurno}
          canEditOwnSchedule={canEditOwnSchedule}
          dateControl={
            <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0 sm:gap-2 rounded-full bg-[#070814]/85 p-1 ring-1 ring-white/10 shadow-[0_0_24px_rgba(0,0,0,0.22)]">
              <button
                type="button"
                onClick={() => {
                  const today = getPresetRange("hoy").from;
                  setRange("hoy");
                  setFromDate(today);
                  setToDate(today);
                  setDayPickerOpen(false);
                }}
                className="whitespace-nowrap rounded-full bg-white/[0.04] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-muted-foreground ring-1 ring-white/10 transition hover:bg-white/[0.07] hover:text-white"
              >
                Hoy
              </button>

              <div className="relative min-w-0 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => setDayPickerOpen((v) => !v)}
                  className="relative inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full bg-[#070814]/95 px-2.5 sm:px-3 text-xs font-semibold text-foreground ring-1 ring-white/10 shadow-[0_0_18px_rgba(124,58,237,0.14)] transition hover:bg-[#0d1020] hover:ring-violet-300/25"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="tabular-nums">{selectedDayLabel}</span>
                </button>

                {dayPickerOpen && typeof document !== "undefined" && createPortal(
                  // createPortal a document.body + fixed centrado: antes
                  // era un "absolute left-0 top-11" anclado al botón
                  // trigger, sin portal — vivía dentro del <div
                  // className="relative z-10"> de AppShell (mismo trap de
                  // siempre) y con ancho fijo (336px) sin clamping,
                  // así que en mobile se abría pegado abajo y quedaba
                  // cortado por la barra "Mi Agenda". Ahora es un modal
                  // real: centrado, con backdrop, cierre al tocar afuera
                  // o con Esc, fondo bloqueado, y max-h con scroll interno
                  // si no entra completo.
                  <div
                    className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-3 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-black/75"
                    onClick={() => setDayPickerOpen(false)}
                  >
                    <div
                      className="glass-strong w-full max-w-[336px] shrink-0 overflow-hidden rounded-3xl border border-white/10 bg-[#050612] text-white shadow-[0_24px_80px_rgba(0,0,0,0.62),0_0_0_1px_rgba(124,58,237,0.08)]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap gap-2 border-b border-white/10 p-4">
                        {[
                          ["Hoy", getPresetRange("hoy").from],
                          ["Ayer", toLocalISODate(new Date(Date.now() - 24 * 60 * 60 * 1000))],
                        ].map(([label, value]) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => selectSingleDay(parseLocalISODate(value))}
                            className="rounded-full bg-white/[0.035] px-3 py-1.5 text-xs font-semibold text-white/60 ring-1 ring-white/10 transition hover:bg-white/[0.07] hover:text-white"
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="p-4">
                        <div className="mb-4 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => setVisibleMonth((m) => addMonths(m, -1))}
                            className="rounded-full p-2 text-white/45 transition hover:bg-white/[0.06] hover:text-white"
                            aria-label="Mes anterior"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <div className="text-base font-bold tracking-tight text-white">
                            {monthLabelEs(visibleMonth)}
                          </div>
                          <button
                            type="button"
                            onClick={() => setVisibleMonth((m) => addMonths(m, 1))}
                            className="rounded-full p-2 text-white/45 transition hover:bg-white/[0.06] hover:text-white"
                            aria-label="Mes siguiente"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-7 gap-y-2 text-center">
                          {["LU", "MA", "MI", "JU", "VI", "SÁ", "DO"].map((d) => (
                            <div key={d} className="pb-2 text-[11px] font-semibold tracking-[0.18em] text-white/28">
                              {d}
                            </div>
                          ))}

                          {calendarDays.map((day) => {
                            const selected = sameLocalDay(day, selectedDateObj);
                            const inMonth = day.getMonth() === visibleMonth.getMonth();
                            return (
                              <button
                                key={toLocalISODate(day)}
                                type="button"
                                onClick={() => selectSingleDay(day)}
                                className={cn(
                                  "mx-auto flex h-10 w-10 items-center justify-center rounded-xl text-sm font-semibold tabular-nums transition",
                                  selected
                                    ? "bg-gradient-to-br from-[#62A8FF] to-[#8B5CF6] text-white shadow-[0_0_24px_rgba(139,92,246,0.42)]"
                                    : inMonth
                                      ? "text-white/78 hover:bg-white/[0.07] hover:text-white"
                                      : "text-white/20 hover:bg-white/[0.04]",
                                )}
                              >
                                {day.getDate()}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>,
                  document.body,
                )}
              </div>
            </div>
          }
        />
      )}
      {tab === "historial-pagos" && (
        <LiquidacionesPanelView
          businessId={businessId}
          empId={empId}
          professionalName={active?.full_name ?? "Profesional"}
          canConfirmOrObserve={isProfessionalAccess && canOperateSelectedPanel}
        />
      )}
      {tab === "resenas" && <MisResenas />}
      {tab === "historial" && (
        <HistorialTabs businessId={businessId} empId={empId} />
      )}
      </div>
      </div>
    </AppShell>
  );
}



function UniversalDateFilter({
  range,
  fromDate,
  toDate,
  onPreset,
  onFromChange,
  onToChange,
}: {
  range: RangeKey;
  fromDate: string;
  toDate: string;
  onPreset: (range: Exclude<RangeKey, "custom">) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
      <div className="flex items-center gap-2">
        {([
          ["hoy", "Hoy"],
          ["semana", "Semana"],
          ["mes", "Mes"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onPreset(key)}
            className={cn(
              "rounded-full px-4 py-1.5 text-xs font-medium transition ring-1",
              range === key
                ? "bg-white/10 text-foreground ring-white/20"
                : "bg-white/[0.03] text-muted-foreground ring-white/10 hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <span>Desde</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => onFromChange(e.target.value)}
            className="rounded-full bg-white/[0.04] ring-1 ring-white/10 px-3 py-1.5 text-foreground focus:outline-none focus:ring-white/30"
          />
        </label>
        <label className="flex items-center gap-1.5">
          <span>Hasta</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => onToChange(e.target.value)}
            className="rounded-full bg-white/[0.04] ring-1 ring-white/10 px-3 py-1.5 text-foreground focus:outline-none focus:ring-white/30"
          />
        </label>
      </div>
    </div>
  );
}


function fmtMoney(n: number) {
  return "$" + Math.round(n).toLocaleString("es-AR");
}

type ProfessionalAppointmentProduct = {
  name: string;
  amount: number;
};

function parseProfessionalProductsFromNotes(raw?: string | null): ProfessionalAppointmentProduct[] {
  if (!raw) return [];

  const match = raw.match(/Productos agregados:\s*([\s\S]*?)(?:\n\s*\n|$)/i);
  const block = match?.[1]?.trim();
  if (!block) return [];

  return block
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-•]\s*/, ""))
    .filter(Boolean)
    .map((line) => {
      const parsed = line.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
      const name = (parsed?.[1] ?? line).trim();
      const priceText = parsed?.[2] ?? "";
      const amount = Number(priceText.replace(/[^0-9,-]/g, "").replace(",", ".")) || 0;
      return { name, amount };
    })
    .filter((product) => product.name.length > 0);
}

function stripBookingMetadataFromNote(raw?: string | null): string | null {
  if (!raw) return null;

  let clean = raw.replace("[PENDIENTE_CAJA]", "").trim();
  const clientNoteMatch = clean.match(/Notas del cliente:\s*([\s\S]*)/i);
  if (clientNoteMatch) clean = clientNoteMatch[1];

  clean = clean
    .split(/\s*(?:Productos agregados|Email|Origen|Tel[eé]fono|Fecha de nacimiento|Servicios seleccionados)\s*:/i)[0]
    .trim();

  return clean || null;
}

// ── Shared helpers (mirrors agenda.tsx) ──────────────────────────────────────
const DAY_MS = 86_400_000;
function startOfDay(d: Date) { const x = new Date(d); x.setHours(0,0,0,0); return x; }
function endOfDay(d: Date)   { const x = new Date(d); x.setHours(23,59,59,999); return x; }

function parseScheduleTime(value?: string | null) {
  if (!value) return 0;
  const [hh, mm = "0"] = String(value).split(":");
  return (Number(hh) || 0) + (Number(mm) || 0) / 60;
}

function minutesOfDayFromISO(value: string) {
  const d = new Date(value);
  return d.getHours() * 60 + d.getMinutes();
}

function minToHHMM(min: number) {
  const safe = Math.max(0, Math.min(24 * 60, Math.round(min)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function dateKeyAR(value: Date | string) {
  const d = typeof value === "string" ? new Date(value) : value;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function weekdayKey(date: Date) {
  return ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][date.getDay()];
}

function readScheduleDay(schedule: any, empId: string | null, date: Date) {
  const key = weekdayKey(date);
  const dateKey = dateKeyAR(date);

  const empSpecial =
    empId && schedule?._employeeSpecialDates?.[empId]?.[dateKey]
      ? schedule._employeeSpecialDates[empId][dateKey]
      : null;
  if (empSpecial) return empSpecial;

  const businessSpecial = schedule?._businessSpecialDates?.[dateKey] ?? schedule?.specialDates?.[dateKey] ?? null;
  const employeeNormal =
    empId && schedule?._employeeSchedules?.[empId]?.[key]
      ? schedule._employeeSchedules[empId][key]
      : empId && schedule?.employees?.[empId]?.[key]
        ? schedule.employees[empId][key]
        : null;
  const businessNormal = schedule?.[key] ?? schedule?.days?.[key] ?? null;

  return employeeNormal ?? businessSpecial ?? businessNormal ?? null;
}

function readBreakRange(schedule: any, empId: string | null, date: Date) {
  const day = readScheduleDay(schedule, empId, date);
  if (!day || day.enabled === false || !day.breakStart || !day.breakEnd) return null;
  const startMin = Math.round(parseScheduleTime(day.breakStart) * 60);
  const endMin = Math.round(parseScheduleTime(day.breakEnd) * 60);
  return endMin > startMin ? { startMin, endMin } : null;
}

// ── DayStripNav — same component as in agenda.tsx ────────────────────────────
function DayStripNav({ cursor, onSelect }: { cursor: Date; onSelect: (d: Date) => void }) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const today = startOfDay(new Date());
  // Pool: 180 days centered on cursor month — regenerates on month change
  const days = React.useMemo(() =>
    Array.from({ length: 181 }, (_, i) => new Date(startOfDay(cursor).getTime() + (i - 90) * DAY_MS)),
  [cursor.getFullYear(), cursor.getMonth()]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const cursorStr = cursor.toISOString().slice(0, 10);
    const idx = days.findIndex(d => d.toISOString().slice(0, 10) === cursorStr);
    if (idx === -1) return;
    const itemWidth = 56;
    container.scrollTo({ left: Math.max(0, idx * itemWidth - container.clientWidth / 2 + itemWidth / 2), behavior: "smooth" });
  }, [cursor, days]);

  // Month label always tracks selected cursor
  const monthLabel = cursor.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  const cursorStr = cursor.toISOString().slice(0, 10);
  const todayStr = today.toISOString().slice(0, 10);

  return (
    <div className="glass rounded-2xl mb-5 overflow-hidden">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <button onClick={() => onSelect(new Date(cursor.getFullYear(), cursor.getMonth() - 1, cursor.getDate()))}
            className="h-6 w-6 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition">
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="text-sm font-semibold capitalize">{monthLabel}</span>
          <button onClick={() => onSelect(new Date(cursor.getFullYear(), cursor.getMonth() + 1, cursor.getDate()))}
            className="h-6 w-6 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition">
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {cursorStr !== todayStr && (
          <button onClick={() => onSelect(startOfDay(new Date()))}
            className="text-xs font-medium text-cyan-300 hover:text-cyan-200 transition">Hoy</button>
        )}
      </div>
      <div ref={scrollRef} className="flex gap-1 overflow-x-auto px-3 pb-3 scroll-smooth"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
        {days.map((d) => {
          const dStr = d.toISOString().slice(0, 10);
          const isSelected = dStr === cursorStr;
          const isToday = dStr === todayStr;
          const dow = d.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", "").slice(0, 3);
          return (
            <button key={dStr} onClick={() => onSelect(startOfDay(d))}
              className={cn(
                "flex flex-col items-center gap-1 rounded-2xl py-2 transition-all shrink-0 w-[52px]",
                isSelected ? "text-white" : isToday ? "text-cyan-300 ring-1 ring-cyan-400/30 bg-cyan-500/10" : "text-muted-foreground hover:text-foreground hover:bg-white/[0.05]"
              )}
              style={isSelected ? { background: "linear-gradient(135deg, oklch(0.65 0.24 255), oklch(0.65 0.28 305))" } : undefined}
            >
              <span className="text-[10px] uppercase tracking-wider font-medium">{dow}</span>
              <span className="text-base font-semibold leading-none tabular-nums">{d.getDate()}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Colores de los turnos de Mi Panel: los mismos que la Agenda general.
const AGENDA_META = {
  pending: { label: "Reservado", bg: "oklch(0.38 0.2 220 / 0.4)", border: "oklch(0.72 0.2 210)", dot: "oklch(0.82 0.18 210)" },
  confirmed: { label: "Confirmado", bg: "rgba(124, 58, 237, 0.24)", border: "#A78BFA", dot: "#C4B5FD" },
  charged: { label: "Cobrado", bg: "oklch(0.38 0.2 150 / 0.55)", border: "oklch(0.76 0.2 150)", dot: "oklch(0.76 0.2 150)" },
  cancelled: { label: "Cancelado", bg: "oklch(0.3 0.02 270 / 0.38)", border: "oklch(0.62 0.03 270)", dot: "oklch(0.76 0.02 270)" },
  no_show: { label: "No asistió", bg: "oklch(0.34 0.2 25 / 0.58)", border: "oklch(0.68 0.22 25)", dot: "oklch(0.68 0.22 25)" },
  deposit: { label: "Seña pendiente", bg: "oklch(0.88 0.18 95 / 0.3)", border: "oklch(0.93 0.19 95)", dot: "oklch(0.93 0.19 95)" },
  blocked: { label: "Bloqueado", bg: "oklch(0.46 0.02 270 / 0.55)", border: "oklch(0.72 0.02 270)", dot: "oklch(0.82 0.02 270)" },
};
const BREAK_META = { bg: "oklch(0.36 0.09 200 / 0.5)", border: "oklch(0.78 0.12 200)", dot: "oklch(0.88 0.1 200)" };
// Ocupación: rojo de 0 a 49, amarillo de 50 a 69 y verde de 70 a 100 (igual que la Agenda).
const occupancyColor = (pct: number) =>
  pct >= 70
    ? { fill: "#22c55e", glow: "rgba(34,197,94,0.9)" }
    : pct >= 50
      ? { fill: "#facc15", glow: "rgba(250,204,21,0.9)" }
      : { fill: "#ef4444", glow: "rgba(239,68,68,0.9)" };
const TURNO_NAME_COLOR = "var(--turno-nombre, #fbffff)";
const TURNO_SERVICE_COLOR = "var(--turno-servicio, #b1c7da)";
const statusNeonStyle = (dot: string, border: string, _bg: string) => estiloEstado(dot, border);

function TurnosView({ businessId, empId, fromDate, toDate, approvalMode, approvalModeEnabled, profile, canOperate, equipoEnabled, canAddTurno, canDeleteTurno, canEditOwnSchedule, dateControl, showWhatsapp = false }: {
  businessId: string | null; empId: string | null;
  showWhatsapp?: boolean;
  fromDate: string;
  toDate: string;
  approvalMode: "auto" | "manual" | "disabled";
  approvalModeEnabled: boolean;
  profile: { id: string; email?: string | null; full_name?: string | null } | null;
  canOperate: boolean;
  equipoEnabled: boolean;
  canAddTurno: boolean;
  canDeleteTurno: boolean;
  // Cuenta Profesional viendo SU propio panel: puede crear/administrar sus
  // propios horarios especiales (nunca los de otro profesional).
  canEditOwnSchedule?: boolean;
  dateControl?: React.ReactNode;
}) {
  const from = fromDate;
  const to = toDate;

  const { data: turnos = [], isLoading, refetch } = useProfTurnos(businessId, empId, from, to);
  const [historialVersion, setHistorialVersion] = React.useState(0);
  const [businessSchedule, setBusinessSchedule] = React.useState<any>(null);

  // Mismos datos/hooks que usan Agenda general y Caja — así "+ Nuevo turno" y
  // "Cliente sin turno" reutilizan sus modales/flujos reales tal cual, sin
  // reimplementar nada.
  const agendaRangeStart = React.useMemo(() => new Date(`${from}T00:00:00`), [from]);
  const agendaRangeEnd = React.useMemo(() => new Date(`${from}T23:59:59`), [from]);
  const agendaData = useAgendaData(agendaRangeStart, agendaRangeEnd);
  // Panel de detalle del turno: el mismo de la Agenda (AppointmentDetailDialog) con las mismas acciones.
  const navegarTurno = useNavigate();
  const { activeBranchId: ramaActiva, session: sesionActiva } = useAuth();
  const [editAppt, setEditAppt] = useState<AgendaAppointment | null>(null);
  const [senasConfigRaw, setSenasConfigRaw] = useState<Record<string, any> | null>(null);
  useEffect(() => {
    if (!businessId) return;
    supabase
      .from("business_settings")
      .select("senas_config")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data: bs }) => setSenasConfigRaw((bs?.senas_config as Record<string, any> | null) ?? null));
  }, [businessId]);
  const accionesTurno = crearAccionesTurno({
    userId: sesionActiva?.user.id,
    profile: profile as never,
    activeBranchId: ramaActiva,
    refresh: () => { agendaData.refresh(); refetch(); },
    onClose: () => setDetalleTurno(null),
    onStatusApplied: () => {},
    navigate: (o) => navegarTurno({ to: o.to as never, search: o.search as never }),
    calcDeposit: (price) => {
      const c = senasConfigRaw as { amount_type?: string; amount_value?: number } | null;
      if (!c) return 0;
      return c.amount_type === "fixed" ? Number(c.amount_value ?? 0) : Math.round((price * Number(c.amount_value ?? 0)) / 100);
    },
    isPast: (a) => new Date(a.ends_at ?? new Date(new Date(a.starts_at).getTime() + Number(a.duration_min ?? 30) * 60_000)).getTime() < Date.now(),
    hasStarted: (a) => new Date(a.starts_at).getTime() <= Date.now(),
  });
  const lockedEmployees = React.useMemo(
    () => agendaData.employees.filter((e) => e.id === empId),
    [agendaData.employees, empId],
  );

  // Hora por defecto de "+ Nuevo turno": la hora de INICIO de la jornada
  // laboral configurada para este profesional en `from` (prioridad especial
  // del profesional → semanal del profesional → especial del negocio →
  // semanal del negocio, misma resolución que usa Agenda/reserva online) —
  // nunca un valor fijo. "09:00" solo queda como último recurso si el día
  // no tiene horario configurado (nada que resolver).
  const scheduleDefaultTurnoStartsAt = React.useMemo(() => {
    const day = resolveDaySchedule(
      agendaData.schedule,
      agendaData.employeeSchedules,
      agendaData.businessSpecialDates,
      agendaData.employeeSpecialDates,
      empId,
      agendaRangeStart,
    );
    const startTime = day?.enabled && day.start ? day.start : "09:00";
    return new Date(`${from}T${startTime}:00`);
  }, [agendaData.schedule, agendaData.employeeSchedules, agendaData.businessSpecialDates, agendaData.employeeSpecialDates, empId, agendaRangeStart, from]);
  // Distinto de null cuando "+ Turno" se abrió tocando un horario vacío de
  // la agenda (ver handleTimelineClick más abajo) — gana sobre el horario
  // de apertura del día. Se resetea al cerrar el modal para que el botón
  // "+ Turno" de siempre vuelva a usar ese default.
  const [manualTurnoStartsAt, setManualTurnoStartsAt] = useState<Date | null>(null);
  const defaultTurnoStartsAt = manualTurnoStartsAt ?? scheduleDefaultTurnoStartsAt;
  const cajaData = useCajaData();

  React.useEffect(() => {
    if (!businessId) {
      setBusinessSchedule(null);
      return;
    }
    supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data }) => setBusinessSchedule((data?.schedule as any) ?? null));
  }, [businessId]);

  React.useEffect(() => {
    if (turnos.length > 0) {
      syncHistorialFromDB(turnos.map(t => t.id)).then(() => setHistorialVersion(v => v + 1));
    }
  }, [turnos]);

  const [cobroTurno, setCobroTurno] = useState<import("@/hooks/use-professionals-data").ProfTurno | null>(null);
  // Cancelar turno con motivo obligatorio — mismo criterio que Agenda
  // (agenda.tsx): un solo toque nunca cancela, el motivo es la confirmación.
  const [cancelingTurno, setCancelingTurno] = useState<import("@/hooks/use-professionals-data").ProfTurno | null>(null);
  const [bloqueoEnEdicion, setBloqueoEnEdicion] = useState<AgendaAppointment | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelingBusy, setCancelingBusy] = useState(false);
  const [walkInChargeOpen, setWalkInChargeOpen] = useState(false);
  // Los dos modales de cobro ("+ Venta" y cobrar un turno pendiente) son
  // divs fixed a mano (no Radix), así que no bloquean el scroll de fondo
  // por su cuenta — sin esto, hacer scroll dentro del formulario también
  // arrastraba la pantalla de atrás.
  useBodyScrollLock(approvalMode !== "disabled" && walkInChargeOpen && !!businessId && !!empId);
  useBodyScrollLock(Boolean(cobroTurno) && !!businessId && !!empId);
  const [addTurnoOpen, setAddTurnoOpen] = useState(false);
  const [notaTurno, setNotaTurno] = useState<import("@/hooks/use-professionals-data").ProfTurno | null>(null);
  const [detalleTurno, setDetalleTurno] = useState<import("@/hooks/use-professionals-data").ProfTurno | null>(null);
  const [canceladosOpen, setCanceladosOpen] = useState(false);
  const [confirmadosOpen, setConfirmadosOpen] = useState(false);
  const [pendientesOpen, setPendientesOpen] = useState(false);
  const [cobradosOpen, setCobradosOpen] = useState(false);
  const [senaOpen, setSenaOpen] = useState(false);
  const [noShowOpen, setNoShowOpen] = useState(false);
  useBodyScrollLock(canceladosOpen || confirmadosOpen || pendientesOpen || cobradosOpen || senaOpen || noShowOpen);
  const [sentToCajaIds, setSentToCajaIds] = useState<Set<string>>(() => {
    if (!businessId) return new Set();
    return new Set(readManualPendingCharges().filter((item) => item.business_id === businessId).map((item) => item.id));
  });

  useEffect(() => {
    if (!businessId) return;
    const syncPending = () => setSentToCajaIds(new Set(readManualPendingCharges().filter((item) => item.business_id === businessId).map((item) => item.id)));
    const syncHistorial = () => setHistorialVersion((v) => v + 1);
    syncPending();
    window.addEventListener("clippr:manual-pending-updated", syncPending);
    window.addEventListener("clippr:cobros-historial-updated", syncHistorial);
    window.addEventListener("storage", syncPending);
    window.addEventListener("storage", syncHistorial);
    return () => {
      window.removeEventListener("clippr:manual-pending-updated", syncPending);
      window.removeEventListener("clippr:cobros-historial-updated", syncHistorial);
      window.removeEventListener("storage", syncPending);
      window.removeEventListener("storage", syncHistorial);
    };
  }, [businessId]);

  const formatTime = (value: string) =>
    `${new Date(value).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}hs`;
  const formatDate = (value: string) => {
    const d = new Date(value);
    const day = d.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", "");
    return `${day.charAt(0).toUpperCase() + day.slice(1)} ${d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}`;
  };

  function getNoteDisplay(t: import("@/hooks/use-professionals-data").ProfTurno) {
    return stripBookingMetadataFromNote(t.notes);
  }

  function hasProductBadge(t: import("@/hooks/use-professionals-data").ProfTurno) {
    return parseProfessionalProductsFromNotes(t.notes).length > 0;
  }

  function getTurnoMeta(t: import("@/hooks/use-professionals-data").ProfTurno) {
    const isSentToCaja = sentToCajaIds.has(t.id);
    const isPending = isSentToCaja || String(t.notes ?? "").includes("[PENDIENTE_CAJA]") || t.status === "pending_payment";
    const isCancelled = t.status === "cancelled" || t.status === "blocked";
    const isCharged = t.status === "charged";
    const isConfirmed = t.status === "confirmed" || t.status === "approved";
    return { isSentToCaja, isPending, isCancelled, isCharged, isConfirmed };
  }

  // Status card data
  const isSenaPendiente = (t: import("@/hooks/use-professionals-data").ProfTurno) =>
    t.deposit_status === "pending" && (t.status === "pending" || t.status === "confirmed");
  const counts = React.useMemo(() => {
    let pendientes = 0, confirmados = 0, finalizados = 0, cancelados = 0, sena = 0, noShow = 0;
    for (const t of turnos) {
      // Un horario bloqueado no es un turno: no suma en ningún contador.
      if (t.status === "blocked") continue;
      const { isCancelled, isCharged, isConfirmed } = getTurnoMeta(t);
      if (isCancelled) cancelados++;
      else if (t.status === "no_show") noShow++;
      else if (isCharged) finalizados++;
      else if (isSenaPendiente(t)) sena++;
      else if (isConfirmed) confirmados++;
      else pendientes++;
    }
    return { pendientes, confirmados, finalizados, cancelados, sena, noShow };
  }, [turnos, sentToCajaIds]);

  // Active turnos (not cancelled) for agenda view
  const activeTurnos = React.useMemo(() =>
    turnos.filter(t => t.status !== "cancelled" && t.status !== "blocked"),
    [turnos]
  );
  const cancelledTurnos = React.useMemo(() =>
    turnos.filter(t => t.status === "cancelled"),
    [turnos]
  );
  const confirmedTurnos = React.useMemo(() =>
    turnos.filter(t => t.status === "confirmed" || t.status === "approved"),
    [turnos]
  );
  const chargedTurnos = React.useMemo(() =>
    turnos.filter(t => getTurnoMeta(t).isCharged),
    [turnos]
  );
  // Mismo criterio "todo lo demás" que ya usa counts.pendientes: ni
  // cancelado, ni cobrado, ni confirmado, ni no asistió, ni con seña pendiente.
  const pendingTurnosList = React.useMemo(() =>
    turnos.filter(t => {
      const meta = getTurnoMeta(t);
      return !meta.isCancelled && !meta.isCharged && !meta.isConfirmed && t.status !== "no_show" && !isSenaPendiente(t);
    }),
    [turnos, sentToCajaIds]
  );
  const senaTurnos = React.useMemo(() => turnos.filter((t) => !getTurnoMeta(t).isCancelled && t.status !== "no_show" && !getTurnoMeta(t).isCharged && isSenaPendiente(t)), [turnos]);
  const noShowTurnos = React.useMemo(() => turnos.filter((t) => t.status === "no_show"), [turnos]);

  // Colores del turno: los mismos que usa la Agenda general (STATUS_META).
  function getAgendaMeta(t: import("@/hooks/use-professionals-data").ProfTurno) {
    const { isCharged, isConfirmed } = getTurnoMeta(t);
    if (isCharged) return AGENDA_META.charged;
    if (t.deposit_status === "pending" && (t.status === "pending" || t.status === "confirmed")) return AGENDA_META.deposit;
    if (isConfirmed) return AGENDA_META.confirmed;
    return AGENDA_META.pending;
  }

  // Qué puede hacer el profesional con un turno (mismos permisos que antes
  // tenían los botones de la grilla): cobrar/enviar y cancelar.
  function getTurnoAcciones(t: import("@/hooks/use-professionals-data").ProfTurno) {
    const historial = readHistorialCobro(t.id);
    const { isSentToCaja } = getTurnoMeta(t);
    const puedeCobrar = canShowAction(t.status) && historial.length === 0;
    // Una vez enviado a caja, la decisión (cobrar/rechazar) pasa a Caja: se
    // mira el ÚLTIMO evento del historial; si Caja lo rechazó vuelve a poder
    // cancelarse.
    const ordenado = [...historial].sort((x, y) => (x.ts ?? x.time).localeCompare(y.ts ?? y.time));
    const bloqueadoPorCaja = ordenado[ordenado.length - 1]?.action === "Envió a caja";
    const puedeCancelar = canDeleteTurno && !["cancelled", "charged"].includes(t.status) && !bloqueadoPorCaja;
    return { puedeCobrar, enviado: isSentToCaja && !puedeCobrar, puedeCancelar };
  }

  // Style per status
  function getBlockStyle(t: import("@/hooks/use-professionals-data").ProfTurno) {
    const { isPending, isCharged, isConfirmed } = getTurnoMeta(t);
    // Cobrado se ve claramente verde a simple vista (fondo/ring más
    // intensos que el resto de los estados) — pedido explícito para poder
    // identificarlo de un vistazo en la lista de Mi Agenda, no solo por el
    // label de texto.
    if (isCharged) return {
      border: "border-l-emerald-400",
      bg: "bg-emerald-500/[0.16]",
      ring: "ring-emerald-400/35",
      dot: "bg-emerald-400",
      label: "Cobrado",
      labelColor: "text-emerald-300",
    };
    // Seña por pagar: estado propio (amarillo) hasta que se apruebe la seña.
    if (t.deposit_status === "pending" && (t.status === "pending" || t.status === "confirmed")) return {
      border: "border-l-amber-400",
      bg: "bg-amber-500/[0.14]",
      ring: "ring-amber-400/35",
      dot: "bg-amber-400",
      label: "Seña pendiente",
      labelColor: "text-amber-300",
    };
    if (isConfirmed) return {
      border: "border-l-violet-400",
      bg: "bg-violet-500/[0.08]",
      ring: "ring-violet-400/15",
      dot: "bg-violet-400",
      label: "Confirmado",
      labelColor: "text-violet-300",
    };
    // pending / pending_payment / default
    return {
      border: "border-l-sky-400",
      bg: "bg-sky-500/[0.08]",
      ring: "ring-sky-400/15",
      dot: "bg-sky-400",
      label: isPending ? "Pendiente" : "Pendiente",
      labelColor: "text-sky-300",
    };
  }

  const canShowAction = (status: string) => {
    if (!canOperate || !approvalModeEnabled || approvalMode === "disabled") return false;
    return !["charged", "cancelled", "blocked", "pending_payment"].includes(status);
  };

  // Status cards config
  const statusCards = [
    { label: "Reservados", meta: AGENDA_META.pending, count: counts.pendientes, onClick: counts.pendientes > 0 ? () => setPendientesOpen(true) : undefined },
    { label: "Seña pendiente", meta: AGENDA_META.deposit, count: counts.sena, onClick: counts.sena > 0 ? () => setSenaOpen(true) : undefined },
    { label: "Confirmados", meta: AGENDA_META.confirmed, count: counts.confirmados, onClick: counts.confirmados > 0 ? () => setConfirmadosOpen(true) : undefined },
    { label: "Cobrados", meta: AGENDA_META.charged, count: counts.finalizados, onClick: counts.finalizados > 0 ? () => setCobradosOpen(true) : undefined },
    { label: "Cancelados", meta: AGENDA_META.cancelled, count: counts.cancelados, onClick: counts.cancelados > 0 ? () => setCanceladosOpen(true) : undefined },
    { label: "No asistió", meta: AGENDA_META.no_show, count: counts.noShow, onClick: counts.noShow > 0 ? () => setNoShowOpen(true) : undefined },
  ];

  const HOUR_HEIGHT = 92;
  const TIMELINE_TOP_OFFSET = 36;
  // La agenda muestra los turnos vigentes y también los horarios bloqueados.
  const agendaTurnos = React.useMemo(
    () => turnos.filter((t) => t.status !== "cancelled").sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()),
    [turnos]
  );

  const timelineBaseDate = React.useMemo(() => {
    const first = agendaTurnos[0]?.starts_at ?? `${from}T11:00:00`;
    return new Date(first);
  }, [agendaTurnos, from]);

  // El descanso sale del horario ya resuelto del profesional (si ese día tiene un horario
  // especial, manda ese: sin descanso ahí, no se dibuja).
  const breakRange = React.useMemo(() => {
    const day = resolveDaySchedule(
      agendaData.schedule,
      agendaData.employeeSchedules,
      agendaData.businessSpecialDates,
      agendaData.employeeSpecialDates,
      empId,
      timelineBaseDate,
    );
    if (!day || day.enabled === false) return null;
    const first = day.breaks?.[0] ?? (day.breakStart && day.breakEnd ? { start: day.breakStart, end: day.breakEnd } : null);
    if (!first) return null;
    const startMin = Math.round(parseScheduleTime(first.start) * 60);
    const endMin = Math.round(parseScheduleTime(first.end) * 60);
    return endMin > startMin ? { startMin, endMin } : null;
  }, [agendaData.schedule, agendaData.employeeSchedules, agendaData.businessSpecialDates, agendaData.employeeSpecialDates, empId, timelineBaseDate]);

  // El calendario muestra el horario configurado del profesional (por ejemplo 14:00 a 20:00);
  // si hay un turno o descanso fuera de ese rango, se amplía para que no quede escondido.
  const scheduleWindow = React.useMemo(() => {
    const day = resolveDaySchedule(
      agendaData.schedule,
      agendaData.employeeSchedules,
      agendaData.businessSpecialDates,
      agendaData.employeeSpecialDates,
      empId,
      agendaRangeStart,
    );
    if (!day || day.enabled === false || !day.start || !day.end) return null;
    const open = Math.round(parseScheduleTime(day.start) * 60);
    const close = Math.round(parseScheduleTime(day.end) * 60);
    return close > open ? { open, close } : null;
  }, [agendaData.schedule, agendaData.employeeSchedules, agendaData.businessSpecialDates, agendaData.employeeSpecialDates, empId, agendaRangeStart]);

  const dayBounds = React.useMemo(() => {
    const mins = [
      ...(scheduleWindow ? [scheduleWindow.open, scheduleWindow.close] : [11 * 60, 20 * 60]),
      ...agendaTurnos.flatMap((t) => {
        const start = minutesOfDayFromISO(t.starts_at);
        const end = t.ends_at
          ? minutesOfDayFromISO(t.ends_at)
          : start + 30;
        return [start, end];
      }),
      ...(breakRange ? [breakRange.startMin, breakRange.endMin] : []),
    ];
    const minHour = Math.floor(Math.min(...mins) / 60);
    const maxHour = Math.ceil(Math.max(...mins) / 60);
    return {
      startHour: Math.max(0, minHour),
      endHour: Math.min(24, maxHour),
    };
  }, [agendaTurnos, breakRange, scheduleWindow]);

  const timelineHours = React.useMemo(
    () => Array.from({ length: dayBounds.endHour - dayBounds.startHour + 1 }, (_, i) => dayBounds.startHour + i),
    [dayBounds.startHour, dayBounds.endHour],
  );

  const [slotMinutes, setSlotMinutes] = React.useState<SlotMinutes>(() => readStoredSlotMinutes());
  React.useEffect(() => {
    try {
      window.localStorage.setItem(SLOT_STORAGE_KEY, String(slotMinutes));
    } catch {
      /* sin almacenamiento: la escala solo dura esta sesión */
    }
  }, [slotMinutes]);
  const timelineSlots = React.useMemo(() => {
    const out: number[] = [];
    for (let m = dayBounds.startHour * 60; m <= dayBounds.endHour * 60; m += slotMinutes) out.push(m);
    return out;
  }, [dayBounds.startHour, dayBounds.endHour, slotMinutes]);

  const minutesFromDayStart = (value: string) => Math.max(0, minutesOfDayFromISO(value) - dayBounds.startHour * 60);
  const getBlockTop = (value: string) => (minutesFromDayStart(value) / 60) * HOUR_HEIGHT;
  const getTurnoEndMin = (t: import("@/hooks/use-professionals-data").ProfTurno) => {
    const startMin = minutesOfDayFromISO(t.starts_at);
    if (t.ends_at) return minutesOfDayFromISO(t.ends_at);
    return startMin + 30;
  };
  const getBlockHeight = (t: import("@/hooks/use-professionals-data").ProfTurno) => {
    const startMin = minutesOfDayFromISO(t.starts_at);
    const endMin = getTurnoEndMin(t);
    const durationMin = Math.max(15, endMin - startMin);
    return Math.max(44, (durationMin / 60) * HOUR_HEIGHT - 6);
  };
  const timelineHeight = (dayBounds.endHour - dayBounds.startHour) * HOUR_HEIGHT + TIMELINE_TOP_OFFSET + 36;

  // Hora actual (línea roja): se actualiza cada minuto.
  const [nowTick, setNowTick] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const nowDate = new Date(nowTick);
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const showNowLine =
    dateKeyAR(nowDate) === from && nowMin >= dayBounds.startHour * 60 && nowMin <= dayBounds.endHour * 60;
  const nowLineTop = TIMELINE_TOP_OFFSET + ((nowMin - dayBounds.startHour * 60) / 60) * HOUR_HEIGHT;

  // Ocupación del profesional en el día: minutos con turno sobre minutos disponibles
  // (horario laboral menos descanso y bloqueos). Los cancelados liberan el horario.
  const occupancyPct = React.useMemo(() => {
    const day = resolveDaySchedule(
      agendaData.schedule,
      agendaData.employeeSchedules,
      agendaData.businessSpecialDates,
      agendaData.employeeSpecialDates,
      empId,
      agendaRangeStart,
    );
    if (!day || day.enabled === false || !day.start || !day.end) return null;
    const open = Math.round(parseScheduleTime(day.start) * 60);
    const close = Math.round(parseScheduleTime(day.end) * 60);
    if (close <= open) return null;
    const clip = (a: number, b: number) => [Math.max(open, a), Math.min(close, b)] as const;
    const union = (ranges: Array<readonly [number, number]>) => {
      const sorted = ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
      let total = 0;
      let curS = -1;
      let curE = -1;
      for (const [a, b] of sorted) {
        if (a > curE) {
          if (curE > curS) total += curE - curS;
          curS = a;
          curE = b;
        } else if (b > curE) curE = b;
      }
      if (curE > curS) total += curE - curS;
      return total;
    };
    const dayTurnos = turnos.filter((t) => dateKeyAR(t.starts_at) === from);
    const rangeOf = (t: (typeof turnos)[number]) => {
      const a = minutesOfDayFromISO(t.starts_at);
      const b = t.ends_at ? minutesOfDayFromISO(t.ends_at) : a + 30;
      return clip(a, b);
    };
    const breakMin = (day.breaks && day.breaks.length > 0
      ? day.breaks
      : day.breakStart && day.breakEnd
        ? [{ start: day.breakStart, end: day.breakEnd }]
        : []
    ).reduce((sum, br) => {
      const [a, b] = clip(Math.round(parseScheduleTime(br.start) * 60), Math.round(parseScheduleTime(br.end) * 60));
      return sum + Math.max(0, b - a);
    }, 0);
    const blocked = union(dayTurnos.filter((t) => t.status === "blocked").map(rangeOf));
    const occupied = union(
      dayTurnos.filter((t) => ["pending", "confirmed", "completed", "charged", "no_show", "approved", "pending_payment"].includes(t.status)).map(rangeOf),
    );
    const available = Math.max(0, close - open - breakMin - blocked);
    return available > 0 ? Math.min(100, Math.round((occupied / available) * 100)) : occupied > 0 ? 100 : 0;
  }, [turnos, from, empId, agendaRangeStart, agendaData.schedule, agendaData.employeeSchedules, agendaData.businessSpecialDates, agendaData.employeeSpecialDates]);

  // Tocar un espacio vacío de la agenda abre "+ Turno" con fecha/hora ya
  // cargadas (redondeado a los 15' más cercanos) — mismo modal y mismo
  // guardado que el botón "+ Turno" de siempre, solo cambia el default. No
  // crea nada por su cuenta: valida acá mismo que el horario no esté fuera
  // del horario laboral, en un descanso, o superpuesto con otro turno —
  // esos casos no abren el modal, no dependen de que el usuario después
  // vea un error de validación adentro.
  const handleTimelineClick = React.useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!canAddTurno) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const rawMinutes = ((offsetY - TIMELINE_TOP_OFFSET) / HOUR_HEIGHT) * 60 + dayBounds.startHour * 60;
    const snapped = Math.round(rawMinutes / 15) * 15;

    const day = resolveDaySchedule(
      agendaData.schedule,
      agendaData.employeeSchedules,
      agendaData.businessSpecialDates,
      agendaData.employeeSpecialDates,
      empId,
      agendaRangeStart,
    );
    if (!day?.enabled || !day.start || !day.end) return;
    const workStart = parseScheduleTime(day.start) * 60;
    const workEnd = parseScheduleTime(day.end) * 60;
    if (snapped < workStart || snapped >= workEnd) return;

    if (breakRange && snapped >= breakRange.startMin && snapped < breakRange.endMin) return;

    const overlapsExisting = agendaTurnos.some((t) => {
      const start = minutesOfDayFromISO(t.starts_at);
      const end = getTurnoEndMin(t);
      return snapped >= start && snapped < end;
    });
    if (overlapsExisting) return;

    const hh = String(Math.floor(snapped / 60)).padStart(2, "0");
    const mm = String(snapped % 60).padStart(2, "0");
    setManualTurnoStartsAt(new Date(`${from}T${hh}:${mm}:00`));
    setAddTurnoOpen(true);
  }, [canAddTurno, dayBounds.startHour, agendaData.schedule, agendaData.employeeSchedules, agendaData.businessSpecialDates, agendaData.employeeSpecialDates, empId, agendaRangeStart, breakRange, agendaTurnos, from]);

  return (
    <div className="w-full space-y-2 animate-fade-up">

      {/* Una sola fila: Hoy/fecha a la izquierda, acciones a la derecha.
          Dos permisos independientes: el modo de cobro del profesional
          habilita Cobrar/Enviar (con o sin turno); el switch "Puede agregar
          turnos" habilita crear turnos agendados. No se mezclan. */}
      {/* Sin margin-top propio: el aire de arriba ya lo garantiza el pb-3 de
          "Tabs" de arriba + el gap normal entre bloques. mb-4 separa esta
          fila de "Estados" (colapsa con el space-y-2 de TurnosView y deja
          ~16px). */}
      <div
        className={cn(
          "flex-nowrap items-center justify-between gap-2 mb-4",
          // Sin acciones, en celular la fila quedaría vacía (la fecha baja
          // arriba de la agenda): se oculta entera para no dejar un hueco.
          canAddTurno || approvalMode !== "disabled" || canEditOwnSchedule ? "flex" : "hidden sm:flex",
        )}
      >
        {/* En celular la fecha baja justo arriba de la agenda (ver más abajo) y
            acá quedan juntos los botones de acción, repartidos en el ancho. */}
        <div className="hidden sm:block">{dateControl ?? <div />}</div>
        {(canAddTurno || approvalMode !== "disabled" || canEditOwnSchedule) && (
          <div className="flex w-full flex-nowrap gap-1.5 sm:w-auto sm:shrink-0 sm:gap-2">
            {/* Horario especial propio — mismo editor y misma persistencia que
                la Agenda general (ver HorarioEspecialPanel). */}
            {canEditOwnSchedule && empId && (
              <HorarioEspecialPanel
                fillOnMobile
                shortLabelOnMobile
                businessId={businessId}
                employeeId={empId}
                employeeName={
                  agendaData.employees.find((e) => e.id === empId)?.full_name ??
                  agendaData.employees.find((e) => e.id === empId)?.name ??
                  "Profesional"
                }
                schedule={agendaData.schedule}
                employeeSchedules={agendaData.employeeSchedules}
                businessSpecialDates={agendaData.businessSpecialDates}
                employeeSpecialDates={agendaData.employeeSpecialDates}
                dateKey={from}
                existingTurnos={turnos}
                onChanged={() => agendaData.refresh()}
              />
            )}
            {/* + Turno: violeta (identidad Clippr) — crear un turno nuevo.
                Enviar: celeste (el mismo que antes tenía + Turno) — acción
                operativa de mandar servicios a caja. + Venta (modo
                automático, cobra directo) sigue verde, en línea con el
                resto de la app donde verde = Cobrado. */}
            {canAddTurno && (
              <button
                type="button"
                onClick={() => setAddTurnoOpen(true)}
                className="inline-flex h-11 sm:h-10 flex-1 items-center justify-center gap-1 sm:flex-none sm:gap-1.5 whitespace-nowrap rounded-full px-2.5 sm:px-4 text-sm font-semibold transition hover:brightness-125 active:scale-[0.98]"
                style={{ background: "linear-gradient(180deg, #A78BFA, #7C3AED)", color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.3), inset 0 1px 0 rgba(255,255,255,0.4), 0 8px 18px -4px rgba(124,58,237,0.75)" }}
              >
                <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">+ Turno</span>
                <span className="hidden sm:inline">Nuevo turno</span>
              </button>
            )}
            {approvalMode !== "disabled" && (
              <button
                type="button"
                onClick={() => setWalkInChargeOpen(true)}
                className="inline-flex h-11 sm:h-10 flex-1 items-center justify-center gap-1 sm:flex-none sm:gap-1.5 whitespace-nowrap rounded-full px-2.5 sm:px-4 text-sm font-semibold transition hover:brightness-125 active:scale-[0.98]"
                style={
                  approvalMode === "manual"
                    ? { background: "linear-gradient(180deg, #38BDF8, #0284C7)", color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.3), inset 0 1px 0 rgba(255,255,255,0.4), 0 8px 18px -4px rgba(2,132,199,0.75)" }
                    : { background: "linear-gradient(180deg, #34D399, #059669)", color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.3), inset 0 1px 0 rgba(255,255,255,0.4), 0 8px 18px -4px rgba(5,150,105,0.75)" }
                }
              >
                <CreditCard className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{approvalMode === "manual" ? "Enviar" : "+ Venta"}</span>
                <span className="hidden sm:inline">{approvalMode === "manual" ? "Enviar" : "Nueva venta"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Status cards — ocupan todo el ancho de la agenda. mb-4 (antes mb-1,
          quedaba pegado a la grilla horaria de abajo). */}
      <div className="mb-4 grid w-full grid-cols-3 gap-1.5 sm:grid-cols-6">
        {statusCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            disabled={!card.onClick}
            className={cn(
              "estado-chip flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center transition-all",
              card.onClick ? "cursor-pointer hover:brightness-110 active:brightness-110" : "cursor-default",
            )}
            data-cero={!card.count}
            style={statusNeonStyle(card.meta.dot, card.meta.border, card.meta.bg)}
          >
            <span className="text-sm font-semibold leading-none tabular-nums">{card.count}</span>
            <span className="max-w-full truncate text-[10px] leading-tight opacity-80">{card.label}</span>
          </button>
        ))}
      </div>

      {/* Celular: Hoy + fecha, justo arriba de la agenda. */}
      <div className="mb-3 flex w-full justify-center sm:hidden">{dateControl}</div>

      <ClosedDayBanner businessId={businessId} branchId={agendaData.activeBranchId} from={from} to={to} />

      {/* Agenda visual */}
      {isLoading ? (
        <div className="glass rounded-2xl py-10 text-center text-sm text-muted-foreground animate-pulse">Cargando turnos…</div>
      ) : agendaTurnos.length === 0 && !breakRange ? (
        <div className="glass rounded-2xl py-10 text-center text-sm text-muted-foreground">Sin turnos en este período.</div>
      ) : (
        <div className="agenda-grilla relative overflow-hidden rounded-3xl border border-white/[0.10] bg-[#111323] shadow-[inset_0_1px_0_rgba(255,255,255,0.035),0_18px_60px_-34px_rgba(0,0,0,0.95)] [background-image:radial-gradient(120%_55%_at_100%_0%,rgba(79,125,255,0.17),transparent_62%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.15),transparent_65%)]">
          {/* Columna de horarios: más angosta y discreta en mobile (64px,
              texto fino y gris apagado — referencia de fondo, no elemento
              principal) para devolverle ese ancho a la tarjeta del turno.
              Desktop (sm+) sin cambios: 84px, texto normal. */}
          <div className="absolute left-0 top-0 bottom-0 w-[48px] sm:w-[84px]" />
          <div className="absolute left-12 sm:left-[84px] top-0 bottom-0 w-px bg-white/[0.07]" />
          <div
            className={cn("relative", canAddTurno && "cursor-pointer")}
            style={{ height: timelineHeight }}
            onClick={handleTimelineClick}
          >
            {/* Escala de horarios (mismo botón y misma preferencia que la Agenda): cada línea es un casillero. */}
            <div className="absolute left-0 top-0 z-[6] flex h-[36px] w-[56px] items-center justify-center sm:w-[84px]" onClick={(e) => e.stopPropagation()}>
              <SlotScaleSelect value={slotMinutes} onChange={setSlotMinutes} className="h-7 w-9 sm:w-[50px]" />
            </div>
            {occupancyPct !== null && (
              <div className="pointer-events-none absolute left-[60px] right-3 top-0 z-[6] flex h-[36px] flex-col justify-center sm:left-[104px]" title="Tu ocupación del día">
                <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-white/65">
                  <span>Mi ocupación</span>
                  <span className="font-bold tabular-nums text-white">{occupancyPct}%</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${occupancyPct}%`, background: occupancyColor(occupancyPct).fill, boxShadow: `0 0 8px ${occupancyColor(occupancyPct).glow}` }}
                  />
                </div>
              </div>
            )}
            {timelineSlots.map((min) => (
              <div
                key={min}
                className={cn("absolute left-0 right-0 border-t", min % 60 === 0 ? "border-white/[0.065]" : "border-white/[0.03]")}
                style={{ top: TIMELINE_TOP_OFFSET + ((min - dayBounds.startHour * 60) / 60) * HOUR_HEIGHT }}
              >
                <div className="absolute left-2 top-1.5 sm:left-5 sm:top-auto sm:-top-2.5 text-[10px] sm:text-sm font-thin sm:font-normal text-white/25 sm:text-white/50 tabular-nums">
                  {minToHHMM(min)}
                </div>
              </div>
            ))}

            {breakRange && (
              <div
                className="pointer-events-none absolute left-[60px] sm:left-[104px] right-3 z-[1] flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[6px] px-3 text-center"
                style={{
                  top: TIMELINE_TOP_OFFSET + ((breakRange.startMin - dayBounds.startHour * 60) / 60) * HOUR_HEIGHT + 6,
                  height: Math.max(44, ((breakRange.endMin - breakRange.startMin) / 60) * HOUR_HEIGHT - 6),
                  ...statusNeonStyle(BREAK_META.dot, BREAK_META.border, BREAK_META.bg),
                  background: `repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0, rgba(255,255,255,0.03) 8px, transparent 8px, transparent 16px), ${estiloEstado(BREAK_META.dot, BREAK_META.border).background}`,
                }}
              >
                <Coffee className="h-4 w-4" style={{ color: BREAK_META.dot }} />
                <span className="text-[11px] font-bold uppercase tracking-wide leading-none" style={{ color: BREAK_META.dot }}>
                  Descanso
                </span>
                <span className="text-[11px] tabular-nums leading-none" style={{ color: TURNO_SERVICE_COLOR }}>
                  {minToHHMM(breakRange.startMin)} - {minToHHMM(breakRange.endMin)}
                </span>
              </div>
            )}

            {showNowLine && (
              <div
                className="pointer-events-none absolute left-0 right-0 z-[5] border-t border-red-400/90 shadow-[0_0_10px_rgba(248,113,113,0.75)]"
                style={{ top: nowLineTop }}
              >
                <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-400 shadow-[0_0_10px_rgba(248,113,113,0.9)]" />
              </div>
            )}

            {agendaTurnos.map((t) => {
              void historialVersion;
              const meta = getAgendaMeta(t);
              const height = getBlockHeight(t);
              const threeLines = height >= 38;
              const startLabel = minToHHMM(minutesOfDayFromISO(t.starts_at));
              const endLabel = minToHHMM(getTurnoEndMin(t));
              const depositPaid = t.deposit_status === "paid" && (t.status === "pending" || t.status === "confirmed");
              const depositPending = t.deposit_status === "pending" && (t.status === "pending" || t.status === "confirmed");

              // Horario bloqueado (rayado, con el motivo): al tocarlo se abre la misma ventana que en Agenda.
              if (t.status === "blocked") {
                const motivo = /^\s*Horario bloqueado:\s*(.+)/i.exec(t.notes ?? "")?.[1]?.trim();
                const estilo = estiloEstado(AGENDA_META.blocked.dot, AGENDA_META.blocked.border);
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    className="absolute left-[60px] sm:left-[104px] right-3 z-[2] cursor-pointer overflow-hidden rounded-[6px] px-2 py-0.5"
                    style={{
                      top: TIMELINE_TOP_OFFSET + getBlockTop(t.starts_at) + 6,
                      height,
                      ...estilo,
                      background: `repeating-linear-gradient(135deg, rgba(255,255,255,0.05) 0, rgba(255,255,255,0.05) 8px, transparent 8px, transparent 16px), ${estilo.background}`,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetalleTurno(t);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setDetalleTurno(t);
                    }}
                  >
                    <div className="text-[11px] font-semibold tabular-nums leading-none">{startLabel} • {endLabel}</div>
                    <div className="mt-px truncate text-[15px] font-bold leading-tight" style={{ color: TURNO_NAME_COLOR }}>
                      Horario bloqueado
                    </div>
                    {motivo && threeLines && (
                      <div className="truncate text-[12px] leading-none" style={{ color: TURNO_SERVICE_COLOR }}>{motivo}</div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  className="absolute left-[60px] sm:left-[104px] right-3 z-[2] cursor-pointer overflow-hidden rounded-[6px] px-2 py-0.5 transition hover:scale-[1.005]"
                  style={{
                    top: TIMELINE_TOP_OFFSET + getBlockTop(t.starts_at) + 6,
                    height,
                    ...statusNeonStyle(meta.dot, meta.border, meta.bg),
                  }}
                  // Corta la propagación: sin esto, tocar un turno existente
                  // también disparaba handleTimelineClick del contenedor de
                  // fondo (la creación rápida es solo para espacios vacíos).
                  onClick={(e) => {
                    e.stopPropagation();
                    setDetalleTurno(t);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setDetalleTurno(t);
                  }}
                >
                  {resolvePromotionBadgeLabel(t.promotion_id, t.promotion_snapshot ?? null) && (
                    <span
                      className="absolute bottom-1 right-1.5 rounded-md px-1.5 py-px text-[10px] font-black uppercase leading-none tracking-wide"
                      style={{ color: meta.dot, background: `color-mix(in srgb, ${meta.dot} 18%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${meta.dot} 60%, transparent)` }}
                      aria-label="Turno con promoción"
                    >
                      Promo
                    </span>
                  )}
                  {threeLines ? (
                    <>
                      <div className="text-[11px] font-semibold tabular-nums leading-none">{startLabel} • {endLabel}</div>
                      <div className="mt-px truncate text-[15px] font-bold leading-none" style={{ color: TURNO_NAME_COLOR }}>
                        {t.client_name ?? "Sin cliente"}
                      </div>
                      <div className="mt-px flex min-w-0 items-center gap-1.5 leading-none">
                        <span className="truncate text-[12px]" style={{ color: TURNO_SERVICE_COLOR }}>{t.service_name ?? "—"}</span>
                        {hasProductBadge(t) && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[9px] font-semibold leading-none text-amber-300">
                            <span aria-hidden>⭐</span>
                            <span>Producto</span>
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-1 leading-none">
                        <span className="shrink-0 text-[11px] font-bold tabular-nums leading-none" style={{ color: meta.dot }}>{startLabel} • {endLabel}</span>
                        <span className="shrink-0 text-[10px] leading-none opacity-40">·</span>
                        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-none" style={{ color: TURNO_NAME_COLOR }}>
                          {t.client_name ?? "Sin cliente"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] leading-none" style={{ color: TURNO_SERVICE_COLOR }}>{t.service_name ?? "—"}</div>
                    </>
                  )}
                  {depositPending && (
                    <div className="mt-px w-fit rounded px-1 text-[8px] font-bold uppercase tracking-wide" style={{ background: "oklch(0.9 0.18 92)", color: "#2a2400" }}>
                      Seña pendiente
                    </div>
                  )}
                  {depositPaid && (
                    <div className="mt-px w-fit rounded px-1 text-[8px] font-bold uppercase tracking-wide" style={{ background: "rgba(139, 92, 246, 0.35)", color: "#DDD6FE" }}>
                      Seña paga
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modals */}
      {/* Cobrar/Enviar un turno — mismo componente y flujo que "+ Venta"
          (NuevaVentaTab), no un diseño de cobro aparte. Se precarga como
          pendingCharge (mismo mecanismo que usa Caja → Pendientes) pero
          arrancando en el paso Servicios (pendingChargeInitialStep=3) para
          poder revisar/agregar antes de pagar, con los productos ya
          reservados en las notas del turno precargados también
          (pendingChargeExtraItems). turnoChargeMode bifurca el cobro:
          "auto" cobra directo (mismo camino que la cola de Pendientes),
          "manual" envía a Caja sin cobrar (onManualSend hace el guardado
          local + historial que antes hacía el CobroModal viejo). */}
      {canOperate && cobroTurno && businessId && empId && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-3 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:items-center bg-black/80"
          onClick={() => setCobroTurno(null)}
        >
          <div className="relative w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setCobroTurno(null)}
              className="absolute -top-3 -right-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20"
            >
              ✕
            </button>
            <NuevaVentaTab
              data={cajaData}
              userEmail={profile?.email ?? null}
              lockedEmployeeId={empId}
              variant="modal"
              onCancel={() => setCobroTurno(null)}
              pendingCharge={{
                id: cobroTurno.id,
                client_name: cobroTurno.client_name,
                service_name: cobroTurno.service_name,
                service_price: cobroTurno.service_price,
                employee_id: empId,
                starts_at: cobroTurno.starts_at,
                notes: cobroTurno.notes,
                status: cobroTurno.status,
                promotion_id: cobroTurno.promotion_id ?? null,
                promotion_snapshot: cobroTurno.promotion_snapshot ?? null,
              }}
              pendingChargeInitialStep={3}
              pendingChargeExtraItems={parseProfessionalProductsFromNotes(cobroTurno.notes).map((p) => ({ name: p.name, price: p.amount }))}
              turnoChargeMode={approvalMode === "manual" ? "manual" : "auto"}
              chargedByName={profile?.full_name ?? null}
              onManualSend={async ({ total, items }) => {
                if (!cobroTurno) return;
                const itemsStr = items.map((i) => `${i.serviceName} ${fmtMoney(i.amount)}`).join(", ");
                saveManualPendingCharge({
                  id: cobroTurno.id,
                  business_id: businessId,
                  employee_id: empId,
                  client_name: cobroTurno.client_name ?? null,
                  service_name: items.map((i) => i.serviceName).join(" + "),
                  service_price: total,
                  starts_at: cobroTurno.starts_at,
                  notes: `[PENDIENTE_CAJA] ${itemsStr}`,
                });
                await appendHistorialCobro(cobroTurno.id, {
                  time: new Date().toTimeString().slice(0, 5),
                  user: profile?.full_name ?? emailUsername(profile?.email ?? null),
                  role: "profesional",
                  action: "Envió a caja",
                });
                setSentToCajaIds((prev) => new Set([...prev, cobroTurno.id]));
                setCobroTurno(null);
                refetch();
              }}
              onPendingDone={() => {
                setCobroTurno(null);
                refetch();
                cajaData.refresh();
              }}
            />
          </div>
        </div>,
        document.body,
      )}

      {detalleTurno && (() => {
        const agendaAppt = agendaData.appointments.find((x) => x.id === detalleTurno.id);
        if (agendaAppt) {
          return (
            <AppointmentDetailDialog
              open
              onOpenChange={(v) => { if (!v) setDetalleTurno(null); }}
              appointment={agendaAppt}
              now={new Date()}
              employees={agendaData.employees}
              clients={agendaData.clients}
              services={agendaData.services}
              employeeServiceOverrides={agendaData.employeeServiceOverrides}
              onEdit={(a) => { setDetalleTurno(null); if (a.status === "blocked") setBloqueoEnEdicion(a); else setEditAppt(a); }}
              onCancel={(a, reason) => { void accionesTurno.cambiarEstado(a, "cancelled", reason).then(() => setDetalleTurno(null)); }}
              onCobrar={(a) => {
                const turno = turnos.find((x) => x.id === a.id);
                if (!turno) return;
                setCobroTurno(turno);
                setDetalleTurno(null);
              }}
              onFicha={(a) => {
                setDetalleTurno(null);
                navegarTurno({ to: "/clients" as never, search: (a.client_id ? { clientId: a.client_id } : a.client_name ? { q: a.client_name } : {}) as never });
              }}
              onViewRecurring={(a) => {
                if (!a.client_id || !a.recurring_series_id) return;
                setDetalleTurno(null);
                navegarTurno({ to: "/clients" as never, search: { clientId: a.client_id, openRecurring: a.recurring_series_id } as never });
              }}
              onChangeStatus={(a, s) => { void accionesTurno.cambiarEstado(a, s); }}
              onMarkDeposit={accionesTurno.pedirSena}
              onCancelWithDeposit={accionesTurno.cancelarConSena}
              onNoShowWithDeposit={accionesTurno.noAsistioConSena}
              onDepositChanged={() => { agendaData.refresh(); refetch(); }}
              onReleaseBlock={async (a) => {
                const { data, error } = await supabase.from("appointments").delete().eq("id", a.id).eq("status", "blocked").select("id");
                if (error || !data?.length) return void toast.error("No se pudo liberar el horario. Probá de nuevo.");
                toast.success("Horario liberado");
                setDetalleTurno(null);
                agendaData.refresh();
                refetch();
              }}
              ocultarAccionesBloqueo={!canEditOwnSchedule}
              senasConfigRaw={senasConfigRaw}
              ocultarFicha
              ocultarEmail
              ocultarRecurrencia
              ocultarWhatsapp={!showWhatsapp}
            />
          );
        }
        const t = detalleTurno;
        const meta = getAgendaMeta(t);
        const acc = getTurnoAcciones(t);
        const noteText = getNoteDisplay(t);
        const mins = Math.max(0, getTurnoEndMin(t) - minutesOfDayFromISO(t.starts_at));
        return (
          <AgendaCenteredModal
            premium
            open
            onOpenChange={(v) => { if (!v) setDetalleTurno(null); }}
            lockOutside={false}
            title={
              <div className="flex items-center gap-3.5">
                <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-cyan-300/40 bg-[#0b1530] text-cyan-300">
                  <UserRound className="h-7 w-7" />
                </div>
                <div className="min-w-0">
                  <div className="truncate">{t.client_name ?? "Sin cliente"}</div>
                  <div
                    className="mt-1.5 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em]"
                    style={statusNeonStyle(meta.dot, meta.border, meta.bg)}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ background: meta.dot }} />
                    {meta.label}
                  </div>
                </div>
              </div>
            }
          >
            <div className="space-y-3">
              {/* Servicio y horario juntos, en una sola tarjeta con el color del estado. */}
              <div className="rounded-3xl p-4" style={statusNeonStyle(meta.dot, meta.border, meta.bg)}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="break-words font-display text-lg font-semibold leading-tight text-white">{t.service_name ?? "Servicio"}</div>
                    {t.promotion_id && t.promotion_snapshot?.name && (
                      <div className="truncate text-sm font-medium" style={{ color: meta.dot }}>{t.promotion_snapshot.name}</div>
                    )}
                  </div>
                  {t.service_price ? (
                    t.promotion_id && t.promotion_snapshot ? (
                      <div className="shrink-0 text-right leading-none">
                        <div className="text-sm tabular-nums text-white/40 line-through">{fmtMoney(t.service_price)}</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                          {fmtMoney(applyPromotionDiscount(t.service_price, t.promotion_snapshot as unknown as Promotion))}
                        </div>
                      </div>
                    ) : (
                      <div className="shrink-0 text-lg font-semibold tabular-nums text-white">{fmtMoney(t.service_price)}</div>
                    )
                  ) : null}
                </div>
                <div className="mt-3 flex items-center gap-3 border-t pt-3" style={{ borderColor: "rgba(255,255,255,0.14)" }}>
                  <Clock className="h-5 w-5 shrink-0" style={{ color: meta.dot }} />
                  <div>
                    <div className="font-semibold tabular-nums text-white">{minToHHMM(minutesOfDayFromISO(t.starts_at))}hs – {minToHHMM(getTurnoEndMin(t))}hs</div>
                    <div className="text-xs text-white/60">({mins} min)</div>
                  </div>
                </div>
              </div>

              {noteText && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">Notas</div>
                  <div className="mt-1 whitespace-pre-wrap break-words text-sm text-white/90">{noteText}</div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                {acc.puedeCobrar && (
                  <button
                    type="button"
                    onClick={() => { setCobroTurno(t); setDetalleTurno(null); }}
                    className={cn(
                      "inline-flex h-12 items-center justify-center gap-2 rounded-full text-sm font-bold ring-1 transition",
                      approvalMode === "auto"
                        ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/60 hover:bg-emerald-500/25"
                        : "bg-cyan-500/15 text-cyan-300 ring-cyan-400/60 hover:bg-cyan-500/25",
                    )}
                  >
                    <CreditCard className="h-4 w-4" />
                    {approvalMode === "auto" ? "Cobrar turno" : "Enviar a caja"}
                  </button>
                )}
                {acc.enviado && (
                  <button type="button" disabled className="inline-flex h-12 cursor-not-allowed items-center justify-center gap-2 rounded-full bg-white/5 text-sm font-semibold text-white/50 ring-1 ring-white/15">
                    <span aria-hidden>✓</span> Enviado a caja
                  </button>
                )}
                {acc.puedeCancelar && (
                  <button
                    type="button"
                    onClick={() => { setCancelReason(""); setCancelingTurno(t); setDetalleTurno(null); }}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full text-sm font-bold transition hover:brightness-125"
                    style={{ background: "#202A3D", color: "#E2E8F0", boxShadow: "inset 0 0 0 1.5px #64748B" }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Cancelar turno
                  </button>
                )}
              </div>
            </div>
          </AgendaCenteredModal>
        );
      })()}

      {bloqueoEnEdicion ? (
        <BlockHoursDialog
          open
          onOpenChange={(open) => { if (!open) setBloqueoEnEdicion(null); }}
          employees={lockedEmployees}
          initialEmployeeId={empId}
          initialStartsAt={new Date(bloqueoEnEdicion.starts_at)}
          appointment={bloqueoEnEdicion}
          onSave={async (cambio) => {
            const minutos = Math.round((cambio.endsAt.getTime() - cambio.startsAt.getTime()) / 60_000);
            if (minutos <= 0) return void toast.error("La hora de fin debe ser posterior a la hora de inicio.");
            const { data, error } = await supabase
              .from("appointments")
              .update({
                client_name: cambio.label || "Horario bloqueado",
                starts_at: cambio.startsAt.toISOString(),
                ends_at: cambio.endsAt.toISOString(),
                duration_min: Math.max(15, minutos),
                notes: cambio.label ? `Horario bloqueado: ${cambio.label}` : "Horario bloqueado desde el Panel Profesional",
                updated_at: new Date().toISOString(),
              })
              .eq("id", bloqueoEnEdicion.id)
              .eq("status", "blocked")
              .select("id");
            if (error || !data?.length) return void toast.error("No se pudo actualizar el bloqueo. Probá de nuevo.");
            toast.success("Bloqueo actualizado");
            setBloqueoEnEdicion(null);
            agendaData.refresh();
            refetch();
          }}
        />
      ) : null}

      {cancelingTurno && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setCancelingTurno(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#15161c] ring-1 ring-white/10 p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-lg font-semibold">Motivo de cancelación</div>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Escribí por qué se cancela el turno..."
              rows={3}
              className="w-full resize-none rounded-lg bg-white/5 px-3 py-2 text-sm text-foreground outline-none ring-1 ring-white/10 placeholder:text-white/35 focus:ring-white/25"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCancelingTurno(null)}
                className="h-10 flex-1 rounded-xl bg-white/5 ring-1 ring-white/10 text-sm text-muted-foreground hover:text-foreground"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancelingBusy || !cancelReason.trim()}
                onClick={async () => {
                  if (!cancelingTurno) return;
                  setCancelingBusy(true);
                  try {
                    // name: nombre visible real (profile.full_name), no el
                    // email — cancelAppointment escribe el evento "Canceló"
                    // del historial internamente con este valor.
                    await cancelAppointment(cancelingTurno.id, {
                      userId: profile?.id ?? null,
                      name: profile?.full_name ?? emailUsername(profile?.email ?? null),
                      role: "profesional",
                      reason: cancelReason.trim(),
                    });
                    toast.success("Turno cancelado");
                    setCancelingTurno(null);
                    refetch();
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setCancelingBusy(false);
                  }
                }}
                className="h-10 flex-1 rounded-xl bg-gradient-to-r from-rose-500 to-rose-400 text-sm font-semibold text-white disabled:opacity-50"
              >
                {cancelingBusy ? "Cancelando…" : "Confirmar cancelación"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* + Nuevo turno — el mismo AppointmentDialog que usa Agenda → Nuevo
          turno (misma lógica de guardado, mismas validaciones de horario),
          con el profesional ya fijo (un solo elemento en `employees`). */}
      {canAddTurno && addTurnoOpen && businessId && empId && (
        <AppointmentDialog
          open={addTurnoOpen}
          onOpenChange={(open) => { if (!open) { setAddTurnoOpen(false); setManualTurnoStartsAt(null); } }}
          appointment={null}
          defaultEmployeeId={empId}
          defaultStartsAt={defaultTurnoStartsAt}
          employees={lockedEmployees}
          services={agendaData.services}
          clients={agendaData.clients}
          businessId={businessId}
          createdByName={profile?.email ?? null}
          createdByRole="profesional"
          onSaved={() => { setAddTurnoOpen(false); setManualTurnoStartsAt(null); refetch(); }}
          schedule={agendaData.schedule}
          employeeSchedules={agendaData.employeeSchedules}
          businessSpecialDates={agendaData.businessSpecialDates}
          employeeSpecialDates={agendaData.employeeSpecialDates}
          employeeServiceOverrides={agendaData.employeeServiceOverrides}
          promotions={agendaData.promotions}
          presentation="modal"
        />
      )}

      {editAppt && businessId && empId && (
        <AppointmentDialog
          open
          onOpenChange={(open) => { if (!open) setEditAppt(null); }}
          appointment={editAppt}
          defaultEmployeeId={empId}
          employees={lockedEmployees}
          services={agendaData.services}
          clients={agendaData.clients}
          businessId={businessId}
          createdByName={profile?.email ?? null}
          createdByRole="profesional"
          onSaved={() => { setEditAppt(null); agendaData.refresh(); refetch(); }}
          schedule={agendaData.schedule}
          employeeSchedules={agendaData.employeeSchedules}
          businessSpecialDates={agendaData.businessSpecialDates}
          employeeSpecialDates={agendaData.employeeSpecialDates}
          employeeServiceOverrides={agendaData.employeeServiceOverrides}
          promotions={agendaData.promotions}
          presentation="modal"
        />
      )}

      {/* Nueva venta — el mismo NuevaVentaTab que usa Caja → Nueva
          venta (mismo flujo de cobro/envío a caja), con el profesional
          bloqueado en el paso 1. */}
      {approvalMode !== "disabled" && walkInChargeOpen && businessId && empId && typeof document !== "undefined" && createPortal(
        <div
          // overflow-y-auto + items-start acá (no solo items-center): la
          // tarjeta interna mide su alto en base a 100vh, que en iOS no se
          // achica cuando aparece el teclado — sin poder scrollear este
          // overlay, la parte de abajo del formulario (botón de confirmar)
          // quedaba inalcanzable, tapada detrás del teclado. pb usa
          // env(safe-area-inset-bottom): el mismo cálculo se replica en el
          // style de NuevaVentaTab (variant="modal") para que su alto
          // encaje exacto con lo que este padding realmente consume.
          //
          // createPortal a document.body: este div vivía dentro del
          // <div className="relative z-10"> que AppShell pone alrededor
          // del contenido de la página — eso crea su propio stacking
          // context, y ahí adentro el z-50 de este modal nunca llega a
          // competir con la barra inferior "Mi Agenda" (fixed, z-40, pero
          // hermana de <main> en el árbol raíz). Resultado real en
          // iPhone: la barra de abajo pintaba encima del footer del
          // modal. Portalear a document.body lo saca de ese contenedor,
          // así compite en el stacking context raíz donde z-50 sí le
          // gana a la barra.
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-3 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:items-center bg-black/80"
          onClick={() => setWalkInChargeOpen(false)}
        >
          <div className="relative w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setWalkInChargeOpen(false)}
              className="absolute -top-3 -right-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20"
            >
              ✕
            </button>
            <NuevaVentaTab
              data={cajaData}
              userEmail={profile?.email ?? null}
              lockedEmployeeId={empId}
              variant="modal"
              onCancel={() => setWalkInChargeOpen(false)}
              onSaleDone={() => {
                setWalkInChargeOpen(false);
                refetch();
                cajaData.refresh();
              }}
              turnoChargeMode={approvalMode === "manual" ? "manual" : "auto"}
              chargedByName={profile?.full_name ?? null}
              onManualSend={async () => {
                setWalkInChargeOpen(false);
                refetch();
                cajaData.refresh();
              }}
            />
          </div>
        </div>,
        document.body,
      )}

      {notaTurno && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 -sm" onClick={() => setNotaTurno(null)}>
          <div className="glass-strong rounded-3xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Nota del turno</div>
                <div className="mt-1 font-semibold text-base">{notaTurno.service_name ?? "—"}</div>
              </div>
              <button type="button" onClick={() => setNotaTurno(null)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition shrink-0">✕</button>
            </div>
            <div className="text-xs text-muted-foreground space-y-0.5">
              <div>{formatDate(notaTurno.starts_at)} · {formatTime(notaTurno.starts_at)}</div>
              <div>{notaTurno.client_name ?? "Sin cliente"}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words">
              {getNoteDisplay(notaTurno) ?? "—"}
            </div>
          </div>
        </div>
      )}

      {/* Cancelados modal */}
      {canceladosOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 -sm" onClick={() => setCanceladosOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos cancelados</div>
                <div className="text-xs text-muted-foreground mt-0.5">{cancelledTurnos.length} turno{cancelledTurnos.length !== 1 ? "s" : ""} cancelado{cancelledTurnos.length !== 1 ? "s" : ""}</div>
              </div>
              <button type="button" onClick={() => setCanceladosOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {cancelledTurnos.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Sin turnos cancelados en este período.</p>
              ) : cancelledTurnos.map((t) => {
                const historial = readHistorialCobro(t.id);
                const cancelEvent = historial.find(e => e.action === "Canceló");
                return (
                  <div key={t.id} className="rounded-2xl bg-rose-500/[0.06] ring-1 ring-rose-400/15 border-l-[3px] border-l-rose-400 px-4 py-4">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                          <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-rose-500/10 ring-rose-400/20 text-rose-300">Cancelado</span>
                        </div>
                        <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                        {cancelEvent?.reason && (
                          <div className="text-xs text-muted-foreground/80">Motivo: {cancelEvent.reason}</div>
                        )}
                      </div>
                      {cancelEvent && (
                        <div className="text-right space-y-0.5 shrink-0">
                          <div className="text-[10px] text-muted-foreground/60 uppercase tracking-wider">Cancelado por</div>
                          <div className="text-xs font-semibold text-rose-300">{attributionLabel(cancelEvent)}</div>
                          <div className="text-[10px] text-muted-foreground">{cancelEvent.time}</div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirmados modal — mismo patrón que Cancelados: X, click afuera,
          scroll de fondo bloqueado mientras está abierto. */}
      {confirmadosOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setConfirmadosOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos confirmados</div>
                <div className="text-xs text-muted-foreground mt-0.5">{confirmedTurnos.length} turno{confirmedTurnos.length !== 1 ? "s" : ""} confirmado{confirmedTurnos.length !== 1 ? "s" : ""}</div>
              </div>
              <button type="button" onClick={() => setConfirmadosOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {confirmedTurnos.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Sin turnos confirmados en este período.</p>
              ) : confirmedTurnos.map((t) => (
                <div key={t.id} className="rounded-2xl bg-violet-500/[0.06] ring-1 ring-violet-400/15 border-l-[3px] border-l-violet-400 px-4 py-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-violet-500/10 ring-violet-400/20 text-violet-300">Confirmado</span>
                      </div>
                      <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pendientes modal — mismo patrón. */}
      {pendientesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setPendientesOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos pendientes</div>
                <div className="text-xs text-muted-foreground mt-0.5">{pendingTurnosList.length} turno{pendingTurnosList.length !== 1 ? "s" : ""} pendiente{pendingTurnosList.length !== 1 ? "s" : ""}</div>
              </div>
              <button type="button" onClick={() => setPendientesOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {pendingTurnosList.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Sin turnos pendientes en este período.</p>
              ) : pendingTurnosList.map((t) => (
                <div key={t.id} className="rounded-2xl bg-sky-500/[0.06] ring-1 ring-sky-400/15 border-l-[3px] border-l-sky-400 px-4 py-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-sky-500/10 ring-sky-400/20 text-sky-300">Pendiente</span>
                      </div>
                      <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {senaOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setSenaOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos con seña pendiente</div>
                <div className="text-xs text-muted-foreground mt-0.5">Solo lectura: la seña la aprueba recepción.</div>
              </div>
              <button type="button" onClick={() => setSenaOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {senaTurnos.map((t) => (
                <div key={t.id} className="rounded-2xl bg-amber-500/[0.06] ring-1 ring-amber-400/20 border-l-[3px] border-l-amber-400 px-4 py-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-white/5 ring-white/15">Seña pendiente</span>
                    </div>
                    <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {noShowOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setNoShowOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos con No asistió</div>
                <div className="text-xs text-muted-foreground mt-0.5">Clientes que no vinieron a su turno.</div>
              </div>
              <button type="button" onClick={() => setNoShowOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {noShowTurnos.map((t) => (
                <div key={t.id} className="rounded-2xl bg-rose-500/[0.06] ring-1 ring-rose-400/20 border-l-[3px] border-l-rose-400 px-4 py-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-white/5 ring-white/15">No asistió</span>
                    </div>
                    <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cobrados modal — mismo patrón. */}
      {cobradosOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setCobradosOpen(false)}>
          <div className="glass-strong rounded-3xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
              <div>
                <div className="font-semibold text-base">Turnos cobrados</div>
                <div className="text-xs text-muted-foreground mt-0.5">{chargedTurnos.length} turno{chargedTurnos.length !== 1 ? "s" : ""} cobrado{chargedTurnos.length !== 1 ? "s" : ""}</div>
              </div>
              <button type="button" onClick={() => setCobradosOpen(false)}
                className="rounded-xl p-2 text-muted-foreground hover:text-white hover:bg-white/[0.08] transition">✕</button>
            </div>
            <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
              {chargedTurnos.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Sin turnos cobrados en este período.</p>
              ) : chargedTurnos.map((t) => (
                <div key={t.id} className="rounded-2xl bg-emerald-500/[0.06] ring-1 ring-emerald-400/15 border-l-[3px] border-l-emerald-400 px-4 py-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{t.client_name ?? "Sin cliente"}</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ring-1 bg-emerald-500/10 ring-emerald-400/20 text-emerald-300">Cobrado</span>
                      </div>
                      <div className="text-sm text-muted-foreground">{t.service_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(t.starts_at)} · {formatTime(t.starts_at)}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


const RUN_STATUS_LABEL: Record<SettlementRun["status"], string> = {
  pendiente: "Pendiente",
  parcial: "Pago parcial",
  pagada: "Pagada",
  observada: "Observada",
};
const RUN_STATUS_STYLE: Record<SettlementRun["status"], string> = {
  pendiente: "bg-sky-500/10 text-sky-300 ring-sky-400/20",
  parcial: "bg-amber-500/10 text-amber-300 ring-amber-400/20",
  pagada: "bg-emerald-500/10 text-emerald-300 ring-emerald-400/20",
  observada: "bg-rose-500/10 text-rose-300 ring-rose-400/20",
};

// Panel del profesional > Movimientos. Lee EXACTAMENTE las mismas tablas
// que Caja > Liquidaciones > Movimientos (settlement_runs/settlement_payments/
// professional_advances): el profesional y el administrador siempre ven los
// mismos números. El profesional nunca puede editar montos acá — solo
// confirmar recepción u observar, ambos vía RPC (ver
// 20260721100000_settlement_runs_confirm.sql).
function LiquidacionesPanelView({
  businessId, empId, professionalName, canConfirmOrObserve,
}: {
  businessId: string | null;
  empId: string | null;
  professionalName: string;
  canConfirmOrObserve: boolean;
}) {
  const { data: runs = [], isLoading: loadingRuns } = useProfSettlementRuns(businessId, empId);
  const { data: payments = [], isLoading: loadingPayments } = useProfSettlementRunPayments(businessId, empId);
  const { data: advances = [], isLoading: loadingAdvances } = useProfAdvances(businessId, empId);
  const { data: ventasAnuladas = [] } = useProfVentasAnuladas(businessId, empId);
  const { data: presentismo = [] } = useProfPresentismo(businessId, empId);
  const { data: commissionRecords = [], isLoading: loadingCommissionRecords } = useProfCommissionRecords(businessId, empId);
  const { data: tipRecords = [], isLoading: loadingTipRecords } = useProfTipRecords(businessId, empId);
  const { data: commissionEvents = [] } = useProfCommissionEvents(businessId, empId);
  const { data: tipEvents = [] } = useProfTipEvents(businessId, empId);
  const confirmRun = useConfirmSettlementRun(businessId, empId);
  const observeRun = useObserveSettlementRun(businessId, empId);

  // _employeeCommissions (Equipo > Comisiones) — para que VentaRow filtre del
  // concepto los productos de catálogo sin comisión activa, mismo criterio
  // que ya decide cuánta plata de comisión generan (resolveDisplayConcept,
  // service-pricing.ts). Panel autocontenido, igual que HistorialPanelView:
  // un fetch propio en vez de depender de que el padre lo traiga.
  const [employeeCommissionsMap, setEmployeeCommissionsMap] = React.useState<EmployeeCommissionMap>({});
  React.useEffect(() => {
    if (!businessId) return;
    supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const schedule = (data?.schedule as Record<string, unknown> | null) ?? {};
        setEmployeeCommissionsMap((schedule._employeeCommissions as EmployeeCommissionMap) ?? {});
      });
  }, [businessId]);

  // "Comisiones generadas" / "Adelantos" / "Total a pagar" — misma fuente y
  // misma fórmula exacta que Caja > Liquidaciones (computeLiquidacionSummary,
  // ver historial-movimientos.ts), nunca recalculada acá aparte. runs/
  // advances acá ya vienen filtrados por professional_id=empId en la query
  // (useProfSettlementRuns/useProfAdvances), así que ese campo ni se trae —
  // se lo inyecta acá solo para calzar con la forma que pide la función
  // compartida (pensada para Caja, donde sí mezcla todos los profesionales).
  const summary = React.useMemo(() => {
    if (!empId) return null;
    const runsWithPid = runs.map((r) => ({ ...r, professional_id: empId }));
    const advancesWithPid = advances.map((a) => ({ ...a, professional_id: empId }));
    const presentismoWithPid = presentismo.map((p) => ({ ...p, professional_id: empId }));
    return computeLiquidacionSummary(
      empId,
      commissionRecords,
      tipRecords,
      runsWithPid,
      advancesWithPid,
      commissionEvents,
      tipEvents,
      ventasAnuladas,
      presentismoWithPid,
    );
  }, [empId, commissionRecords, tipRecords, runs, advances, commissionEvents, tipEvents, ventasAnuladas, presentismo]);

  // Ventas con comisión todavía no liquidada — mismo criterio y misma
  // query que usa Caja > Liquidaciones para este profesional (ver
  // fetchPendingVentasForProfessional), para que la lista de Movimientos
  // de acá muestre EXACTAMENTE las mismas ventas y el mismo monto de
  // comisión que ve Caja, con el mismo componente de fila (<VentaRow>).
  const [ventaRows, setVentaRows] = useState<any[]>([]);
  const [loadingVentas, setLoadingVentas] = useState(false);
  React.useEffect(() => {
    if (!businessId || !empId) {
      setVentaRows([]);
      return;
    }
    let cancelled = false;
    setLoadingVentas(true);
    fetchPendingVentasForProfessional(businessId, empId)
      .then((rows) => {
        if (!cancelled) setVentaRows(rows);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : "No se pudieron cargar las ventas");
      })
      .finally(() => {
        if (!cancelled) setLoadingVentas(false);
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, empId]);

  // Ventas sin comisión ni propina ($0) y anuladas: se muestran siempre en Movimientos, así ningún
  // día queda "sin servicios" aunque haya habido ventas (ver fetchVentasSinComision).
  const [anuladasRows, setAnuladasRows] = useState<any[]>([]);
  React.useEffect(() => {
    if (!businessId || !empId) {
      setAnuladasRows([]);
      return;
    }
    let cancelled = false;
    void fetchVentasSinComision(businessId, empId).then((rows) => {
      if (!cancelled) setAnuladasRows(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [businessId, empId]);

  const [detailRunId, setDetailRunId] = useState<string | null>(null);
  const [detailRows, setDetailRows] = useState<any[] | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [observingRunId, setObservingRunId] = useState<string | null>(null);
  const [observationText, setObservationText] = useState("");

  // "Ver detalle" de un Movimiento — mismo modal (AgendaCenteredModal) y
  // mismo contenido que usa Caja > Liquidaciones > Movimientos, ver
  // src/components/liquidaciones/. Un solo estado de "kind" controla cuál
  // de los cuatro contenidos se muestra, nunca más de uno a la vez.
  const [movimientoDetailKind, setMovimientoDetailKind] = useState<"pago" | "adelanto" | "ajuste" | "deduccion" | "venta_anulada" | "presentismo" | null>(null);
  const [movimientoDetailRun, setMovimientoDetailRun] = useState<SettlementRun | null>(null);
  const [movimientoDetailMovementNumber, setMovimientoDetailMovementNumber] = useState<number | null>(null);
  const [movimientoDetailAdvance, setMovimientoDetailAdvance] = useState<HistorialAdvanceRow | null>(null);
  const [movimientoDetailAjuste, setMovimientoDetailAjuste] = useState<MovimientoAjuste | null>(null);
  const [movimientoDetailDeduccion, setMovimientoDetailDeduccion] = useState<MovimientoDeduccion | null>(null);
  const [movimientoDetailVentaAnulada, setMovimientoDetailVentaAnulada] = useState<HistorialVentaAnuladaRow | null>(null);
  const [movimientoDetailPresentismo, setMovimientoDetailPresentismo] = useState<HistorialPresentismoRow | null>(null);
  const [movimientoDetailServices, setMovimientoDetailServices] = useState<PagoDetalleService[] | null>(null);
  const [loadingMovimientoDetailServices, setLoadingMovimientoDetailServices] = useState(false);

  function closeMovimientoDetalle() {
    setMovimientoDetailKind(null);
    setMovimientoDetailRun(null);
    setMovimientoDetailMovementNumber(null);
    setMovimientoDetailAdvance(null);
    setMovimientoDetailAjuste(null);
    setMovimientoDetailDeduccion(null);
    setMovimientoDetailVentaAnulada(null);
    setMovimientoDetailPresentismo(null);
    setMovimientoDetailServices(null);
  }

  async function openPagoDetalle(run: SettlementRun, movementNumber: number | null) {
    setMovimientoDetailKind("pago");
    setMovimientoDetailRun(run);
    setMovimientoDetailMovementNumber(movementNumber);
    setMovimientoDetailServices(null);
    setLoadingMovimientoDetailServices(true);
    try {
      const rows = await fetchSettlementRunServices(run.id);
      setMovimientoDetailServices(rows as PagoDetalleService[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar los servicios");
    } finally {
      setLoadingMovimientoDetailServices(false);
    }
  }

  function openAdvanceDetalle(advance: HistorialAdvanceRow) {
    setMovimientoDetailKind("adelanto");
    setMovimientoDetailAdvance(advance);
  }

  function openAjusteDetalle(item: MovimientoAjuste) {
    setMovimientoDetailKind("ajuste");
    setMovimientoDetailAjuste(item);
  }

  function openDeduccionDetalle(item: MovimientoDeduccion) {
    setMovimientoDetailKind("deduccion");
    setMovimientoDetailDeduccion(item);
  }

  function openVentaAnuladaDetalle(data: HistorialVentaAnuladaRow) {
    setMovimientoDetailKind("venta_anulada");
    setMovimientoDetailVentaAnulada(data);
  }

  function openPresentismoDetalle(data: HistorialPresentismoRow) {
    setMovimientoDetailKind("presentismo");
    setMovimientoDetailPresentismo(data);
  }

  async function openServicios(runId: string) {
    setDetailRunId(runId);
    setDetailRows(null);
    setLoadingDetail(true);
    try {
      const rows = await fetchSettlementRunServices(runId);
      setDetailRows(rows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar los servicios");
      setDetailRunId(null);
    } finally {
      setLoadingDetail(false);
    }
  }

  const runsById = React.useMemo(() => new Map(runs.map((r) => [r.id, r])), [runs]);

  // Liquidaciones ya cerradas (pagada o prácticamente saldadas, ver
  // isRunEffectivelySettled) — su pago, sus adelantos y sus ajustes/
  // deducciones pertenecen SOLO a Historial de acá en más (ver
  // HistorialPanelView). Antes buildHistorialMovimientos recibía
  // payments/advances/runs sin filtrar, así que el pago total de una
  // liquidación ya pagada (fechado el día que se cobró, no el día del
  // corte) terminaba apareciendo mezclado en Movimientos — lo mismo para
  // cualquier adelanto/ajuste/deducción que ese run ya haya incluido.
  const closedRunIds = React.useMemo(
    () => liquidacionesCerradas(runs),
    [runs],
  );
  const openPayments = React.useMemo(
    () => payments.filter((p) => !closedRunIds.has(p.settlement_run_id)),
    [payments, closedRunIds],
  );
  const openAdvances = React.useMemo(
    () => advances.filter((a) => !a.settlement_run_id || !closedRunIds.has(a.settlement_run_id)),
    [advances, closedRunIds],
  );
  const openRuns = React.useMemo(
    () => runs.filter((r) => !closedRunIds.has(r.id)),
    [runs, closedRunIds],
  );
  // Mismo criterio que openAdvances: una "Venta anulada" ya compensada en
  // una liquidación que ya está efectivamente cerrada pasa a Historial,
  // no a Movimientos — la pendiente (sin compensar todavía) siempre queda
  // acá, no tiene settlement_run_id que pueda estar cerrado.
  const openVentasAnuladas = React.useMemo(
    () =>
      ventasAnuladas.filter(
        (v) => !v.appliedSettlementRunId || !closedRunIds.has(v.appliedSettlementRunId),
      ),
    [ventasAnuladas, closedRunIds],
  );
  // Mismo criterio que openAdvances — una confirmación de presentismo ya
  // absorbida en una liquidación efectivamente saldada pasa a Historial.
  // Se muestra SIEMPRE que esté pendiente, incluso con $0 de impacto ("A
  // tiempo") — ver HistorialPresentismoRow.
  const openPresentismo = React.useMemo(
    () =>
      presentismo
        .filter((p) => !p.settlement_run_id || !closedRunIds.has(p.settlement_run_id))
        .map(
          (p): HistorialPresentismoRow => ({
            id: p.id,
            professionalId: p.employee_id,
            date: p.date,
            status: p.status,
            expectedStartAt: p.expected_start_at ?? null,
            effectiveClockInAt: p.effective_clock_in_at ?? null,
            lateMinutes: Number(p.late_minutes ?? 0),
            discountAmountApplied: Number(p.discount_amount_applied ?? 0),
            penaltyOverridden: Boolean(p.penalty_overridden),
            confirmedByName: p.confirmed_by_name,
            confirmedAt: p.confirmed_at,
            settlementRunId: p.settlement_run_id ?? null,
          }),
        ),
    [presentismo, closedRunIds],
  );

  // Mismo timeline que Caja > Historial: pagos agrupados por Movimiento #
  // (un pago múltiple con varios métodos es UNA sola card), adelantos y
  // presentismo, mezclados y ordenados por fecha — ya sin nada de
  // liquidaciones cerradas (ver closedRunIds arriba).
  const movimientos = React.useMemo(
    () => buildHistorialMovimientos(openPayments, openAdvances, openRuns, openVentasAnuladas, openPresentismo),
    [openPayments, openAdvances, openRuns, openVentasAnuladas, openPresentismo],
  );

  // Lista única de Movimientos: ventas con comisión todavía pendiente +
  // pagos/adelantos/ajustes/deducciones, mezclados y ordenados por fecha —
  // mismo criterio y mismo componente (<VentaRow>/<MovRow>) que Caja >
  // Liquidaciones, para que las dos pantallas se vean y se actualicen
  // exactamente igual.
  const dayCollapse = useDayCollapse("panel");
  const unifiedMovimientos = React.useMemo(() => {
    const yaEnLista = new Set(ventaRows.map((c: any) => c.sale_id));
    const ventaItems = [...ventaRows, ...anuladasRows.filter((c: any) => !yaEnLista.has(c.sale_id))].map((c: any) => ({
      kind: "venta" as const,
      at: resolveVentaDate(c) as string,
      commission: c,
    }));
    return [...ventaItems, ...movimientos].sort((a: any, b: any) =>
      String(b.at ?? "").localeCompare(String(a.at ?? "")),
    );
  }, [ventaRows, anuladasRows, movimientos]);

  // Liquidaciones preparadas pero todavía sin ningún pago registrado — no
  // son un Movimiento (no hay plata que haya cambiado de mano todavía),
  // pero el profesional necesita verlas para confirmar/observar antes de
  // cobrar, así que quedan en su propia sección arriba.
  const pendingRuns = React.useMemo(() => runs.filter((r) => r.status === "pendiente"), [runs]);

  function comprobanteFor(run: SettlementRun, movementNumber: number, payment: (typeof payments)[number] | null) {
    return buildComprobanteText({
      movementNumber,
      cutoffDate: run.cutoff_date,
      periodStart: run.period_start,
      professionalName,
      previousBalance: run.previous_balance,
      newCommissions: run.new_commissions,
      adjustments: run.adjustments,
      deductions: run.deductions,
      adjustmentItems: run.adjustment_items ?? [],
      deductionItems: run.deduction_items ?? [],
      preparedByName: run.prepared_by_name,
      preparedAt: run.prepared_at,
      totalToSettle: run.total_to_settle,
      amountPaid: run.amount_paid,
      payment: payment
        ? {
            amount: payment.amount,
            method: payment.payment_method ?? "—",
            note: payment.note,
            balanceBefore: payment.balance_before,
            balanceAfter: payment.balance_after,
            paidByName: payment.paid_by_name,
            paidAt: payment.paid_at,
          }
        : null,
    });
  }

  function advanceComprobanteFor(advance: HistorialAdvanceRow, movementNumber: number) {
    return buildAdvanceComprobanteText({
      movementNumber,
      professionalName,
      amount: advance.amount,
      method: advance.payment_method,
      note: advance.note,
      registeredByName: advance.registered_by_name,
      advancedAt: advance.advanced_at,
    });
  }

  function itemsComprobanteFor(item: MovimientoAjuste | MovimientoDeduccion) {
    return buildItemsComprobanteText({
      movementNumber: item.movementNumber ?? 0,
      kind: item.kind,
      professionalName: item.professionalName || professionalName,
      amount: item.amount,
      items: item.items,
      preparedByName: item.preparedByName,
      preparedAt: item.at,
    });
  }

  async function handleConfirm(runId: string) {
    try {
      await confirmRun.mutateAsync(runId);
      toast.success("Recepción confirmada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo confirmar");
    }
  }

  async function handleObserve(runId: string) {
    if (!observationText.trim()) {
      toast.error("Escribí una observación");
      return;
    }
    try {
      await observeRun.mutateAsync({ settlementRunId: runId, observation: observationText.trim() });
      toast.success("Observación registrada");
      setObservingRunId(null);
      setObservationText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar la observación");
    }
  }

  // Botones de Confirmar/Observar y el textarea que se despliega — se usan
  // igual en la sección de liquidaciones sin pagar y en la card de
  // Movimiento del pago (el run al que pertenecen es el mismo, solo cambia
  // dónde vive hoy: sin pago vive en la sección de arriba, con pago vive en
  // su propia card).
  function confirmObserveButtons(run: SettlementRun) {
    return (
      <>
        {canConfirmOrObserve && !run.professional_confirmed_at && run.status !== "observada" && (
          <button
            onClick={() => handleConfirm(run.id)}
            disabled={confirmRun.isPending}
            className="rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-medium ring-1 ring-emerald-400/25 text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            Confirmar recepción
          </button>
        )}
        {canConfirmOrObserve && observingRunId !== run.id && (
          <button
            onClick={() => { setObservingRunId(run.id); setObservationText(""); }}
            className="rounded-full bg-rose-500/10 px-3 py-1.5 text-xs font-medium ring-1 ring-rose-400/20 text-rose-300 hover:bg-rose-500/15"
          >
            Observar
          </button>
        )}
      </>
    );
  }

  function observationBlock(run: SettlementRun) {
    if (!canConfirmOrObserve || observingRunId !== run.id) return null;
    return (
      <div className="space-y-2 pt-1">
        <textarea
          value={observationText}
          onChange={(e) => setObservationText(e.target.value)}
          placeholder="Contá qué encontrás mal en esta liquidación…"
          rows={2}
          className="w-full rounded-xl bg-white/[0.03] ring-1 ring-white/10 px-3 py-2 text-xs outline-none focus:ring-primary/40"
        />
        <div className="flex gap-2">
          <button
            onClick={() => handleObserve(run.id)}
            disabled={observeRun.isPending}
            className="rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-medium ring-1 ring-rose-400/25 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
          >
            Enviar observación
          </button>
          <button
            onClick={() => setObservingRunId(null)}
            className="rounded-full bg-white/[0.04] px-3 py-1.5 text-xs font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  const isLoading =
    loadingRuns || loadingPayments || loadingAdvances || loadingVentas ||
    loadingCommissionRecords || loadingTipRecords;
  if (isLoading) {
    return <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">Cargando…</div>;
  }

  // Resumen — mismos 3 bloques que arriba de Caja > Liquidaciones, misma
  // fuente/fórmula (computeLiquidacionSummary). Se muestra siempre que haya
  // un profesional elegido, aunque todavía no tenga ningún movimiento.
  // Deducciones pendientes (commission_adjustment_queue, ver
  // sumPendingAdjustmentQueue en historial-movimientos.ts) — neto
  // deducción-crédito todavía sin compensar. Concepto propio, nunca
  // mezclado con "Adelantos" (son tablas y motivos distintos); solo se
  // muestra si hay algo pendiente de verdad, igual que "Propinas" arriba.
  const pendingDeductionNet = summary ? summary.pendingDeductions - summary.pendingCredits : 0;
  // Presentismo pendiente — mismo criterio que Caja > Liquidaciones
  // (tarjeta propia, nunca fusionada con "Comisiones generadas").
  const pendingPresentismo = summary ? summary.pendingPresentismoAdjustment : 0;
  const pendingTips = summary ? summary.newTips : 0;
  const extraCards = (pendingDeductionNet !== 0 ? 1 : 0) + (pendingPresentismo !== 0 ? 1 : 0) + (pendingTips > 0 ? 1 : 0);
  // Celular: "Total a pagar" primero y más grande (es lo que más le importa al
  // profesional), debajo las demás tarjetas de a dos. Escritorio: igual que
  // siempre (el Total queda al final de la fila).
  const summaryCards = summary && (
    <div className={cn("grid grid-cols-2 gap-2.5", extraCards > 0 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
      <StatCard label="Comisiones generadas" value={money(summary.newCommissions)} tone="violet" />
      {pendingTips > 0 && <StatCard label="Propinas" value={money(pendingTips)} tone="green" />}
      <StatCard
        label="Adelantos"
        value={summary.pendingAdvances > 0 ? `−${money(summary.pendingAdvances)}` : money(0)}
        tone="rose"
      />
      {pendingDeductionNet !== 0 && (
        <StatCard
          label="Deducciones pendientes"
          value={pendingDeductionNet > 0 ? `−${money(pendingDeductionNet)}` : `+${money(-pendingDeductionNet)}`}
          tone="rose"
        />
      )}
      {pendingPresentismo !== 0 && (
        <StatCard
          label="Puntualidad"
          value={pendingPresentismo > 0 ? `−${money(pendingPresentismo)}` : `+${money(-pendingPresentismo)}`}
          tone={pendingPresentismo > 0 ? "rose" : "green"}
        />
      )}
      <StatCard
        label="Total a pagar"
        value={money(summary.totalToPay)}
        tone="green"
        className="col-span-2 order-first py-3.5 sm:order-last sm:col-span-1 sm:py-2.5 [&_.text-lg]:text-3xl sm:[&_.text-lg]:text-lg"
      />
    </div>
  );

  if (pendingRuns.length === 0 && unifiedMovimientos.length === 0) {
    return (
      <div className="space-y-3 animate-fade-up">
        {summaryCards}
        <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">
          Todavía no hay ventas ni movimientos para este profesional.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 animate-fade-up">
      {summaryCards}
      {pendingRuns.length > 0 && (
        <div className="space-y-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Liquidaciones preparadas, esperando pago
          </div>
          {pendingRuns.map((run) => (
            <div key={run.id} className="glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  {run.period_start
                    ? `Período: del ${run.period_start} al ${run.cutoff_date}`
                    : `Liquidado hasta ${run.cutoff_date}`}
                </div>
                <span className={cn("text-xs font-medium px-2.5 py-1 rounded-full ring-1", RUN_STATUS_STYLE[run.status])}>
                  {RUN_STATUS_LABEL[run.status]}
                </span>
              </div>

              <div className={cn("grid grid-cols-2 gap-2 text-xs", run.new_tips > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
                <div className="rounded-xl bg-white/[0.03] p-2.5">
                  <div className="text-muted-foreground">Liquidación anterior pendiente</div>
                  <div className="text-sm font-semibold tabular-nums">${run.previous_balance.toLocaleString("es-AR")}</div>
                </div>
                <div className="rounded-xl bg-white/[0.03] p-2.5">
                  <div className="text-muted-foreground">Comisiones nuevas</div>
                  <div className="text-sm font-semibold tabular-nums">${run.new_commissions.toLocaleString("es-AR")}</div>
                </div>
                {run.new_tips > 0 && (
                  <div className="rounded-xl bg-white/[0.03] p-2.5">
                    <div className="text-muted-foreground">Propinas</div>
                    <div className="text-sm font-semibold tabular-nums">${run.new_tips.toLocaleString("es-AR")}</div>
                  </div>
                )}
                <div className="rounded-xl bg-white/[0.03] p-2.5">
                  <div className="text-muted-foreground">Total a liquidar</div>
                  <div className="text-sm font-semibold tabular-nums">${run.total_to_settle.toLocaleString("es-AR")}</div>
                </div>
                <div className="rounded-xl bg-white/[0.03] p-2.5">
                  <div className="text-muted-foreground">Saldo restante</div>
                  <div className="text-sm font-semibold tabular-nums text-amber-300">
                    ${Math.max(run.total_to_settle - run.amount_paid, 0).toLocaleString("es-AR")}
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-muted-foreground">
                Preparada por {run.prepared_by_name} · {new Date(run.prepared_at).toLocaleString("es-AR")}
              </div>

              {run.adjustment_items && run.adjustment_items.length > 0 && (
                <div className="space-y-1 rounded-xl bg-emerald-400/[0.05] ring-1 ring-emerald-400/15 p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/70">Ajustes</div>
                  {run.adjustment_items.map((item, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">{item.reason}</span>
                      <span className="font-semibold text-emerald-300">+${item.amount.toLocaleString("es-AR")}</span>
                    </div>
                  ))}
                </div>
              )}
              {run.deduction_items && run.deduction_items.length > 0 && (
                <div className="space-y-1 rounded-xl bg-rose-400/[0.05] ring-1 ring-rose-400/15 p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300/70">Deducciones</div>
                  {run.deduction_items.map((item, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">{item.reason}</span>
                      <span className="font-semibold text-rose-300">−${item.amount.toLocaleString("es-AR")}</span>
                    </div>
                  ))}
                </div>
              )}

              {run.professional_confirmed_at && (
                <div className="text-[11px] text-emerald-300">
                  Recepción confirmada el {new Date(run.professional_confirmed_at).toLocaleString("es-AR")}
                </div>
              )}
              {run.professional_observation && (
                <div className="text-[11px] text-rose-300">
                  Observación: {run.professional_observation}
                  {run.professional_observed_at && ` · ${new Date(run.professional_observed_at).toLocaleString("es-AR")}`}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => openServicios(run.id)}
                  className="rounded-full bg-white/[0.04] px-3 py-1.5 text-xs font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                >
                  Ver servicios incluidos
                </button>
                {confirmObserveButtons(run)}
              </div>
              {observationBlock(run)}
            </div>
          ))}
        </div>
      )}

      {unifiedMovimientos.length === 0 ? (
        <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">
          Todavía no hay ventas ni movimientos para este profesional.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="pt-1 text-base font-bold text-foreground">Movimientos recientes</div>
          <UnifiedMovimientosHeader />
          {renderCollapsibleDays(withDayHeaders(unifiedMovimientos), dayCollapse, (item: any) => {
            if (item.kind === "venta") {
              return (
                <VentaRow
                  key={`venta-${item.commission.id}`}
                  c={item.commission}
                  soloHora
                  commissionsMap={employeeCommissionsMap}
                />
              );
            }
            const dateTime = item.at
              ? `${new Date(item.at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} · ${new Date(item.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}hs`
              : "—";

            if (item.kind === "adelanto") {
              const advance = item.data;
              return (
                <MovRow
                  soloHora
                  key={`adelanto-${advance.id}`}
                  dateTime={dateTime}
                  cliente=""
                  concepto="Adelanto"
                  precioText={`-${money(Number(advance.amount ?? 0))}`}
                  precioClass="text-rose-300"
                  detalle={`Dado por ${displayResponsable(advance.registered_by_name)} · ${advanceOriginLabel(advance.funds_source)}`}
                  medioText={advanceMethodLabel(advance.payment_method)}
                  note={advance.note ?? null}
                  redStripe
                  emptyFiller=""
                  onToggle={() => openAdvanceDetalle(advance)}
                  actions={
                    item.movementNumber != null ? (
                      <>
                        <button
                          onClick={() =>
                            downloadComprobante(
                              advanceComprobanteFor(advance, item.movementNumber!),
                              `Movimiento #${item.movementNumber}`,
                            )
                          }
                          className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                        >
                          Descargar comprobante
                        </button>
                        <button
                          onClick={async () => {
                            const result = await shareComprobante(
                              advanceComprobanteFor(advance, item.movementNumber!),
                              `Movimiento #${item.movementNumber}`,
                            );
                            if (result === "copied") toast.success("Comprobante copiado al portapapeles");
                            if (result === "failed") toast.error("No se pudo compartir");
                          }}
                          className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                        >
                          Compartir comprobante
                        </button>
                      </>
                    ) : undefined
                  }
                />
              );
            }

            if (item.kind === "ajuste" || item.kind === "deduccion") {
              const isAjuste = item.kind === "ajuste";
              return (
                <MovRow
                  soloHora
                  key={`${item.kind}-${item.runId}`}
                  dateTime={dateTime}
                  concepto={isAjuste ? "Ajuste" : "Deducción"}
                  precioText={`${isAjuste ? "+" : "-"}${money(Number(item.amount ?? 0))}`}
                  precioClass={isAjuste ? "text-emerald-300" : "text-rose-300"}
                  detalle={`Preparado por ${displayResponsable(item.preparedByName)}`}
                  onToggle={() => (isAjuste ? openAjusteDetalle(item) : openDeduccionDetalle(item))}
                  actions={
                    item.movementNumber != null ? (
                      <>
                        <button
                          onClick={() =>
                            downloadComprobante(itemsComprobanteFor(item), `Movimiento #${item.movementNumber}`)
                          }
                          className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                        >
                          Descargar comprobante
                        </button>
                        <button
                          onClick={async () => {
                            const result = await shareComprobante(
                              itemsComprobanteFor(item),
                              `Movimiento #${item.movementNumber}`,
                            );
                            if (result === "copied") toast.success("Comprobante copiado al portapapeles");
                            if (result === "failed") toast.error("No se pudo compartir");
                          }}
                          className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                        >
                          Compartir comprobante
                        </button>
                      </>
                    ) : undefined
                  }
                />
              );
            }

            if (item.kind === "venta_anulada") {
              const v = item.data;
              const isCompensado = Boolean(v.appliedSettlementRunId);
              const isCredito = v.kind === "credito";
              const estadoLabel = isCompensado ? "Compensado" : "Pendiente";
              return (
                <MovRow
                  soloHora
                  key={`venta_anulada-${v.id}`}
                  dateTime={dateTime}
                  cliente={v.clientName ?? "—"}
                  concepto={
                    isCredito ? `Crédito restablecimiento · ${estadoLabel}` : `Venta anulada · ${estadoLabel}`
                  }
                  precioText={`${isCredito ? "+" : "-"}${money(v.commissionAmount)}`}
                  precioClass={isCredito ? "text-emerald-300" : "text-violet-300"}
                  detalle={
                    isCredito
                      ? `Restablecido por ${displayResponsable(v.performedByName)}`
                      : `Anulado por ${displayResponsable(v.performedByName)}`
                  }
                  onToggle={() => openVentaAnuladaDetalle(v)}
                />
              );
            }

            if (item.kind === "presentismo") {
              const p: HistorialPresentismoRow = item.data;
              const statusLabel =
                p.status === "a_tiempo" ? "A tiempo" : p.status === "tarde" ? "Tarde" : "Ausente";
              const amount = p.discountAmountApplied;
              const montoText = amount > 0 ? `-${money(amount)}` : amount < 0 ? `+${money(-amount)}` : "";
              const presentismoText =
                p.status === "a_tiempo" && amount === 0
                  ? "A tiempo"
                  : [statusLabel, montoText].filter(Boolean).join(" ");
              const presentismoClass =
                amount > 0
                  ? "text-rose-300"
                  : p.status === "a_tiempo" || amount < 0
                    ? "text-emerald-300"
                    : "text-rose-300";
              return (
                <MovRow
                  soloHora
                  key={`presentismo-${p.id}`}
                  dateTime={dateTime}
                  concepto={`Puntualidad${p.penaltyOverridden ? " (ajustado)" : ""}`}
                  cliente=""
                  precioText=""
                  emptyFiller=""
                  presentismoText={presentismoText}
                  presentismoClass={presentismoClass}
                  
                  detalle=""
                  clickable={false}
                />
              );
            }

            const run = runsById.get(item.settlementRunId) ?? null;
            const lastPayment = item.splits[item.splits.length - 1];
            const paidBy = displayResponsable(item.splits[0]?.paid_by_name);
            // Mismo criterio que Caja > Liquidaciones > Movimientos: la fila
            // de pago identifica el corte de la liquidación
            // (settlement_runs.cutoff_date), no paid_at. Split manual del
            // string — cutoff_date es un `date` puro, parsearlo con
            // `new Date()` lo corre un día para atrás en timezones
            // negativos (Argentina) al formatear.
            const pagoDateTime = run?.cutoff_date
              ? (() => {
                  const [, m, d] = String(run.cutoff_date).slice(0, 10).split("-");
                  return `${d}/${m}`;
                })()
              : dateTime;
            return (
              <div key={`pago-${item.movementNumber ?? lastPayment.id}`} className="space-y-2">
                <MovRow
                  soloHora
                  dateTime={pagoDateTime}
                  concepto={item.isFull ? "Pago total" : "Pago parcial"}
                  precioText={money(Number(item.totalAmount ?? 0))}
                  precioClass={item.isFull ? "text-emerald-300" : "text-amber-300"}
                  detalle={`Pagado por ${paidBy}`}
                  onToggle={() => run && openPagoDetalle(run, item.movementNumber)}
                  actions={
                    <>
                      {run && item.movementNumber != null && (
                        <>
                          <button
                            onClick={() =>
                              downloadComprobante(
                                comprobanteFor(run, item.movementNumber!, lastPayment),
                                `Movimiento #${item.movementNumber}`,
                              )
                            }
                            className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                          >
                            Descargar comprobante
                          </button>
                          <button
                            onClick={async () => {
                              const result = await shareComprobante(
                                comprobanteFor(run, item.movementNumber!, lastPayment),
                                `Movimiento #${item.movementNumber}`,
                              );
                              if (result === "copied") toast.success("Comprobante copiado al portapapeles");
                              if (result === "failed") toast.error("No se pudo compartir");
                            }}
                            className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium ring-1 ring-white/10 hover:bg-white/[0.07]"
                          >
                            Compartir comprobante
                          </button>
                        </>
                      )}
                      {run && confirmObserveButtons(run)}
                    </>
                  }
                />
                {run && observationBlock(run)}
              </div>
            );
          })}
        </div>
      )}

      {/* "Ver detalle" de un Movimiento — mismo modal/contenido que Caja >
          Liquidaciones > Movimientos (src/components/liquidaciones/). El
          modal "Servicios incluidos" de más abajo es distinto: solo
          aplica a liquidaciones preparadas sin pago todavía, que no tienen
          Movimiento propio. */}
      <AgendaCenteredModal
        open={movimientoDetailKind !== null}
        onOpenChange={(v) => {
          if (!v) closeMovimientoDetalle();
        }}
        lockOutside={false}
        title={movimientoDetailMovementNumber != null ? `Movimiento #${movimientoDetailMovementNumber}` : ""}
      >
        {movimientoDetailKind === "pago" && movimientoDetailRun && (
          <PagoDetalleContent
            run={movimientoDetailRun}
            payments={payments.filter((p) => p.settlement_run_id === movimientoDetailRun.id)}
            advances={advances.filter((a) => a.settlement_run_id === movimientoDetailRun.id)}
            services={movimientoDetailServices}
            loadingServices={loadingMovimientoDetailServices}
            commissionsMap={employeeCommissionsMap}
            saldoAdelantosAnterior={Number(
              runs.find((r) => r.id === movimientoDetailRun.previous_settlement_run_id)?.advance_balance_carried ?? 0,
            )}
          />
        )}
        {movimientoDetailKind === "adelanto" && movimientoDetailAdvance && (
          <AdelantoDetalleContent professionalName={professionalName} advance={movimientoDetailAdvance} />
        )}
        {movimientoDetailKind === "ajuste" && movimientoDetailAjuste && (
          <AjusteDetalleContent
            data={{
              professionalName: movimientoDetailAjuste.professionalName,
              preparedByName: movimientoDetailAjuste.preparedByName,
              preparedAt: movimientoDetailAjuste.at,
              amount: movimientoDetailAjuste.amount,
              items: movimientoDetailAjuste.items,
            }}
          />
        )}
        {movimientoDetailKind === "deduccion" && movimientoDetailDeduccion && (
          <DeduccionDetalleContent
            data={{
              professionalName: movimientoDetailDeduccion.professionalName,
              preparedByName: movimientoDetailDeduccion.preparedByName,
              preparedAt: movimientoDetailDeduccion.at,
              amount: movimientoDetailDeduccion.amount,
              items: movimientoDetailDeduccion.items,
            }}
          />
        )}
        {movimientoDetailKind === "venta_anulada" && movimientoDetailVentaAnulada && (
          <VentaAnuladaDetalleContent data={movimientoDetailVentaAnulada} />
        )}
        {movimientoDetailKind === "presentismo" && movimientoDetailPresentismo && (
          <PresentismoDetalleContent data={movimientoDetailPresentismo} />
        )}
      </AgendaCenteredModal>

      {/* createPortal: sin esto, el <div className="relative z-10"> con el
          que <AppShell> envuelve la página atrapa este bottom sheet en su
          propio stacking context, y la barra inferior de navegación (fixed,
          z-40, hermana de <main>) termina pintando encima. */}
      {detailRunId && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="flex max-h-[85dvh] w-full flex-col glass sm:max-w-lg sm:rounded-2xl rounded-t-2xl">
            <div className="flex shrink-0 items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="text-sm font-semibold">Servicios incluidos</div>
              <button onClick={() => setDetailRunId(null)} className="text-muted-foreground hover:text-white text-sm">
                Cerrar
              </button>
            </div>
            <div className="overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2">
              {loadingDetail ? (
                <div className="text-center text-sm text-muted-foreground py-6 animate-pulse">Cargando…</div>
              ) : !detailRows || detailRows.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-6">Sin servicios en esta liquidación.</div>
              ) : (
                detailRows.map((row) => (
                  <div key={row.id} className="rounded-xl bg-white/[0.03] p-3 text-xs space-y-0.5">
                    <div className="flex justify-between">
                      <span className="font-medium">{row.sale?.client_name ?? "Cliente"}</span>
                      <span className="font-semibold text-emerald-300 tabular-nums">${Number(row.amount).toLocaleString("es-AR")}</span>
                    </div>
                    <div className="text-muted-foreground">
                      {row.sale_date} · {row.sale?.service_name ?? "—"}                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

