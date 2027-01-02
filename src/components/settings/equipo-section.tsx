import { guardarAcuerdosProfesional, leerAcuerdosDeSucursales } from "@/lib/config-sucursal";
import { useNavigate } from "@tanstack/react-router";
import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  UserCheck,
  UserRound,
  Contact,
  Clock,
  X,
  Check,
  Plus,
  Trash2,
  Mail,
  UserPlus,
  CheckCircle2,
  ShieldCheck,
  Loader2,
  CalendarPlus,
  Globe,
  Camera,
  Pencil,
  DollarSign,
  MessageCircle,
  CalendarDays,
  CalendarSync,
  Coffee,
  Phone,
  Cake,
  Flag,
  Briefcase,
  Monitor,
  LayoutDashboard,
  Wallet,
  Users,
  Settings,
  Brain,
  KeyRound,
  Eye,
  EyeOff,
  Search,
  RotateCcw,
  Info,
  ChevronDown,
  ChevronRight,
  Crown,
  Handshake,
  ConciergeBell,
  Headset,
  Store,
} from "lucide-react";
import { NOMBRE_ROL, fichaConUsuario, nombreAcceso, nombrePuesto, puestoDe, PUESTOS, type Puesto } from "@/lib/puestos";
import { atiende, esPerfilApagado, perfilAnterior, personaConCorreo, recibeReservas } from "@/lib/atiende-clientes";
import { InvitarPersona, ListaInvitaciones, type PedidoInvitacion } from "@/components/equipo/invitaciones";
import { usePerfilPropio } from "@/hooks/use-perfil-propio";
import { alActualizarPerfil } from "@/lib/perfil-profesional";
import { TarjetaSeccion } from "@/components/ui/tarjeta-seccion";
import { DateClippr } from "@/components/ui/date-clippr";
import { MesAnioClippr } from "@/components/ui/mes-anio-clippr";
import { AvisoHorario, OfrecerPerfil, VentanaDesvincular } from "@/components/equipo/ventanas-equipo";
import { turnosFueraDelCambio, turnosFuturosDe, type TurnoFuturo } from "@/lib/turnos-pendientes";
import { SelectClippr } from "@/components/ui/select-clippr";
import { MiPerfilContenido } from "@/components/auth/mi-perfil-contenido";
import type { ApiFormulario } from "@/components/auth/professional-profile-form";
import { HorariosSemanales, tieneDiasValidos, type HorarioSemanal } from "@/components/settings/horarios-semanales";
import { cn } from "@/lib/utils";
import type {
  SpecialDateMap,
  EmployeeSpecialDateMap,
} from "@/components/agenda/use-agenda-data";
import {
  computeStandardEffectivePrice,
  type ServiceOverrideConfig,
  type EmployeeServiceOverrideMap,
} from "@/lib/service-pricing";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { AvatarCropper } from "@/components/settings/avatar-cropper";
import { SolicitudesPendientes, type JoinRequest } from "@/components/settings/join-requests";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import {
  SectionCard,
  reportSaveStatus,
  Toggle,
  ConfirmDialog,
  TITULO_TONOS,
  normalizePublicBooleanMap,
  getPublicVisibility,
  type PriceRow,
  FloatingSaveButton,
  useUnsavedGuard,
} from "@/components/settings/shared";
import { getJornadaHorarios, setJornadaHorario, getJornadaRecepcionMap, jornadaEmailKey, setJornadaRecepcion } from "@/lib/jornada-recepcion";

// ─────────── Equipo ───────────
const PRO_TINTS = [
  "from-[oklch(0.78_0.17_55)] to-[oklch(0.72_0.2_40)]",
  "from-[oklch(0.72_0.2_245)] to-[oklch(0.65_0.22_270)]",
  "from-[oklch(0.7_0.25_300)] to-[oklch(0.6_0.22_290)]",
  "from-[oklch(0.82_0.16_200)] to-[oklch(0.7_0.2_220)]",
  "from-[oklch(0.78_0.17_140)] to-[oklch(0.7_0.2_160)]",
  "from-[oklch(0.82_0.14_75)] to-[oklch(0.78_0.17_55)]",
];

// Color estable por id (no por posición): así eliminar un profesional no cambia
// el color/avatar de los demás.
function tintForId(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PRO_TINTS[h % PRO_TINTS.length];
}

const AGENDA_COLORS = [
  "oklch(0.65 0.18 240)",
  "oklch(0.65 0.22 300)",
  "oklch(0.75 0.14 75)",
  "oklch(0.72 0.18 150)",
  "oklch(0.68 0.22 25)",
  "oklch(0.8 0.17 90)",
];

const WEEKDAYS = [
  ["mon", "Lunes"],
  ["tue", "Martes"],
  ["wed", "Miércoles"],
  ["thu", "Jueves"],
  ["fri", "Viernes"],
  ["sat", "Sábado"],
  ["sun", "Domingo"],
] as const;

type DayKey = (typeof WEEKDAYS)[number][0];
// breakStart/breakEnd opcionales: su AUSENCIA es la señal de "sin descanso
// este día" en todo el motor de disponibilidad (@/lib/availability) — nunca
// se asume un descanso por default. La presencia de ambos campos es lo que
// representa "Descanso" prendido; no hay un booleano separado persistido.
type DaySchedule = {
  enabled: boolean;
  start: string;
  end: string;
  breakStart?: string;
  breakEnd?: string;
};
type ScheduleMap = Record<DayKey, DaySchedule>;

const DEFAULT_SCHEDULE: ScheduleMap = {
  mon: { enabled: true, start: "11:00", end: "20:00" },
  tue: { enabled: true, start: "11:00", end: "20:00" },
  wed: { enabled: true, start: "11:00", end: "20:00" },
  thu: { enabled: true, start: "11:00", end: "20:00" },
  fri: { enabled: true, start: "11:00", end: "20:00" },
  sat: { enabled: true, start: "11:00", end: "20:00" },
  sun: { enabled: false, start: "11:00", end: "20:00" },
};

function scheduleTimeToMinutes(value: string): number {
  const [h, m] = String(value || "0:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

// Valida el horario semanal completo antes de guardar. Solo exige reglas
// sobre el descanso (Desde < Hasta, dentro del horario laboral del día) —
// el horario laboral en sí no se toca acá, no es parte de este fix.
function validateEmployeeSchedule(schedule: ScheduleMap): string | null {
  for (const [key, label] of WEEKDAYS) {
    const d = schedule[key];
    if (!d?.enabled) continue;
    if (!d.breakStart || !d.breakEnd) continue;
    const dayStart = scheduleTimeToMinutes(d.start);
    const dayEnd = scheduleTimeToMinutes(d.end);
    const breakStart = scheduleTimeToMinutes(d.breakStart);
    const breakEnd = scheduleTimeToMinutes(d.breakEnd);
    if (breakEnd <= breakStart) {
      return `El descanso del ${label.toLowerCase()} debe tener un horario de fin posterior al de inicio.`;
    }
    if (breakStart < dayStart || breakEnd > dayEnd) {
      return `El descanso del ${label.toLowerCase()} tiene que estar dentro del horario laboral (${d.start} a ${d.end}).`;
    }
  }
  return null;
}

type EmployeeRow = {
  id: string;
  name?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  is_active?: boolean | null;
  accepts_online_booking?: boolean | null;
  perfil_publico?: boolean | null;
  commission_pct?: number | null;
  commission_enabled?: boolean | null;
  role?: string | null;
  branch_id?: string | null;
  birth_date?: string | null;
  nationality?: string | null;
  experience_since?: string | null;
  user_id?: string | null;
};

type PendingProfessional = {
  tempId: string;
  payload: {
    id?: string;
    full_name: string;
    is_active: boolean;
    commission_pct: number | null;
    avatar_url?: string | null;
    role?: string | null;
    acceptsOnline?: boolean;
    commissions?: Record<string, CommissionConfig>;
    serviceOverrides?: Record<string, ServiceOverrideConfig>;
    schedule?: ScheduleMap;
    specialDates?: SpecialDateMap;
    approvalEnabled?: boolean;
    approvalMode?: "auto" | "manual";
    canAddTurno?: boolean;
    canCancelTurno?: boolean;
    canReprogramar?: boolean;
    canEditSchedule?: boolean;
    mostrarPerfil?: boolean;
    showWhatsapp?: boolean;
  };
  isNew: boolean;
};

type CommissionMode = "percent" | "fixed";

type CommissionConfig = {
  enabled: boolean;
  mode: CommissionMode;
  value: string;
};

// Causa real encontrada (auditoría de producción, 11/10/2026): para
// servicios, la tarjeta de arriba siempre guarda `enabled: true` al
// tocar CUALQUIER campo (no hay switch aparte para servicios — "Ofrece
// este servicio" es un concepto distinto, serviceOverrides). Si quedaba
// `value: ""` (campo tocado pero nunca completado), computeCommissionAmount
// (service-pricing.ts) interpreta "hay override activo" y nunca cae al %
// general del profesional — Number("") || 0 da 0%, en el 100% de sus
// ventas, sin ningún error visible. Pasó con un profesional real: 19
// ventas en $0 de comisión mientras su % general decía 50%.
//
// Se sanea acá, justo antes de guardar — nunca al tipear (el campo tiene
// que poder quedar vacío mientras se edita) — tratando un override
// "activo" con valor vacío como si no existiera: cae solo al % general,
// que es lo que el dueño espera cuando no terminó de cargar un valor
// específico.
function sanitizeCommissionsMap(
  map: Record<string, CommissionConfig> | null | undefined,
): Record<string, CommissionConfig> {
  if (!map) return {};
  const out: Record<string, CommissionConfig> = {};
  for (const [serviceId, cfg] of Object.entries(map)) {
    const hasValue = String(cfg?.value ?? "").trim() !== "";
    out[serviceId] = hasValue ? cfg : { ...cfg, enabled: false };
  }
  return out;
}

const DEFAULT_SERVICE_OVERRIDE: ServiceOverrideConfig = {
  enabled: true,
  useStandardDuration: true,
  duration_min: "",
  useStandardPrice: true,
  price: "",
  useStandardEffectivePrice: true,
  effectivePrice: "",
};

type NewProForm = {
  fullName: string;
  email: string;
  phone: string;
  role: string;
  // Único switch de "Acepta reservas en línea" — respaldado por
  // employees.is_active, el campo que realmente filtra
  // public_booking_employees. También se espeja en
  // business_settings.schedule._publicVisibility.employees (ver
  // saveProfessional) para que las páginas públicas y el RPC de reserva que
  // todavía leen ese campo legado queden sincronizados con un solo switch.
  isActive: boolean;
  /** Con las reservas online apagadas, su perfil se sigue viendo en la página. */
  perfilPublico: boolean;
  color: string;
  schedule: ScheduleMap;
  publicName: string;
  description: string;
  specialty: string;
  commissionPct: string;
  // employees.commission_enabled — false = este profesional nunca genera
  // comisión por sus ventas (pensado para el dueño del negocio, que puede
  // asignarse ventas como cualquier profesional). Default true.
  commissionsEnabled: boolean;
  avatarUrl: string;
  // Perfil público (página de reservas): fecha de nacimiento, nacionalidad y desde cuándo trabaja en el rubro.
  birthDate: string;
  // Qué se muestra en la página de reservas: lo decide el negocio, aunque la persona lo tenga cargado.
  visible: Visibilidad;
  nationality: string;
  experienceSince: string;
  commissions: Record<string, CommissionConfig>;
  serviceOverrides: Record<string, ServiceOverrideConfig>;
  specialDates: SpecialDateMap;
  approvalEnabled: boolean;
  approvalMode: "auto" | "manual";
  canAddTurno: boolean;
  canCancelTurno: boolean;
  canReprogramar: boolean;
  canEditSchedule: boolean;
  mostrarPerfil: boolean;
  // Fichaje obligatorio (por defecto sí). Apagado: puede cobrar sin fichar y no figura como pendiente.
  fichajeObligatorio: boolean;
  showWhatsapp: boolean;
  // Multi-sucursal (fundación) — null = "usar la sucursal activa" (ver
  // saveProfessional, solo importa para alta nueva; al editar un
  // profesional existente queda explícito, nunca se le cambia la
  // sucursal solo por tener el form abierto con otra seleccionada).
  branchId: string | null;
};

// Nacionalidades que se pueden elegir para el perfil público del profesional.
const NATIONALITY_OPTIONS = [
  "Argentina",
  "Bolivia",
  "Brasil",
  "Chile",
  "Colombia",
  "Cuba",
  "Ecuador",
  "España",
  "Italia",
  "México",
  "Paraguay",
  "Perú",
  "República Dominicana",
  "Uruguay",
  "Venezuela",
];

type Visibilidad = { edad: boolean; bio: boolean; especialidades: boolean; resenas: boolean; experiencia: boolean; nacionalidad: boolean; portafolio: boolean };
// Todo se muestra por defecto si está cargado.
// Edad y nacionalidad arrancan ocultas: se muestran solo si el negocio lo elige.
const VISIBILIDAD_INICIAL: Visibilidad = { edad: false, bio: true, especialidades: true, resenas: true, experiencia: true, nacionalidad: false, portafolio: true };
const COLUMNAS_VISIBILIDAD: Record<keyof Visibilidad, string> = {
  edad: "mostrar_edad",
  bio: "mostrar_bio",
  especialidades: "mostrar_especialidades",
  resenas: "mostrar_resenas",
  experiencia: "mostrar_experiencia",
  nacionalidad: "mostrar_nacionalidad",
  portafolio: "mostrar_portafolio",
};
const columnasVisibilidad = (v: Visibilidad) =>
  Object.fromEntries((Object.keys(COLUMNAS_VISIBILIDAD) as (keyof Visibilidad)[]).map((k) => [COLUMNAS_VISIBILIDAD[k], v[k]]));

const EMPTY_FORM: NewProForm = {
  fullName: "",
  email: "",
  phone: "",
  role: "Barbero",
  isActive: true,
  perfilPublico: true,
  color: AGENDA_COLORS[0],
  schedule: DEFAULT_SCHEDULE,
  publicName: "",
  description: "",
  specialty: "",
  commissionPct: "",
  commissionsEnabled: true,
  avatarUrl: "",
  birthDate: "",
  visible: VISIBILIDAD_INICIAL,
  nationality: "",
  experienceSince: "",
  commissions: {},
  serviceOverrides: {},
  specialDates: {},
  approvalEnabled: false,
  approvalMode: "auto",
  canAddTurno: false,
  canCancelTurno: false,
  canReprogramar: true,
  canEditSchedule: false,
  mostrarPerfil: false,
  fichajeObligatorio: true,
  showWhatsapp: false,
  branchId: null,
};

/**
 * Fila compacta ícono + título + descripción + switch — usada por los 4
 * permisos del profesional (Acepta reservas online, Habilitar modo de
 * aprobación, Puede agregar turnos, Puede cancelar turnos) para que los
 * cuatro bloques sean visualmente idénticos.
 */
const TONE_CLS = {
  violet: "bg-violet-400/15 text-violet-200 ring-violet-300/25",
  sky: "bg-sky-400/15 text-sky-200 ring-sky-300/25",
  emerald: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/25",
  amber: "bg-amber-400/15 text-amber-200 ring-amber-300/25",
  rose: "bg-rose-400/15 text-rose-200 ring-rose-300/25",
} as const;
type Tone = keyof typeof TONE_CLS;

function PermissionToggleRow({
  icon: Icon,
  title,
  description,
  on,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  tone?: Tone;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[72px] items-center gap-3 rounded-2xl bg-black/30 px-3.5 py-2 ring-1 ring-white/10",
      )}
    >
      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1", TONE_CLS.violet)}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-base font-semibold leading-tight">{title}</div>
        {description && <div className="mt-0.5 text-sm leading-snug text-muted-foreground">{description}</div>}
      </div>
      <Toggle on={on} onChange={onChange} />
    </div>
  );
}

// Fila de precio/duración de un servicio: muestra el valor del local y deja elegir entre usarlo
// o poner uno propio para este profesional (con vuelta atrás).
function OverrideRow({
  label,
  local,
  custom,
  onCustomize,
  onReset,
  children,
}: {
  label: string;
  local: string;
  custom: boolean;
  onCustomize: () => void;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-xs text-muted-foreground">
          Local: <b className="font-semibold text-white/85">{local}</b>
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {custom ? (
          <>
            <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-300/25">
              Valor propio
            </span>
            <div className="flex items-center gap-3">
              {children}
              <button type="button" onClick={onReset} className="text-xs font-semibold text-sky-300 hover:text-sky-200">
                Usar el del local
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="text-xs text-muted-foreground">Usa el valor del local</span>
            <button
              type="button"
              onClick={onCustomize}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-1.5 text-xs font-semibold ring-1 ring-white/20 transition hover:bg-white/[0.12]"
            >
              <Pencil className="h-3 w-3" />
              Poner el mío
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const SECTION_CLS: Record<Tone, { wrap: string; title: string }> = {
  violet: { wrap: "bg-violet-400/[0.07] ring-violet-300/20", title: "text-violet-200" },
  sky: { wrap: "bg-sky-400/[0.06] ring-sky-300/20", title: "text-sky-200" },
  emerald: { wrap: "bg-emerald-400/[0.07] ring-emerald-300/20", title: "text-emerald-200" },
  amber: { wrap: "bg-amber-400/[0.06] ring-amber-300/20", title: "text-amber-200" },
  rose: { wrap: "bg-rose-400/[0.06] ring-rose-300/20", title: "text-rose-200" },
};

// Bloque con fondo de color y título en mayúscula (mismo estilo que los bloques de Comisiones).
const SECTION_ICON_TONO: Record<Tone, keyof typeof TITULO_TONOS> = {
  violet: "violet",
  sky: "sky",
  emerald: "emerald",
  amber: "amber",
  rose: "rose",
};

function DlgSection({
  title,
  hint,
  icon: Icon,
  tone = "violet",
  children,
}: {
  title: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  children: React.ReactNode;
}) {
  return (
    <section
      className="space-y-4 rounded-2xl border border-white/20 bg-white/[0.08] p-4"
      style={{
        backgroundImage:
          "radial-gradient(110% 90% at 100% 0%, rgba(79,125,255,.16), transparent 62%), radial-gradient(90% 80% at 0% 100%, rgba(139,92,246,.12), transparent 65%)",
      }}
    >
      <div>
        <div className="flex items-center gap-3 text-lg font-semibold text-white">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", TITULO_TONOS[SECTION_ICON_TONO[tone]])}>
            <Icon className="h-5 w-5" />
          </span>
          {title}
        </div>
        {hint && <div className="mt-1 text-sm text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </section>
  );
}

// Una opción con su interruptor. Afuera del componente: definida adentro se volvía a crear en cada toque.
function FilaAjuste({ icon: Icono, color, titulo, desc, on, onChange }: { icon: React.ComponentType<{ className?: string }>; color: string; titulo: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 border-t border-white/10 py-2.5 first:border-t-0">
      <Icono className={cn("h-5 w-5 shrink-0", color)} />
      <div className="min-w-0 flex-1">
        <div className="text-base font-semibold leading-tight">{titulo}</div>
        {desc ? <div className="text-sm text-white/55">{desc}</div> : null}
      </div>
      <Toggle on={on} onChange={onChange} ariaLabel={titulo} />
    </div>
  );
}

// Cómo cobra un profesional. Son los mismos datos de siempre: approvalEnabled (puede cobrar) y approvalMode
// ("manual" = lo cobra Caja; "auto" = cobra directamente).
const FORMAS_COBRO = [
  { id: "no", titulo: "No puede cobrar", desc: "Cobra el local." },
  { id: "manual", titulo: "Envía el cobro a caja", desc: "Caja lo revisa y lo confirma." },
  { id: "auto", titulo: "Cobra directamente", desc: "El cobro entra solo en la caja." },
] as const;

/** Ajustes de un profesional, separados por tema: permisos, control de asistencia y forma de cobro. */
function AjustesProfesional({
  form,
  cambiar,
  siemprePor,
  conFichaje,
}: {
  form: NewProForm;
  cambiar: (cambio: Partial<NewProForm>) => void;
  /** Rol de quien además administra: agenda y horario no dependen de estos interruptores. */
  siemprePor: string | null;
  conFichaje: boolean;
}) {
  const forma = !form.approvalEnabled ? "no" : form.approvalMode === "manual" ? "manual" : "auto";
  return (
    <>
      <TarjetaSeccion icon={ShieldCheck} titulo="Permisos">
        {siemprePor ? (
          <div className="flex items-center gap-3 py-2.5">
            <CalendarDays className="h-5 w-5 shrink-0 text-sky-300" />
            <div className="min-w-0 flex-1">
              <div className="text-base font-semibold leading-tight">Turnos y horarios</div>
              <div className="text-sm text-white/55">Siempre permitido por su acceso de {siemprePor}.</div>
            </div>
          </div>
        ) : (
          <>
            <FilaAjuste icon={CalendarPlus} color="text-sky-300" titulo="Agregar turnos" on={form.canAddTurno} onChange={(v) => cambiar({ canAddTurno: v })} />
            <FilaAjuste icon={CalendarSync} color="text-violet-300" titulo="Reprogramar sus turnos" on={form.canReprogramar} onChange={(v) => cambiar({ canReprogramar: v })} />
            <FilaAjuste icon={Trash2} color="text-rose-300" titulo="Cancelar sus turnos" on={form.canCancelTurno} onChange={(v) => cambiar({ canCancelTurno: v })} />
            <FilaAjuste icon={CalendarDays} color="text-sky-300" titulo="Editar sus horarios" on={form.canEditSchedule} onChange={(v) => cambiar({ canEditSchedule: v })} />
          </>
        )}
        <FilaAjuste icon={MessageCircle} color="text-emerald-300" titulo="Ver WhatsApp de sus clientes" on={form.showWhatsapp} onChange={(v) => cambiar({ showWhatsapp: v })} />
      </TarjetaSeccion>
      {conFichaje ? (
        // Lo decide el negocio por profesional: apagado, cobra sin fichar y no figura como pendiente.
        <TarjetaSeccion icon={Clock} titulo="Control de asistencia">
          <FilaAjuste icon={UserCheck} color="text-amber-300" titulo="Exigir fichaje de entrada y salida" on={form.fichajeObligatorio} onChange={(v) => cambiar({ fichajeObligatorio: v })} />
        </TarjetaSeccion>
      ) : null}
      <TarjetaSeccion icon={Wallet} titulo="Forma de cobro">
        <div role="radiogroup" aria-label="Forma de cobro">
          {FORMAS_COBRO.map((o) => {
            const elegida = forma === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={elegida}
                onClick={() => cambiar(o.id === "no" ? { approvalEnabled: false } : { approvalEnabled: true, approvalMode: o.id })}
                className="flex w-full items-center gap-3 border-t border-white/10 py-2.5 text-left first:border-t-0"
              >
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border-2", elegida ? "border-violet-500" : "border-white/30")}>
                  {elegida ? <span className="h-2.5 w-2.5 rounded-full bg-violet-500" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-tight">{o.titulo}</span>
                  <span className="block text-sm text-white/55">{o.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </TarjetaSeccion>
    </>
  );
}

const timeCls =
  "flex h-12 min-h-0 w-full min-w-0 max-w-full appearance-none items-center rounded-xl bg-white/5 px-3 py-0 text-lg font-semibold leading-none text-white ring-1 ring-white/10 focus:outline-none focus:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-40 [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:text-left [color-scheme:dark]";

const inputCls =
  "h-12 w-full min-w-0 rounded-xl border border-white/10 bg-black/30 px-3 text-base font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none";

// Sucursales asignadas de un integrante (acceso por sucursal). El propietario siempre accede a todas y no usa este campo.
// «Todas las sucursales» es un permiso guardado (incluye las sucursales que se creen después); elegir una por una lo quita.
function SucursalesAsignadasCampo({ sucursales, elegidas, todas, onChange }: { sucursales: Array<{ id: string; name: string }>; elegidas: string[]; todas: boolean; onChange: (ids: string[], todas: boolean) => void }) {
  const alternar = (id: string) => onChange(elegidas.includes(id) ? elegidas.filter((x) => x !== id) : [...elegidas, id], false);
  const fila = "flex min-h-11 w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-left text-base font-medium text-white";
  const marca = (on: boolean) => `grid size-5 shrink-0 place-items-center rounded-md border ${on ? "border-violet-400 bg-violet-500 text-white" : "border-white/30"}`;
  return (
    <div className="space-y-2">
      <button type="button" className={fila} onClick={() => onChange(todas ? [] : sucursales.map((x) => x.id), !todas)}>
        <span className={marca(todas)}>{todas ? <Check className="size-3.5" /> : null}</span> Todas las sucursales
      </button>
      {sucursales.map((x) => (
        <button key={x.id} type="button" className={fila} onClick={() => alternar(x.id)}>
          <span className={marca(elegidas.includes(x.id))}>{elegidas.includes(x.id) ? <Check className="size-3.5" /> : null}</span> {x.name}
        </button>
      ))}
      <p className="px-1 text-sm text-white/55">
        {elegidas.length === 0 ? "Sin sucursales asignadas no puede entrar a ninguna." : "Solo ve y trabaja en las sucursales marcadas. El propietario siempre accede a todas."}
      </p>
    </div>
  );
}

function Field({
  label,
  hint,
  icon: Icon,
  children,
}: {
  label: string;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 text-base font-semibold text-white/85">
        {Icon && <Icon className="h-5 w-5 shrink-0 text-violet-300" />}
        {label}
      </div>
      {children}
      {hint && <div className="mt-1 text-sm text-muted-foreground">{hint}</div>}
    </div>
  );
}


export type RolePermissionId =
  "admin_general" | "socio" | "admin_local" | "recepcionista" | "profesional";

type PermissionKey =
  | "dashboard"
  | "agenda"
  | "caja_cobro"
  | "panel_profesionales"
  | "clientes"
  | "configuracion"
  | "branding"
  | "horarios"
  | "equipo"
  | "servicios"
  | "catalogo"
  | "caja"
  | "senas"
  | "asesor_ia"
  | "plan_facturacion";

type PermissionMap = Record<PermissionKey, boolean>;
type RolePermissions = Record<RolePermissionId, PermissionMap>;

type AccessStatus = "invited" | "active" | "suspended";

type AccessUser = {
  id: string;
  auth_user_id?: string | null;
  name: string;
  email: string;
  role: RolePermissionId;
  status: AccessStatus;
  employee_id?: string | null;
  branch_id?: string | null;
  branch_ids?: string[];
  todas_sucursales?: boolean;
  created_at?: string | null;
  last_invited_at?: string | null;
  job_title?: Puesto | null;
};

// Ventana de vigencia de la invitación, solo para decidir si mostrar
// "Pendiente" o "Venció" en la lista — tiene que reflejar el valor real
// configurado en Supabase Dashboard → Authentication → Emails → "Email OTP
// Expiration" (actualmente 24hs). Si cambian ese valor ahí, hay que
// actualizar esta constante para que coincida.
const INVITE_EXPIRY_MS = 24 * 60 * 60 * 1000;

function isInviteExpired(user: AccessUser): boolean {
  if (user.status !== "invited") return false;
  const reference = user.last_invited_at ?? user.created_at;
  if (!reference) return false;
  return Date.now() - new Date(reference).getTime() > INVITE_EXPIRY_MS;
}

type AccessFormState = {
  name: string;
  email: string;
  role: RolePermissionId;
  status: "active" | "inactive";
  employee_id: string | null;
  branch_id: string | null;
  /** Sucursales asignadas (acceso por sucursal). Sin ninguna, no accede a ninguna. */
  branch_ids?: string[];
  /** «Todas las sucursales»: permiso guardado que incluye las futuras. Sin definir = no se cambia. */
  todas_sucursales?: boolean;
  job_title: Puesto | null;
  // Contraseña que define quien administra (vacía = no se cambia / se envía invitación).
  password: string;
};

export const ROLE_LABEL_BY_ID = NOMBRE_ROL as Record<RolePermissionId, string>;

const EMPTY_ACCESS_FORM: AccessFormState = {
  name: "",
  email: "",
  role: "profesional",
  status: "active",
  employee_id: null,
  branch_id: null,
  job_title: null,
  password: "",
};

const MAIN_PERMISSION_ITEMS: {
  key: PermissionKey;
  label: string;
  desc: string;
}[] = [
  {
    key: "dashboard",
    label: "Inicio",
    desc: "Métricas generales del negocio.",
  },
  { key: "agenda", label: "Agenda", desc: "Turnos, calendario y reservas." },
  { key: "caja_cobro", label: "Caja", desc: "Cobros y medios de pago." },
  {
    key: "panel_profesionales",
    label: "Profesionales",
    desc: "Panel y actividad de profesionales.",
  },
  { key: "clientes", label: "Clientes", desc: "Base de clientes e historial." },
  {
    key: "configuracion",
    label: "Configuración",
    desc: "Acceso a ajustes del negocio.",
  },
  {
    key: "asesor_ia",
    label: "Asesor IA",
    desc: "Análisis, recomendaciones, simuladores y métricas con IA.",
  },
];

// El acceso a "Profesionales" ya no es un permiso de rol: lo da tener un perfil de barbero
// vinculado ("Atiende clientes"). Sigue guardado en los datos, pero no se muestra ni se elige.
const VISIBLE_MAIN_PERMISSION_ITEMS = MAIN_PERMISSION_ITEMS.filter((item) => item.key !== "panel_profesionales");

const CONFIG_PERMISSION_ITEMS: {
  key: PermissionKey;
  label: string;
  desc: string;
}[] = [
  {
    key: "branding",
    label: "Página de reservas",
    desc: "Identidad visual y datos del negocio.",
  },
  {
    key: "horarios",
    label: "Horarios",
    desc: "Disponibilidad y reglas de agenda.",
  },
  {
    key: "equipo",
    label: "Equipo",
    desc: "Profesionales, usuarios y permisos.",
  },
  {
    key: "servicios",
    label: "Servicios",
    desc: "Servicios, precios y categorías.",
  },
  {
    key: "catalogo",
    label: "Productos",
    desc: "Productos, bebidas, stock y categorías.",
  },
  { key: "caja", label: "Caja", desc: "Métodos de pago y reglas de cobro." },
  { key: "senas", label: "Señas", desc: "Reglas de señas para reservas." },
];

const ALL_PERMISSION_KEYS: PermissionKey[] = [
  ...MAIN_PERMISSION_ITEMS.map((item) => item.key),
  ...CONFIG_PERMISSION_ITEMS.map((item) => item.key),
];

// Subsecciones internas que dependen del único permiso "Configuración".
const CONFIG_SUB_KEYS: PermissionKey[] = [
  "branding",
  "horarios",
  "equipo",
  "servicios",
  "catalogo",
  "caja",
  "senas",
];

const allOnPermissions = (): PermissionMap =>
  ALL_PERMISSION_KEYS.reduce(
    (acc, key) => ({ ...acc, [key]: true }),
    {} as PermissionMap,
  );

const buildPermissions = (enabled: PermissionKey[]): PermissionMap =>
  ALL_PERMISSION_KEYS.reduce(
    (acc, key) => ({ ...acc, [key]: enabled.includes(key) }),
    {} as PermissionMap,
  );

const DEFAULT_ROLE_PERMISSIONS: RolePermissions = {
  admin_general: allOnPermissions(),
  socio: buildPermissions([
    "dashboard",
    "agenda",
    "caja_cobro",
    "panel_profesionales",
    "clientes",
    "configuracion",
    "asesor_ia",
    "branding",
    "horarios",
    "equipo",
    "servicios",
    "catalogo",
    "caja",
    "senas",
  ]),
  admin_local: buildPermissions([
    "dashboard",
    "agenda",
    "caja_cobro",
    "clientes",
  ]),
  // Recepcionista: Inicio, Agenda, Caja y Clientes (consulta y registra clientes). El propietario puede quitarlo.
  recepcionista: buildPermissions(["dashboard", "agenda", "caja_cobro", "clientes"]),
  profesional: buildPermissions(["panel_profesionales"]),
};

const ROLE_PERMISSION_OPTIONS: {
  id: RolePermissionId;
  label: string;
  icon: string;
  desc: string;
  locked?: boolean;
}[] = [
  {
    id: "admin_general",
    label: "Propietario",
    icon: "👑",
    desc: "Acceso completo al negocio, incluida la suscripción.",
    locked: true,
  },
  {
    id: "socio",
    label: "Socio",
    icon: "🤝",
    desc: "Acceso completo, excepto la suscripción.",
  },
  {
    id: "admin_local",
    label: "Administrador",
    icon: "🏢",
    desc: "Gestiona el negocio según los permisos asignados.",
  },
  {
    id: "profesional",
    label: "Profesional",
    icon: "✂️",
    desc: "Accesos para el trabajo diario.",
  },
];

function normalizeRolePermissions(value: unknown): RolePermissions {
  const saved = (
    value && typeof value === "object" ? value : {}
  ) as Partial<RolePermissions>;
  return ROLE_PERMISSION_OPTIONS.reduce((acc, role) => {
    const base = DEFAULT_ROLE_PERMISSIONS[role.id];
    const incoming = (saved[role.id] ?? {}) as Partial<PermissionMap>;
    acc[role.id] =
      role.id === "admin_general"
        ? allOnPermissions()
        : ALL_PERMISSION_KEYS.reduce(
            (roleAcc, key) => ({
              ...roleAcc,
              [key]:
                typeof incoming[key] === "boolean"
                  ? Boolean(incoming[key])
                  : base[key],
            }),
            {} as PermissionMap,
          );
    return acc;
  }, {} as RolePermissions);
}

function normalizePermissionMap(value: unknown): PermissionMap {
  const src = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  return ALL_PERMISSION_KEYS.reduce(
    (acc, key) => ({ ...acc, [key]: src[key] === true }),
    {} as PermissionMap,
  );
}



// Tarjeta de profesional memoizada: solo se re-renderiza si cambian sus props
// (este profesional o sus callbacks), no cuando cambia cualquier otro estado de
// Configuración. Reduce drásticamente los re-renders con muchos profesionales.
// Estado del acceso de una persona (para las etiquetas de la lista unificada).
type PersonAccessInfo = {
  roleLabel: string;
  puesto?: string | null;
  badge: { label: string; cls: string } | null;
  email: string;
  expired: boolean;
  resending: boolean;
  onResend: () => void;
  /** Un solo nombre para el rol: Propietario, Socio, Encargado, Recepcionista, Administrador o Profesional. */
  rolNombre: string;
};

function AccessChips({ access }: { access: PersonAccessInfo }) {
  // El estado "Acceso activo" es lo normal: solo se muestra lo que merece atención.
  const badge = access.badge && access.badge.label !== "Acceso activo" ? access.badge : null;
  // El correo vive dentro de Editar («Datos del acceso»).
  if (!badge && !access.expired) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      {(badge || access.expired) && (
        <div className="flex flex-wrap items-center gap-2">
          {badge && <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1", badge.cls)}>{badge.label}</span>}
          {access.expired && (
            <button
              type="button"
              disabled={access.resending}
              onClick={access.onResend}
              className="rounded-full bg-amber-500/15 px-3 py-0.5 text-sm font-semibold text-amber-200 ring-1 ring-amber-400/30 disabled:opacity-60"
            >
              {access.resending ? "Enviando…" : "Reenviar"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Ícono del rol junto a su nombre. El del propietario resalta (corona dorada); cada rol tiene su color.
function RolConIcono({ rol, className }: { rol: string; className?: string }) {
  const dueno = rol === "Propietario";
  // Íconos lineales, mismo tamaño y trazo, sin fondo y con colores suaves (más oscuros en modo claro). Solo el
  // texto «Propietario» va en dorado.
  const [Icono, tono] =
    rol === "Propietario" ? [Crown, 45]
    : rol === "Socio" ? [Handshake, 290]
    : rol === "Encargado" ? [ShieldCheck, 230]
    : rol === "Recepcionista" ? [Contact, 350]
    : [UserRound, 175];
  return (
    <span className={cn("inline-flex items-center gap-1.5 truncate", dueno ? "cj-amarillo font-semibold" : "", className)}>
      <Icono style={{ "--h": tono } as React.CSSProperties} className={cn("h-4 w-4 shrink-0", dueno ? "cj-amarillo" : "icono-tono")} strokeWidth={1.75} aria-hidden />
      <span className="truncate">{rol}</span>
    </span>
  );
}

// Foto que se muestra cuando la persona no cargó una.
const AVATAR_PREDETERMINADO = "/avatar-barbero.webp";

// Una sola tarjeta para todo el equipo: mismo tamaño, colores y distribución. El interruptor «Reservas online» solo lo
// tienen quienes prestan servicios (los que tienen perfil profesional).
function TarjetaEquipo({
  nombre,
  rol,
  foto,
  atenuada,
  contenido,
  enLinea,
  deshabilitada,
  onEdit,
}: {
  nombre: string;
  rol: string;
  foto?: string | null;
  atenuada?: boolean;
  contenido?: React.ReactNode;
  enLinea?: { on: boolean; onToggle: () => void };
  deshabilitada?: boolean;
  onEdit?: () => void;
}) {
  return (
    <div
      className={cn("cj-tarjeta rounded-2xl px-3 py-2.5 transition-opacity", atenuada && "opacity-70")}
    >
      <div className="flex items-center gap-3">
        <div className="pr-campo grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full">
          <img
            src={foto || AVATAR_PREDETERMINADO}
            alt={nombre}
            loading="lazy"
            // Si la foto cargada no abre, queda la predeterminada de Clippr.
            onError={(e) => {
              e.currentTarget.src = AVATAR_PREDETERMINADO;
            }}
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="cj-texto truncate text-base font-semibold leading-tight">{nombre}</div>
          <div className="cj-suave truncate text-sm leading-tight"><RolConIcono rol={rol} /></div>
        </div>
        {enLinea ? (
          // Refleja el único switch «Aceptar reservas online» del perfil (employees.accepts_online_booking).
          <div className="flex shrink-0 flex-col items-center gap-1" title="Activá o desactivá las reservas online de este profesional.">
            <span className="cj-suave text-xs font-medium leading-none">Reservas online</span>
            <Toggle
              on={enLinea.on}
              ariaLabel={`Reservas online de ${nombre}`}
              disabled={deshabilitada}
              onChange={() => {
                enLinea.onToggle();
                toast.info(
                  enLinea.on
                    ? `Reservas online desactivadas: los clientes no pueden reservar con ${nombre}.`
                    : `Reservas online activadas: los clientes pueden reservar con ${nombre}.`,
                );
              }}
            />
          </div>
        ) : null}
        {onEdit ? (
          <button type="button" onClick={onEdit} disabled={deshabilitada} aria-label={`Editar a ${nombre}`} className="pr-opcion grid h-9 w-9 shrink-0 place-items-center rounded-xl disabled:opacity-50">
            <Pencil className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {contenido ? <div className="pl-14">{contenido}</div> : null}
    </div>
  );
}

const ProfessionalCard = React.memo(function ProfessionalCard({
  emp,
  deleting,
  online,
  onEdit,
  onToggleOnline,
  access,
  onInvite,
}: {
  emp: EmployeeRow;
  tintClass?: string;
  deleting?: boolean;
  online: boolean;
  onEdit: (emp: EmployeeRow) => void;
  onToggleOnline: (emp: EmployeeRow) => void;
  onRemove?: (emp: EmployeeRow) => void;
  access?: PersonAccessInfo | null;
  onInvite?: (emp: EmployeeRow) => void;
}) {
  return (
    <TarjetaEquipo
      nombre={emp.full_name || emp.name || "—"}
      rol={access?.rolNombre ?? "Profesional"}
      foto={emp.avatar_url}
      // Reservas apagadas se ven en el interruptor (gris); la tarjeta no se atenúa para no confundirla con quien no atiende.
      atenuada={deleting}
      deshabilitada={deleting}
      enLinea={{ on: online, onToggle: () => onToggleOnline(emp) }}
      onEdit={() => onEdit(emp)}
      contenido={
        access ? (
          <AccessChips access={access} />
        ) : (
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <span className="cj-suave text-sm">Sin cuenta en Clippr</span>
            {onInvite ? (
              <button type="button" onClick={() => onInvite(emp)} className="pr-opcion h-8 shrink-0 rounded-full px-3.5 text-sm font-semibold">
                Invitar
              </button>
            ) : null}
          </div>
        )
      }
    />
  );
});

// Persona con acceso a Clippr que no presta servicios (administración, recepción…).
function AccessPersonCard({ title, foto, access, onEdit }: { title: string; foto?: string | null; access: PersonAccessInfo; onEdit?: () => void }) {
  return <TarjetaEquipo nombre={title} rol={access.rolNombre} foto={foto} contenido={<AccessChips access={access} />} onEdit={onEdit} />;
}

export function EquipoSection() {
  const { businessId, activeBranchId, branches: sucursalesNegocio, user: authUser, profile: perfilAuth } = useAuth();
  const navigate = useNavigate();
  const esPropietarioActual = !perfilAuth?.role || perfilAuth.role === "owner" || perfilAuth.role === "admin_general";
  // Rol elegido (Barbero = "profesional"). Barbero siempre atiende clientes; en los demás roles
  // "Atiende clientes" es opcional.
  const atiendeAfterAccessRef = useRef(false);
  // Turnos reservados que quedan fuera del horario nuevo: se confirma antes de guardar.
  const [avisoHorario, setAvisoHorario] = useState<TurnoFuturo[] | null>(null);
  // Integrante que va a empezar a realizar servicios: primero se explica que sigue con la misma cuenta.
  const [ofrecerPerfil, setOfrecerPerfil] = useState<AccessUser | null>(null);
  const fichaAbiertaRef = useRef<string | null>(null);
  const visibilidadLeidaRef = useRef<string | null>(null);
  // Invitación abierta (nueva o ya creada, para volver a ver su QR).
  const [invitando, setInvitando] = useState<{ pedido: PedidoInvitacion; creada?: { id: string; code: string; expires_at: string } } | null>(null);
  const [versionInvitaciones, setVersionInvitaciones] = useState(0);
  const [busqueda, setBusqueda] = useState("");
  // Nombre y foto personales de cada integrante (los carga cada persona en «Mi perfil»).
  const [perfilesEquipo, setPerfilesEquipo] = useState<Map<string, { full_name: string | null; avatar_url: string | null }>>(new Map());
  const [versionPerfiles, setVersionPerfiles] = useState(0);
  useEffect(() => alActualizarPerfil(() => setVersionPerfiles((n) => n + 1)), []);
  useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    void (supabase as any)
      .rpc("equipo_perfiles", { p_business: businessId })
      .then(({ data }: { data: { auth_user_id: string; full_name: string | null; avatar_url: string | null }[] | null }) => {
        if (vigente) setPerfilesEquipo(new Map((data ?? []).map((r) => [r.auth_user_id, { full_name: r.full_name, avatar_url: r.avatar_url }])));
      });
    return () => {
      vigente = false;
    };
  }, [businessId, versionInvitaciones, versionPerfiles]);
  // Cuentas del equipo que ya crearon su perfil profesional (para avisarle al propietario que puede autorizarlas).
  const [conPerfil, setConPerfil] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    void (supabase as any).rpc("equipo_con_perfil_profesional", { p_business: businessId }).then(({ data }: { data: string[] | null }) => {
      if (vigente) setConPerfil(new Set(data ?? []));
    });
    return () => {
      vigente = false;
    };
  }, [businessId, versionInvitaciones]);
  const [huecoInvitar, setHuecoInvitar] = useState<HTMLElement | null>(null);
  useEffect(() => setHuecoInvitar(document.getElementById("ajuste-accion")), []);
  // Alta de un barbero NUEVO junto con su acceso: rol elegido (Barbero, Socio…). La pestaña
  // "Acceso" muestra el formulario completo y un solo "Guardar" crea el barbero y envía la
  // invitación.
  const [newPersonAccess, setNewPersonAccess] = useState<RolePermissionId | null>(null);
  // Administrador/recepcionista que quiere atender clientes: elige su perfil de barbero.
  const [linkBarberFor, setLinkBarberFor] = useState<AccessUser | null>(null);
  // Admin. General que toca "Editar" sin perfil de barbero: se le pregunta si atiende clientes.
  const [askAtiendeFor, setAskAtiendeFor] = useState<AccessUser | null>(null);
  const [linkChoice, setLinkChoice] = useState<string>("new");
  const [linkSaving, setLinkSaving] = useState(false);
  // El interruptor "Atiendo clientes" se mueve en el acto; el guardado y la recarga tardan.
  const [atiendeOverride, setAtiendeOverride] = useState<Record<string, boolean>>({});
  const linkAfterCreateRef = useRef<string | null>(null);
  // Cambio a Profesional de alguien con perfil pero sin ficha: se termina al guardar su alta.
  const rolProfesionalPendienteRef = useRef<{ memberId: string; permissions: Record<string, boolean> } | null>(null);
  // Se eligió Profesional para alguien sin perfil profesional.
  const [avisoSinPerfil, setAvisoSinPerfil] = useState(false);
  // Solicitud de unirse que se está aceptando: al guardar el barbero nuevo se ata a la cuenta de la persona.
  const joinAfterCreateRef = useRef<string | null>(null);
  const [joinRefresh, setJoinRefresh] = useState(0);
  const [selectedPermRole, setSelectedPermRole] =
    useState<RolePermissionId>("admin_general");
  const [rolePermissions, setRolePermissions] = useState<RolePermissions>(
    DEFAULT_ROLE_PERMISSIONS,
  );
  const [individualPermMode, setIndividualPermMode] = useState(true);
  const [selectedAccessUserId, setSelectedAccessUserId] = useState<string>("");
  const [accessUsers, setAccessUsers] = useState<AccessUser[]>([]);
  // Accesos activos/invitados (no eliminados) indexados por profesional —
  // único lugar que decide "este profesional ya tiene acceso". Usado tanto
  // para filtrar el dropdown de "Nuevo acceso" como para la pestaña "Acceso"
  // del modal de profesional, así ambos lados quedan siempre de acuerdo.
  const perfilPropio = usePerfilPropio();
  const [accessForm, setAccessForm] = useState(EMPTY_ACCESS_FORM);
  const sucursalesActivas = sucursalesNegocio.filter((x) => x.is_active);
  // Sucursales asignadas del formulario. Formulario nuevo sin elegir: la sucursal activa (o la única que hay).
  const sucursalesAsignadas = (f: { branch_id: string | null; branch_ids?: string[] }): string[] =>
    f.branch_ids ?? (f.branch_id ? [f.branch_id] : sucursalesActivas.length === 1 ? [sucursalesActivas[0].id] : activeBranchId ? [activeBranchId] : []);
  const [showAccessPassword, setShowAccessPassword] = useState(false);
  // Recepcionista: "Registrar su jornada (inicio y cierre)" — opcional, apagado
  // por defecto (ver lib/jornada-recepcion). Se guarda por mail del acceso.
  const [jornadaRecepcion, setJornadaRecepcionForm] = useState(false);
  const [jornadaMap, setJornadaMap] = useState<Record<string, boolean>>({});
  // Días y horarios de quien ficha con su usuario; se piden al encender «Fichaje obligatorio».
  const [jornadaHorarios, setJornadaHorarios] = useState<Record<string, HorarioSemanal>>({});
  const [jornadaHorario, setJornadaHorarioForm] = useState<HorarioSemanal>(() => JSON.parse(JSON.stringify(DEFAULT_SCHEDULE)));
  const [editingAccessUserId, setEditingAccessUserId] = useState<string | null>(
    null,
  );
  const [pendingDeleteUser, setPendingDeleteUser] = useState<AccessUser | null>(
    null,
  );
  const [deletingAccess, setDeletingAccess] = useState(false);
  const [resendingAccessId, setResendingAccessId] = useState<string | null>(null);
  const [accessTouched, setAccessTouched] = useState(false);
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  useBodyScrollLock(accessModalOpen);
  const accessModalScrollRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (accessModalOpen) accessModalScrollRef.current?.scrollTo(0, 0);
  }, [accessModalOpen]);
  const [accessPermissionsForm, setAccessPermissionsForm] =
    useState<PermissionMap>(DEFAULT_ROLE_PERMISSIONS.profesional);
  const [userPermissions, setUserPermissions] = useState<
    Record<string, PermissionMap>
  >({});
  // Modo de aprobación de cobros — antes un único valor global, ahora un
  // mapa por profesional (mismo dato, mismo significado, distinta clave).
  const [employeeApprovalEnabledMap, setEmployeeApprovalEnabledMap] = useState<
    Record<string, boolean>
  >({});
  const [employeeApprovalModeMap, setEmployeeApprovalModeMap] = useState<
    Record<string, "auto" | "manual">
  >({});
  // Permisos propios del profesional dentro de Mi Agenda — mismo patrón que
  // el modo de aprobación: por profesional, no por login de acceso.
  const [employeeCanAddTurnoMap, setEmployeeCanAddTurnoMap] = useState<
    Record<string, boolean>
  >({});
  // Sin dato guardado está permitido: así funcionaba antes de existir este permiso.
  const [employeeReprogramarMap, setEmployeeReprogramarMap] = useState<Record<string, boolean>>({});
  const [employeeCanCancelTurnoMap, setEmployeeCanCancelTurnoMap] = useState<
    Record<string, boolean>
  >({});
  const [employeeCanEditScheduleMap, setEmployeeCanEditScheduleMap] = useState<Record<string, boolean>>({});
  const [employeeMostrarPerfilMap, setEmployeeMostrarPerfilMap] = useState<Record<string, boolean>>({});
  const [employeeSinFichajeMap, setEmployeeSinFichajeMap] = useState<Record<string, boolean>>({});
  const [employeeShowWhatsappMap, setEmployeeShowWhatsappMap] = useState<
    Record<string, boolean>
  >({});
  const [rows, setRows] = useState<EmployeeRow[]>([]);
  const accessByEmployeeId = useMemo(() => {
    const map = new Map<string, AccessUser>();
    accessUsers.forEach((user) => {
      if (user.employee_id) map.set(user.employee_id, user);
    });
    // Perfil adicional de la misma persona en otra sucursal (employees.user_id): comparte su acceso, no figura «sin cuenta».
    rows.forEach((emp) => {
      if (!map.has(emp.id) && emp.user_id) {
        const dueño = accessUsers.find((u) => u.auth_user_id === emp.user_id && u.employee_id);
        if (dueño) map.set(emp.id, dueño);
      }
    });
    return map;
  }, [accessUsers, rows]);
  const [employeeOnlineMap, setEmployeeOnlineMap] = useState<
    Record<string, boolean>
  >({});
  // Horario individual por profesional cargado desde
  // business_settings.schedule._employeeSchedules. Pre-carga el form al editar
  // y evita perderlo al re-guardar.
  const [employeeSchedules, setEmployeeSchedules] = useState<
    Record<string, ScheduleMap>
  >({});
  const [employeeSpecialDates, setEmployeeSpecialDates] =
    useState<EmployeeSpecialDateMap>({});
  // Comisiones y overrides de precio/duración por profesional-servicio,
  // cargados desde business_settings.schedule para poder hidratar el form al
  // reabrir "Editar profesional" (antes esto no se cargaba y se perdía al
  // reabrir el diálogo).
  const [employeeCommissionsMap, setEmployeeCommissionsMap] = useState<
    Record<string, Record<string, CommissionConfig>>
  >({});
  const [employeeServiceOverridesMap, setEmployeeServiceOverridesMap] =
    useState<EmployeeServiceOverrideMap>({});
  const [pendingProfessionals, setPendingProfessionals] = useState<
    PendingProfessional[]
  >([]);
  // Permisos tal como están guardados: si difieren de los del estado, hay cambios sin guardar.
  const savedPermsRef = useRef<string | null>(null);
  const equipoDirty =
    pendingProfessionals.length > 0 ||
    (savedPermsRef.current !== null && JSON.stringify(rolePermissions) !== savedPermsRef.current);
  useUnsavedGuard(equipoDirty);
  const [commissionItems, setCommissionItems] = useState<PriceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);
  const proModalScrollRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (open) proModalScrollRef.current?.scrollTo(0, 0);
  }, [open]);
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState<EmployeeRow | null>(null);
  // Revisión previa a eliminar un profesional: turnos futuros e historial que se perdería.
  const [removeInfo, setRemoveInfo] = useState<{
    emp: EmployeeRow;
    futuras: number;
    pasados: number;
    ventas: number;
    comisiones: number;
    adelantos: number;
    liquidaciones: number;
    propinas: number;
    asistencia: number;
  } | null>(null);
  const [checkingRemove, setCheckingRemove] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingEmp, setEditingEmp] = useState<EmployeeRow | null>(null);
  // Con cuenta propia (activa, o la persona dueña), sus datos personales los edita desde «Mi perfil».
  const accesoEditado = editingEmp ? accessByEmployeeId.get(editingEmp.id) : undefined;
  const perfilDeSuCuenta =
    perfilPropio && !!accesoEditado?.auth_user_id && (accesoEditado.status === "active" || accesoEditado.role === "admin_general");
  const [form, setForm] = useState<NewProForm>(EMPTY_FORM);
  const [dlgTab, setDlgTab] = useState<
    "perfil" | "horarios" | "comisiones" | "acceso"
  >("perfil");
  // Sub-pestañas internas de "Comisiones" — Servicios y Catálogo se editan
  // por separado sin cerrar ni mover el modal. La pestaña principal sigue
  // llamándose "Comisiones" en la barra de arriba.
  // Servicios (comisión, precio y quién lo hace) ahora se cargan desde cada servicio: acá queda Catálogo.
  const [commTab, setCommTab] = useState<"servicios" | "catalogo">(
    "catalogo",
  );
  const load = useCallback(async () => {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // Multi-sucursal (fundación): branch_id se suma al .eq("business_id",
    // ...) de siempre. Con activeBranchId en null el filtro no se aplica.
    let employeesQuery = supabase
      .from("employees")
      .select("id,full_name,avatar_url,is_active,accepts_online_booking,perfil_publico,commission_pct,commission_enabled,branch_id,birth_date,nationality,experience_since,user_id")
      .eq("business_id", businessId);
    if (activeBranchId) employeesQuery = employeesQuery.eq("branch_id", activeBranchId);
    employeesQuery = employeesQuery.order("full_name", { ascending: true });

    let catalogQuery = supabase
      .from("price_catalog")
      .select(
        "id,name,price,duration_min,category,active,stock,cash_discount",
      )
      .eq("business_id", businessId)
      .is("deleted_at", null);
    if (activeBranchId) catalogQuery = catalogQuery.eq("branch_id", activeBranchId);

    const [{ data, error }, catalogResult, settingsResult] = await Promise.all([
      employeesQuery,
      catalogQuery.order("category").order("name"),
      supabase
        .from("business_settings")
        .select("schedule")
        .eq("business_id", businessId)
        .maybeSingle(),
    ]);
    if (error) toast.error("Error cargando profesionales: " + error.message);
    if (catalogResult.error)
      toast.error(
        "Error cargando servicios y catálogo: " + catalogResult.error.message,
      );
    const schedule = (settingsResult.data?.schedule ?? {}) as Record<
      string,
      unknown
    >;
    const employeeRoles = (
      schedule._employeeRoles && typeof schedule._employeeRoles === "object"
        ? schedule._employeeRoles
        : {}
    ) as Record<string, string>;
    setRows(
      ((data ?? []) as EmployeeRow[]).map((emp) => ({
        ...emp,
        role: employeeRoles[emp.id] ?? emp.role ?? null,
      })),
    );
    setCommissionItems((catalogResult.data ?? []) as PriceRow[]);
    setLoading(false);
  }, [businessId, activeBranchId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!businessId) return;
    getJornadaRecepcionMap(businessId).then(setJornadaMap).catch(() => {});
    getJornadaHorarios(businessId).then((h) => setJornadaHorarios(h as Record<string, HorarioSemanal>)).catch(() => {});
  }, [businessId]);

  const loadTeamMembers = useCallback(async (): Promise<
    AccessUser[] | undefined
  > => {
    if (!businessId) return undefined;
    const { data, error } = await supabase
      .from("team_members")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: true });
    if (error) {
      toast.error("Error cargando accesos: " + error.message);
      return undefined;
    }
    // Excluimos los tombstones de accesos eliminados (status deleted/removed):
    // la fila se conserva en la base para bloquear el re-acceso, pero NO debe
    // mostrarse en la lista de accesos.
    const rows = ((data ?? []) as Array<Record<string, unknown>>).filter(
      (r) =>
        !["deleted", "removed"].includes(String(r.status ?? "").toLowerCase()),
    );
    const { data: asignadas } = await supabase.from("team_member_branches" as any).select("team_member_id,branch_id").eq("business_id", businessId);
    const sucursalesDe = new Map<string, string[]>();
    ((asignadas ?? []) as unknown as Array<{ team_member_id: string; branch_id: string }>).forEach((a) => {
      sucursalesDe.set(a.team_member_id, [...(sucursalesDe.get(a.team_member_id) ?? []), a.branch_id]);
    });
    const users: AccessUser[] = rows.map((r) => {
      const rawStatus = String(r.status ?? "invited");
      const status: AccessStatus =
        rawStatus === "active"
          ? "active"
          : rawStatus === "suspended"
            ? "suspended"
            : "invited";
      // El rol anterior "recepcionista" ahora es Administrador con puesto Recepcionista.
      const role: RolePermissionId =
        r.role === "recepcionista"
          ? "admin_local"
          : ROLE_PERMISSION_OPTIONS.some((o) => o.id === r.role)
            ? (r.role as RolePermissionId)
            : "profesional";
      return {
        id: String(r.id),
        auth_user_id: (r.auth_user_id as string | null) ?? null,
        name: String(r.full_name ?? "").trim(),
        email: String(r.email ?? "").trim(),
        role,
        status,
        employee_id: (r.professional_id as string | null) ?? null,
        branch_id: (r.branch_id as string | null) ?? null,
        branch_ids: sucursalesDe.get(String(r.id)) ?? ((r.branch_id as string | null) ? [r.branch_id as string] : []),
        todas_sucursales: r.todas_sucursales === true,
        created_at: (r.created_at as string | null) ?? null,
        last_invited_at: (r.last_invited_at as string | null) ?? null,
        job_title: puestoDe({ role: r.role as string | null, job_title: r.job_title as string | null }),
      };
    });
    const perms: Record<string, PermissionMap> = {};
    rows.forEach((r) => {
      perms[String(r.id)] = normalizePermissionMap(r.permissions);
    });
    setAccessUsers(users);
    setUserPermissions(perms);
    setSelectedAccessUserId((current) => current || users[0]?.id || "");
    return users;
  }, [businessId]);

  useEffect(() => {
    loadTeamMembers();
  }, [loadTeamMembers]);

  useEffect(() => {
    if (!businessId) return;
    supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data, error }) => {
        // Si la lectura falla, no se carga nada: así nunca se guardan permisos «de fábrica» encima de los reales.
        if (error) {
          savedPermsRef.current = null;
          return;
        }
        const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
        const loadedPerms = normalizeRolePermissions(schedule._rolePermissions);
        savedPermsRef.current = JSON.stringify(loadedPerms);
        setRolePermissions(loadedPerms);
        const visibility = getPublicVisibility(schedule);
        setEmployeeOnlineMap(
          normalizePublicBooleanMap(
            visibility.employees ?? schedule._employeeOnline,
          ),
        );
        const loadedEmployeeSchedules = (
          schedule._employeeSchedules &&
          typeof schedule._employeeSchedules === "object"
            ? schedule._employeeSchedules
            : {}
        ) as Record<string, ScheduleMap>;
        setEmployeeSchedules(loadedEmployeeSchedules);
        const loadedEmployeeSpecial = (
          schedule._employeeSpecialDates &&
          typeof schedule._employeeSpecialDates === "object"
            ? schedule._employeeSpecialDates
            : {}
        ) as EmployeeSpecialDateMap;
        setEmployeeSpecialDates(loadedEmployeeSpecial);
        const employeeRoles = (
          schedule._employeeRoles && typeof schedule._employeeRoles === "object"
            ? schedule._employeeRoles
            : {}
        ) as Record<string, string>;
        setRows((current) =>
          current.map((emp) => ({
            ...emp,
            role: employeeRoles[emp.id] ?? emp.role ?? null,
          })),
        );
        const loadedApprovalEnabled = (
          schedule._employeeApprovalEnabled &&
          typeof schedule._employeeApprovalEnabled === "object"
            ? schedule._employeeApprovalEnabled
            : {}
        ) as Record<string, boolean>;
        setEmployeeApprovalEnabledMap(loadedApprovalEnabled);
        const loadedApprovalMode = (
          schedule._employeeApprovalMode &&
          typeof schedule._employeeApprovalMode === "object"
            ? schedule._employeeApprovalMode
            : {}
        ) as Record<string, "auto" | "manual">;
        setEmployeeApprovalModeMap(loadedApprovalMode);
        const loadedCanAddTurno = (
          schedule._employeeAgendaAdd && typeof schedule._employeeAgendaAdd === "object"
            ? schedule._employeeAgendaAdd
            : {}
        ) as Record<string, boolean>;
        setEmployeeCanAddTurnoMap(loadedCanAddTurno);
        const loadedCanCancelTurno = (
          schedule._employeeAgendaCancel && typeof schedule._employeeAgendaCancel === "object"
            ? schedule._employeeAgendaCancel
            : {}
        ) as Record<string, boolean>;
        setEmployeeCanCancelTurnoMap(loadedCanCancelTurno);
        setEmployeeReprogramarMap((schedule._employeeAgendaReprogramar as Record<string, boolean> | undefined) ?? {});
        setEmployeeCanEditScheduleMap((schedule._employeeScheduleEdit as Record<string, boolean> | undefined) ?? {});
        setEmployeeMostrarPerfilMap((schedule._employeePerfilReserva as Record<string, boolean> | undefined) ?? {});
        setEmployeeSinFichajeMap((schedule._employeeSinFichaje as Record<string, boolean> | undefined) ?? {});
        setEmployeeShowWhatsappMap(
          (schedule._employeeShowWhatsapp && typeof schedule._employeeShowWhatsapp === "object"
            ? schedule._employeeShowWhatsapp
            : {}) as Record<string, boolean>,
        );
        const loadedCommissions = (
          schedule._employeeCommissions &&
          typeof schedule._employeeCommissions === "object"
            ? schedule._employeeCommissions
            : {}
        ) as Record<string, Record<string, CommissionConfig>>;
        setEmployeeCommissionsMap(loadedCommissions);
        const loadedServiceOverrides = (
          schedule._employeeServiceOverrides &&
          typeof schedule._employeeServiceOverrides === "object"
            ? schedule._employeeServiceOverrides
            : {}
        ) as EmployeeServiceOverrideMap;
        setEmployeeServiceOverridesMap(loadedServiceOverrides);
        // Los acuerdos de los profesionales de sucursales secundarias viven en la configuración de su sucursal.
        void leerAcuerdosDeSucursales(businessId).then((extra) => {
          setEmployeeCommissionsMap((prev) => ({ ...prev, ...(extra.comisiones as Record<string, Record<string, CommissionConfig>>) }));
          setEmployeeServiceOverridesMap((prev) => ({ ...prev, ...(extra.precios as EmployeeServiceOverrideMap) }));
        });
      });
  }, [businessId]);

  async function saveRolePermissions(showToast = true) {
    if (!businessId) return;
    if (!showToast) reportSaveStatus("saving");

    for (const item of pendingProfessionals) {
      const payload = item.payload;
      if (item.isNew) {
        const { data: inserted, error } = await supabase
          .from("employees")
          .insert({
            business_id: businessId,
            full_name: payload.full_name,
            is_active: payload.is_active,
            commission_pct: payload.commission_pct,
            avatar_url: payload.avatar_url ?? null,
          })
          .select("id")
          .single();

        if (error || !inserted) {
          return toast.error(
            "Error guardando profesional: " +
              (error?.message ?? "no se pudo crear"),
          );
        }

        {
          const { data: existingRow, error: errorLecturaCfg } = await supabase
            .from("business_settings")
            .select("schedule")
            .eq("business_id", businessId)
            .maybeSingle();
          // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
          if (errorLecturaCfg) {
            toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
            setSaving(false);
            return;
          }
          const existingSchedule = (existingRow?.schedule ?? {}) as Record<
            string,
            unknown
          >;
          const existingCommissions = (existingSchedule._employeeCommissions ??
            {}) as Record<string, unknown>;
          const existingServiceOverrides = (existingSchedule
            ._employeeServiceOverrides ?? {}) as Record<string, unknown>;
          const existingRoles = (existingSchedule._employeeRoles ??
            {}) as Record<string, string>;
          const existingApprovalEnabled = (existingSchedule
            ._employeeApprovalEnabled ?? {}) as Record<string, boolean>;
          const existingApprovalMode = (existingSchedule
            ._employeeApprovalMode ?? {}) as Record<string, "auto" | "manual">;
          const existingCanAddTurno = (existingSchedule
            ._employeeAgendaAdd ?? {}) as Record<string, boolean>;
          const existingCanCancelTurno = (existingSchedule
            ._employeeAgendaCancel ?? {}) as Record<string, boolean>;
          const existingCanEditSchedule = (existingSchedule
            ._employeeScheduleEdit ?? {}) as Record<string, boolean>;
          const existingMostrarPerfil = (existingSchedule
            ._employeePerfilReserva ?? {}) as Record<string, boolean>;
          const existingShowWhatsapp = (existingSchedule
            ._employeeShowWhatsapp ?? {}) as Record<string, boolean>;
          const visibility = getPublicVisibility(existingSchedule);
          const employeesVisibility = normalizePublicBooleanMap(
            visibility.employees ?? existingSchedule._employeeOnline,
          );

          await guardarAcuerdosProfesional(businessId, inserted.id as string, { comisiones: payload.commissions ? sanitizeCommissionsMap(payload.commissions) : undefined, precios: payload.serviceOverrides ?? undefined });
          await supabase.from("business_settings").upsert(
            {
              business_id: businessId,
              schedule: {
                ...existingSchedule,
                _employeeCommissions: payload.commissions
                  ? {
                      ...existingCommissions,
                      [inserted.id]: sanitizeCommissionsMap(payload.commissions),
                    }
                  : existingCommissions,
                _employeeServiceOverrides: payload.serviceOverrides
                  ? {
                      ...existingServiceOverrides,
                      [inserted.id]: payload.serviceOverrides,
                    }
                  : existingServiceOverrides,
                _employeeRoles: {
                  ...existingRoles,
                  [inserted.id]: payload.role ?? "Profesional",
                },
                _employeeApprovalEnabled: {
                  ...existingApprovalEnabled,
                  [inserted.id]: payload.approvalEnabled === true,
                },
                _employeeApprovalMode: {
                  ...existingApprovalMode,
                  [inserted.id]: payload.approvalMode === "manual" ? "manual" : "auto",
                },
                _employeeAgendaAdd: {
                  ...existingCanAddTurno,
                  [inserted.id]: payload.canAddTurno === true,
                },
                _employeeAgendaCancel: {
                  ...existingCanCancelTurno,
                  [inserted.id]: payload.canCancelTurno === true,
                },
                _employeeAgendaReprogramar: {
                  ...((existingSchedule._employeeAgendaReprogramar ?? {}) as Record<string, boolean>),
                  [inserted.id]: payload.canReprogramar !== false,
                },
                _employeeScheduleEdit: {
                  ...existingCanEditSchedule,
                  [inserted.id]: payload.canEditSchedule === true,
                },
                _employeePerfilReserva: {
                  ...existingMostrarPerfil,
                  [inserted.id]: payload.mostrarPerfil === true,
                },
                _employeeShowWhatsapp: {
                  ...existingShowWhatsapp,
                  [inserted.id]: payload.showWhatsapp === true,
                },
                _employeeSchedules: payload.schedule
                  ? {
                      ...((existingSchedule._employeeSchedules ?? {}) as Record<
                        string,
                        unknown
                      >),
                      [inserted.id]: payload.schedule,
                    }
                  : (existingSchedule._employeeSchedules ?? {}),
                _publicVisibility: {
                  ...visibility,
                  employees: {
                    ...employeesVisibility,
                    [inserted.id]: payload.acceptsOnline !== false,
                  },
                },
              },
            },
            { onConflict: "business_id" },
          );
        }
      } else if (payload.id) {
        const { error } = await supabase
          .from("employees")
          .update({
            full_name: payload.full_name,
            is_active: payload.is_active,
            commission_pct: payload.commission_pct,
            avatar_url: payload.avatar_url ?? null,
          })
          .eq("id", payload.id);

        if (error)
          return toast.error("Error guardando profesional: " + error.message);

        {
          const { data: existingRow, error: errorLecturaCfg } = await supabase
            .from("business_settings")
            .select("schedule")
            .eq("business_id", businessId)
            .maybeSingle();
          // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
          if (errorLecturaCfg) {
            toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
            setSaving(false);
            return;
          }
          const existingSchedule = (existingRow?.schedule ?? {}) as Record<
            string,
            unknown
          >;
          const existingCommissions = (existingSchedule._employeeCommissions ??
            {}) as Record<string, unknown>;
          const existingServiceOverrides = (existingSchedule
            ._employeeServiceOverrides ?? {}) as Record<string, unknown>;
          const existingRoles = (existingSchedule._employeeRoles ??
            {}) as Record<string, string>;
          const existingApprovalEnabled = (existingSchedule
            ._employeeApprovalEnabled ?? {}) as Record<string, boolean>;
          const existingApprovalMode = (existingSchedule
            ._employeeApprovalMode ?? {}) as Record<string, "auto" | "manual">;
          const existingCanAddTurno = (existingSchedule
            ._employeeAgendaAdd ?? {}) as Record<string, boolean>;
          const existingCanCancelTurno = (existingSchedule
            ._employeeAgendaCancel ?? {}) as Record<string, boolean>;
          const existingCanEditSchedule = (existingSchedule
            ._employeeScheduleEdit ?? {}) as Record<string, boolean>;
          const existingMostrarPerfil = (existingSchedule
            ._employeePerfilReserva ?? {}) as Record<string, boolean>;
          const existingShowWhatsapp = (existingSchedule
            ._employeeShowWhatsapp ?? {}) as Record<string, boolean>;
          const visibility = getPublicVisibility(existingSchedule);
          const employeesVisibility = normalizePublicBooleanMap(
            visibility.employees ?? existingSchedule._employeeOnline,
          );

          await guardarAcuerdosProfesional(businessId, payload.id as string, { comisiones: payload.commissions ? sanitizeCommissionsMap(payload.commissions) : undefined, precios: payload.serviceOverrides ?? undefined });
          await supabase.from("business_settings").upsert(
            {
              business_id: businessId,
              schedule: {
                ...existingSchedule,
                _employeeCommissions: payload.commissions
                  ? {
                      ...existingCommissions,
                      [payload.id]: sanitizeCommissionsMap(payload.commissions),
                    }
                  : existingCommissions,
                _employeeServiceOverrides: payload.serviceOverrides
                  ? {
                      ...existingServiceOverrides,
                      [payload.id]: payload.serviceOverrides,
                    }
                  : existingServiceOverrides,
                _employeeRoles: {
                  ...existingRoles,
                  [payload.id]: payload.role ?? "Profesional",
                },
                _employeeApprovalEnabled: {
                  ...existingApprovalEnabled,
                  [payload.id]: payload.approvalEnabled === true,
                },
                _employeeApprovalMode: {
                  ...existingApprovalMode,
                  [payload.id]: payload.approvalMode === "manual" ? "manual" : "auto",
                },
                _employeeAgendaAdd: {
                  ...existingCanAddTurno,
                  [payload.id]: payload.canAddTurno === true,
                },
                _employeeAgendaCancel: {
                  ...existingCanCancelTurno,
                  [payload.id]: payload.canCancelTurno === true,
                },
                _employeeAgendaReprogramar: {
                  ...((existingSchedule._employeeAgendaReprogramar ?? {}) as Record<string, boolean>),
                  [payload.id]: payload.canReprogramar !== false,
                },
                _employeeScheduleEdit: {
                  ...existingCanEditSchedule,
                  [payload.id]: payload.canEditSchedule === true,
                },
                _employeePerfilReserva: {
                  ...existingMostrarPerfil,
                  [payload.id]: payload.mostrarPerfil === true,
                },
                _employeeShowWhatsapp: {
                  ...existingShowWhatsapp,
                  [payload.id]: payload.showWhatsapp === true,
                },
                _employeeSchedules: payload.schedule
                  ? {
                      ...((existingSchedule._employeeSchedules ?? {}) as Record<
                        string,
                        unknown
                      >),
                      [payload.id]: payload.schedule,
                    }
                  : (existingSchedule._employeeSchedules ?? {}),
                _publicVisibility: {
                  ...visibility,
                  employees: {
                    ...employeesVisibility,
                    [payload.id]: payload.acceptsOnline !== false,
                  },
                },
              },
            },
            { onConflict: "business_id" },
          );
        }
      }
    }

    const cleaned = normalizeRolePermissions(rolePermissions);
    // Sin los permisos guardados cargados (lectura fallida o todavía cargando) no se escriben permisos.
    if (savedPermsRef.current === null) {
      if (pendingProfessionals.length > 0) await load();
      if (showToast) toast.error("No se pudieron leer los permisos guardados: volvé a abrir Equipo.");
      else reportSaveStatus("saved");
      return;
    }
    // Si no se tocaron los permisos ni hay profesionales por guardar, no se escribe nada: salir de Equipo sin
    // cambios no debe volver a guardar (con otra pestaña abierta, eso pisaría lo que se cambió allá).
    if (pendingProfessionals.length === 0 && savedPermsRef.current !== null && JSON.stringify(cleaned) === savedPermsRef.current) {
      if (showToast) toast.success("Equipo guardado correctamente");
      else reportSaveStatus("saved");
      return;
    }

    const { data: existingRow, error: errorLecturaCfg } = await supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle();
// Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
if (errorLecturaCfg) {
  toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
  setSaving(false);
  return;
}

    const existingSchedule = (existingRow?.schedule ?? {}) as Record<
      string,
      unknown
    >;

    const { error } = await supabase.from("business_settings").upsert(
      {
        business_id: businessId,
        schedule: {
          ...existingSchedule,
          _rolePermissions: cleaned,
        },
      },
      { onConflict: "business_id" },
    );

    if (error)
      return toast.error(
        "Error guardando accesos y permisos: " + error.message,
      );
    savedPermsRef.current = JSON.stringify(cleaned);
    window.dispatchEvent(new CustomEvent("clippr:caja-settings-updated"));
    setPendingProfessionals([]);
    await load();
    if (showToast) toast.success("Equipo guardado correctamente");
    else reportSaveStatus("saved");
  }

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail ?? {};
      const section = detail?.section;
      const silent = detail?.silent === true;
      if (!section || section === "equipo") {
        void saveRolePermissions(!silent);
      }
    };
    window.addEventListener("clippr:save-settings", handler);
    return () => window.removeEventListener("clippr:save-settings", handler);
  }, [
    businessId,
    rolePermissions,
    accessUsers,
    userPermissions,
    pendingProfessionals,
    load,
  ]);


  async function compressProfessionalAvatar(file: File): Promise<Blob> {
    const imageUrl = URL.createObjectURL(file);

    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("No se pudo leer la imagen"));
        img.src = imageUrl;
      });

      const size = 400;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;

      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No se pudo preparar la imagen");

      const sourceSize = Math.min(image.width, image.height);
      const sourceX = Math.max(0, (image.width - sourceSize) / 2);
      const sourceY = Math.max(0, (image.height - sourceSize) / 2);

      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(
        image,
        sourceX,
        sourceY,
        sourceSize,
        sourceSize,
        0,
        0,
        size,
        size,
      );

      // Safari/iPhone no guarda WebP desde un canvas (devuelve PNG pesado): en ese caso pasa a JPEG.
      let mime = "image/webp";
      const toBlob = (quality: number) =>
        new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (!blob) reject(new Error("No se pudo comprimir la imagen"));
              else resolve(blob);
            },
            mime,
            quality,
          );
        });

      let quality = 0.75;
      let blob = await toBlob(quality);
      if (blob.type !== "image/webp") {
        mime = "image/jpeg";
        blob = await toBlob(quality);
      }

      while (blob.size > 80 * 1024 && quality > 0.45) {
        quality -= 0.08;
        blob = await toBlob(quality);
      }

      if (blob.size > 80 * 1024) {
        toast.info(
          "La imagen quedó optimizada, pero puede superar levemente los 80 KB por el formato original.",
        );
      }

      return blob;
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
  }

  // Foto que se está centrando (URL local); null = cerrado.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  async function openCropper(url: string) {
    try {
      const blob = await (await fetch(url)).blob();
      setCropSrc(URL.createObjectURL(blob));
    } catch {
      toast.error("No se pudo abrir la foto");
    }
  }

  async function uploadProfessionalAvatar(file: File) {
    if (!businessId) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Subí una imagen JPG, PNG o WEBP");
      return;
    }

    const compressed = await compressProfessionalAvatar(file);
    const safeId = editingEmp?.id ?? `new-${crypto.randomUUID()}`;
    const ext = compressed.type === "image/jpeg" ? "jpg" : "webp";
    const path = `${businessId}/${safeId}-${Date.now()}.${ext}`;

    const { error } = await supabase.storage
      .from("professionals")
      .upload(path, compressed, {
        cacheControl: "3600",
        upsert: true,
        contentType: compressed.type || "image/webp",
      });

    if (error) {
      toast.error("Error subiendo la foto: " + error.message);
      return;
    }

    const { data } = supabase.storage.from("professionals").getPublicUrl(path);
    setForm((current) => ({ ...current, avatarUrl: data.publicUrl }));
    toast.success(
      "Foto comprimida y cargada. Tocá Aceptar y luego Guardar para confirmar.",
    );
  }

  function openNew() {
    setEditingEmp(null);
    // Un profesional nuevo arranca ya asignado a la sucursal activa (si
    // hay más de una) — no hace falta elegirla a mano cada vez que se
    // está trabajando "dentro" de una sucursal puntual. Sigue siendo
    // editable en el form antes de guardar.
    setForm({ ...EMPTY_FORM, branchId: activeBranchId ?? null });
    setNewPersonAccess(null);
    setDlgTab("perfil");
    setOpen(true);
  }

  async function saveEmployeeCommissionConfig(employeeId: string) {
    if (!businessId) return;
    const { data: existingRow, error: errorLecturaCfg } = await supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle();
    // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
    if (errorLecturaCfg) {
      toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
      setSaving(false);
      return;
    }
    const existingSchedule = (existingRow?.schedule ?? {}) as Record<
      string,
      unknown
    >;
    const existingCommissions = (existingSchedule._employeeCommissions ??
      {}) as Record<string, unknown>;

    await guardarAcuerdosProfesional(businessId, employeeId, { comisiones: sanitizeCommissionsMap(form.commissions) });
    await supabase.from("business_settings").upsert(
      {
        business_id: businessId,
        schedule: {
          ...existingSchedule,
          _employeeCommissions: {
            ...existingCommissions,
            [employeeId]: sanitizeCommissionsMap(form.commissions),
          },
        },
      },
      { onConflict: "business_id" },
    );
  }

  // Horario con que se abrió la ficha: el que rige hoy para ese profesional.
  const horarioVigente = (id: string) => employeeSchedules[id] ?? EMPTY_FORM.schedule;

  async function saveProfessional(opciones?: { horarioConfirmado?: boolean }) {
    if (!businessId) return;
    // Cambió el horario: si quedan turnos reservados afuera se avisa antes de guardar nada. Nunca se cancelan.
    if (editingEmp && !opciones?.horarioConfirmado && !validateEmployeeSchedule(form.schedule) && JSON.stringify(horarioVigente(editingEmp.id)) !== JSON.stringify(form.schedule)) {
      setSaving(true);
      try {
        const fuera = turnosFueraDelCambio(horarioVigente(editingEmp.id), form.schedule, await turnosFuturosDe(businessId, [editingEmp.id]), form.specialDates);
        if (fuera.length > 0) {
          setAvisoHorario(fuera);
          return;
        }
      } catch {
        toast.error("No se pudo revisar si hay turnos reservados. No se guardó nada: probá de nuevo.");
        return;
      } finally {
        setSaving(false);
      }
    }
    // El propietario edita su perfil dentro de esta ventana: sus datos personales y profesionales se guardan junto con el resto.
    if (esMiPerfilPropietario) {
      setSaving(true);
      const personal = await (apiPersonal.current?.guardar() ?? Promise.resolve(true));
      const profesional = personal ? await (apiProfesional.current?.guardar() ?? Promise.resolve(true)) : false;
      setSaving(false);
      if (!personal || !profesional) {
        setDlgTab("perfil");
        return;
      }
    }
    const name = form.fullName.trim();
    if (!name) {
      setDlgTab("perfil");
      return toast.error("Ingresá el nombre completo");
    }

    const scheduleErr = validateEmployeeSchedule(form.schedule);
    if (scheduleErr) {
      setDlgTab("horarios");
      return toast.error(scheduleErr);
    }

    const commission = form.commissionPct ? Number(form.commissionPct) : null;

    // Una sola cuenta por persona: si ese correo ya está en el equipo, se le activa el perfil profesional.
    const yaEsta = !editingEmp && newPersonAccess ? personaConCorreo(accessUsers, accessForm.email) : null;
    if (yaEsta && atiende(yaEsta, rows)) {
      setDlgTab("acceso");
      return toast.error("Esa persona ya está en el equipo y atiende clientes.");
    }

    if (!editingEmp && newPersonAccess && !accessForm.email.trim()) {
      setAccessTouched(true);
      setDlgTab("acceso");
      return toast.error("Cargá el correo de la persona en la pestaña Acceso");
    }
    // Quien entra por la bolsa de trabajo ya tiene su propia cuenta: no se le define contraseña.
    if (!editingEmp && newPersonAccess && !yaEsta && !joinAfterCreateRef.current && accessForm.password.length < 8) {
      setAccessTouched(true);
      setDlgTab("acceso");
      return toast.error("La contraseña debe tener al menos 8 caracteres");
    }

    // Un solo "Guardar": si en la pestaña Acceso se cambió algo (correo, estado o permisos), se
    // guarda junto con el perfil. Un acceso existente no puede quedar sin correo.
    const linkedAccess = editingEmp ? accessByEmployeeId.get(editingEmp.id) : undefined;
    if (editingEmp && linkedAccess && !accessForm.email.trim()) {
      setAccessTouched(true);
      setDlgTab("acceso");
      return toast.error("El correo del acceso no puede quedar vacío");
    }
    const accessDirty = (() => {
      if (!editingEmp) return false;
      if (!linkedAccess) return accessForm.email.trim() !== "";
      if (accessForm.email.trim().toLowerCase() !== linkedAccess.email.trim().toLowerCase()) return true;
      if (linkedAccess.status !== "invited" && (accessForm.status === "inactive") !== (linkedAccess.status === "suspended")) return true;
      if (accessForm.job_title !== (linkedAccess.job_title ?? null)) return true;
      const base = userPermissions[linkedAccess.id] ?? DEFAULT_ROLE_PERMISSIONS[linkedAccess.role];
      return ALL_PERMISSION_KEYS.some((key) => Boolean(base[key]) !== Boolean(accessPermissionsForm[key]));
    })();

    if (editingEmp) {
      // Guardado INMEDIATO y completo: antes esta rama solo persistía el
      // horario al toque y dejaba el resto (comisiones, overrides de
      // precio/duración, rol, aprobación, permisos, nombre/avatar/comisión%)
      // en una cola (`pendingProfessionals`) que recién se escribía en
      // Supabase cuando el usuario tocaba el "Guardar" GLOBAL de
      // Configuración — un segundo paso fácil de pasar por alto. Si el
      // usuario recargaba la página (o simplemente no llegaba a tocar ese
      // otro botón) antes de eso, todo lo que quedó en la cola se perdía sin
      // aviso. Ahora se persiste todo en un solo upsert, igual que ya hace
      // el alta de un profesional nuevo — "Guardar" en este diálogo
      // significa guardado de verdad, sin pasos ocultos.
      setSaving(true);
      try {
        const { error: empUpdateError } = await supabase
          .from("employees")
          .update({
            // Apagar las reservas online no lo saca del equipo; encenderlas lo activa si todavía no lo estaba.
            is_active: form.isActive || editingEmp.is_active !== false,
            accepts_online_booking: form.isActive,
            perfil_publico: form.perfilPublico,
            commission_pct: commission,
            commission_enabled: form.commissionsEnabled,
            // Con cuenta propia, los datos personales no se pisan desde acá: salen de «Mi perfil».
            ...(perfilDeSuCuenta
              ? {}
              : {
                  full_name: name,
                  avatar_url: form.avatarUrl || null,
                  birth_date: form.birthDate || null,
                  nationality: form.nationality.trim() || null,
                  experience_since: form.experienceSince || null,
                }),
            // Si todavía no se leyó lo guardado, no se pisa con los valores de un perfil nuevo.
            ...(visibilidadLeidaRef.current === editingEmp.id ? columnasVisibilidad(form.visible) : {}),
            branch_id: form.branchId ?? null,
          })
          .eq("id", editingEmp.id);
        if (empUpdateError) {
          toast.error("Error guardando profesional: " + empUpdateError.message);
          return;
        }
        // Si tiene acceso propio, su sucursal de acceso acompaña a la de su ficha.
        if (form.branchId) {
          await supabase.from("team_members").update({ branch_id: form.branchId }).eq("business_id", businessId!).eq("professional_id", editingEmp.id);
        }

        const { data: existingRow, error: errorLecturaCfg } = await supabase
          .from("business_settings")
          .select("schedule")
          .eq("business_id", businessId)
          .maybeSingle();
        // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
        if (errorLecturaCfg) {
          toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
          setSaving(false);
          return;
        }
        const existingSchedule = (existingRow?.schedule ?? {}) as Record<
          string,
          unknown
        >;
        const existingCommissions = (existingSchedule._employeeCommissions ??
          {}) as Record<string, unknown>;
        const existingServiceOverrides = (existingSchedule
          ._employeeServiceOverrides ?? {}) as Record<string, unknown>;
        const existingRoles = (existingSchedule._employeeRoles ??
          {}) as Record<string, string>;
        const existingApprovalEnabled = (existingSchedule
          ._employeeApprovalEnabled ?? {}) as Record<string, boolean>;
        const existingApprovalMode = (existingSchedule
          ._employeeApprovalMode ?? {}) as Record<string, "auto" | "manual">;
        const existingCanAddTurno = (existingSchedule
          ._employeeAgendaAdd ?? {}) as Record<string, boolean>;
        const existingCanCancelTurno = (existingSchedule
          ._employeeAgendaCancel ?? {}) as Record<string, boolean>;
        const existingCanEditSchedule = (existingSchedule
          ._employeeScheduleEdit ?? {}) as Record<string, boolean>;
        const existingMostrarPerfil = (existingSchedule
          ._employeePerfilReserva ?? {}) as Record<string, boolean>;
        const existingShowWhatsapp = (existingSchedule
          ._employeeShowWhatsapp ?? {}) as Record<string, boolean>;
        const existingEmpScheds = (existingSchedule._employeeSchedules ??
          {}) as Record<string, unknown>;
        const existingEmpSpecial = (existingSchedule
          ._employeeSpecialDates ?? {}) as Record<string, unknown>;
        const visibility = getPublicVisibility(existingSchedule);
        const employeesVisibility = normalizePublicBooleanMap(
          visibility.employees ?? existingSchedule._employeeOnline,
        );

        await guardarAcuerdosProfesional(businessId, editingEmp.id, { comisiones: sanitizeCommissionsMap(form.commissions), precios: form.serviceOverrides });
        const { error: settingsErr } = await supabase
          .from("business_settings")
          .upsert(
            {
              business_id: businessId,
              schedule: {
                ...existingSchedule,
                _employeeCommissions: {
                  ...existingCommissions,
                  [editingEmp.id]: sanitizeCommissionsMap(form.commissions),
                },
                _employeeServiceOverrides: {
                  ...existingServiceOverrides,
                  [editingEmp.id]: form.serviceOverrides,
                },
                _employeeRoles: {
                  ...existingRoles,
                  [editingEmp.id]: form.role.trim() || "Profesional",
                },
                _employeeApprovalEnabled: {
                  ...existingApprovalEnabled,
                  [editingEmp.id]: form.approvalEnabled,
                },
                _employeeApprovalMode: {
                  ...existingApprovalMode,
                  [editingEmp.id]:
                    form.approvalMode === "manual" ? "manual" : "auto",
                },
                _employeeAgendaAdd: {
                  ...existingCanAddTurno,
                  [editingEmp.id]: form.canAddTurno,
                },
                _employeeAgendaCancel: {
                  ...existingCanCancelTurno,
                  [editingEmp.id]: form.canCancelTurno,
                },
                _employeeAgendaReprogramar: {
                  ...((existingSchedule._employeeAgendaReprogramar ?? {}) as Record<string, boolean>),
                  [editingEmp.id]: form.canReprogramar,
                },
                _employeeScheduleEdit: {
                  ...existingCanEditSchedule,
                  [editingEmp.id]: form.canEditSchedule,
                },
                _employeePerfilReserva: {
                  ...existingMostrarPerfil,
                  [editingEmp.id]: form.mostrarPerfil,
                },
                _employeeSinFichaje: {
                  ...((existingSchedule._employeeSinFichaje ?? {}) as Record<string, boolean>),
                  [editingEmp.id]: !form.fichajeObligatorio,
                },
                _employeeShowWhatsapp: {
                  ...existingShowWhatsapp,
                  [editingEmp.id]: form.showWhatsapp,
                },
                _employeeSchedules: {
                  ...existingEmpScheds,
                  [editingEmp.id]: form.schedule,
                },
                _employeeSpecialDates: {
                  ...existingEmpSpecial,
                  [editingEmp.id]: form.specialDates,
                },
                _publicVisibility: {
                  ...visibility,
                  employees: {
                    ...employeesVisibility,
                    // Mismo valor que el switch único "Acepta reservas en
                    // línea" (employees.accepts_online_booking) — se espeja acá para que
                    // páginas públicas viejas (negocio/$slug.tsx) y el RPC de
                    // reserva, que todavía leen este campo, queden en el
                    // mismo estado sin depender de un segundo switch.
                    [editingEmp.id]: form.isActive !== false,
                  },
                },
              },
            },
            { onConflict: "business_id" },
          );
        if (settingsErr) {
          toast.error(
            "No se pudo guardar la configuración del profesional. Probá de nuevo.",
          );
          return;
        }

        setRows((current) =>
          current.map((emp) =>
            emp.id === editingEmp.id
              ? {
                  ...emp,
                  full_name: name,
                  is_active: form.isActive || emp.is_active !== false,
                  accepts_online_booking: form.isActive,
                  perfil_publico: form.perfilPublico,
                  commission_pct: commission,
                  commission_enabled: form.commissionsEnabled,
                  avatar_url: form.avatarUrl || null,
                  birth_date: form.birthDate || null,
                  nationality: form.nationality.trim() || null,
                  experience_since: form.experienceSince || null,
                  role: form.role.trim() || "Profesional",
                  branch_id: form.branchId ?? null,
                }
              : emp,
          ),
        );
        setEmployeeOnlineMap((current) => ({
          ...current,
          [editingEmp.id]: form.isActive,
        }));
        setEmployeeApprovalEnabledMap((current) => ({
          ...current,
          [editingEmp.id]: form.approvalEnabled,
        }));
        setEmployeeApprovalModeMap((current) => ({
          ...current,
          [editingEmp.id]: form.approvalMode,
        }));
        setEmployeeCanAddTurnoMap((current) => ({
          ...current,
          [editingEmp.id]: form.canAddTurno,
        }));
        setEmployeeCanCancelTurnoMap((current) => ({
          ...current,
          [editingEmp.id]: form.canCancelTurno,
        }));
        setEmployeeReprogramarMap((current) => ({ ...current, [editingEmp.id]: form.canReprogramar }));
        setEmployeeCanEditScheduleMap((current) => ({ ...current, [editingEmp.id]: form.canEditSchedule }));
        setEmployeeMostrarPerfilMap((current) => ({ ...current, [editingEmp.id]: form.mostrarPerfil }));
        setEmployeeSinFichajeMap((current) => ({ ...current, [editingEmp.id]: !form.fichajeObligatorio }));
        setEmployeeShowWhatsappMap((current) => ({
          ...current,
          [editingEmp.id]: form.showWhatsapp,
        }));
        setEmployeeCommissionsMap((current) => ({
          ...current,
          [editingEmp.id]: sanitizeCommissionsMap(form.commissions),
        }));
        setEmployeeServiceOverridesMap((current) => ({
          ...current,
          [editingEmp.id]: form.serviceOverrides,
        }));
        setEmployeeSchedules((current) => ({
          ...current,
          [editingEmp.id]: form.schedule,
        }));
        setEmployeeSpecialDates((current) => ({
          ...current,
          [editingEmp.id]: form.specialDates,
        }));

        if (accessDirty) {
          // El perfil ya quedó guardado; ahora se guarda el acceso (si falla, avisa y se queda en la pestaña).
          const accessOk = await submitAccessForm();
          if (!accessOk) {
            setDlgTab("acceso");
            return;
          }
          await loadTeamMembers();
        }

        toast.success(accessDirty ? "Profesional y acceso actualizados." : "Profesional actualizado.");
        setOpen(false);
        setEditingEmp(null);
      } catch {
        toast.error("No se pudo guardar el profesional. Probá de nuevo.");
      } finally {
        setSaving(false);
      }
      return;
    }

    // Alta INMEDIATA: inserta el empleado y persiste su configuración (horario,
    // rol, comisión, visibilidad) en el momento, sin depender del "Guardar" de
    // la sección. Mismo criterio que la edición.
    // Quien ya tiene perfil profesional (p. ej. el propietario) no puede crear otro en la MISMA sucursal; en otra sucursal sí.
    const miembroPorVincular = linkAfterCreateRef.current ? accessUsers.find((u) => u.id === linkAfterCreateRef.current) : undefined;
    let sinVincular = false;
    if (miembroPorVincular?.employee_id) {
      const { data: actual } = await supabase.from("employees").select("branch_id,full_name").eq("id", miembroPorVincular.employee_id).maybeSingle();
      const sucursalNueva = form.branchId ?? activeBranchId ?? null;
      if (actual && (actual as { branch_id?: string | null }).branch_id === sucursalNueva) {
        const nombreSuc = sucursalesNegocio.find((x) => x.id === sucursalNueva)?.name ?? "esta sucursal";
        toast.error(`Ya tenés un perfil profesional en ${nombreSuc}. Editá ese perfil en lugar de crear otro.`);
        linkAfterCreateRef.current = null;
        return;
      }
      sinVincular = !!actual;
    }
    setSaving(true);
    try {
      const { data: inserted, error } = await supabase
        .from("employees")
        .insert({
          business_id: businessId,
          full_name: name,
          is_active: true,
          accepts_online_booking: form.isActive,
          perfil_publico: form.perfilPublico,
          commission_pct: commission,
          commission_enabled: form.commissionsEnabled,
          avatar_url: form.avatarUrl || null,
          birth_date: form.birthDate || null,
          ...columnasVisibilidad(form.visible),
          nationality: form.nationality.trim() || null,
          experience_since: form.experienceSince || null,
          branch_id: form.branchId ?? activeBranchId ?? null,
        })
        .select("id")
        .single();

      if (error || !inserted) {
        toast.error(
          "Error guardando profesional: " +
            (error?.message ?? "no se pudo crear"),
        );
        setSaving(false);
        return;
      }

      const newId = inserted.id as string;
      const { data: existingRow, error: errorLecturaCfg } = await supabase
        .from("business_settings")
        .select("schedule")
        .eq("business_id", businessId)
        .maybeSingle();
      // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
      if (errorLecturaCfg) {
        toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
        setSaving(false);
        return;
      }
      const existingSchedule = (existingRow?.schedule ?? {}) as Record<
        string,
        unknown
      >;
      const existingCommissions = (existingSchedule._employeeCommissions ??
        {}) as Record<string, unknown>;
      const existingServiceOverrides = (existingSchedule
        ._employeeServiceOverrides ?? {}) as Record<string, unknown>;
      const existingRoles = (existingSchedule._employeeRoles ?? {}) as Record<
        string,
        string
      >;
      const existingApprovalEnabled = (existingSchedule
        ._employeeApprovalEnabled ?? {}) as Record<string, boolean>;
      const existingApprovalMode = (existingSchedule
        ._employeeApprovalMode ?? {}) as Record<string, "auto" | "manual">;
      const existingCanAddTurno = (existingSchedule
        ._employeeAgendaAdd ?? {}) as Record<string, boolean>;
      const existingCanCancelTurno = (existingSchedule
        ._employeeAgendaCancel ?? {}) as Record<string, boolean>;
      const existingCanEditSchedule = (existingSchedule
        ._employeeScheduleEdit ?? {}) as Record<string, boolean>;
      const existingMostrarPerfil = (existingSchedule
        ._employeePerfilReserva ?? {}) as Record<string, boolean>;
      const existingShowWhatsapp = (existingSchedule
        ._employeeShowWhatsapp ?? {}) as Record<string, boolean>;
      const existingEmpScheds = (existingSchedule._employeeSchedules ??
        {}) as Record<string, unknown>;
      const visibility = getPublicVisibility(existingSchedule);
      const employeesVisibility = normalizePublicBooleanMap(
        visibility.employees ?? existingSchedule._employeeOnline,
      );

      await guardarAcuerdosProfesional(businessId, newId, { comisiones: form.commissions ? sanitizeCommissionsMap(form.commissions) : undefined, precios: form.serviceOverrides ?? undefined });
      const { error: settingsErr } = await supabase
        .from("business_settings")
        .upsert(
          {
            business_id: businessId,
            schedule: {
              ...existingSchedule,
              _employeeCommissions: form.commissions
                ? { ...existingCommissions, [newId]: sanitizeCommissionsMap(form.commissions) }
                : existingCommissions,
              _employeeServiceOverrides: form.serviceOverrides
                ? { ...existingServiceOverrides, [newId]: form.serviceOverrides }
                : existingServiceOverrides,
              _employeeRoles: {
                ...existingRoles,
                [newId]: form.role.trim() || "Profesional",
              },
              _employeeApprovalEnabled: {
                ...existingApprovalEnabled,
                [newId]: form.approvalEnabled,
              },
              _employeeApprovalMode: {
                ...existingApprovalMode,
                [newId]: form.approvalMode,
              },
              _employeeAgendaAdd: {
                ...existingCanAddTurno,
                [newId]: form.canAddTurno,
              },
              _employeeAgendaCancel: {
                ...existingCanCancelTurno,
                [newId]: form.canCancelTurno,
              },
              _employeeAgendaReprogramar: {
                ...((existingSchedule._employeeAgendaReprogramar ?? {}) as Record<string, boolean>),
                [newId]: form.canReprogramar,
              },
              _employeeScheduleEdit: {
                ...existingCanEditSchedule,
                [newId]: form.canEditSchedule,
              },
              _employeePerfilReserva: {
                ...existingMostrarPerfil,
                [newId]: form.mostrarPerfil,
              },
              _employeeShowWhatsapp: {
                ...existingShowWhatsapp,
                [newId]: form.showWhatsapp,
              },
              _employeeSchedules: {
                ...existingEmpScheds,
                [newId]: form.schedule,
              },
              _employeeSpecialDates: {
                ...((existingSchedule._employeeSpecialDates ?? {}) as Record<
                  string,
                  unknown
                >),
                [newId]: form.specialDates,
              },
              _publicVisibility: {
                ...visibility,
                employees: {
                  ...employeesVisibility,
                  [newId]: form.isActive !== false,
                },
              },
            },
          },
          { onConflict: "business_id" },
        );
      if (settingsErr) {
        toast.error(
          "Profesional creado, pero no se pudo guardar su configuración. Editalo para reintentar.",
        );
      }

      setRows((current) => [
        ...current,
        {
          id: newId,
          full_name: name,
          avatar_url: form.avatarUrl || null,
          role: form.role.trim() || "Profesional",
          is_active: true,
          accepts_online_booking: form.isActive,
          perfil_publico: form.perfilPublico,
          commission_pct: commission,
          commission_enabled: form.commissionsEnabled,
          branch_id: form.branchId ?? activeBranchId ?? null,
        },
      ]);
      setEmployeeOnlineMap((current) => ({
        ...current,
        [newId]: form.isActive,
      }));
      setEmployeeApprovalEnabledMap((current) => ({
        ...current,
        [newId]: form.approvalEnabled,
      }));
      setEmployeeApprovalModeMap((current) => ({
        ...current,
        [newId]: form.approvalMode,
      }));
      setEmployeeCanAddTurnoMap((current) => ({
        ...current,
        [newId]: form.canAddTurno,
      }));
      setEmployeeCanCancelTurnoMap((current) => ({
        ...current,
        [newId]: form.canCancelTurno,
      }));
      setEmployeeReprogramarMap((current) => ({ ...current, [newId]: form.canReprogramar }));
      setEmployeeCanEditScheduleMap((current) => ({ ...current, [newId]: form.canEditSchedule }));
      setEmployeeMostrarPerfilMap((current) => ({ ...current, [newId]: form.mostrarPerfil }));
      setEmployeeShowWhatsappMap((current) => ({
        ...current,
        [newId]: form.showWhatsapp,
      }));
      setEmployeeCommissionsMap((current) => ({
        ...current,
        [newId]: sanitizeCommissionsMap(form.commissions),
      }));
      setEmployeeServiceOverridesMap((current) => ({
        ...current,
        [newId]: form.serviceOverrides,
      }));
      setEmployeeSchedules((current) => ({
        ...current,
        [newId]: form.schedule,
      }));
      setEmployeeSpecialDates((current) => ({
        ...current,
        [newId]: form.specialDates,
      }));

      const joinRequestId = joinAfterCreateRef.current;
      joinAfterCreateRef.current = null;
      if (joinRequestId) {
        const { error: joinErr } = await (supabase as any).rpc("link_join_request", { p_id: joinRequestId, p_employee: newId });
        if (joinErr) toast.error("El profesional se creó, pero no se pudo cerrar la solicitud.");
        setJoinRefresh((n) => n + 1);
      }

      const linkMemberId = linkAfterCreateRef.current;
      linkAfterCreateRef.current = null;
      // Segundo perfil en otra sucursal: el primero queda vinculado como estaba (no se reemplaza).
      // El segundo perfil queda a nombre de la misma persona: así «Mi panel» y la agenda propia lo usan en esa sucursal.
      if (linkMemberId && sinVincular && miembroPorVincular?.auth_user_id) {
        await supabase.from("employees").update({ user_id: miembroPorVincular.auth_user_id }).eq("id", newId);
      }
      if (linkMemberId && sinVincular) toast.success("Perfil creado en esta sucursal. Tu perfil de la otra sucursal se conserva.");
      if (linkMemberId && !sinVincular) {
        const member = accessUsers.find((u) => u.id === linkMemberId);
        const pendiente = rolProfesionalPendienteRef.current?.memberId === linkMemberId ? rolProfesionalPendienteRef.current : null;
        rolProfesionalPendienteRef.current = null;
        if (member) {
          const ok = await linkAccessToBarber(
            member,
            newId,
            pendiente ? { role: "profesional", job_title: "profesional", permissions: pendiente.permissions } : undefined,
          );
          if (ok && pendiente) toast.success("Ahora es Profesional y atiende clientes.");
        }
      }
      if (yaEsta) {
        if (await linkAccessToBarber(yaEsta, newId)) toast.success("Ya estaba en el equipo: se activó su perfil profesional.");
        setNewPersonAccess(null);
        setOpen(false);
        await load();
      } else if (newPersonAccess) {
        // Un solo "Guardar": ya se creó el barbero, ahora se crea su acceso y se envía la invitación.
        const invite = await inviteTeamMember({
          action: "create",
          ...(!joinRequestId && accessForm.password ? { password: accessForm.password } : {}),
          business_id: businessId,
          email: accessForm.email.trim(),
          full_name: name,
          role: accessForm.role,
          status: accessForm.status === "inactive" ? "suspended" : "active",
          professional_id: newId,
          branch_id: accessForm.branch_id ?? null,
          permissions: accessPermissionsForm,
        });
        if (invite.ok) {
          toast.success("Profesional agregado. Invitación enviada por email.");
          setNewPersonAccess(null);
          setOpen(false);
          await loadTeamMembers();
        } else {
          // El barbero ya quedó creado: se sigue en su pestaña Acceso para reintentar.
          setEditingEmp({
            id: newId,
            full_name: name,
            avatar_url: form.avatarUrl || null,
            role: form.role.trim() || "Profesional",
            is_active: true,
            accepts_online_booking: form.isActive,
            perfil_publico: form.perfilPublico,
            commission_pct: commission,
            commission_enabled: form.commissionsEnabled,
            branch_id: form.branchId ?? activeBranchId ?? null,
          } as EmployeeRow);
          setEditingAccessUserId(null);
          setAccessForm((f) => ({ ...f, employee_id: newId }));
          setNewPersonAccess(null);
          setDlgTab("acceso");
          toast.error(`Profesional agregado, pero no se pudo crear el acceso: ${invite.error}`);
        }
      } else {
        toast.success("Profesional agregado.");
        setOpen(false);
      }
    } catch {
      toast.error("No se pudo guardar el profesional. Probá de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  // Sin modo: el interruptor «Reservas online» (solo cambia accepts_online_booking; sigue en el equipo y en la Agenda).
  // "apagar" / "encender": la persona deja de trabajar en el negocio o vuelve (también is_active).
  // El servidor no deja reservar con quien lo tiene apagado; _publicVisibility.employees es el espejo que también lee.
  const toggleOnline = useCallback(
    async (emp: EmployeeRow, modo?: "apagar" | "encender") => {
      if (!businessId) return;
      const nextOnline = modo ? modo === "encender" : !recibeReservas(emp);
      const cambio = {
        accepts_online_booking: nextOnline,
        ...(modo === "apagar" ? { is_active: false } : nextOnline ? { is_active: true } : {}),
      };
      const anterior = { is_active: emp.is_active, accepts_online_booking: emp.accepts_online_booking };
      const pintar = (valor: Partial<EmployeeRow>, online: boolean) => {
        setEmployeeOnlineMap((current) => ({ ...current, [emp.id]: online }));
        setRows((current) => current.map((e) => (e.id === emp.id ? { ...e, ...valor } : e)));
      };
      pintar(cambio, nextOnline);

      const { error: empError } = await supabase.from("employees").update(cambio as never).eq("id", emp.id);
      if (empError) {
        pintar(anterior, recibeReservas(emp));
        return toast.error("No se pudieron cambiar las reservas online. Probá de nuevo.");
      }

      const { data: existingRow, error: fetchError } = await supabase
        .from("business_settings")
        .select("schedule")
        .eq("business_id", businessId)
        .maybeSingle();
      const noQuedo = "El cambio quedó a medias. Abrí la ficha del profesional y tocá «Guardar cambios».";
      if (fetchError) return toast.error(noQuedo);
      const existingSchedule = (existingRow?.schedule ?? {}) as Record<string, unknown>;
      const visibility = getPublicVisibility(existingSchedule);
      const employeesVisibility = normalizePublicBooleanMap(
        visibility.employees ?? existingSchedule._employeeOnline,
      );
      const { error: espejoError } = await supabase.from("business_settings").upsert(
        {
          business_id: businessId,
          schedule: {
            ...existingSchedule,
            _publicVisibility: {
              ...visibility,
              employees: { ...employeesVisibility, [emp.id]: nextOnline },
            },
          },
        },
        { onConflict: "business_id" },
      );
      if (espejoError) toast.error(noQuedo);
    },
    [businessId],
  );

  const remove = useCallback(async (emp: EmployeeRow) => {
    // Solo bloquean la eliminación los turnos FUTUROS reales (no cancelados y
    // que NO sean bloqueos de horario). El historial pasado, los cancelados y
    // los bloqueos NO bloquean: se desvinculan del profesional al eliminarlo.
    const nowIso = new Date().toISOString();
    const { data: future, error: checkError } = await supabase
      .from("appointments")
      .select("id")
      .eq("employee_id", emp.id)
      .gte("starts_at", nowIso)
      .neq("status", "cancelled")
      .neq("status", "blocked")
      .limit(1);
    if (checkError) {
      toast.error(
        "No se pudo verificar los turnos del profesional. Probá de nuevo.",
      );
      return;
    }
    if (future && future.length > 0) {
      toast.error(
        "No se puede eliminar este profesional porque tiene turnos futuros agendados. Podés marcarlo como inactivo.",
      );
      return;
    }
    setConfirmDel(emp);
  }, []);

  const handleEditPro = useCallback(
    (emp: EmployeeRow) => {
      fichaAbiertaRef.current = emp.id;
      visibilidadLeidaRef.current = null;
      setEditingEmp(emp);
      setNewPersonAccess(null);
      setForm({
        ...EMPTY_FORM,
        fullName: emp.full_name ?? emp.name ?? "",
        avatarUrl: emp.avatar_url ?? "",
        birthDate: emp.birth_date ?? "",
        visible: VISIBILIDAD_INICIAL,
        nationality: emp.nationality ?? "",
        experienceSince: emp.experience_since ?? "",
        commissionPct: String(emp.commission_pct ?? ""),
        commissionsEnabled: emp.commission_enabled !== false,
        role: emp.role ?? "Barbero",
        isActive: recibeReservas(emp),
        perfilPublico: emp.perfil_publico !== false,
        schedule: employeeSchedules[emp.id] ?? EMPTY_FORM.schedule,
        specialDates: employeeSpecialDates[emp.id] ?? {},
        approvalEnabled: employeeApprovalEnabledMap[emp.id] === true,
        approvalMode: employeeApprovalModeMap[emp.id] === "manual" ? "manual" : "auto",
        canAddTurno: employeeCanAddTurnoMap[emp.id] === true,
        canCancelTurno: employeeCanCancelTurnoMap[emp.id] === true,
        canReprogramar: employeeReprogramarMap[emp.id] !== false,
        canEditSchedule: employeeCanEditScheduleMap[emp.id] === true,
        mostrarPerfil: employeeMostrarPerfilMap[emp.id] === true,
        fichajeObligatorio: employeeSinFichajeMap[emp.id] !== true,
        showWhatsapp: employeeShowWhatsappMap[emp.id] === true,
        commissions: employeeCommissionsMap[emp.id] ?? {},
        serviceOverrides: employeeServiceOverridesMap[emp.id] ?? {},
        branchId: emp.branch_id ?? null,
        // El propietario tiene todo permitido: así queda guardado para el resto de las pantallas.
        ...(accessByEmployeeId.get(emp.id)?.role === "admin_general"
          ? { approvalEnabled: true, approvalMode: "auto" as const, canAddTurno: true, canCancelTurno: true, canReprogramar: true, canEditSchedule: true, showWhatsapp: true }
          : {}),
      });
      // Lo visible en la página de reservas se lee aparte: si la base todavía no tiene las columnas, la ficha abre igual.
      void (async () => {
        const { data: fila } = await (supabase as any)
          .from("employees")
          .select(Object.values(COLUMNAS_VISIBILIDAD).join(","))
          .eq("id", emp.id)
          .maybeSingle();
        if (!fila) return;
        const v = Object.fromEntries(
          (Object.keys(COLUMNAS_VISIBILIDAD) as (keyof Visibilidad)[]).map((k) => [k, fila[COLUMNAS_VISIBILIDAD[k]] === true]),
        ) as Visibilidad;
        if (fichaAbiertaRef.current !== emp.id) return;
        visibilidadLeidaRef.current = emp.id;
        setForm((f) => ({ ...f, visible: v }));
      })();
      setDlgTab("perfil");
      // Pestaña "Acceso": precarga el registro vinculado si ya existe
      // (mismo mapeo que editAccessUser, vía loadAccessRecordIntoForm), o
      // arma un formulario en blanco con rol/profesional ya resueltos si
      // todavía no tiene acceso — así Accesos→Editar y Profesionales→Acceso
      // terminan editando el mismo accessForm/accessPermissionsForm.
      const existingAccess = accessByEmployeeId.get(emp.id);
      if (existingAccess) {
        loadAccessRecordIntoForm(existingAccess);
      } else {
        setEditingAccessUserId(null);
        setAccessForm({
          ...EMPTY_ACCESS_FORM,
          role: "profesional",
          job_title: "profesional",
          employee_id: emp.id,
          branch_id: emp.branch_id ?? null,
        });
        setAccessPermissionsForm(DEFAULT_ROLE_PERMISSIONS.profesional);
        setSelectedPermRole("profesional");
      }
      setAccessTouched(false);
      setOpen(true);
    },
    [
      employeeSchedules,
      employeeSpecialDates,
      employeeApprovalEnabledMap,
      employeeApprovalModeMap,
      employeeCanAddTurnoMap,
      employeeCanCancelTurnoMap,
      employeeReprogramarMap,
      employeeCanEditScheduleMap,
      employeeMostrarPerfilMap,
      employeeCommissionsMap,
      employeeServiceOverridesMap,
      accessByEmployeeId,
      userPermissions,
    ],
  );

  // Antes de eliminar un profesional se revisa qué tiene asociado. Eliminarlo borra para siempre
  // sus comisiones, adelantos, liquidaciones y propinas (y las ventas quedan sin su nombre), y la
  // base directamente impide borrar a quien tiene asistencia registrada o turnos futuros. Por eso
  // solo se deja eliminar a quien no tiene nada; en los demás casos se ofrece desactivarlo.
  async function contarAsociados(emp: EmployeeRow) {
    const nowIso = new Date().toISOString();
    const count = async (table: string, col: string, extra?: (q: any) => any) => {
      let q: any = supabase.from(table as any).select("id", { count: "exact", head: true }).eq(col, emp.id);
      if (extra) q = extra(q);
      const { count: c, error } = await q;
      if (error) throw new Error(error.message);
      return (c ?? 0) as number;
    };
    const [futuras, pasados, ventas, comisiones, adelantos, liquidaciones, propinas, asistencia] = await Promise.all([
      count("appointments", "employee_id", (q) => q.gte("starts_at", nowIso).not("status", "in", "(cancelled,blocked)")),
      count("appointments", "employee_id", (q) => q.lt("starts_at", nowIso).not("status", "in", "(cancelled,blocked)")),
      count("payments", "employee_id"),
      count("commission_records", "professional_id"),
      count("professional_advances", "professional_id"),
      count("settlement_runs", "professional_id"),
      count("tip_records", "professional_id"),
      count("attendance_confirmations", "employee_id"),
    ]);
    return { emp, futuras, pasados, ventas, comisiones, adelantos, liquidaciones, propinas, asistencia };
  }

  async function startRemoveEmp(emp: EmployeeRow) {
    setCheckingRemove(true);
    try {
      setRemoveInfo(await contarAsociados(emp));
    } catch {
      toast.error("No se pudo revisar el historial de este profesional. Probá de nuevo.");
    } finally {
      setCheckingRemove(false);
    }
  }

  async function deactivateFromRemove() {
    const info = removeInfo;
    if (!info) return;
    setRemoveInfo(null);
    if (info.emp.is_active !== false) await toggleOnline(info.emp, "apagar");
    if (editingEmp?.id === info.emp.id) setForm((f) => ({ ...f, isActive: false }));
    toast.success("Perfil desactivado. Su historial se conserva.");
  }

  async function doRemoveEmp(target?: EmployeeRow): Promise<boolean> {
    const emp = target ?? confirmDel;
    if (!emp) return false;
    setConfirmDel(null);
    setDeletingId(emp.id);

    // appointments.employee_id es NOT NULL y RESTRICT: no se pueden desvincular
    // los turnos. Acá solo llegan perfiles sin turnos pasados ni futuros reales,
    // así que lo único que puede quedar son turnos CANCELADOS y bloqueos de horas
    // (sin cobros ni historial): se borran junto con el perfil.
    const clearAppts = await supabase
      .from("appointments")
      .delete()
      .eq("employee_id", emp.id)
      .in("status", ["cancelled", "blocked"]);
    if (clearAppts.error) {
      setDeletingId(null);
      console.error("[eliminar perfil] limpiar turnos cancelados:", clearAppts.error);
      toast.error(`No se pudo eliminar el profesional. Probá de nuevo. (${clearAppts.error.message})`);
      return false;
    }

    const { error } = await supabase
      .from("employees")
      .delete()
      .eq("id", emp.id);
    if (error) {
      setDeletingId(null);
      // Backstop por si se agendó un turno FUTURO entre el chequeo y el borrado:
      // nunca mostramos el error técnico de la FK al usuario.
      if (
        error.code === "23503" ||
        /appointments_employee_id_fkey|foreign key/i.test(error.message)
      ) {
        toast.error(
          "No se puede eliminar este profesional porque tiene turnos futuros agendados. Podés marcarlo como inactivo.",
        );
        return false;
      }
      console.error("[eliminar perfil] delete employees:", error);
      toast.error(`No se pudo eliminar el profesional. Probá de nuevo. (${error.message})`);
      return false;
    }
    // Borrado quirúrgico por id en el estado local (sin recargar la página ni
    // re-fetchear toda la lista). Solo desaparece exactamente este profesional.
    setRows((prev) => prev.filter((e) => e.id !== emp.id));
    if (editingEmp?.id === emp.id) {
      setOpen(false);
      setEditingEmp(null);
    }
    setDeletingId(null);
    toast.success("Profesional eliminado.");
    return true;
  }

  function setDay(key: DayKey, patch: Partial<DaySchedule>) {
    setForm((f) => ({
      ...f,
      schedule: { ...f.schedule, [key]: { ...f.schedule[key], ...patch } },
    }));
  }

  function togglePermission(roleId: RolePermissionId, key: PermissionKey) {
    if (roleId === "admin_general") return;
    setRolePermissions((current) => {
      const nextValue = !current[roleId][key];
      const nextRole = { ...current[roleId], [key]: nextValue };

      if (key === "configuracion" && !nextValue) {
        CONFIG_PERMISSION_ITEMS.forEach((item) => {
          nextRole[item.key] = false;
        });
      }

      if (
        CONFIG_PERMISSION_ITEMS.some((item) => item.key === key) &&
        nextValue
      ) {
        nextRole.configuracion = true;
      }

      return { ...current, [roleId]: nextRole };
    });
  }

  // Única puerta de entrada a la Edge Function invite-team-member — crea el
  // acceso, el auth user y dispara el email de invitación (la persona crea
  // su propia contraseña en /set-password). Todo lo que invita pasa por
  // acá: un solo lugar que sabe invitar, nada de lógica duplicada.
  async function inviteTeamMember(
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; passwordApplied?: boolean } | { ok: false; error: string }> {
    const { data, error } = await supabase.functions.invoke(
      "invite-team-member",
      { body: payload },
    );
    if (!error) {
      if (Array.isArray(payload.branch_ids) && payload.business_id && payload.email) {
        const r = await supabase.rpc("team_set_branches_v2" as any, { p_business: payload.business_id, p_email: payload.email, p_branch_ids: payload.branch_ids, p_todas: typeof payload.todas_sucursales === "boolean" ? payload.todas_sucursales : null } as any);
        if (r.error) return { ok: false, error: "Se guardó el acceso, pero no las sucursales: " + r.error.message };
      }
      return { ok: true, passwordApplied: (data as { password_applied?: boolean } | null)?.password_applied === true };
    }

    // El SDK de Supabase tira FunctionsHttpError con error.message SIEMPRE
    // genérico ("Edge Function returned a non-2xx status code") para
    // cualquier respuesta no-2xx — `data` queda null en ese caso (nunca
    // trae el body). El mensaje específico que arma el edge function (ej.
    // "Este correo ya está asociado a otro acceso.") vive en el body crudo
    // de la respuesta, expuesto como error.context (un Response) — hay que
    // leerlo ahí, no asumir que data.error lo tiene.
    let specificErrMsg: string | null = null;
    const context = (error as { context?: unknown }).context;
    if (context && typeof (context as Response).json === "function") {
      try {
        const body = await (context as Response).json();
        specificErrMsg = typeof body?.error === "string" ? body.error : null;
      } catch {
        // body no era JSON válido (o ya se había leído) — cae al fallback genérico
      }
    }
    const rawErrMsg = specificErrMsg ?? error.message ?? null;
    const friendlyErrMsg =
      !rawErrMsg || rawErrMsg.includes("non-2xx status code")
        ? "No se pudo crear el acceso. Revisá si ese correo ya existe o tiene una invitación pendiente."
        : rawErrMsg;
    return { ok: false, error: friendlyErrMsg };
  }

  // Valida y guarda accessForm/accessPermissionsForm contra invite-team-member
  // — el único paso que de verdad "guarda". Tanto el modal de Accesos como la
  // pestaña "Acceso" del profesional llaman a esto; cada uno decide después
  // qué hacer con el éxito (cerrar modal vs. quedarse en la pestaña).
  async function submitAccessForm(): Promise<boolean> {
    setAccessTouched(true);
    const selectedEmployee = rows.find(
      (emp) => emp.id === accessForm.employee_id,
    );
    const fallbackName =
      accessForm.role === "profesional" || selectedEmployee
        ? selectedEmployee?.full_name || selectedEmployee?.name || ""
        : accessForm.name.trim() || ROLE_LABEL_BY_ID[accessForm.role];
    const name = fallbackName.trim();
    const email = accessForm.email.trim();

    // Pasar a Profesional a un integrante existente: necesita su perfil profesional; «Atiende clientes» se activa solo.
    const integrante = editingAccessUserId ? accessUsers.find((u) => u.id === editingAccessUserId) : undefined;
    let fichaProfesional = selectedEmployee;
    if (accessForm.role === "profesional" && !fichaProfesional && integrante && integrante.role !== "profesional") {
      if (!integrante.auth_user_id || !conPerfil.has(integrante.auth_user_id)) {
        toast.error("Este integrante debe crear su perfil profesional para continuar.");
        return false;
      }
      const anterior = perfilAnterior(integrante, rows, accessUsers);
      const de = nombreAcceso(integrante.role, integrante.job_title ?? null) ?? ROLE_LABEL_BY_ID[integrante.role];
      if (!window.confirm(`¿Cambiar el rol de ${integrante.name || "esta persona"} de ${de} a Profesional?\n\nSe activa «También realiza servicios»${anterior ? "" : " (vas a completar su ficha)"} y se le avisa. Su historial no cambia.`)) return false;
      if (!anterior) {
        rolProfesionalPendienteRef.current = { memberId: integrante.id, permissions: { ...accessPermissionsForm } };
        closeAccessModal();
        setOpen(false);
        void abrirAltaDesde(integrante);
        toast.info("Completá su ficha y guardala para terminar el cambio a Profesional.");
        return false;
      }
      fichaProfesional = anterior;
      if (anterior.is_active === false) await toggleOnline(anterior, "encender");
    }
    if (accessForm.role === "profesional" && !fichaProfesional) {
      toast.error("Debés seleccionar un profesional para este acceso.");
      return false;
    }
    // Defensivo: el dropdown/la pestaña de arriba ya excluyen profesionales
    // con acceso, pero si quedó otra pestaña/ventana abierta con datos
    // viejos, esto evita crear un segundo acceso para el mismo profesional.
    const existingAccessForEmployee =
      accessForm.role === "profesional" && fichaProfesional
        ? accessByEmployeeId.get(fichaProfesional.id)
        : undefined;
    if (
      existingAccessForEmployee &&
      existingAccessForEmployee.id !== editingAccessUserId
    ) {
      toast.error("Este profesional ya tiene un acceso vinculado.");
      return false;
    }
    if (!email) {
      toast.error("Ingresá el correo electrónico");
      return false;
    }
    if (!businessId) {
      toast.error("No se pudo determinar el negocio");
      return false;
    }
    // Con el fichaje obligatorio hay que decir qué días y a qué hora trabaja.
    if (jornadaRecepcion && fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title }) && !tieneDiasValidos(jornadaHorario)) {
      toast.error("Con el fichaje obligatorio cargá los días y horarios de trabajo (al menos un día, con inicio y fin).");
      return false;
    }
    // Cambio de rol: se confirma antes de aplicarlo (la persona recibe un aviso).
    const antes = editingAccessUserId ? accessUsers.find((u) => u.id === editingAccessUserId) : undefined;
    if (antes && !(accessForm.role === "profesional" && antes.role !== "profesional" && fichaProfesional && !selectedEmployee) && (antes.role !== accessForm.role || (antes.job_title ?? null) !== (accessForm.job_title ?? null))) {
      const de = nombreAcceso(antes.role, antes.job_title ?? null) ?? ROLE_LABEL_BY_ID[antes.role];
      const a = nombreAcceso(accessForm.role, accessForm.job_title) ?? ROLE_LABEL_BY_ID[accessForm.role];
      if (
        !window.confirm(
          `¿Cambiar el rol de ${antes.name || "esta persona"} de ${de} a ${a}?\n\nSe aplican los permisos que revisaste y se le avisa. Su perfil profesional, reseñas, horarios e historial no cambian.`,
        )
      ) {
        return false;
      }
    }
    const password = accessForm.password;
    if (!editingAccessUserId && password.length < 8) {
      toast.error("La contraseña debe tener al menos 8 caracteres");
      return false;
    }
    if (password && password.length < 8) {
      toast.error("La contraseña debe tener al menos 8 caracteres");
      return false;
    }

    if (accessForm.role !== "admin_general" && sucursalesAsignadas(accessForm).length === 0) {
      toast.error("Asigná al menos una sucursal: sin sucursal la persona no puede entrar a ninguna.");
      return false;
    }
    setSaving(true);
    const result = await inviteTeamMember({
      action: editingAccessUserId ? "update" : "create",
      ...(password ? { password } : {}),
      member_id: editingAccessUserId ?? undefined,
      business_id: businessId,
      email,
      full_name: name,
      role: accessForm.role,
      job_title: accessForm.job_title,
      status:
        editingAccessUserId &&
        accessUsers.find((user) => user.id === editingAccessUserId)?.status ===
          "invited"
          ? "invited"
          : accessForm.status === "inactive"
            ? "suspended"
            : "active",
      professional_id:
        accessForm.role === "profesional"
          ? (fichaProfesional?.id ?? null)
          : (accessForm.employee_id ?? null),
      branch_id: sucursalesAsignadas(accessForm)[0] ?? null,
      branch_ids: accessForm.role === "admin_general" ? undefined : sucursalesAsignadas(accessForm),
      // «Todas las sucursales» solo si el propietario lo marca expresamente (sin marcar = no se cambia).
      todas_sucursales:
        accessForm.role === "admin_general" || accessForm.role === "profesional" ? false : accessForm.todas_sucursales,
      permissions: accessForm.role === "profesional" ? { ...DEFAULT_ROLE_PERMISSIONS.profesional } : accessPermissionsForm,
    });
    setSaving(false);

    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    if (password && !result.passwordApplied) {
      toast.info("Ese mail ya tenía cuenta en Clippr: sigue usando su contraseña de siempre.");
    }
    // La sucursal de un profesional vive en su ficha: se mantiene igual que la del acceso.
    if (accessForm.role === "profesional" && accessForm.branch_id && fichaProfesional?.id && fichaProfesional.branch_id !== accessForm.branch_id) {
      await supabase.from("employees").update({ branch_id: accessForm.branch_id }).eq("id", fichaProfesional.id).eq("business_id", businessId!);
      await load();
    }
    // Jornada de la recepcionista: se enciende o apaga junto con el acceso.
    // Si cambió el mail, se baja la marca del anterior.
    try {
      const previousEmail = editingAccessUserId
        ? accessUsers.find((user) => user.id === editingAccessUserId)?.email
        : null;
      if (previousEmail && jornadaEmailKey(previousEmail) !== jornadaEmailKey(email)) {
        await setJornadaRecepcion(businessId, previousEmail, false);
        await setJornadaHorario(businessId, previousEmail, null);
      }
      if (fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title })) {
        await setJornadaRecepcion(businessId, email, jornadaRecepcion);
        await setJornadaHorario(businessId, email, jornadaRecepcion ? jornadaHorario : null);
      } else if (jornadaMap[jornadaEmailKey(email)]) {
        await setJornadaRecepcion(businessId, email, false);
        await setJornadaHorario(businessId, email, null);
      }
      setJornadaMap(await getJornadaRecepcionMap(businessId));
      setJornadaHorarios((await getJornadaHorarios(businessId)) as Record<string, HorarioSemanal>);
    } catch {
      toast.error("El acceso se guardó, pero no se pudo guardar la opción de jornada. Probá de nuevo.");
    }
    return true;
  }

  // Guardado desde Equipo → Accesos → Nuevo/Editar acceso: igual que
  // siempre, cierra el modal y limpia el form al terminar.
  async function saveAccessUser() {
    const wasEditing = !!editingAccessUserId;
    const savedEmail = accessForm.email.trim().toLowerCase();
    const wantsAtender = atiendeAfterAccessRef.current;
    const ok = await submitAccessForm();
    if (!ok) return;
    toast.success(
      wasEditing ? "Acceso actualizado correctamente" : "Invitación enviada por email",
    );
    atiendeAfterAccessRef.current = false;
    cancelEditAccessUser();
    setAccessModalOpen(false);
    const refreshed = await loadTeamMembers();
    if (wantsAtender && !wasEditing) {
      const created = refreshed?.find((u) => u.email.trim().toLowerCase() === savedEmail);
      if (created) {
        setLinkChoice("new");
        setLinkBarberFor(created);
      }
    }
  }

  // Guardado desde Profesionales → Editar profesional → Acceso: el mismo
  // submitAccessForm, pero la pestaña se queda abierta mostrando el registro
  // recién guardado (en vez de resetear a un form vacío como hace el modal
  // de Accesos) — por eso vuelve a sembrar accessForm con el resultado
  // fresco de loadTeamMembers en lugar de limpiar todo.
  async function saveProfessionalAccessForm() {
    if (!editingEmp) return;
    const wasEditing = !!editingAccessUserId;
    const ok = await submitAccessForm();
    if (!ok) return;
    toast.success(
      wasEditing ? "Acceso actualizado correctamente" : "Invitación enviada por email",
    );
    setAccessTouched(false);
    const refreshed = await loadTeamMembers();
    const linked = refreshed?.find((u) => u.employee_id === editingEmp.id);
    if (linked) loadAccessRecordIntoForm(linked);
  }

  // Mapea un AccessUser existente a accessForm/accessPermissionsForm/
  // editingAccessUserId — usado tanto por editAccessUser (Accesos) como por
  // handleEditPro y saveProfessionalAccessForm (pestaña del profesional),
  // así los tres quedan viendo y editando el mismo registro de la misma forma.
  function loadAccessRecordIntoForm(user: AccessUser) {
    setAvisoSinPerfil(false);
    setEditingAccessUserId(user.id);
    setJornadaRecepcionForm(jornadaMap[jornadaEmailKey(user.email)] === true);
    setJornadaHorarioForm(jornadaHorarios[jornadaEmailKey(user.email)] ?? JSON.parse(JSON.stringify(DEFAULT_SCHEDULE)));
    setAccessForm({
      name: user.name,
      password: "",
      email: user.email,
      role: user.role,
      status: user.status === "suspended" ? "inactive" : "active",
      employee_id: user.employee_id ?? null,
      branch_id: user.branch_id ?? null,
      branch_ids: user.branch_ids ?? (user.branch_id ? [user.branch_id] : []),
      todas_sucursales: user.todas_sucursales === true,
      job_title: user.job_title ?? null,
    });
    setAccessPermissionsForm(
      userPermissions[user.id] ?? DEFAULT_ROLE_PERMISSIONS[user.role],
    );
    setSelectedPermRole(user.role);
  }

  function editAccessUser(user: AccessUser) {
    // Un socio no edita a ningún socio (ni a sí mismo): solo el propietario. Sí puede editar encargados, recepción y profesionales.
    if (user.role === "socio" && !esPropietarioActual) {
      toast.info("Solo el propietario puede modificar a un socio.");
      return;
    }
    loadAccessRecordIntoForm(user);
    setSelectedAccessUserId(user.id);
    setAccessTouched(false);
    setAccessModalOpen(true);
  }

  function cancelEditAccessUser() {
    setEditingAccessUserId(null);
    setJornadaRecepcionForm(false);
    setAccessForm(EMPTY_ACCESS_FORM);
    setAccessPermissionsForm(DEFAULT_ROLE_PERMISSIONS.profesional);
    setAccessTouched(false);
  }

  function openNewAccessModal() {
    cancelEditAccessUser();
    setAccessModalOpen(true);
  }

  function closeAccessModal() {
    atiendeAfterAccessRef.current = false;
    setAccessModalOpen(false);
    cancelEditAccessUser();
  }

  // Turnos futuros de una persona en todo el negocio: su ficha y, si tiene, sus perfiles de otras sucursales.
  async function turnosDePersona(persona: AccessUser): Promise<TurnoFuturo[]> {
    if (!businessId) return [];
    const fichas = new Set(persona.employee_id ? [persona.employee_id] : []);
    if (persona.auth_user_id) {
      const { data, error } = await supabase.from("employees").select("id").eq("business_id", businessId).eq("user_id", persona.auth_user_id);
      if (error) throw new Error(error.message);
      for (const f of data ?? []) fichas.add(f.id as string);
    }
    return turnosFuturosDe(businessId, [...fichas]);
  }

  async function removeAccessUser(id: string, profileDeleted = false) {
    if (!businessId) return;
    if (id === principalAdminId) {
      setPendingDeleteUser(null);
      return toast.error("El administrador principal no se puede eliminar.");
    }

    setDeletingAccess(true);
    const { data, error } = await supabase.functions.invoke(
      "invite-team-member",
      {
        body: {
          action: "delete",
          business_id: businessId,
          member_id: id,
        },
      },
    );
    setDeletingAccess(false);
    setPendingDeleteUser(null);

    const errMsg =
      error?.message ?? (data as { error?: string } | null)?.error ?? null;
    if (errMsg) return toast.error("Error eliminando acceso: " + errMsg);

    const removed = accessUsers.find((u) => u.id === id);
    if (selectedAccessUserId === id) setSelectedAccessUserId("");
    if (editingAccessUserId === id) closeAccessModal();
    if (removed?.employee_id && editingEmp?.id === removed.employee_id) {
      setOpen(false);
      setEditingEmp(null);
    }
    // Si la persona tiene ficha de profesional: sin historial se elimina sola; con turnos futuros se avisa; con historial se conserva.
    let mensaje = profileDeleted
      ? "Perfil y acceso eliminados."
      : removed?.employee_id
        ? "Acceso quitado. El barbero y su historial se conservan."
        : "Acceso quitado";
    let aviso = false;
    let eliminada = false;
    const ficha = !profileDeleted && removed?.employee_id ? rows.find((e) => e.id === removed.employee_id) : undefined;
    if (ficha) {
      try {
        const c = await contarAsociados(ficha);
        const conHistorial = c.pasados + c.ventas + c.comisiones + c.adelantos + c.liquidaciones + c.propinas + c.asistencia > 0;
        if (c.futuras > 0) {
          mensaje = `Acceso quitado. El profesional tiene ${c.futuras} ${c.futuras === 1 ? "turno futuro" : "turnos futuros"}: cuando no tenga más, vas a poder eliminar su perfil.`;
          aviso = true;
        } else if (!conHistorial) {
          if (await doRemoveEmp(ficha)) {
            mensaje = "Acceso quitado y perfil eliminado.";
            eliminada = true;
          }
        }
      } catch {
        /* si no se puede revisar, queda como estaba: la ficha se conserva */
      }
      // La ficha que se conserva deja de aceptar reservas en línea (igual que cuando la persona se desvincula sola).
      if (!eliminada && ficha.is_active !== false) await toggleOnline(ficha, "apagar");
    }
    if (aviso) toast.info(mensaje, { duration: 8000 });
    else toast.success(mensaje);
    await loadTeamMembers();
  }

  // Reenvía la invitación a un acceso todavía "Pendiente" (nunca activó su
  // cuenta) — mismo integrante, mismo negocio, mismos permisos: no crea ni
  // duplica nada, solo dispara un nuevo email de Supabase (ver acción
  // "resend" en la función invite-team-member).
  async function resendAccessInvite(id: string) {
    if (!businessId) return;
    setResendingAccessId(id);
    const { data, error } = await supabase.functions.invoke("invite-team-member", {
      body: {
        action: "resend",
        business_id: businessId,
        member_id: id,
      },
    });
    setResendingAccessId(null);

    const errMsg =
      error?.message ?? (data as { error?: string } | null)?.error ?? null;
    if (errMsg) return toast.error(errMsg);

    toast.success("Invitación reenviada");
  }

  // Admin principal = el admin_general más antiguo del negocio (no se puede eliminar).
  const principalAdminId = (() => {
    const admins = accessUsers
      .filter((u) => u.role === "admin_general")
      .slice()
      .sort((a, b) =>
        String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
      );
    return admins[0]?.id ?? null;
  })();

  // El principal siempre primero — sort estable, así que el resto conserva
  // el orden por created_at que ya trae accessUsers.
  const sortedAccessUsers = [...accessUsers].sort((a, b) => {
    if (a.id === principalAdminId) return -1;
    if (b.id === principalAdminId) return 1;
    return 0;
  });

  const principalEmployeeId = accessUsers.find((u) => u.id === principalAdminId)?.employee_id ?? null;
  const principalAuthId = accessUsers.find((u) => u.id === principalAdminId)?.auth_user_id ?? null;
  // En otra sucursal el propietario puede tener su propio perfil (employees.user_id): ese es su tarjeta allí.
  const principalBarberRow = principalEmployeeId
    ? (rows.find((e) => e.id === principalEmployeeId) ?? (principalAuthId ? rows.find((e) => e.user_id === principalAuthId) : null) ?? null)
    : null;

  function invitarProfesional(emp: EmployeeRow) {
    setInvitando({ pedido: { rol: "profesional", profesionalId: emp.id, nombre: emp.full_name || emp.name || null, sucursal: emp.branch_id ?? activeBranchId ?? null } });
  }

  function renderBarberCard(emp: EmployeeRow) {
    const user = accessByEmployeeId.get(emp.id);
    return (
      <ProfessionalCard
        key={emp.id}
        emp={emp}
        deleting={deletingId === emp.id}
        online={recibeReservas(emp)}
        onEdit={handleEditPro}
        onToggleOnline={(e) => void toggleOnline(e)}
        access={user ? accessInfoFor(user, true) : null}
        onInvite={(p) => invitarProfesional(p)}
      />
    );
  }

  // Vincula (o con employeeId = null, desvincula) el acceso de un administrador/recepcionista
  // con un barbero. Usa la misma Edge Function de siempre: solo cambia professional_id y
  // reenvía el resto del acceso tal cual está.
  async function linkAccessToBarber(
    user: AccessUser,
    employeeId: string | null,
    rolNuevo?: { role: AccessUser["role"]; job_title: string | null; permissions: Record<string, boolean> },
  ): Promise<boolean> {
    if (!businessId) return false;
    setLinkSaving(true);
    setAtiendeOverride((m) => ({ ...m, [user.id]: employeeId !== null }));
    const clearOverride = () =>
      setAtiendeOverride((m) => {
        const { [user.id]: _drop, ...rest } = m;
        return rest;
      });
    const result = await inviteTeamMember({
      action: "update",
      member_id: user.id,
      business_id: businessId,
      email: user.email,
      full_name: user.name,
      role: rolNuevo?.role ?? user.role,
      ...(rolNuevo ? { job_title: rolNuevo.job_title } : {}),
      status: user.status === "invited" ? "invited" : user.status === "suspended" ? "suspended" : "active",
      professional_id: employeeId,
      branch_id: user.branch_id ?? null,
      permissions: rolNuevo?.permissions ?? userPermissions[user.id] ?? DEFAULT_ROLE_PERMISSIONS[user.role],
    });
    setLinkSaving(false);
    if (!result.ok) {
      clearOverride();
      toast.error(result.error);
      return false;
    }
    await loadTeamMembers();
    clearOverride();
    // Si es el usuario actual, se refresca su perfil para que aparezca/desaparezca "Profesionales".
    window.dispatchEvent(new Event("clippr:profile-link-updated"));
    toast.success(employeeId ? "Listo: ahora también realiza servicios." : "Dejó de realizar servicios. Su perfil se conserva.");
    return true;
  }

  // Abre el alta del profesional con lo que la persona ya cargó en su propio perfil (nombre, foto, nacionalidad y
  // experiencia): el propietario solo completa servicios, horarios y comisiones.
  async function abrirAltaDesde(user: AccessUser) {
    linkAfterCreateRef.current = user.id;
    openNew();
    const own = user.name && user.name !== ROLE_LABEL_BY_ID[user.role] ? user.name : "";
    if (own) setForm((f) => ({ ...f, fullName: own }));
    if (!businessId || !user.auth_user_id) return;
    const { data } = await (supabase as any).rpc("perfil_de_integrante", { p_business: businessId, p_auth_user: user.auth_user_id });
    const perfil = data as { full_name?: string | null; avatar_url?: string | null; nationality?: string | null; experience_since?: string | null } | null;
    if (!perfil) return;
    setForm((f) => ({
      ...f,
      fullName: perfil.full_name?.trim() || f.fullName,
      avatarUrl: perfil.avatar_url || f.avatarUrl,
      nationality: perfil.nationality || f.nationality,
      experienceSince: perfil.experience_since || f.experienceSince,
    }));
  }

  function startNewBarberFor(user: AccessUser) {
    // Perfil nuevo: se abre el alta del barbero y, al guardarlo, se vincula solo.
    void abrirAltaDesde(user);
  }

  function answerAtiende(yes: boolean) {
    const user = askAtiendeFor;
    setAskAtiendeFor(null);
    if (!user || !yes) return;
    startNewBarberFor(user);
  }

  async function confirmLinkBarber() {
    const user = linkBarberFor;
    if (!user) return;
    if (linkChoice === "new") {
      // Perfil nuevo: se abre el alta del barbero y, al guardarlo, se vincula solo.
      setLinkBarberFor(null);
      void abrirAltaDesde(user);
      return;
    }
    const ok = await linkAccessToBarber(user, linkChoice);
    if (ok) setLinkBarberFor(null);
  }

  // Aceptar una solicitud de unirse: abre el alta de barbero con los datos del perfil y su correo ya cargados.
  async function acceptJoinRequest(req: JoinRequest) {
    const { data: email, error } = await (supabase as any).rpc("join_request_email", { p_id: req.id });
    if (error || !email) return toast.error("No se pudo abrir la solicitud");
    joinAfterCreateRef.current = req.id;
    openNew();
    setForm((f) => ({
      ...f,
      fullName: req.full_name,
      avatarUrl: req.avatar_url ?? "",
      birthDate: req.birth_date ?? "",
      nationality: req.nationality ?? "",
      experienceSince: req.experience_since ?? "",
      description: req.bio ?? "",
      phone: req.whatsapp ?? "",
      email: email as string,
    }));
    setNewPersonAccess("profesional");
    setEditingAccessUserId(null);
    setAccessForm({ ...EMPTY_ACCESS_FORM, role: "profesional", job_title: "profesional", email: email as string, name: req.full_name, branch_id: activeBranchId ?? null });
    setAccessPermissionsForm(DEFAULT_ROLE_PERMISSIONS.profesional);
    setSelectedPermRole("profesional");
    setAccessTouched(false);
  }

  // Desvincular a un barbero que vino por la bolsa de trabajo: se corta su acceso y se oculta de la agenda y de
  // las reservas. Su historial queda intacto y su perfil y reseñas siguen siendo suyos. Nunca borra su cuenta.
  async function unlinkProfessional(emp: EmployeeRow) {
    if (!businessId) return;
    if (!window.confirm(`¿Desvincular a ${emp.full_name || "esta persona"}? Deja de ver el negocio. Su historial queda guardado y su perfil sigue siendo suyo.`)) return;
    const { error } = await (supabase as any).rpc("unlink_join_request", { p_employee: emp.id });
    if (error) return toast.error("No se pudo desvincular");
    const member = accessByEmployeeId.get(emp.id);
    if (member) {
      await inviteTeamMember({
        action: "update",
        member_id: member.id,
        business_id: businessId,
        email: member.email,
        full_name: member.name,
        role: member.role,
        status: "suspended",
        professional_id: emp.id,
        branch_id: member.branch_id ?? null,
        permissions: userPermissions[member.id] ?? DEFAULT_ROLE_PERMISSIONS[member.role],
      });
    }
    await supabase.from("employees").update({ is_active: false }).eq("id", emp.id);
    setOpen(false);
    toast.success("Profesional desvinculado.");
    await load();
    await loadTeamMembers();
  }

  // Si llegó desde la Bolsa de trabajo con "Aceptar", abre el alta de barbero con los datos de esa persona.
  useEffect(() => {
    if (loading || !businessId) return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem("clippr:accept-join");
      if (raw) sessionStorage.removeItem("clippr:accept-join");
    } catch {
      raw = null;
    }
    if (raw) {
      try {
        void acceptJoinRequest(JSON.parse(raw) as JoinRequest);
      } catch {
        /* sin datos válidos */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, businessId]);

  // Etiqueta de acceso de una persona para la lista unificada.
  function accessInfoFor(user: AccessUser, linkedEmployee: boolean): PersonAccessInfo {
    const isPrincipal = user.id === principalAdminId;
    const expired = isInviteExpired(user);
    // Creó su perfil profesional pero todavía no atiende clientes: el propietario decide si lo autoriza («También realiza servicios» en Editar).
    const pideAtender = user.status === "active" && !linkedEmployee && !!user.auth_user_id && conPerfil.has(user.auth_user_id) && !atiende(user, rows);
    // El propietario principal ya se identifica con su rol: no lleva otra etiqueta.
    const badge = pideAtender
      ? { label: "Tiene perfil profesional · podés activar «También realiza servicios»", cls: "bg-violet-500/10 text-violet-200 ring-violet-400/25" }
      : isPrincipal
      ? null
      : user.status === "active"
        ? { label: "Acceso activo", cls: "bg-emerald-500/10 text-emerald-300 ring-emerald-400/20" }
        : user.status === "invited"
          ? expired
            ? { label: "Invitación vencida", cls: "bg-amber-500/10 text-amber-300 ring-amber-400/20" }
            : { label: "Invitación enviada", cls: "bg-cyan-500/10 text-cyan-300 ring-cyan-400/20" }
          : user.status === "suspended"
            ? { label: "Acceso suspendido", cls: "bg-white/[0.05] text-muted-foreground ring-white/15" }
            : null;
    return {
      roleLabel: ROLE_LABEL_BY_ID[user.role],
      puesto: nombrePuesto(user.job_title ?? null),
      rolNombre: nombreAcceso(user.role, user.job_title) ?? ROLE_LABEL_BY_ID[user.role],
      badge,
      email: user.email,
      expired,
      resending: resendingAccessId === user.id,
      onResend: () => resendAccessInvite(user.id),
    };
  }

  // Encender: recupera su perfil anterior o pide elegir / crear uno. Apagar: oculta el perfil sin borrar nada.
  async function cambiarAtiende(user: AccessUser) {
    if (linkSaving) return;
    if (!atiende(user, rows)) {
      const anterior = perfilAnterior(user, rows, accessUsers);
      if (!anterior) {
        const libre = rows.some((emp) => !accessByEmployeeId.has(emp.id) && !esPerfilApagado(emp, accessUsers));
        if (!libre) return startNewBarberFor(user);
        setLinkChoice("new");
        setLinkBarberFor(user);
        return;
      }
      if (await linkAccessToBarber(user, anterior.id)) {
        if (anterior.is_active === false) await toggleOnline(anterior, "encender");
        await load();
      }
      return;
    }
    const ficha = rows.find((emp) => emp.id === user.employee_id);
    if (!ficha) return;
    if (!window.confirm(`¿${user.name || "Esta persona"} deja de realizar servicios? No aparecerá en la Agenda ni en las reservas. Su historial y sus reseñas se conservan.`)) return;
    if (!(await linkAccessToBarber(user, null))) return;
    if (ficha.is_active !== false) await toggleOnline(ficha, "apagar");
    if (user.auth_user_id) {
      const { error } = await supabase.from("employees").update({ user_id: user.auth_user_id }).eq("id", ficha.id);
      if (error) toast.error("No se pudo guardar el vínculo con su perfil");
    }
    await load();
  }

  function toggleUserPermission(userId: string, key: PermissionKey) {
    const user = accessUsers.find((item) => item.id === userId);
    if (!user) return;

    setUserPermissions((current) => {
      const base = current[userId] ?? DEFAULT_ROLE_PERMISSIONS[user.role];
      const nextValue = !base[key];
      const nextUser = { ...base, [key]: nextValue };

      if (key === "configuracion" && !nextValue) {
        CONFIG_PERMISSION_ITEMS.forEach((item) => {
          nextUser[item.key] = false;
        });
      }

      if (
        CONFIG_PERMISSION_ITEMS.some((item) => item.key === key) &&
        nextValue
      ) {
        nextUser.configuracion = true;
      }

      return { ...current, [userId]: nextUser };
    });
  }

  function getRecommendedPermissionKeys(role: RolePermissionId) {
    return VISIBLE_MAIN_PERMISSION_ITEMS.map((i) => i.key).filter(
      (key) => DEFAULT_ROLE_PERMISSIONS[role][key],
    );
  }

  function getAdditionalPermissionKeys(role: RolePermissionId) {
    return VISIBLE_MAIN_PERMISSION_ITEMS.map((i) => i.key).filter(
      (key) => !DEFAULT_ROLE_PERMISSIONS[role][key],
    );
  }

  function getPermissionItem(key: PermissionKey) {
    return (
      MAIN_PERMISSION_ITEMS.find((item) => item.key === key) ??
      CONFIG_PERMISSION_ITEMS.find((item) => item.key === key)
    );
  }

  function toggleAccessFormPermission(key: PermissionKey) {
    setAccessPermissionsForm((current) => {
      const next = { ...current, [key]: !current[key] };
      // "Configuración" es un único permiso que habilita/inhabilita todas las
      // subsecciones internas (Branding, Horarios, Equipo, Servicios, Catálogo,
      // Caja, Señas) de una vez.
      if (key === "configuracion") {
        const v = next.configuracion;
        CONFIG_SUB_KEYS.forEach((sub) => {
          next[sub] = v;
        });
      }
      return next;
    });
  }

  function resetSelectedAccessPermissions() {
    if (!selectedAccessUser) return;
    setUserPermissions((current) => ({
      ...current,
      [selectedAccessUser.id]: {
        ...DEFAULT_ROLE_PERMISSIONS[selectedAccessUser.role],
      },
    }));
    toast.success("Permisos recomendados restablecidos");
  }

  const selectedRole =
    ROLE_PERMISSION_OPTIONS.find((role) => role.id === selectedPermRole) ??
    ROLE_PERMISSION_OPTIONS[0];
  const selectedRoleUsers = accessUsers.filter(
    (user) => user.role === selectedPermRole,
  );
  const selectedAccessUser =
    selectedRoleUsers.find((user) => user.id === selectedAccessUserId) ??
    selectedRoleUsers[0] ??
    null;
  const selectedUserPermissions = selectedAccessUser
    ? (userPermissions[selectedAccessUser.id] ??
      DEFAULT_ROLE_PERMISSIONS[selectedAccessUser.role])
    : null;
  const selectedPermissions =
    individualPermMode && selectedUserPermissions
      ? selectedUserPermissions
      : selectedPermRole === "admin_general"
        ? allOnPermissions()
        : rolePermissions[selectedPermRole];
  const selectedRoleLocked = selectedAccessUser?.role === "admin_general";
  const currentPanelTitle =
    individualPermMode && selectedAccessUser
      ? `${selectedAccessUser.name} · ${ROLE_LABEL_BY_ID[selectedAccessUser.role]}`
      : selectedRole.label;
  const accessRoleOption =
    ROLE_PERMISSION_OPTIONS.find((role) => role.id === accessForm.role) ??
    ROLE_PERMISSION_OPTIONS[0];
  // "Puede acceder" en vivo, según los permisos realmente tildados en
  // accessPermissionsForm (no el default fijo del rol) — así, al
  // personalizar permisos, el módulo aparece/desaparece de esta lista al
  // toque, en vez de mostrar siempre el mismo resumen del rol.
  const liveAccessLabels = VISIBLE_MAIN_PERMISSION_ITEMS.filter(
    (item) => accessPermissionsForm[item.key],
  ).map((item) => item.label);

  // Núcleo del formulario de un acceso: Estado, Correo, aviso de invitación
  // y Permisos incluidos/Personalizar — todo contra accessForm/
  // accessPermissionsForm. Lo renderizan tanto Equipo → Accesos (con Rol y
  // Profesional puestos alrededor) como Profesionales → Editar profesional →
  // Acceso (con rol y profesional ya resueltos, sin esos selectores): un
  // solo formulario, dos lugares que lo muestran.

  const PERMISSION_ICONS: Partial<Record<PermissionKey, React.ComponentType<{ className?: string }>>> = {
    dashboard: LayoutDashboard,
    agenda: CalendarDays,
    caja_cobro: Wallet,
    clientes: Users,
    configuracion: Settings,
    asesor_ia: Brain,
  };

  function renderAccessFormCore(opts?: { emailAction?: React.ReactNode }) {
    // «Atiende clientes»: solo para Propietario, Socio, Encargado y Recepcionista. El rol Profesional siempre atiende.
    const personaEditada = editingAccessUserId ? accessUsers.find((u) => u.id === editingAccessUserId) : undefined;
    const atiendeEditado = personaEditada && personaEditada.role !== "profesional" ? personaEditada : null;
    if (editingAccessUserId) {
      // Integrante existente: solo lo que decide el negocio. Nombre, correo y contraseña son de cada persona
      // (los edita desde su cuenta): acá el correo es solo informativo.
      const rotulo = "mb-1 px-1 text-xs font-semibold uppercase tracking-wider text-white/55";
      const fila = "flex items-center gap-3 border-t border-white/10 py-2.5 first:border-t-0";
      // Roles que puede asignar quien edita: el Propietario nunca; Socio solo el propietario; nadie se cambia a sí mismo.
      const esSocioActual = perfilAuth?.role === "socio";
      const esUnoMismo = !!personaEditada?.auth_user_id && personaEditada.auth_user_id === authUser?.id;
      // Profesional: necesita su perfil profesional (lo crea cada persona desde Mi perfil).
      const tienePerfilProfesional = !!personaEditada?.auth_user_id && conPerfil.has(personaEditada.auth_user_id);
      const opcionesRol = [
        ...(esPropietarioActual ? [{ id: "socio", nombre: "Socio", rol: "socio", puesto: null }] : []),
        { id: "encargado", nombre: "Encargado", rol: "admin_local", puesto: "encargado" },
        { id: "recepcionista", nombre: "Recepcionista", rol: "admin_local", puesto: "recepcionista" },
        { id: "profesional", nombre: "Profesional", rol: "profesional", puesto: "profesional" },
      ] as const;
      const rolActualId =
        accessForm.role === "socio"
          ? "socio"
          : accessForm.role === "profesional"
            ? "profesional"
            : puestoDe({ role: accessForm.role, job_title: accessForm.job_title }) === "encargado"
              ? "encargado"
              : "recepcionista";
      const claveRol: RolePermissionId = accessForm.role === "admin_local" && accessForm.job_title === "recepcionista" ? "recepcionista" : accessForm.role;
      const motivoSinCambio = esUnoMismo
        ? "No podés cambiar tu propio rol ni tus permisos."
        : accessForm.role === "admin_general"
          ? "El rol Propietario está protegido."
          : personaEditada?.role === "socio" && !esPropietarioActual
            ? "Solo el propietario puede modificar a un socio."
            : !esPropietarioActual && !esSocioActual
              ? "Solo el propietario o un socio pueden cambiar el rol."
              : null;
      const rolEditable = motivoSinCambio === null;
      const rolCambiado = !!personaEditada && (personaEditada.role !== accessForm.role || (personaEditada.job_title ?? null) !== (accessForm.job_title ?? null));
      const atiendeActivo = atiendeEditado ? (atiendeOverride[atiendeEditado.id] ?? atiende(atiendeEditado, rows)) : false;
      const colorPermiso: Record<string, string> = { dashboard: "text-violet-300", agenda: "text-sky-300", caja_cobro: "text-emerald-300", clientes: "text-cyan-300", configuracion: "text-slate-300", asesor_ia: "text-fuchsia-300" };
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-2 px-1 text-sm text-white/65">
            <Mail className="h-4 w-4 shrink-0 text-sky-300" />
            <span className="min-w-0 flex-1 truncate">{accessForm.email || "Sin correo"}</span>
            {opts?.emailAction}
          </div>

          <section>
            <div className={rotulo}>Rol en el negocio</div>
            {rolEditable ? (
              <SelectClippr
                ariaLabel="Rol en el negocio"
                opciones={opcionesRol.map((o) => ({ id: o.id, label: o.nombre }))}
                valor={rolActualId}
                onChange={(id) => {
                  const o = opcionesRol.find((x) => x.id === id)!;
                  if (o.id === "profesional" && !tienePerfilProfesional && accessForm.role !== "profesional") {
                    setAvisoSinPerfil(true);
                    return;
                  }
                  setAvisoSinPerfil(false);
                  const clave: RolePermissionId = o.id === "recepcionista" ? "recepcionista" : (o.rol as RolePermissionId);
                  setAccessForm((f) => ({ ...f, role: o.rol as typeof f.role, job_title: o.puesto as typeof f.job_title }));
                  // Cada rol arranca con sus permisos habituales; no se guarda hasta tocar «Guardar cambios».
                  setAccessPermissionsForm({ ...DEFAULT_ROLE_PERMISSIONS[clave] });
                }}
              />
            ) : (
              <div className="flex h-12 items-center rounded-2xl border border-white/10 bg-black/20 px-4 text-base font-semibold text-white/80">
                {nombreAcceso(accessForm.role, accessForm.job_title) ?? ROLE_LABEL_BY_ID[accessForm.role]}
              </div>
            )}
            {motivoSinCambio ? (
              <p className="mt-1.5 flex items-center gap-1 px-1 text-sm text-white/55">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden /> {motivoSinCambio}
              </p>
            ) : rolCambiado ? (
              <p className="mt-1.5 flex items-center gap-1 px-1 text-sm text-amber-200/90">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden /> Se cargaron los permisos de este rol: revisalos antes de guardar.
              </p>
            ) : null}
            {avisoSinPerfil ? (
              <p className="mt-1.5 flex items-center gap-1 px-1 text-sm text-amber-200/90">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden /> Este integrante debe crear su perfil profesional para continuar.
              </p>
            ) : null}
          </section>

          {accessForm.role === "socio" && sucursalesActivas.length > 1 ? (
          <section>
            <div className={rotulo}>Sucursales asignadas</div>
            <SucursalesAsignadasCampo sucursales={sucursalesActivas} elegidas={sucursalesAsignadas(accessForm)} todas={accessForm.todas_sucursales === true} onChange={(ids, todas) => setAccessForm((f) => ({ ...f, branch_ids: ids, branch_id: ids[0] ?? null, todas_sucursales: todas }))} />
          </section>
          ) : null}

          {atiendeEditado || fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title }) ? (
          <section>
            <div className={rotulo}>Configuración laboral</div>
            {atiendeEditado ? (
              <div className={fila}>
                <UserCheck className="h-5 w-5 shrink-0 text-emerald-300" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold leading-tight">También realiza servicios</div>
                  <div className="text-sm text-white/55">{atiendeActivo ? "Tiene su perfil profesional en esta misma cuenta." : "Suma un perfil profesional a su misma cuenta."}</div>
                </div>
                <Toggle
                  on={atiendeActivo}
                  ariaLabel="También realiza servicios"
                  onChange={() => {
                    // Encender por primera vez: se ofrece completar su perfil y sus horarios. Si ya lo tuvo, se recupera.
                    if (!atiendeActivo && !perfilAnterior(atiendeEditado, rows, accessUsers)) return setOfrecerPerfil(atiendeEditado);
                    // La ventana se cierra primero: el cambio puede pedir una confirmación.
                    closeAccessModal();
                    setOpen(false);
                    void cambiarAtiende(atiendeEditado);
                  }}
                />
              </div>
            ) : null}
            {fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title }) && (
              <div className={fila}>
                <CalendarPlus className="h-5 w-5 shrink-0 text-sky-300" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold leading-tight">Fichar entrada y salida</div>
                  <div className="text-sm text-white/55">Debe registrar su entrada y salida.</div>
                </div>
                <Toggle on={jornadaRecepcion} onChange={setJornadaRecepcionForm} />
              </div>
            )}
            {fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title }) && jornadaRecepcion ? (
              <div className="border-t border-white/10 pt-3">
                <p className="mb-2 px-1 text-sm text-white/60">Indicá los días y horarios en que debe fichar.</p>
                <HorariosSemanales value={jornadaHorario} onChange={setJornadaHorarioForm} conDescanso={false} />
              </div>
            ) : null}
          </section>
          ) : null}

          {/* El rol Profesional no tiene permisos administrativos: usa Mi Panel y su perfil. */}
          {accessForm.role !== "admin_general" && accessForm.role !== "profesional" && (
            <section>
              <div className="mb-1 flex items-center justify-between px-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/55">Permisos</div>
                <button
                  type="button"
                  disabled={!rolEditable}
                  onClick={() => setAccessPermissionsForm({ ...DEFAULT_ROLE_PERMISSIONS[claveRol] })}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-violet-300 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restaurar permisos del rol
                </button>
              </div>
              <p className="mb-1 px-1 text-sm text-white/50">
                Accesos a las secciones del negocio.
              </p>
              {[...getRecommendedPermissionKeys(accessForm.role), ...getAdditionalPermissionKeys(accessForm.role)].map((key) => {
                const item = getPermissionItem(key);
                if (!item) return null;
                const Icono = PERMISSION_ICONS[key] ?? ShieldCheck;
                return (
                  <div key={key} className={cn(fila, "min-h-[44px] py-2")}>
                    <Icono className={cn("h-5 w-5 shrink-0", colorPermiso[key] ?? "text-violet-300")} />
                    <span className="min-w-0 flex-1 text-base font-semibold">{item.label}</span>
                    <div className={rolEditable ? undefined : "pointer-events-none opacity-40"} aria-disabled={!rolEditable}>
                      <Toggle on={Boolean(accessPermissionsForm[key])} onChange={() => toggleAccessFormPermission(key)} />
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      );
    }
    return (
      <>
        {atiendeEditado ? (
          <DlgSection title="También realiza servicios" icon={UserCheck} tone="emerald">
            <PermissionToggleRow
              icon={UserCheck}
              tone="emerald"
              title="También realiza servicios"
              description="Habilita su perfil profesional, agenda, servicios y reseñas."
              on={atiendeOverride[atiendeEditado.id] ?? atiende(atiendeEditado, rows)}
              onChange={() => {
                // La ventana se cierra primero: el cambio puede abrir el alta o la vinculación de un perfil.
                closeAccessModal();
                setOpen(false);
                void cambiarAtiende(atiendeEditado);
              }}
            />
          </DlgSection>
        ) : null}
        <DlgSection title="Puesto de trabajo" icon={UserPlus} tone="violet">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Puesto de trabajo">
            {[{ id: null, nombre: "Sin asignar" }, ...PUESTOS].map((p) => {
              const activo = accessForm.job_title === p.id;
              return (
                <button
                  key={p.nombre}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => setAccessForm((f) => ({ ...f, job_title: p.id }))}
                  className={cn(
                    "h-10 rounded-full px-4 text-sm font-semibold ring-1",
                    activo ? "bg-violet-600 text-white ring-violet-400/60" : "bg-white/[0.04] text-white/70 ring-white/10",
                  )}
                >
                  {p.nombre}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-white/55">Es informativo: los permisos se definen aparte.</p>
          {fichaConUsuario({ role: accessForm.role, job_title: accessForm.job_title }) && (
            <PermissionToggleRow
              icon={CalendarPlus}
              title="Registrar su jornada"
              description="Inicia y cierra su día desde su Inicio."
              on={jornadaRecepcion}
              onChange={setJornadaRecepcionForm}
            />
          )}
        </DlgSection>
        <DlgSection title="Datos del acceso" icon={Mail} tone="sky">
          <Field label="Correo" icon={Mail}>
            <div className="flex items-center gap-2">
              <input
                type="email"
                autoComplete="off"
                name="clippr-access-email"
                value={accessForm.email}
                onChange={(e) => setAccessForm((f) => ({ ...f, email: e.target.value }))}
                className={cn(inputCls, "min-w-0 flex-1", accessTouched && !accessForm.email.trim() && "!border-red-500/70")}
                placeholder="ejemplo@correo.com"
              />
              {opts?.emailAction}
            </div>
            {accessTouched && !accessForm.email.trim() && <div className="mt-1 text-sm text-red-400">Campo requerido</div>}
          </Field>
          {!(joinAfterCreateRef.current && !editingAccessUserId) && (
          <Field label={editingAccessUserId ? "Nueva contraseña" : "Contraseña"} icon={KeyRound}>
            <div className="flex items-center gap-2">
              <input
                type={showAccessPassword ? "text" : "password"}
                autoComplete="new-password"
                name="clippr-access-password"
                value={accessForm.password}
                onChange={(e) => setAccessForm((f) => ({ ...f, password: e.target.value }))}
                className={cn(inputCls, "min-w-0 flex-1", accessTouched && !editingAccessUserId && accessForm.password.length < 8 && "!border-red-500/70")}
                placeholder={editingAccessUserId ? "Dejala vacía para no cambiarla" : "Mínimo 8 caracteres"}
              />
              <button
                type="button"
                onClick={() => setShowAccessPassword((v) => !v)}
                aria-label={showAccessPassword ? "Ocultar contraseña" : "Ver contraseña"}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-white/10 bg-black/30 text-violet-300"
              >
                {showAccessPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                const bytes = crypto.getRandomValues(new Uint32Array(10));
                const pwd = Array.from(bytes, (n) => chars[n % chars.length]).join("");
                setAccessForm((f) => ({ ...f, password: pwd }));
                setShowAccessPassword(true);
              }}
              className="mt-2 h-10 rounded-full bg-violet-500/15 px-4 text-sm font-semibold text-violet-100 ring-1 ring-violet-400/40"
            >
              Generar contraseña
            </button>
          </Field>
          )}
          {accessForm.role === "socio" && sucursalesActivas.length > 1 && (
            <Field label="Sucursales asignadas" icon={Store}>
              <SucursalesAsignadasCampo sucursales={sucursalesActivas} elegidas={sucursalesAsignadas(accessForm)} todas={accessForm.todas_sucursales === true} onChange={(ids, todas) => setAccessForm((f) => ({ ...f, branch_ids: ids, branch_id: ids[0] ?? null, todas_sucursales: todas }))} />
            </Field>
          )}
          {accessForm.role !== "admin_general" && (
            <PermissionToggleRow
              icon={ShieldCheck}
              title="Acceso activo"
              on={accessForm.status === "active"}
              onChange={(v) => setAccessForm((f) => ({ ...f, status: v ? "active" : "inactive" }))}
            />
          )}
        </DlgSection>

        {accessForm.role !== "admin_general" && accessForm.role !== "profesional" && (
          <DlgSection title="Permisos" icon={ShieldCheck} tone="emerald">
            <div className="space-y-2">
              {[...getRecommendedPermissionKeys(accessForm.role), ...getAdditionalPermissionKeys(accessForm.role)].map((key) => {
                const item = getPermissionItem(key);
                if (!item) return null;
                return (
                  <PermissionToggleRow
                    key={key}
                    icon={PERMISSION_ICONS[key] ?? ShieldCheck}
                    title={item.label}
                    on={Boolean(accessPermissionsForm[key])}
                    onChange={() => toggleAccessFormPermission(key)}
                  />
                );
              })}
            </div>
          </DlgSection>
        )}
      </>
    );
  }

  const perfilEditado = (() => {
    const u = editingAccessUserId ? accessUsers.find((x) => x.id === editingAccessUserId) : undefined;
    return u?.auth_user_id ? perfilesEquipo.get(u.auth_user_id) : undefined;
  })();
  const fotoEditado = perfilEditado?.avatar_url ?? null;
  const nombreEditado = perfilEditado?.full_name?.trim() ?? "";
  // El negocio elige qué datos del perfil se ven en la página de reservas (también los del propietario).
  const OPCIONES_VISIBLES: { k: keyof Visibilidad; t: string }[] = [
    { k: "bio", t: "Sobre mí" },
    { k: "especialidades", t: "Especialidades" },
    { k: "portafolio", t: "Portafolio" },
    { k: "resenas", t: "Reseñas" },
    { k: "experiencia", t: "Experiencia" },
    { k: "nacionalidad", t: "Nacionalidad" },
    { k: "edad", t: "Edad" },
  ];
  // Configuración de reservas: aceptar reservas (independiente) y qué datos se ven. Separadores sutiles, sin cajas.
  const seccionReservas = (
    <>
      <TarjetaSeccion icon={CalendarDays} titulo="Reservas online">
        <div className="flex items-center gap-3 py-2.5">
          <Globe className="h-5 w-5 shrink-0 text-sky-300" />
          <div className="min-w-0 flex-1">
            <div className="text-base font-semibold leading-tight">Aceptar reservas online</div>
            <div className="text-sm text-white/55">
              {esPropietarioActual && !!editingEmp && !!authUser?.id && accessByEmployeeId.get(editingEmp.id)?.auth_user_id === authUser.id
                ? "Permite que los clientes reserven turnos con vos."
                : "Permite que los clientes reserven con este profesional."}
            </div>
          </div>
          <Toggle on={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} ariaLabel="Aceptar reservas online" />
        </div>
        {form.isActive || (editingEmp && editingEmp.is_active === false) ? null : (
          <FilaAjuste icon={Eye} color="text-violet-300" titulo="Seguir mostrando su perfil" desc="Los clientes lo ven, pero no pueden reservar." on={form.perfilPublico} onChange={(v) => setForm((f) => ({ ...f, perfilPublico: v }))} />
        )}
      </TarjetaSeccion>
      <TarjetaSeccion icon={Eye} titulo="Perfil público" descripcion="Elegí qué información pueden ver los clientes.">
        <div className="grid grid-cols-2 gap-x-3 py-1.5">
          {OPCIONES_VISIBLES.map(({ k, t }) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 py-1.5 text-sm font-medium text-white/85">
              <input
                type="checkbox"
                checked={form.visible[k]}
                onChange={(e) => setForm({ ...form, visible: { ...form.visible, [k]: e.target.checked } })}
                className="h-4 w-4 shrink-0 accent-violet-500"
              />
              {t}
            </label>
          ))}
        </div>
        <p className="pb-2 text-sm text-white/50">Lo que no esté cargado no se muestra.</p>
      </TarjetaSeccion>
    </>
  );
  const renderConfigProfesional = () => {
    const acceso = editingEmp ? accessByEmployeeId.get(editingEmp.id) : undefined;
    return (
      <section className="space-y-3">
        {acceso?.role === "admin_general" ? null : (
          <AjustesProfesional
            form={form}
            cambiar={(cambio) => setForm((f) => ({ ...f, ...cambio }))}
            siemprePor={acceso && acceso.role !== "profesional" ? (nombreAcceso(acceso.role, acceso.job_title) ?? ROLE_LABEL_BY_ID[acceso.role]) : null}
            conFichaje={!acceso || acceso.role === "profesional"}
          />
        )}
        {seccionReservas}
      </section>
    );
  };

  // El propietario edita su propio perfil desde su tarjeta: la pestaña Perfil es el mismo «Mi perfil» de cualquier cuenta.
  const esMiPerfilPropietario = esPropietarioActual && !!editingEmp && !!authUser?.id && accessByEmployeeId.get(editingEmp.id)?.auth_user_id === authUser.id;
  // Perfil adicional en otra sucursal: la persona tiene su perfil principal aparte, así que este se puede eliminar
  // sin tocar su cuenta ni el principal.
  const esPerfilAdicional = (emp: EmployeeRow | null | undefined) => {
    if (!emp?.user_id) return false;
    const acceso = accessByEmployeeId.get(emp.id);
    return !!acceso?.employee_id && acceso.employee_id !== emp.id;
  };
  // Sin repetir la palabra: «Sucursal Recoleta» se muestra «Recoleta» (los textos ya dicen «sucursal»).
  const sucursalDe = (emp: EmployeeRow) => {
    const n = (sucursalesNegocio.find((x) => x.id === emp.branch_id)?.name ?? "").trim();
    return n.replace(/^sucursal\s+/i, "") || n || "actual";
  };
  // Profesional (o ficha sin cuenta): no tiene permisos que editar, así que no lleva pestaña Acceso.
  const sinPestanaAcceso = (() => {
    if (!editingEmp || esMiPerfilPropietario) return false;
    const acceso = accessByEmployeeId.get(editingEmp.id);
    return !acceso || acceso.role === "profesional";
  })();
  const apiPersonal = useRef<ApiFormulario | null>(null);
  const apiProfesional = useRef<ApiFormulario | null>(null);
  // Foto del encabezado (la del propietario se cambia desde ahí) y su menú.
  const [fotoEncabezado, setFotoEncabezado] = useState<string | null>(null);
  const [menuFoto, setMenuFoto] = useState(false);
  const botonInvitar = (
    <button
      type="button"
      onClick={() => setInvitando({ pedido: { sucursal: activeBranchId ?? null } })}
      className="pr-guardar inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-base font-bold"
    >
      <Plus className="h-4 w-4" /> Invitar
    </button>
  );
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const consulta = norm(busqueda.trim());
  const coincide = (nombre: string, rol: string) => !consulta || norm(`${nombre} ${rol}`).includes(consulta);
  const rolDeFila = (emp: EmployeeRow) => {
    const u = accessByEmployeeId.get(emp.id);
    return u ? accessInfoFor(u, true).rolNombre : "Profesional";
  };
  const nombreFila = (emp: EmployeeRow) => emp.full_name || emp.name || "";

  return (
    <>
      {/* Oculto en mobile: el drill-down de Configuración ya muestra "←
          Equipo" arriba — repetirlo acá era redundante. Desktop no tiene
          ese header, sigue siendo la única referencia. */}
      <div className="hidden items-center justify-between gap-3 lg:flex">
        <div>
          <h2 className="text-xl font-display font-semibold">Equipo</h2>
          <p className="text-sm text-muted-foreground mt-1">Administrá tu equipo.</p>
        </div>
        {botonInvitar}
      </div>
      {huecoInvitar ? createPortal(<div className="lg:hidden">{botonInvitar}</div>, huecoInvitar) : null}

      {/* Equipo unificado: una sola lista de personas. Cada tarjeta junta a quien atiende
          clientes (barbero) con su acceso a Clippr; los administradores/recepcionistas sin
          perfil de barbero aparecen igual, y pueden activar "Atiendo clientes". */}
      <div className="-mt-3 space-y-3">
        <SolicitudesPendientes onAccept={(r) => void acceptJoinRequest(r)} refreshKey={joinRefresh} />
        {businessId ? (
          <ListaInvitaciones
            businessId={businessId}
            sucursalId={activeBranchId}
            version={versionInvitaciones}
            onVer={(f) =>
              setInvitando({
                pedido: { rol: f.role, puesto: f.job_title, profesionalId: f.professional_id, nombre: rows.find((e) => e.id === f.professional_id)?.full_name ?? null },
                creada: { id: f.id, code: f.code, expires_at: f.expires_at },
              })
            }
            onIncorporado={() => {
              void load();
              void loadTeamMembers();
            }}
          />
        ) : null}
        <div className="relative">
          <Search className="cj-suave pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o rol"
            aria-label="Buscar integrante por nombre o rol"
            className="pr-campo cj-texto h-11 w-full rounded-full pl-10 pr-4 text-base placeholder:cj-suave focus:outline-none"
          />
        </div>

        {loading ? (
          <div className="grid place-items-center py-16">
            <ClipprLoader size="screen" delayMs={130} />
          </div>
        ) : rows.length === 0 && accessUsers.length === 0 ? (
          <div className="glass rounded-2xl p-10 text-center text-sm text-muted-foreground">
            Todavía no hay personas en el equipo. Invitá a la primera con el botón de arriba.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {/* El Admin. General siempre va primero: si atiende clientes es su tarjeta de barbero,
                que si no iría después de las tarjetas de solo acceso. */}
            {principalBarberRow && coincide(nombreFila(principalBarberRow), rolDeFila(principalBarberRow)) && renderBarberCard(principalBarberRow)}
            {sortedAccessUsers
              // Cada sucursal tiene su propio equipo: se ven los de esta sucursal (y el dueño, que está en todas).
              .filter((user) => !activeBranchId || (user.branch_ids ?? (user.branch_id ? [user.branch_id] : [])).includes(activeBranchId) || user.role === "admin_general" || (!!authUser?.id && user.auth_user_id === authUser.id))
              .filter((user) => !user.employee_id || !rows.some((emp) => emp.id === user.employee_id))
              // Si tiene su propio perfil en esta sucursal, se muestra una sola tarjeta (la del perfil).
              .filter((user) => !user.auth_user_id || !rows.some((emp) => emp.user_id === user.auth_user_id))
              .filter((user) => coincide(user.name ?? "", accessInfoFor(user, false).rolNombre))
              .map((user) => (
                <AccessPersonCard
                  key={user.id}
                  foto={user.auth_user_id ? perfilesEquipo.get(user.auth_user_id)?.avatar_url : null}
                  title={(user.auth_user_id ? perfilesEquipo.get(user.auth_user_id)?.full_name?.trim() : "") || (user.name && user.name !== ROLE_LABEL_BY_ID[user.role] ? user.name : ROLE_LABEL_BY_ID[user.role])}
                  access={accessInfoFor(user, false)}
                  onEdit={() => editAccessUser(user)}
                />
              ))}
            {rows.filter((emp) => emp.id !== principalBarberRow?.id && !esPerfilApagado(emp, accessUsers) && coincide(nombreFila(emp), rolDeFila(emp))).map(renderBarberCard)}
          </div>
        )}
      </div>

      {invitando && businessId ? (
        <InvitarPersona
          businessId={businessId}
          pedido={invitando.pedido}
          yaCreada={invitando.creada ?? null}
          permisosDe={(rol) => DEFAULT_ROLE_PERMISSIONS[rol]}
          onClose={() => setInvitando(null)}
          onCambio={() => setVersionInvitaciones((n) => n + 1)}
        />
      ) : null}

      {cropSrc && (
        <AvatarCropper
          src={cropSrc}
          onCancel={() => setCropSrc(null)}
          onDone={(file) => {
            setCropSrc(null);
            void uploadProfessionalAvatar(file);
          }}
        />
      )}

      {askAtiendeFor &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setAskAtiendeFor(null)}
          >
            <div
              className="w-full max-w-sm rounded-3xl bg-[#08070f] p-5 shadow-2xl ring-1 ring-violet-400/30"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-xl font-bold">¿También realiza servicios?</div>
              <p className="mt-1 text-sm text-muted-foreground">Habilita su perfil profesional, agenda, servicios y reseñas.</p>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => answerAtiende(false)}
                  className="h-12 flex-1 rounded-full bg-white/5 px-4 text-base text-white/70 ring-1 ring-white/10"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => answerAtiende(true)}
                  className="h-12 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white shadow-[0_0_22px_-6px_rgba(139,92,246,0.8)]"
                >
                  Sí
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {linkBarberFor &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => !linkSaving && setLinkBarberFor(null)}
          >
            <div
              className="w-full max-w-sm rounded-3xl bg-[#08070f] p-5 shadow-2xl ring-1 ring-violet-400/30"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-lg font-semibold">También realiza servicios</div>
              <p className="mt-1 text-sm text-muted-foreground">Elegí su perfil profesional o creá uno. Se puede apagar cuando quieras sin perder nada.</p>
              <div className="mt-4 space-y-2">
                {rows
                  .filter((emp) => !accessByEmployeeId.has(emp.id) && !esPerfilApagado(emp, accessUsers))
                  .map((emp) => (
                    <label key={emp.id} className="flex cursor-pointer items-center gap-3 rounded-xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10">
                      <input type="radio" name="link-barber" checked={linkChoice === emp.id} onChange={() => setLinkChoice(emp.id)} className="accent-sky-400" />
                      <span>{emp.full_name || emp.name || "Profesional"} <span className="text-xs text-muted-foreground">· sin cuenta asociada</span></span>
                    </label>
                  ))}
                <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10">
                  <input type="radio" name="link-barber" checked={linkChoice === "new"} onChange={() => setLinkChoice("new")} className="accent-sky-400" />
                  <span>Crear un perfil profesional</span>
                </label>
              </div>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={linkSaving}
                  onClick={() => setLinkBarberFor(null)}
                  className="h-11 flex-1 rounded-xl bg-white/5 px-4 text-sm text-muted-foreground ring-1 ring-white/10 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={linkSaving}
                  onClick={confirmLinkBarber}
                  className="h-11 flex-1 rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {linkSaving ? "Guardando…" : linkChoice === "new" ? "Crear perfil" : "Vincular"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {accessModalOpen && typeof document !== "undefined" && createPortal(
        // Portal a document.body por la misma razón que el modal de
        // profesional: esta pantalla vive dentro del <div className="relative z-10"> de AppShell
        // y pierde el contexto de apilamiento contra el header/bottom-nav fijo.
        <div
          className="fixed inset-0 z-[9999] flex items-start justify-center overflow-hidden bg-black/85 p-4 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4 [overscroll-behavior:contain]"
          onClick={() => !saving && closeAccessModal()}
        >
          <div
            className="relative flex w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[oklch(0.12_0.02_275)] ring-1 ring-white/10 shadow-2xl max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] lg:max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-1rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-5 py-4">
              <h3 className="font-display text-lg font-semibold">
                {editingAccessUserId ? "Editar integrante" : "Nuevo acceso"}
              </h3>
              <button
                type="button"
                onClick={closeAccessModal}
                aria-label="Cerrar"
                className="relative z-10 -mr-2 grid h-12 w-12 shrink-0 touch-manipulation place-items-center rounded-full text-white/80 transition hover:bg-white/10 active:bg-white/15"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div
              ref={accessModalScrollRef}
              className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 [overscroll-behavior:contain]"
            >
              <div className="space-y-4">
                {editingAccessUserId ? (
                  <div className="flex items-center gap-3 px-1">
                    <img
                      src={fotoEditado || AVATAR_PREDETERMINADO}
                      alt=""
                      onError={(e) => {
                        e.currentTarget.src = AVATAR_PREDETERMINADO;
                      }}
                      className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-violet-400/30"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-lg font-semibold">{nombreEditado || accessForm.name || ROLE_LABEL_BY_ID[accessForm.role]}</div>
                    </div>
                  </div>
                ) : (
                <DlgSection title="Persona" icon={UserPlus} tone="violet">
                  {accessForm.role !== "profesional" && (
                    <Field label="Nombre" icon={UserPlus}>
                      <input
                        value={accessForm.name}
                        onChange={(e) => setAccessForm((f) => ({ ...f, name: e.target.value }))}
                        className={inputCls}
                        placeholder="Ej: María Pérez"
                        autoComplete="off"
                      />
                    </Field>
                  )}

                  {accessForm.role === "profesional" && (
                    <div>
                      <Field label="Profesional" icon={UserPlus}>
                        <SelectClippr
                          className={cn(accessTouched && !accessForm.employee_id && "rounded-xl ring-1 ring-red-500/70")}
                          opciones={[
                            { id: "", label: "Elegí un profesional" },
                            ...rows
                              .filter((emp) => !accessByEmployeeId.has(emp.id) || emp.id === accessForm.employee_id)
                              .map((emp) => ({ id: emp.id, label: emp.full_name || emp.name || "Sin nombre" })),
                          ]}
                          valor={accessForm.employee_id ?? ""}
                          onChange={(id) => setAccessForm((f) => ({ ...f, employee_id: id || null }))}
                        />
                      </Field>
                      {accessTouched && !accessForm.employee_id && (
                        <div className="mt-1 text-sm text-red-400">Elegí un profesional.</div>
                      )}
                    </div>
                  )}

                </DlgSection>
                )}

                {renderAccessFormCore()}

                {editingAccessUserId && editingAccessUserId !== principalAdminId ? (
                  <div className="border-t border-white/10 pt-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        const target = accessUsers.find((u) => u.id === editingAccessUserId);
                        if (target) setPendingDeleteUser(target);
                      }}
                      disabled={saving}
                      className="h-11 text-base font-semibold text-red-300 disabled:opacity-50"
                    >
                      Desvincular del equipo
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-4 pb-1.5 pt-3">
              <button
                type="button"
                onClick={saveAccessUser}
                disabled={saving}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-bold text-white shadow-[0_6px_22px_-4px_rgba(124,92,255,0.9)] transition active:scale-95 disabled:opacity-50"
              >
                {saving ? "Guardando…" : editingAccessUserId ? "Guardar cambios" : "Guardar"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {pendingDeleteUser && businessId ? (
        <VentanaDesvincular
          nombre={pendingDeleteUser.name || pendingDeleteUser.email}
          ocupado={deletingAccess}
          buscarTurnos={() => turnosDePersona(pendingDeleteUser)}
          onConfirmar={() => void removeAccessUser(pendingDeleteUser.id)}
          onAgenda={() => {
            setPendingDeleteUser(null);
            setOpen(false);
            closeAccessModal();
            void navigate({ to: "/agenda" as never });
          }}
          onClose={() => setPendingDeleteUser(null)}
        />
      ) : null}

      {avisoHorario ? (
        <AvisoHorario
          turnos={avisoHorario}
          guardando={saving}
          onVolver={() => {
            setAvisoHorario(null);
            setDlgTab("horarios");
          }}
          onGuardar={() => {
            setAvisoHorario(null);
            void saveProfessional({ horarioConfirmado: true });
          }}
        />
      ) : null}

      {ofrecerPerfil ? (
        <OfrecerPerfil
          nombre={ofrecerPerfil.name || ofrecerPerfil.email}
          onClose={() => setOfrecerPerfil(null)}
          onCompletar={() => {
            const persona = ofrecerPerfil;
            setOfrecerPerfil(null);
            closeAccessModal();
            setOpen(false);
            void cambiarAtiende(persona);
          }}
        />
      ) : null}

      {open && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/70 backdrop-blur-sm p-4 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4 [overscroll-behavior:contain]"
          onClick={() => !saving && setOpen(false)}
        >
          {/* Portal a document.body: esta pantalla vive dentro del
              <div className="relative z-10"> de AppShell, que crea su
              propio contexto de apilamiento — pierde contra el header/
              bottom-nav de AppSidebar (z-40, sticky/fixed, hermanos de
              <main> a nivel raíz). Mismo fix que "Nueva promoción" (commit
              ed4a511/53ab805): sin portal, ningún z-index de acá adentro
              podía ganarle a ese header, y el padding-bottom pasa a
              reservar el alto real del nav inferior (3.5rem + safe-area
              en mobile, chico en desktop donde ese nav no existe). */}
          <div
            // height grande a propósito: el max-height de abajo es el que
            // termina mandando siempre, así el modal ocupa TODO el espacio
            // disponible hasta ese tope en vez de quedar más bajo (como
            // pasaba con el h-[calc(86dvh-12px)] anterior, que en la
            // mayoría de los celulares resolvía a menos que el máximo
            // permitido) — eso es lo que dejaba a los botones de abajo
            // "flotando" arriba del borde real, con espacio libre debajo
            // sin aprovechar.
            className="relative flex h-[100dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[oklch(0.12_0.02_275)] ring-1 ring-white/10 shadow-2xl [max-height:min(888px,calc(100dvh-24px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px)))] lg:[max-height:min(888px,calc(100dvh-24px-env(safe-area-inset-top,0px)-1rem))]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Tabs + cerrar — el modal no cambia de tamaño al cambiar de
                pestaña; solo el contenido de abajo scrollea internamente. */}
            <div className="shrink-0 border-b border-white/5">
              <div className="flex items-center justify-between px-5 py-4">
                {editingEmp ? (
                  <div className="flex min-w-0 items-center gap-3">
                    {esMiPerfilPropietario ? (
                      <div className="relative shrink-0">
                        <button type="button" onClick={() => setMenuFoto((v) => !v)} aria-label="Foto de perfil" className="relative block h-12 w-12 rounded-full">
                          <img
                            src={(fotoEncabezado ?? form.avatarUrl) || AVATAR_PREDETERMINADO}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.src = AVATAR_PREDETERMINADO;
                            }}
                            className="h-12 w-12 rounded-full object-cover ring-1 ring-violet-400/30"
                          />
                          <span className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full bg-violet-600 text-white ring-2 ring-[oklch(0.12_0.02_275)]">
                            <Camera className="h-3 w-3" />
                          </span>
                        </button>
                        {menuFoto ? (
                          <div className="absolute left-0 top-14 z-30 w-44 overflow-hidden rounded-2xl bg-[oklch(0.16_0.03_275)] py-1 text-sm shadow-xl ring-1 ring-white/15">
                            <button type="button" onClick={() => { setMenuFoto(false); apiPersonal.current?.elegirFoto(); }} className="block h-11 w-full px-4 text-left font-semibold text-white">
                              Cambiar foto
                            </button>
                            <button type="button" onClick={() => { setMenuFoto(false); apiPersonal.current?.quitarFoto(); }} className="block h-11 w-full px-4 text-left font-semibold text-red-300">
                              Quitar foto
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <img
                        src={form.avatarUrl || AVATAR_PREDETERMINADO}
                        alt=""
                        onError={(e) => {
                          e.currentTarget.src = AVATAR_PREDETERMINADO;
                        }}
                        className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-violet-400/30"
                      />
                    )}
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg font-semibold leading-tight">{form.fullName || "Editar integrante"}</h3>
                      <div className="truncate text-sm text-white/60">
                        <RolConIcono
                          rol={(() => {
                            const acc = accessByEmployeeId.get(editingEmp.id);
                            return acc ? (nombreAcceso(acc.role, acc.job_title) ?? ROLE_LABEL_BY_ID[acc.role]) : "Profesional";
                          })()}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-lg font-semibold">Nuevo profesional</h3>
                    <div className="text-sm text-muted-foreground">Completá los datos y guardá una sola vez</div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar"
                  className="relative z-10 -mr-2 grid h-12 w-12 shrink-0 touch-manipulation place-items-center rounded-full text-white/80 transition hover:bg-white/10 active:bg-white/15"
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <div className="cj-menu mx-4 mb-3 flex gap-0.5 rounded-full p-1">
                {(
                  [
                    ["perfil", esMiPerfilPropietario ? "Perfil" : "Ajustes", esMiPerfilPropietario ? Pencil : Settings],
                    ["horarios", "Horarios", CalendarPlus],
                    ["acceso", "Acceso", ShieldCheck],
                  ] as const
                )
                  // El Admin. General tiene todos los permisos fijos: no tiene pestaña Acceso.
                  // El Admin. General tiene todos los permisos fijos; el Profesional no tiene permisos: su acceso va al final de Ajustes.
                  .filter(([id]) => !(id === "acceso" && (accessForm.role === "admin_general" || sinPestanaAcceso)))
                  .map(([id, label, TabIcon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDlgTab(id)}
                    aria-label={label}
                    aria-pressed={dlgTab === id}
                    // Las tres pestañas miden lo mismo y muestran siempre ícono y texto, esté o no elegida (segmentado Clippr).
                    className="cj-chip inline-flex h-9 min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 !px-2 !text-[0.78rem]"
                  >
                    <TabIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-full truncate">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* min-h-0: sin esto, este div no se achica más allá de la
                altura de su propio contenido (default min-height: auto de
                flexbox) — con pestañas largas (Comisiones, Horarios)
                terminaba más alto que el modal, y el overflow-hidden del
                contenedor recortaba el footer en vez de que el contenido
                scrolleara adentro. Mismo bug ya encontrado en el modal de
                promociones. */}
            <div ref={proModalScrollRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5 space-y-4">
              {esMiPerfilPropietario && authUser ? (
                // Siempre montado (solo se oculta): así no se pierde lo escrito al pasar a Horarios y volver.
                <div className={dlgTab === "perfil" ? "" : "hidden"}>
                  <MiPerfilContenido
                    userId={authUser.id}
                    defaultName={form.fullName}
                    sinBotones
                    simplificado
                    enTarjetas
                    alCambiarFoto={setFotoEncabezado}
                    filaProfesional={
                      seccionReservas
                    }
                    registrarPersonal={(api) => {
                      apiPersonal.current = api;
                    }}
                    registrarProfesional={(api) => {
                      apiProfesional.current = api;
                    }}
                  />
                </div>
              ) : null}
              {dlgTab === "perfil" && editingEmp && esPerfilAdicional(editingEmp) && (
                <button
                  type="button"
                  onClick={() => void startRemoveEmp(editingEmp)}
                  disabled={saving || checkingRemove || deletingId === editingEmp.id}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 text-base font-semibold text-red-300 ring-1 ring-red-400/40 transition active:scale-95 disabled:opacity-50"
                >
                  {deletingId === editingEmp.id || checkingRemove ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Eliminar perfil de la sucursal {sucursalDe(editingEmp)}
                </button>
              )}
              {dlgTab === "perfil" && !esMiPerfilPropietario && (
                <div className="space-y-4">
                  {perfilDeSuCuenta ? null : (
                    <DlgSection title="Datos del profesional" icon={UserPlus} tone="sky">
                    <div className="flex items-center gap-3">
                      <label className="group relative h-14 w-14 shrink-0 cursor-pointer rounded-full">
                        <div className="h-14 w-14 rounded-full overflow-hidden grid place-items-center bg-gradient-to-br from-red-400 to-rose-500 text-white font-semibold text-lg ring-1 ring-white/10">
                          {form.avatarUrl ? (
                            <img
                              src={form.avatarUrl}
                              alt={form.fullName || "Profesional"}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            (form.fullName[0] || "A").toUpperCase()
                          )}
                        </div>
                        <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-background ring-2 ring-background shadow-md transition group-hover:brightness-110">
                          <Camera className="h-3 w-3" />
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) setCropSrc(URL.createObjectURL(file));
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                      <div className="flex-1 min-w-0">
                        {!form.avatarUrl && <div className="text-sm font-semibold">Agregar foto</div>}
                        {form.avatarUrl && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void openCropper(form.avatarUrl)}
                              className="h-10 rounded-full bg-violet-500/15 px-4 text-sm font-semibold text-violet-100 ring-1 ring-violet-400/40"
                            >
                              Mover foto
                            </button>
                            <button
                              type="button"
                              onClick={() => setForm({ ...form, avatarUrl: "" })}
                              className="h-10 rounded-full px-3 text-sm font-semibold text-red-300"
                            >
                              Quitar
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* La sucursal del profesional es siempre la activa al crearlo; no se elige. */}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                      <Field label="Nombre completo *" icon={UserPlus}>
                        <input
                          value={form.fullName}
                          onChange={(e) =>
                            setForm({ ...form, fullName: e.target.value })
                          }
                          className={inputCls}
                          placeholder="Ej: Alejandro"
                        />
                      </Field>
                      <Field label="Teléfono" icon={Phone}>
                        <input
                          value={form.phone}
                          onChange={(e) =>
                            setForm({ ...form, phone: e.target.value })
                          }
                          className={inputCls}
                          placeholder="11..."
                        />
                      </Field>
                      <Field label="Rol" icon={ShieldCheck}>
                        <input
                          value={form.role}
                          onChange={(e) =>
                            setForm({ ...form, role: e.target.value })
                          }
                          className={inputCls}
                          placeholder="Barbero"
                        />
                      </Field>
                    </div>

                    {/* Perfil público: lo ve el cliente al elegir profesional en la página de reservas. */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                      <Field label="Fecha de nacimiento (opcional)" icon={Cake}>
                        <div className="relative">
                        <DateClippr
                          value={form.birthDate}
                          onChange={(v) => setForm({ ...form, birthDate: v })}
                          max={new Date().toLocaleDateString("sv-SE")}
                          elegirAnio
                          conHoy={false}
                          placeholder="Sin indicar"
                          className={"text-base font-semibold" + (form.birthDate ? " pr-11" : "")}
                        />
                        {form.birthDate ? (
                          <button type="button" aria-label="Borrar fecha" onClick={() => setForm({ ...form, birthDate: "" })} className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-white/60">
                            <X className="h-4 w-4" />
                          </button>
                        ) : null}
                        </div>
                      </Field>
                      </div>
                      <Field label="Nacionalidad (opcional)" icon={Flag}>
                        <SelectClippr
                          opciones={[
                            { id: "", label: "Sin indicar" },
                            ...(form.nationality && !NATIONALITY_OPTIONS.includes(form.nationality)
                              ? [form.nationality, ...NATIONALITY_OPTIONS]
                              : NATIONALITY_OPTIONS
                            ).map((n) => ({ id: n, label: n })),
                          ]}
                          valor={form.nationality}
                          onChange={(v) => setForm({ ...form, nationality: v })}
                        />
                      </Field>
                      <Field label="Experiencia desde (opcional)" icon={Briefcase}>
                        <MesAnioClippr value={form.experienceSince} onChange={(v) => setForm({ ...form, experienceSince: v })} etiqueta="Experiencia desde" />
                      </Field>
                    </div>


                    </DlgSection>
                  )}

                  {!esMiPerfilPropietario && renderConfigProfesional()}
                </div>
              )}

              {dlgTab === "horarios" && (
                <div className="space-y-4">
                  <HorariosSemanales value={form.schedule} onChange={(schedule) => setForm((f) => ({ ...f, schedule }))} />
                </div>
              )}

              {(dlgTab === "acceso" || (dlgTab === "perfil" && sinPestanaAcceso)) && (
                !editingEmp ? (
                  newPersonAccess ? (
                    <div className="space-y-3">
                      <div className="flex items-start gap-2 rounded-xl bg-violet-400/10 px-3 py-2.5 text-xs leading-relaxed text-violet-100 ring-1 ring-violet-300/20">
                        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
                        <span>
                          Al guardar se <b>crea el profesional</b> y se <b>envía la invitación</b> por correo.
                        </span>
                      </div>
                      <Field label="Rol">
                        <div className="flex items-center gap-2 rounded-xl bg-violet-400/10 px-3 py-2.5 text-sm font-semibold ring-1 ring-violet-300/25">
                          <ShieldCheck className="h-4 w-4 text-violet-200" />
                          {ROLE_LABEL_BY_ID[newPersonAccess]}
                        </div>
                      </Field>
                      {renderAccessFormCore()}
                    </div>
                  ) : (
                    // Mismo patrón que la pestaña "Jornadas": sin professional_id
                    // real todavía no hay a qué vincular un acceso.
                    <div className="py-10 text-center text-sm text-muted-foreground">
                      Guardá el profesional primero para poder crear su acceso.
                    </div>
                  )
                ) : (
                  <div className="space-y-3">
                    {/* Mismo accessForm/accessPermissionsForm que Equipo →
                        Accesos → Editar acceso (ver handleEditPro, que los
                        precarga con el registro vinculado a este profesional
                        si ya existe) — rol y profesional van fijos, así que
                        acá no se muestran esos dos selectores. */}
                    {accessForm.role !== "profesional" && (
                      <>
                        <Field label="Rol">
                          <div className={cn(inputCls, "opacity-80")}>{ROLE_LABEL_BY_ID[accessForm.role]}</div>
                        </Field>
                      </>
                    )}
                    {!editingAccessUserId ? (
                      <div className="space-y-3 rounded-2xl bg-violet-400/10 p-4 text-sm text-violet-100 ring-1 ring-violet-300/20">
                        <p>Este profesional todavía no tiene cuenta. Invitalo para que use la suya: conserva su historial.</p>
                        <button type="button" onClick={() => editingEmp && invitarProfesional(editingEmp)} className="h-12 w-full rounded-full bg-violet-600 text-base font-bold text-white">
                          Invitar a Clippr
                        </button>
                      </div>
                    ) : dlgTab === "perfil" ? (
                      <TarjetaSeccion icon={UserRound} titulo="Acceso">
                        <div className="py-2">{renderAccessFormCore()}</div>
                      </TarjetaSeccion>
                    ) : (
                      renderAccessFormCore()
                    )}
                    {editingAccessUserId &&
                      accessUsers.find((u) => u.id === editingAccessUserId)?.status === "invited" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={resendingAccessId === editingAccessUserId}
                            onClick={() =>
                              resendAccessInvite(editingAccessUserId)
                            }
                            className="rounded-lg bg-amber-500/10 hover:bg-amber-500/20 ring-1 ring-amber-400/25 text-amber-200 px-3 py-2 text-xs font-medium disabled:opacity-60"
                          >
                            {resendingAccessId === editingAccessUserId
                              ? "Enviando…"
                              : "Reenviar invitación"}
                          </button>
                        </div>
                      )}
                    {/* Al final de Permisos: desvincular (con confirmación) o eliminar una ficha sin cuenta. */}
                    <div className="flex justify-center border-t border-white/10 pt-3">
              {(() => {
                // El propietario no se desvincula; los demás integrantes con cuenta, sí (pierden el acceso al negocio al instante).
                const acceso = editingEmp ? accessByEmployeeId.get(editingEmp.id) : undefined;
                if (!acceso || acceso.id === principalAdminId || acceso.role === "admin_general") return null;
                return (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteUser(acceso)}
                    disabled={saving}
                    className="inline-flex h-11 items-center justify-center rounded-2xl px-3 text-base font-semibold text-red-300 transition active:scale-95 disabled:opacity-50"
                  >
                    Desvincular del equipo
                  </button>
                );
              })()}
              {editingEmp && !editingEmp.user_id && !accessByEmployeeId.get(editingEmp.id) && !esMiPerfilPropietario ? (
                <button
                  type="button"
                  onClick={() => void startRemoveEmp(editingEmp)}
                  disabled={saving || checkingRemove || deletingId === editingEmp.id}
                  className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl border border-red-400/50 bg-red-500/25 px-4 text-base font-bold text-red-100 shadow-[0_4px_14px_-4px_rgba(239,68,68,0.5)] transition active:scale-95 disabled:opacity-50"
                >
                  {deletingId === editingEmp.id || checkingRemove ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Eliminar
                </button>
              ) : null}
                    </div>
                  </div>
                )
              )}
            </div>

            <div
              className="flex shrink-0 items-center gap-2 border-t border-white/10 px-4 pt-3"
              style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
            >
              {/* Guardar usa flex-1 (llena el espacio que sobra) en vez del
                  spacer + min-w-[160px] de antes: ese ancho mínimo fijo, sumado
                  a Eliminar + Cancelar, no entraba en pantallas de celular
                  angostas y el botón quedaba cortado a la derecha. Sin
                  min-width fijo, la fila siempre se reparte dentro del ancho
                  real del modal — mismo patrón que el footer de Agregar/
                  Editar servicio en price-catalog-section.tsx. */}
              <button
                onClick={() => void saveProfessional()}
                disabled={saving}
                className="inline-flex h-12 w-full flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-bold text-white shadow-[0_6px_22px_-4px_rgba(124,92,255,0.9)] transition active:scale-95 disabled:opacity-50"
              >
                {saving ? "Guardando…" : editingEmp ? "Guardar cambios" : "Guardar"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {removeInfo &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const i = removeInfo;
            const nombre = i.emp.full_name ?? i.emp.name ?? "Este profesional";
            const perdidas: string[] = [];
            if (i.comisiones) perdidas.push(`${i.comisiones} comisiones`);
            if (i.adelantos) perdidas.push(`${i.adelantos} adelantos`);
            if (i.liquidaciones) perdidas.push(`${i.liquidaciones} liquidaciones`);
            if (i.propinas) perdidas.push(`${i.propinas} propinas`);
            const conHistorial = i.pasados + i.ventas + i.comisiones + i.adelantos + i.liquidaciones + i.propinas + i.asistencia > 0;
            const yaInactivo = i.emp.is_active === false;
            // Perfil adicional de otra sucursal: la cuenta es la del perfil principal, nunca se borra con este.
            const adicional = esPerfilAdicional(i.emp);
            const linkedAcc = adicional ? undefined : accessByEmployeeId.get(i.emp.id);
            // El acceso se va junto con el perfil, salvo el del administrador
            // principal o el de quien está usando la sesión (no se puede borrar).
            const borraAcceso =
              !!linkedAcc && linkedAcc.id !== principalAdminId && (!linkedAcc.auth_user_id || linkedAcc.auth_user_id !== authUser?.id);
            const close = () => setRemoveInfo(null);
            return (
              <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={close}>
                <div
                  className="w-full max-w-md space-y-4 rounded-2xl bg-[#15161c] p-5 shadow-2xl ring-1 ring-white/10"
                  onClick={(e) => e.stopPropagation()}
                >
                  {i.futuras > 0 ? (
                    <>
                      <div className="text-lg font-semibold">No se puede eliminar</div>
                      <p className="text-sm text-muted-foreground">
                        <b className="text-foreground">{nombre}</b> tiene <b className="text-foreground">{i.futuras}</b>{" "}
                        {i.futuras === 1 ? "turno futuro agendado" : "turnos futuros agendados"}. Cancelalos o reasignalos antes de eliminarlo.
                      </p>
                      <p className="rounded-xl bg-sky-400/10 px-3 py-2.5 text-xs text-sky-100 ring-1 ring-sky-300/20">
                        Mientras tanto podés <b>desactivarlo</b>: deja de aparecer en la agenda y en las reservas, y no se pierde nada.
                      </p>
                    </>
                  ) : conHistorial ? (
                    <>
                      <div className="text-lg font-semibold">Mejor desactivarlo</div>
                      <p className="text-sm text-muted-foreground">
                        <b className="text-foreground">{nombre}</b> tiene historial:
                      </p>
                      <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                        {i.pasados > 0 && <li>{i.pasados} turnos pasados</li>}
                        {i.ventas > 0 && <li>{i.ventas} ventas</li>}
                        {perdidas.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                        {i.asistencia > 0 && <li>{i.asistencia} registros de asistencia</li>}
                      </ul>
                      <p className="rounded-xl bg-rose-400/10 px-3 py-2.5 text-xs text-rose-100 ring-1 ring-rose-300/25">
                        Eliminarlo <b>borraría para siempre</b> sus comisiones, adelantos, liquidaciones y propinas, y sus ventas quedarían
                        sin su nombre, y los turnos no pueden quedar sin barbero. Por eso no se permite.
                      </p>
                      <p className="rounded-xl bg-emerald-400/10 px-3 py-2.5 text-xs text-emerald-100 ring-1 ring-emerald-300/25">
                        <b>Desactivarlo</b> lo saca de la agenda y de las reservas y <b>conserva todo el historial</b>.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="text-lg font-semibold">Eliminar perfil</div>
                      <p className="text-base text-foreground">
                        ¿Eliminar el perfil de <b>{nombre}</b>
                        {adicional ? (
                          <>
                            {" "}de la sucursal <b>{sucursalDe(i.emp)}</b>
                          </>
                        ) : null}
                        ?
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {adicional
                          ? "Su cuenta, sus perfiles de otras sucursales y el historial del negocio se conservarán."
                          : linkedAcc && borraAcceso
                            ? `También se elimina su cuenta de acceso (${linkedAcc.email}). El historial del negocio se conservará.`
                            : linkedAcc
                              ? "Su cuenta y el historial del negocio se conservarán."
                              : "El historial del negocio se conservará."}
                      </p>
                    </>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={close}
                      className="rounded-xl bg-white/5 px-4 py-2 text-sm ring-1 ring-white/10 hover:bg-white/10"
                    >
                      {i.futuras > 0 || conHistorial ? "Cerrar" : "Cancelar"}
                    </button>
                    {(i.futuras > 0 || conHistorial) && !yaInactivo && (
                      <button
                        type="button"
                        onClick={() => void deactivateFromRemove()}
                        className="rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 px-4 py-2 text-sm font-semibold text-white"
                      >
                        Desactivar perfil
                      </button>
                    )}
                    {i.futuras === 0 && !conHistorial && (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoveInfo(null);
                          void (async () => {
                            if (!(await doRemoveEmp(i.emp))) return;
                            if (borraAcceso && linkedAcc) await removeAccessUser(linkedAcc.id, true);
                          })();
                        }}
                        className="rounded-xl bg-red-500/90 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500"
                      >
                        Eliminar
                      </button>
                    )}
                  </div>
                  {(i.futuras > 0 || conHistorial) && yaInactivo && (
                    <p className="text-xs text-muted-foreground">Este perfil ya está desactivado.</p>
                  )}
                </div>
              </div>
            );
          })(),
          document.body,
        )}
      <ConfirmDialog
        open={!!confirmDel}
        title="Eliminar perfil"
        message={`¿Deseás eliminar a "${confirmDel?.full_name ?? confirmDel?.name}"?`}
        onConfirm={() => void doRemoveEmp()}
        onCancel={() => setConfirmDel(null)}
      />
      <FloatingSaveButton
        visible={equipoDirty}
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("clippr:save-settings", { detail: { section: "equipo", silent: false } }),
          )
        }
      />
    </>
  );
}
