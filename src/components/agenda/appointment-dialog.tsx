import * as React from "react";
import { telefonoAMostrar, usePuedeVerWhatsapp } from "@/hooks/use-ver-whatsapp";
import { AcquisitionSourceField } from "@/components/acquisition-source-field";
import { acquisitionChannelRequiresText } from "@/lib/acquisition-channels";
import { conPuntos, soloDigitos } from "@/lib/monto-input";
import { prepareProof } from "@/lib/comprobante";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { AgendaDrawer, AgendaCenteredModal, AgendaPremiumModal } from "@/components/agenda/agenda-drawer";
import { DarkCalendar } from "@/components/agenda/dark-calendar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Loader2, CalendarDays, Repeat2,
  Scissors, UserPlus, UserRound, Clock3, Phone, CheckCircle2, Search, X, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { searchClientsLite, type ClientLiteResult } from "@/components/cash-register/use-caja-data";
import {
  saveAppointment,
  getMaxAdvanceDays,
  checkOverlap,
  checkDaySchedule,
  resolveDaySchedule,
  applyToFollowingInSeries,
  type Appointment,
  type ApptStatus,
  type Client,
  type Employee,
  type Service,
} from "./use-agenda-data";
import { ServiceImage } from "@/components/ui/service-image";
import { useIsMobile } from "@/hooks/use-mobile";
import { EnviarAvisoCliente } from "@/components/agenda/enviar-aviso-cliente";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { claveTelefono, emailValido, limpiarTelefono, errorTelefono, telefonoValido } from "@/lib/contacto-valido";
import { leerSenasConfig } from "@/lib/config-sucursal";
import { clientePorTelefono, registrarCliente } from "@/lib/clientes-registro";
import {
  type RepeatWeekday,
  type RepeatEndMode,
  WEEKDAYS,
  computeRepeatDates,
} from "@/lib/recurring-schedule";
import {
  resolveServicePricing,
  isServiceOfferedByEmployee,
  isPromotionCurrentlyValid,
  isPromotionApplicable,
  applyPromotionDiscount,
  type EmployeeServiceOverrideMap,
  type Promotion,
} from "@/lib/service-pricing";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  appointment?: Appointment | null;
  defaultEmployeeId?: string | null;
  defaultStartsAt?: Date | null;
  employees: Employee[];
  services: Service[];
  clients: Client[];
  businessId: string;
  createdByName?: string | null;
  createdByRole?: string | null;
  onSaved: () => void;
  schedule?: import("./use-agenda-data").ScheduleMap | null;
  employeeSchedules?: Record<string, import("./use-agenda-data").ScheduleMap>;
  businessSpecialDates?: import("./use-agenda-data").SpecialDateMap;
  employeeSpecialDates?: import("./use-agenda-data").EmployeeSpecialDateMap;
  employeeServiceOverrides?: EmployeeServiceOverrideMap;
  // Promociones del negocio — misma fuente y criterio de vigencia/
  // aplicabilidad que la Página Pública. La seleccionada acá queda como
  // "prevista" en el turno; no consume uso/límite (eso ocurre en Caja).
  promotions?: Promotion[];
  // "drawer" (default) = panel lateral, igual que Agenda general.
  // "modal" = modal centrado en pantalla — usado por Mi Agenda, donde un
  // panel lateral no encaja con el resto del layout del profesional.
  // "premium": ventana centrada con el estilo del detalle del turno (Agenda general).
  presentation?: "drawer" | "modal" | "premium";
};


async function clearOverlappingBlocks(
  employeeId: string,
  startsAt: string,
  durationMin: number,
) {
  const newStart = new Date(startsAt);
  const newEnd = new Date(newStart.getTime() + durationMin * 60_000);
  const windowStart = new Date(newStart.getTime() - 2 * 60 * 60_000).toISOString();
  const windowEnd = new Date(newEnd.getTime() + 2 * 60 * 60_000).toISOString();

  const { data, error } = await supabase
    .from("appointments")
    .select("id,starts_at,ends_at,duration_min")
    .eq("employee_id", employeeId)
    .eq("status", "blocked")
    .gte("starts_at", windowStart)
    .lte("starts_at", windowEnd);

  if (error) throw new Error(error.message);

  const ids = (data ?? [])
    .filter((appt) => {
      const existStart = new Date(appt.starts_at);
      const existEnd = appt.ends_at
        ? new Date(appt.ends_at)
        : new Date(existStart.getTime() + Number(appt.duration_min ?? 30) * 60_000);
      return existStart < newEnd && existEnd > newStart;
    })
    .map((appt) => appt.id);

  if (ids.length) {
    const { error: deleteError } = await supabase.from("appointments").delete().in("id", ids);
    if (deleteError) throw new Error(deleteError.message);
  }
}

type SenasConfig = {
  enabled: boolean;
  services: string[];
  amount_type: "fixed" | "percent";
  amount_value: number;
  message?: string;
  scope?: "all" | "selected";
  trigger?: "always" | "conditional";
};

type RepeatConfig = {
  enabled: boolean;
  weekdays: RepeatWeekday[];
  everyWeeks: number;
  endMode: RepeatEndMode;
  count: number;
  until: string;
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toLocalDateParts(d: Date) {
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hour: pad(d.getHours()),
    minute: pad(d.getMinutes()),
  };
}

function buildLocalDate(date: string, hour: string, minute: string) {
  return new Date(`${date}T${hour}:${minute}:00`);
}

function formatReadableDate(date: string) {
  if (!date) return "Seleccioná una fecha";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// Wrapper local: la config de acá agrega "enabled" (toggle de UI) sobre el
// RepeatConfig compartido — computeRepeatDates (recurring-schedule.ts) es la
// única fuente de verdad del algoritmo, reusada también al editar el
// patrón de una serie desde la ficha del cliente (clients.tsx).
function getRepeatDates(firstDate: Date, repeat: RepeatConfig, windowEnd?: Date | null): Date[] {
  if (!repeat.enabled) return [firstDate];
  return computeRepeatDates(firstDate, repeat, windowEnd);
}

// Inline date picker — usa el DarkCalendar compartido (con botón Hoy), en un
// popover fixed para que no lo recorte el overflow del drawer.
function AppointmentDatePicker({ value, onChange, maxDate }: { value: string; onChange: (v: string) => void; maxDate?: Date | null }) {
  const [open, setOpen] = React.useState(false);
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const [pos, setPos] = React.useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const selectedDate = value ? new Date(value + "T12:00:00") : new Date();
  const displayValue = value
    ? new Date(value + "T12:00:00").toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : "Seleccioná una fecha";

  const openCal = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      // Mantener el popover (≈280px) dentro de pantalla.
      const left = Math.min(Math.max(r.left, 12), Math.max(12, window.innerWidth - 292));
      setPos({ top: r.bottom + 6, left });
    }
    setOpen(true);
  };

  const handleSelect = (d: Date) => {
    onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={openCal}
        className="w-full flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm hover:bg-accent transition text-left"
      >
        <CalendarDays className="h-4 w-4 text-muted-foreground shrink-0" />
        <span className={value ? "text-foreground capitalize" : "text-muted-foreground"}>{displayValue}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
          <div className="fixed z-[61]" style={{ top: pos.top, left: pos.left }}>
            <DarkCalendar value={selectedDate} onSelect={handleSelect} maxDate={maxDate} />
          </div>
        </>
      )}
    </>
  );
}

// Buscador de cliente existente para el bloque Cliente de Nueva/Editar
// reserva — mismo patrón (búsqueda server-side debounced vía
// searchClientsLite, trigram) que ya usa Caja al cobrar. Nombre, teléfono
// o email; acá solo se muestran nombre + teléfono (acápite sin mail en
// este flujo interno).
function ClientPicker({
  value,
  onChange,
  onPick,
  businessId,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (c: ClientLiteResult) => void;
  businessId: string | null;
}) {
  const puedeVerWhatsapp = usePuedeVerWhatsapp();
  const q = value.trim().toLowerCase();
  const hasQuery = q.length >= 1;
  const [matches, setMatches] = React.useState<ClientLiteResult[]>([]);
  const [searching, setSearching] = React.useState(false);

  React.useEffect(() => {
    if (!businessId || !hasQuery) {
      setMatches([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const res = await searchClientsLite(businessId, value, 6);
      if (cancelled) return;
      setMatches(res);
      setSearching(false);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, businessId]);

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
        <Input
          className="pl-8 pr-8 h-9"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Buscar cliente por teléfono, nombre o apellido"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {hasQuery && (
        <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden max-h-[180px] overflow-y-auto">
          {searching ? (
            <div className="px-3 py-2 text-xs text-muted-foreground text-center">Buscando…</div>
          ) : matches.length === 0 ? (
            <div className="px-3 py-2 text-xs text-muted-foreground text-center">
              No encontramos clientes con ese dato.
            </div>
          ) : (
            matches.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onPick(c)}
                className="w-full text-left px-3 py-2 hover:bg-white/[0.05] flex items-center justify-between gap-2 border-b border-white/5 last:border-0 transition-colors"
              >
                <span className="truncate text-sm text-foreground">{c.name}</span>
                {telefonoAMostrar(c.phone, c.telefonoFin, puedeVerWhatsapp) && (
                  <span className="text-xs text-muted-foreground tabular-nums shrink-0">{telefonoAMostrar(c.phone, c.telefonoFin, puedeVerWhatsapp)}</span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AppointmentDialog({
  open,
  onOpenChange,
  appointment,
  defaultEmployeeId,
  defaultStartsAt,
  employees,
  services,
  clients,
  businessId,
  createdByName,
  createdByRole,
  onSaved,
  schedule = null,
  employeeSchedules = {},
  businessSpecialDates = {},
  employeeSpecialDates = {},
  employeeServiceOverrides = {},
  promotions = [],
  presentation = "drawer",
}: Props) {
  const { activeBranchId, profile } = useAuth();
  // El profesional no ve teléfono ni correo de los clientes: al editar sus turnos el teléfono queda vacío y no se
  // desvincula el cliente por eso.
  const contactoOculto = profile?.role === "profesional";

  // activeBranchId (useAuth) arranca en null y se resuelve async después de
  // cada login/hydrate — un cliente o turno creado en esa ventana quedaba
  // con branch_id null para siempre, invisible en Agenda al filtrar por
  // sucursal activa (aunque sigue contando para disponibilidad, que nunca
  // filtró por sucursal — ver checkOverlap). Nunca confiar en null sin
  // chequear: si pasa, resuelve la sucursal principal del negocio (o la más
  // vieja si ninguna está marcada principal) antes de guardar — todo
  // negocio tiene siempre al menos una (20261002060000_branches_principal_casa_central).
  const resolveBranchIdForWrite = React.useCallback(async (): Promise<string | null> => {
    if (activeBranchId) return activeBranchId;
    const { data } = await supabase
      .from("branches")
      .select("id")
      .eq("business_id", businessId)
      .order("is_principal", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data as { id?: string } | null)?.id ?? null;
  }, [activeBranchId, businessId]);

  const Wrapper =
    presentation === "premium" ? AgendaPremiumModal : presentation === "modal" ? AgendaCenteredModal : AgendaDrawer;
  const isMobileView = useIsMobile();
  const isEdit = !!appointment?.id;
  const [busy, setBusy] = React.useState(false);
  const [repeatOpen, setRepeatOpen] = React.useState(false);
  // Advertencia al agendar manualmente dentro de un descanso (no bloquea, a
  // diferencia de "fuera de horario laboral" que sigue siendo un bloqueo
  // duro). "Continuar" reintenta submit() salteando solo ese chequeo.
  const [breakConfirmOpen, setBreakConfirmOpen] = React.useState(false);
  const [pendingSubmit, setPendingSubmit] = React.useState<{ addAnother: boolean } | null>(null);
  // Resumen previo a crear una serie (repeat.enabled con más de 1 fecha) —
  // nunca se inserta nada hasta que el usuario confirma acá. okDates ya
  // pasaron validación de horario/superposición; failedDates quedaron
  // afuera y se muestran con el motivo para que el usuario decida si
  // igual quiere continuar con el resto.
  const [repeatSummary, setRepeatSummary] = React.useState<{
    addAnother: boolean;
    okDates: Date[];
    failedDates: { date: Date; reason: string }[];
  } | null>(null);

  React.useEffect(() => {
    if (!open) {
      setBreakConfirmOpen(false);
      setPendingSubmit(null);
      setRepeatSummary(null);
    }
  }, [open]);

  // Cliente — flujo interno simplificado (agenda manual): el teléfono es
  // el dato principal y el identificador real. Nombre/Apellido son los
  // únicos otros campos visibles; nunca se piden mail ni "cómo nos
  // conoció" acá (eso sigue existiendo tal cual en la reserva pública,
  // sin tocar). Ver matchedClient más abajo: el teléfono dispara la
  // búsqueda/reutilización automática del cliente existente.
  const [clientId, setClientId] = React.useState<string>("");
  const [clientPhone, setClientPhone] = React.useState("");
  const [clientFirstName, setClientFirstName] = React.useState("");
  const [clientLastName, setClientLastName] = React.useState("");
  // Email opcional del cliente: solo sirve para mandarle la confirmación del turno.
  const [clientEmail, setClientEmail] = React.useState("");
  // «¿Cómo nos conoció?» opcional al dar de alta un cliente (mismas opciones que la reserva online).
  const [clientOrigen, setClientOrigen] = React.useState("");
  const [clientOrigenOtro, setClientOrigenOtro] = React.useState("");
  // Buscar cliente / Agregar cliente — ver sección Cliente más abajo:
  // primero se busca entre los existentes, los campos de alta (Teléfono/
  // Nombre/Apellido, los tres obligatorios) solo aparecen si se toca
  // "Agregar cliente", y se ocultan de nuevo en cuanto hay un clientId
  // (seleccionado desde la búsqueda o auto-detectado por teléfono).
  const [clientSearchQuery, setClientSearchQuery] = React.useState("");
  const [showNewClientForm, setShowNewClientForm] = React.useState(false);
  // Ficha elegida sin teléfono real (vacío, 1111111111, muy corto o muy largo): al agendar se pide el número real y se
  // guarda en la ficha. El servidor lo decide, así también funciona para el profesional, que no ve el teléfono.
  const [telefonoFalta, setTelefonoFalta] = React.useState(false);
  const [telefonoReal, setTelefonoReal] = React.useState("");

  const [employeeId, setEmployeeId] = React.useState<string>("");
  const [serviceId, setServiceId] = React.useState<string>("");
  const [serviceName, setServiceName] = React.useState("");
  const [price, setPrice] = React.useState<number>(0);
  const [duration, setDuration] = React.useState<number>(30);
  // "" = sin promoción. Prevista únicamente — no consume uso/límite acá.
  const [promotionId, setPromotionId] = React.useState<string>("");
  const [dateValue, setDateValue] = React.useState("");
  const [hourValue, setHourValue] = React.useState("09");
  const [minuteValue, setMinuteValue] = React.useState("00");
  const [status, setStatus] = React.useState<ApptStatus>("pending");
  const [notes, setNotes] = React.useState("");
  const [internalNotes, setInternalNotes] = React.useState("");
  const [senasConfig, setSenasConfig] = React.useState<SenasConfig | null>(null);
  // Seña que el local ya recibió al agendar (opcional). Se registra apenas se guarda el turno.
  const [dejaSena, setDejaSena] = React.useState(false);
  const [senaMonto, setSenaMonto] = React.useState("");
  const [senaMedio, setSenaMedio] = React.useState<"cash" | "transfer">("cash");
  // Foto o PDF de la transferencia (opcional), ya achicada y lista para subir.
  const [senaFoto, setSenaFoto] = React.useState<{ nombre: string; mime: string; data: string } | null>(null);
  const [preparandoFoto, setPreparandoFoto] = React.useState(false);
  const elegirFoto = async (file: File | undefined) => {
    if (!file) return;
    setPreparandoFoto(true);
    try {
      const lista = await prepareProof(file);
      if (lista.data.length > 1_500_000) throw new Error("El archivo es muy pesado. Probá con una captura más chica.");
      setSenaFoto({ nombre: file.name, ...lista });
    } catch (e) {
      setSenaFoto(null);
      toast.error((e as Error).message);
    } finally {
      setPreparandoFoto(false);
    }
  };
  const limpiarSena = () => {
    setDejaSena(false);
    setSenaMonto("");
    setSenaMedio("cash");
    setSenaFoto(null);
  };
  React.useEffect(() => {
    if (open) limpiarSena();
  }, [open]);
  // Al editar un turno que pertenece a una recurrencia: "Solo este turno"
  // (default, mismo comportamiento de siempre) o "Este y los siguientes"
  // (propaga servicio/precio/duración/profesional/notas a los turnos de la
  // misma serie con fecha >= esta, sin tocar pasados ni cobrados/cancelados
  // — nunca el patrón de días/horario, eso es "Editar recurrencia" desde
  // la ficha del cliente).
  const [editScope, setEditScope] = React.useState<"only" | "following">("only");
  const [repeat, setRepeat] = React.useState<RepeatConfig>({
    enabled: false,
    weekdays: [],
    everyWeeks: 1,
    endMode: "count",
    count: 4,
    until: "",
  });

  // Límite de anticipación de reservas (Configuración → Horarios): las fechas más lejanas se ven
  // bloqueadas y las series solo agendan hasta ahí (el resto se agenda solo al liberarse días).
  const [maxAdvanceDays, setMaxAdvanceDays] = React.useState<number | null>(null);
  const bookingWindowEnd = React.useMemo(() => {
    if (!maxAdvanceDays) return null;
    const d = new Date();
    d.setDate(d.getDate() + maxAdvanceDays);
    d.setHours(23, 59, 59, 0);
    return d;
  }, [maxAdvanceDays]);
  React.useEffect(() => {
    if (!open || !businessId) return;
    void getMaxAdvanceDays(businessId).then(setMaxAdvanceDays).catch(() => setMaxAdvanceDays(null));
  }, [open, businessId]);

  React.useEffect(() => {
    if (!open || !businessId) return;
    leerSenasConfig(businessId)
      .then(({ data }) => {
        setSenasConfig((data?.senas_config as SenasConfig | null) ?? null);
      });
  }, [open, businessId, activeBranchId]);

  React.useEffect(() => {
    if (!open) return;
    const baseDate = appointment ? new Date(appointment.starts_at) : (defaultStartsAt ?? new Date());
    const parts = toLocalDateParts(baseDate);
    setEditScope("only");

    if (appointment) {
      setClientId(appointment.client_id ?? "");
      setClientFirstName((appointment.client_name ?? "").split(" ")[0] ?? "");
      setClientLastName((appointment.client_name ?? "").split(" ").slice(1).join(" "));
      // El teléfono no viaja en el turno en sí — se busca en la lista de
      // clientes ya cargada por el cliente vinculado, para que el campo
      // (ahora el identificador principal) no arranque vacío al editar.
      setClientPhone(clients.find((c) => c.id === appointment.client_id)?.phone ?? "");
      setClientSearchQuery("");
      // Turno viejo sin cliente vinculado (solo client_name de texto): abre
      // el alta directo para no esconder el nombre que ya tenía cargado
      // detrás de un clic extra de "Agregar cliente".
      setShowNewClientForm(!appointment.client_id);
      setEmployeeId(appointment.employee_id ?? "");
      setServiceId("");
      setServiceName(appointment.service_name ?? "");
      setPrice(Number(appointment.service_price ?? 0));
      setDuration(Number(appointment.duration_min ?? 30));
      setDateValue(parts.date);
      setHourValue(parts.hour);
      setMinuteValue(parts.minute);
      setStatus(appointment.status === "confirmed" ? "confirmed" : "pending");
      setNotes(appointment.notes ?? "");
      setInternalNotes("");
      setPromotionId(appointment.promotion_id ?? "");
    } else {
      setClientId("");
      setClientPhone("");
      setClientEmail("");
    setClientOrigen("");
    setClientOrigenOtro("");
      setClientFirstName("");
      setClientLastName("");
      setClientSearchQuery("");
      setShowNewClientForm(false);
      setEmployeeId(defaultEmployeeId ?? employees[0]?.id ?? "");
      setServiceId("");
      setServiceName("");
      setPrice(0);
      setDuration(30);
      setDateValue(parts.date);
      setHourValue(parts.hour);
      setMinuteValue(parts.minute);
      setStatus("pending");
      setNotes("");
      setInternalNotes("");
      setPromotionId("");
      setRepeat({
        enabled: false,
        weekdays: [baseDate.getDay() as RepeatWeekday],
        everyWeeks: 1,
        endMode: "count",
        count: 4,
        until: "",
      });
    }
  }, [open, appointment, defaultEmployeeId, defaultStartsAt, employees, clients]);

  // El teléfono es el identificador real del cliente en este flujo — se
  // compara por dígitos (sin signos/espacios/código de país) para no fallar
  // por formato, mismo criterio que usa la reserva pública para no duplicar
  // clientes. MIN_DIGITS evita falsos positivos mientras todavía se está
  // tipeando (ej. "11" matchearía cualquier cliente cuyo número contenga "11").
  const MIN_PHONE_DIGITS_FOR_MATCH = 6;
  const matchedLocal = React.useMemo(() => {
    const clave = claveTelefono(clientPhone);
    if (clave.length < MIN_PHONE_DIGITS_FOR_MATCH) return null;
    // Se compara sin +54, 9 ni 0 de adelante: el mismo número escrito distinto es el mismo cliente.
    return clients.find((c) => c.phone && claveTelefono(c.phone) === clave) ?? null;
  }, [clients, clientPhone]);

  // Si el teléfono no está entre los clientes cargados (ej. cliente de otra sucursal), se busca en el servidor la
  // ficha del negocio con ese teléfono exacto, para atenderlo sin duplicarla.
  const [fichaRemota, setFichaRemota] = React.useState<{ clave: string; id: string; full_name: string | null } | null>(null);
  React.useEffect(() => {
    const clave = claveTelefono(clientPhone);
    if (!open || !businessId || clave.length < MIN_PHONE_DIGITS_FOR_MATCH || matchedLocal) {
      setFichaRemota(null);
      return;
    }
    let vigente = true;
    const t = setTimeout(() => {
      clientePorTelefono(businessId, clientPhone)
        .then((f) => { if (vigente) setFichaRemota(f ? { clave, id: f.id, full_name: f.full_name } : null); })
        .catch(() => { if (vigente) setFichaRemota(null); });
    }, 350);
    return () => { vigente = false; clearTimeout(t); };
  }, [open, businessId, clientPhone, matchedLocal]);
  const matchedClient = React.useMemo(() => {
    if (matchedLocal) return matchedLocal;
    if (fichaRemota && fichaRemota.clave === claveTelefono(clientPhone)) {
      return { id: fichaRemota.id, full_name: fichaRemota.full_name, name: fichaRemota.full_name ?? "" } as Pick<Client, "id" | "full_name" | "name">;
    }
    return null;
  }, [matchedLocal, fichaRemota, clientPhone]);

  // Autocompleta nombre/apellido con lo que el cliente ya tenga guardado en
  // cuanto el teléfono matchea — nunca se pisa lo cargado, solo se completa.
  // Si el teléfono deja de matchear (se borró o se corrigió), se desvincula
  // para no asignar el turno al cliente equivocado; al guardar se crea uno
  // nuevo con los datos que haya en pantalla en ese momento.
  React.useEffect(() => {
    if (matchedClient) {
      if (clientId !== matchedClient.id) {
        setClientId(matchedClient.id);
        const fullName = matchedClient.full_name ?? matchedClient.name ?? "";
        setClientFirstName(fullName.split(" ")[0] ?? "");
        setClientLastName(fullName.split(" ").slice(1).join(" "));
      }
    } else if (clientId && !(contactoOculto && !clientPhone.trim())) {
      setClientId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedClient]);

  React.useEffect(() => {
    setTelefonoReal("");
    if (!clientId || isEdit || !businessId) {
      setTelefonoFalta(false);
      return;
    }
    let vivo = true;
    void (supabase.rpc as any)("clientes_telefono_falta_v1", { p_business: businessId, p_client: clientId }).then(
      ({ data, error }: { data: unknown; error: unknown }) => {
        if (vivo) setTelefonoFalta(!error && data === true);
      },
    );
    return () => {
      vivo = false;
    };
  }, [clientId, isEdit, businessId]);

  // Elegir un cliente existente desde "Buscar cliente": lo vincula y cierra
  // (o nunca llega a abrir) el formulario de alta — nunca duplicar un
  // cliente que ya se está usando. Si se venía tipeando uno nuevo, se
  // descarta ese borrador para no mezclar datos de dos personas distintas.
  const pickExistingClient = (c: ClientLiteResult) => {
    setClientId(c.id);
    setClientPhone(c.phone ?? "");
    setClientFirstName((c.name ?? "").split(" ")[0] ?? "");
    setClientLastName((c.name ?? "").split(" ").slice(1).join(" "));
    setShowNewClientForm(false);
    setClientSearchQuery("");
  };

  // "Agregar cliente": recién acá se despliegan Teléfono/Nombre/Apellido.
  const startNewClient = () => {
    setShowNewClientForm(true);
    setClientId("");
    setClientPhone("");
    setClientEmail("");
    setClientOrigen("");
    setClientOrigenOtro("");
    setClientFirstName("");
    setClientLastName("");
  };

  // Volver a buscar — deshace tanto un cliente ya elegido como un alta a
  // medio completar.
  const clearClientSelection = () => {
    setClientId("");
    setClientPhone("");
    setClientEmail("");
    setClientOrigen("");
    setClientOrigenOtro("");
    setClientFirstName("");
    setClientLastName("");
    setShowNewClientForm(false);
    setClientSearchQuery("");
  };

  const selectedService = React.useMemo(
    () => services.find((s) => s.id === serviceId || s.name === serviceName),
    [services, serviceId, serviceName],
  );

  // Mismo criterio que la Página Pública: vigente ahora (isPromotionCurrentlyValid)
  // y aplicable al servicio/profesional elegidos (isPromotionApplicable) — nunca
  // hardcodeado, siempre contra las promos reales del negocio.
  const validPromotions = React.useMemo(() => {
    if (!selectedService?.id) return [];
    const now = new Date();
    return promotions.filter(
      (p) =>
        isPromotionCurrentlyValid(p, now) &&
        isPromotionApplicable(p, { serviceId: selectedService.id, employeeId: employeeId || null, category: null }),
    );
  }, [promotions, selectedService, employeeId]);

  // Si el turno YA tenía esta misma promo al abrir el diálogo y ni el
  // servicio ni el profesional cambiaron en esta edición, la promo se
  // conserva siempre — sin importar si hoy (fecha actual) ya no estaría
  // vigente, activa o dentro del catálogo. De lo contrario, abrir un turno
  // viejo para corregir la hora o una nota bastaba para borrarle la promo
  // en silencio. Recién se reevalúa contra el catálogo actual si el usuario
  // tocó servicio o profesional, o eligió otra promo del selector.
  const promotionUnchangedFromOriginal =
    !!appointment &&
    (appointment.promotion_id ?? "") === promotionId &&
    !!promotionId &&
    employeeId === (appointment.employee_id ?? "") &&
    (!selectedService || selectedService.name === appointment.service_name);

  // Si el servicio/profesional cambia y la promo elegida deja de ser válida
  // para la nueva combinación, se limpia — nunca se deja una promo prevista
  // que ya no aplicaría. No aplica si la promo es la que ya tenía el turno
  // sin cambios relevantes (ver promotionUnchangedFromOriginal arriba).
  React.useEffect(() => {
    if (promotionUnchangedFromOriginal) return;
    if (promotionId && !validPromotions.some((p) => p.id === promotionId)) {
      setPromotionId("");
    }
  }, [promotionId, validPromotions, promotionUnchangedFromOriginal]);

  const selectedPromotion = validPromotions.find((p) => p.id === promotionId) ?? null;
  // Para el preview en pantalla: si se preserva la promo original de un
  // turno viejo, se usa el snapshot congelado (puede no estar en
  // validPromotions si ya no está vigente/activa) — nunca el catálogo
  // actual, que podría no tenerla más.
  const effectivePromotionPreview = promotionUnchangedFromOriginal
    ? (appointment!.promotion_snapshot as unknown as Promotion | null) ?? selectedPromotion
    : selectedPromotion;
  const discountedPrice = effectivePromotionPreview ? applyPromotionDiscount(price, effectivePromotionPreview) : price;
  const promotionDiscountLabel = effectivePromotionPreview
    ? effectivePromotionPreview.discountType === "percent"
      ? `-${Number(effectivePromotionPreview.discountValue) || 0}%`
      : `-$${(Number(effectivePromotionPreview.discountValue) || 0).toLocaleString("es-AR")}`
    : "";

  // La regla "para todos los clientes" se puede resolver acá; "primera vez" y "faltó" las resuelve
  // el servidor según quién sea el cliente (no se pide seña a ciegas a todos).
  const requiresDeposit = !!(() => {
    if (!senasConfig?.enabled || !selectedService?.id) return false;
    const cfg = senasConfig as any;
    if (cfg.rules) {
      const all = cfg.rules.all;
      return !!all?.enabled && (!!all.all_services || (Array.isArray(all.services) && all.services.includes(selectedService.id)));
    }
    // Configuración anterior (sin `rules`).
    return (
      (Array.isArray(cfg.always_services) && cfg.always_services.includes(selectedService.id))
      || (cfg.trigger !== "conditional"
        && (cfg.scope === "all" || (Array.isArray(cfg.services) && cfg.services.includes(selectedService.id))))
    );
  })();

  const depositAmount = React.useMemo(() => {
    if (!requiresDeposit || !senasConfig) return 0;
    // La regla «Todos los clientes» tiene su propio importe; si no, el general.
    const regla = ((senasConfig as any).rules?.all ?? {}) as { amount_type?: string; amount_value?: number };
    const tipo = regla.amount_type ?? senasConfig.amount_type;
    const valor = Number(regla.amount_value) > 0 ? Number(regla.amount_value) : Number(senasConfig.amount_value) || 0;
    // Sobre el precio que paga el cliente: con promo, el precio ya descontado.
    const base = Number(discountedPrice) || 0;
    if (tipo === "fixed") return Math.min(valor, base || valor);
    return Math.round(base * Math.min(valor, 100) / 100);
  }, [requiresDeposit, senasConfig, discountedPrice]);

  const pickService = (id: string) => {
    setServiceId(id);
    const s = services.find((x) => x.id === id);
    if (s) setServiceName(s.name);
  };

  // Precio/duración del servicio elegido, resueltos con el mismo resolver
  // que usan Caja y la Página Pública (`resolveServicePricing`) — respeta el
  // override por profesional si existe, o el estándar si no. Se recalcula
  // si el usuario cambia de profesional después de elegir el servicio. No
  // corre al abrir un turno YA existente para editar (`serviceId` arranca
  // vacío en ese caso — ver efecto de arriba), así que nunca pisa el precio
  // congelado de un turno ya guardado sin que el usuario vuelva a elegir el
  // servicio explícitamente.
  React.useEffect(() => {
    if (!serviceId) return;
    const s = services.find((x) => x.id === serviceId);
    if (!s) return;
    const resolved = resolveServicePricing(
      { id: s.id, price: s.price, duration_min: s.duration },
      employeeId || null,
      employeeServiceOverrides,
    );
    setPrice(resolved.price);
    setDuration(resolved.duration_min);
  }, [serviceId, employeeId, services, employeeServiceOverrides]);

  const resetForAnother = () => {
    setClientId("");
    setClientFirstName("");
    setClientLastName("");
    setClientPhone("");
    setClientEmail("");
    setClientOrigen("");
    setClientOrigenOtro("");
    setClientSearchQuery("");
    setShowNewClientForm(false);
    setServiceId("");
    setServiceName("");
    setPrice(0);
    setDuration(30);
    setNotes("");
    setInternalNotes("");
    setStatus("pending");
    limpiarSena();
  };

  // Teléfono = identificador principal. Si ya hay un cliente vinculado
  // (matchedClient, ver arriba) se reutiliza tal cual, sin tocar sus datos.
  // Si no, se crea uno nuevo con SOLO teléfono + nombre/apellido — nunca se
  // guardan mail, "cómo nos conoció" ni ningún otro campo inventado acá
  // (quedan null, los completa la reserva pública si el cliente reserva
  // online más adelante con el mismo teléfono).
  const createClientIfNeeded = async () => {
    if (clientId) {
      if (telefonoFalta && !isEdit) {
        const { error } = await (supabase.rpc as any)("clientes_completar_telefono_v1", {
          p_business: businessId,
          p_client: clientId,
          p_telefono: telefonoReal.trim(),
        });
        if (error) throw new Error(error.message);
        setTelefonoFalta(false);
      }
      return clientId;
    }

    const phone = clientPhone.trim();
    if (!phone) throw new Error("Ingresá el teléfono del cliente.");
    if (errorTelefono(phone)) throw new Error(errorTelefono(phone));
    if (clientEmail.trim() && !emailValido(clientEmail)) throw new Error("El email no es válido (por ejemplo cliente@email.com).");

    // Chequeo defensivo final contra la lista ya cargada — nunca crear un
    // cliente duplicado para el mismo teléfono, aunque por alguna razón el
    // efecto de matching de arriba no haya alcanzado a correr todavía.
    const clave = claveTelefono(phone);
    const existing = clave.length >= MIN_PHONE_DIGITS_FOR_MATCH ? clients.find((c) => c.phone && claveTelefono(c.phone) === clave) : undefined;
    if (existing) return existing.id;

    const fullName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim();

    // El servidor vuelve a buscar el teléfono en todo el negocio (no duplica fichas de otra sucursal) y aplica los
    // permisos del rol para registrar.
    const r = await registrarCliente({
      businessId,
      branchId: await resolveBranchIdForWrite(),
      nombre: fullName,
      telefono: phone,
      email: EMAIL_OK.test(clientEmail.trim()) ? clientEmail.trim() : null,
      origen: clientOrigen || null,
      origenOtro: acquisitionChannelRequiresText(clientOrigen) ? clientOrigenOtro.trim() || null : null,
    });
    return r.id;
  };

  // Inserta (o actualiza, si isEdit) cada fecha ya validada. `resolvedClientId`
  // se resuelve una sola vez antes de llamar acá (nunca duplica el cliente
  // nuevo aunque se reintente). `seriesId` se pasa solo para series nuevas —
  // en cualquier otro caso se preserva el recurring_series_id que el turno
  // ya tuviera (nunca se desvincula por accidente al editar un campo suelto).
  const commitCreate = async (
    dates: Date[],
    addAnother: boolean,
    resolvedClientId: string,
    seriesId: string | null,
  ) => {
    const fullClientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim() || clientPhone.trim();
    const mergedNotes = [notes.trim(), internalNotes.trim() ? `Observación interna: ${internalNotes.trim()}` : ""]
      .filter(Boolean)
      .join("\n");
    // Una sola resolución para todas las fechas de esta tanda (serie) — no
    // una query por fecha.
    const writeBranchId = await resolveBranchIdForWrite();

    if (employeeId) {
      // Si el horario estaba bloqueado y ahora se carga un turno real, el
      // bloqueo se libera. Así nunca quedan el bloqueo y el turno
      // superpuestos en la misma columna.
      for (const date of dates) {
        await clearOverlappingBlocks(employeeId, date.toISOString(), Number(duration) || 30);
      }
    }

    const registraSena = !isEdit && dejaSena && Number(senaMonto) > 0;
    let errorSena: string | null = null;
    let errorFoto: string | null = null;
    const foto = registraSena && senaMedio === "transfer" ? senaFoto : null;

    for (const [dateIndex, date] of dates.entries()) {
      // En una serie, la seña recibida corresponde solo al primer turno.
      const conSena = registraSena && dateIndex === 0;
      const guardado = await saveAppointment({
        // Un solo correo por tanda; los clientes recurrentes no reciben confirmación (solo el
        // recordatorio de 2 horas antes, ver due_booking_reminders).
        notifyClient: !isEdit && dateIndex === 0 && !seriesId,
        client_email: EMAIL_OK.test(clientEmail.trim()) ? clientEmail.trim() : null,
        id: isEdit ? appointment?.id ?? null : null,
        business_id: businessId,
        branch_id: writeBranchId,
        client_id: resolvedClientId || null,
        client_name: fullClientName,
        employee_id: employeeId || null,
        service_name: serviceName.trim(),
        service_price: Number(price) || 0,
        duration_min: Number(duration) || 30,
        starts_at: date.toISOString(),
        status,
        notes: mergedNotes || null,
        deposit_amount: requiresDeposit && !conSena ? depositAmount : null,
        deposit_paid: requiresDeposit && !conSena ? 0 : null,
        deposit_status: requiresDeposit && !conSena ? "pending" : null,
        created_by_name: createdByName,
        created_by_role: createdByRole,
        // Si la promo es la misma que ya tenía el turno y ni servicio ni
        // profesional cambiaron, se reescribe el snapshot ORIGINAL (nunca el
        // catálogo actual) — así sobrevive editar/reprogramar aunque la
        // promo ya no esté vigente o se haya borrado del catálogo.
        promotion_id: promotionUnchangedFromOriginal
          ? appointment!.promotion_id ?? null
          : selectedPromotion?.id ?? null,
        promotion_snapshot: promotionUnchangedFromOriginal
          ? appointment!.promotion_snapshot ?? null
          : selectedPromotion
            ? { name: selectedPromotion.name, discountType: selectedPromotion.discountType, discountValue: selectedPromotion.discountValue }
            : null,
        recurring_series_id: seriesId ?? (isEdit ? appointment?.recurring_series_id ?? null : null),
      });
      if (conSena) {
        const turnoId = (guardado as { id?: string } | undefined)?.id;
        try {
          if (!turnoId) throw new Error("No se pudo identificar el turno.");
          const { data, error } = await (supabase.rpc as any)("record_deposit_received_v1", {
            p_appointment_id: turnoId,
            p_amount: Number(senaMonto),
            p_method: senaMedio,
            p_note: null,
          });
          if (error) throw error;
          if (!data?.ok) throw new Error(data?.error ?? "No se pudo registrar la seña.");
          if (foto) {
            // La seña ya quedó registrada: si falla la foto, solo se avisa.
            const subida = await (supabase.rpc as any)("attach_deposit_proof_v1", {
              p_deposit_id: data.deposit_id,
              p_mime: foto.mime,
              p_data: foto.data,
            });
            if (subida.error || !subida.data?.ok) errorFoto = subida.error?.message ?? subida.data?.error ?? "Error al subir";
          }
        } catch (e) {
          errorSena = (e as Error).message;
        }
      }
    }

    // "Este y los siguientes": propaga los mismos campos de contenido a los
    // demás turnos de la serie con fecha >= la de este turno (nunca el
    // patrón de días/horario ni turnos pasados/cobrados/cancelados — ver
    // applyToFollowingInSeries).
    if (isEdit && editScope === "following" && appointment?.recurring_series_id && appointment.id) {
      try {
        await applyToFollowingInSeries(appointment.recurring_series_id, appointment.starts_at, appointment.id, {
          service_name: serviceName.trim(),
          service_price: Number(price) || 0,
          duration_min: Number(duration) || 30,
          employee_id: employeeId || null,
          notes: mergedNotes || null,
        });
      } catch (e) {
        toast.error(`Se guardó este turno, pero no se pudo actualizar el resto de la serie: ${(e as Error).message}`);
      }
    }

    const suffix = dates.length > 1 ? ` (${dates.length} reservas)` : "";
    toast.success(isEdit ? "Reserva actualizada" : `Reserva guardada${suffix}`);
    if (errorSena) {
      toast.error(`El turno se guardó, pero la seña no: ${errorSena}`, { duration: 10000 });
    } else if (registraSena) {
      toast.success(`Seña de $${Math.round(Number(senaMonto)).toLocaleString("es-AR")} registrada`);
      if (errorFoto) toast.error(`No se pudo guardar el comprobante: ${errorFoto}`, { duration: 10000 });
    }

    if (requiresDeposit && !isEdit && !registraSena) {
      toast.info(senasConfig?.message || "Este servicio requiere seña. La reserva queda con seña pendiente.");
    }

    onSaved();
    if (addAnother && !isEdit) {
      resetForAnother();
    } else {
      onOpenChange(false);
    }
  };

  const submit = async (addAnother = false, skipBreakConfirm = false) => {
    if (!clientId) {
      if (!clientPhone.trim()) return toast.error("Ingresá el teléfono del cliente.");
      if (!clientFirstName.trim()) return toast.error("Ingresá el nombre del cliente.");
      if (!clientLastName.trim()) return toast.error("Ingresá el apellido del cliente.");
    }
    if (clientId && telefonoFalta && !isEdit) {
      if (!telefonoReal.trim()) return toast.error("Pedile al cliente su número de teléfono real y cargalo.");
      if (errorTelefono(telefonoReal)) return toast.error(errorTelefono(telefonoReal));
    }
    if (!employeeId) return toast.error("Elegí un profesional.");
    if (!serviceName.trim()) return toast.error("Elegí un servicio.");
    if (!dateValue || !hourValue || !minuteValue) return toast.error("Falta la fecha y hora.");

    const start = buildLocalDate(dateValue, hourValue, minuteValue);
    // El casillero que se tocó en la Agenda para abrir este formulario solo
    // preseleccionó una hora inicial — nunca decidió que el turno fuera
    // inválido. La validación de "horario que ya pasó" se hace acá, recién
    // al confirmar, contra la hora FINAL que el usuario dejó cargada (pudo
    // haberla cambiado dentro del formulario). Solo aplica a turnos nuevos:
    // editar un turno que ya ocurrió (agregar notas, marcarlo cobrado, etc.)
    // tiene que seguir funcionando sin este bloqueo.
    if (!isEdit && start.getTime() < Date.now()) {
      return toast.error("No podés crear turnos en horarios que ya pasaron.");
    }

    // El profesional solo puede atender los servicios que tiene habilitados (Configuración → Equipo).
    if (serviceId && employeeId && !isServiceOfferedByEmployee(serviceId, employeeId, employeeServiceOverrides)) {
      return toast.error("Este profesional no tiene habilitado ese servicio. Habilitalo en Configuración → Equipo o elegí otro profesional.");
    }

    if (preparandoFoto) return toast.error("Esperá un momento: se está preparando el comprobante.");
    if (!isEdit && dejaSena && !(Number(senaMonto) > 0)) {
      return toast.error("Ingresá el monto de la seña o tocá «Quitar seña».");
    }

    if (!isEdit && bookingWindowEnd && start.getTime() > bookingWindowEnd.getTime()) {
      return toast.error(`Solo se puede agendar hasta ${maxAdvanceDays} días de anticipación (Configuración → Horarios).`);
    }

    setBusy(true);
    try {
      const dates = isEdit ? [start] : getRepeatDates(start, repeat, bookingWindowEnd);
      // Serie de verdad (>1 fecha) solo aplica a turnos nuevos — editar
      // siempre es una sola fecha (§ handleEdit más abajo cubre "este y los
      // siguientes" como una operación aparte, no acá).
      const isSeries = !isEdit && dates.length > 1;

      // ── Schedule validation ──────────────────────────────────────────────
      // Resuelve la prioridad de horarios (especial profesional → normal
      // profesional → especial negocio → normal negocio) para cada fecha.
      // "Fuera de horario laboral" sigue siendo un bloqueo duro; "dentro de
      // un descanso" se puede confirmar y continuar (gate global, sin
      // cambios). En una serie, una fecha con bloqueo duro NO aborta todo
      // el lote — se descarta esa fecha puntual y se sigue con el resto.
      let hitsBreak = false;
      const failedDates: { date: Date; reason: string }[] = [];
      const scheduleOkDates: Date[] = [];
      for (const date of dates) {
        const day = resolveDaySchedule(
          schedule,
          employeeSchedules,
          businessSpecialDates,
          employeeSpecialDates,
          employeeId || null,
          date,
        );
        const schedErr = checkDaySchedule(day, date, Number(duration) || 30);
        if (!schedErr) {
          scheduleOkDates.push(date);
          continue;
        }
        if (schedErr.includes("descanso")) {
          if (skipBreakConfirm) scheduleOkDates.push(date);
          else hitsBreak = true;
          continue;
        }
        if (isSeries) {
          failedDates.push({ date, reason: schedErr });
          continue;
        }
        toast.error(schedErr);
        setBusy(false);
        return;
      }
      if (hitsBreak) {
        setBusy(false);
        setPendingSubmit({ addAnother });
        setBreakConfirmOpen(true);
        return;
      }
      // ─────────────────────────────────────────────────────────────────────

      // ── Overlap validation (solo lectura acá — no crea ni borra nada
      //    todavía, para poder mostrar el resumen de la serie sin haber
      //    tocado la base) ─────────────────────────────────────────────────
      const okDates: Date[] = [];
      if (employeeId) {
        for (const date of scheduleOkDates) {
          const conflict = await checkOverlap(
            employeeId,
            date.toISOString(),
            Number(duration) || 30,
            isEdit ? (appointment?.id ?? null) : null,
          );
          if (conflict) {
            const conflictTime = new Date(conflict.starts_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
            const reason = `Ya hay un turno en ese horario (${conflictTime}${conflict.client_name ? ` · ${conflict.client_name}` : ""})`;
            if (isSeries) {
              failedDates.push({ date, reason });
              continue;
            }
            // El turno nuevo empieza ANTES que el otro y solo lo pisa al final: se ofrece acortar la duración para que
            // termine cuando empieza el otro (en vez de obligar a mover el otro turno o cambiar la duración a mano).
            const conflictStart = new Date(conflict.starts_at);
            const huecoMin = Math.floor((conflictStart.getTime() - date.getTime()) / 60_000);
            if (!isSeries && conflictStart.getTime() > date.getTime() && huecoMin >= 15) {
              setBusy(false);
              const acortar = await confirmarClippr({
                titulo: "Ese horario se pisa con otro turno",
                texto: `${conflict.client_name ? `${conflict.client_name} tiene` : "Hay"} un turno a las ${conflictTime}. ¿Acortás este turno a ${huecoMin} min para que termine justo cuando empieza ese?`,
                confirmar: "Acortar duración",
              });
              if (acortar) {
                setDuration(huecoMin);
                toast.success(`Duración ajustada a ${huecoMin} min. Tocá Guardar para confirmar.`);
              }
              return;
            }
            toast.error(`Este profesional ya tiene un turno en ese horario (${conflictTime}${conflict.client_name ? ` · ${conflict.client_name}` : ""}).`);
            setBusy(false);
            return;
          }
          okDates.push(date);
        }
      } else {
        okDates.push(...scheduleOkDates);
      }
      // ─────────────────────────────────────────────────────────────────────

      if (isSeries) {
        // Nada se crea todavía — se confirma desde el panel de resumen
        // (ver confirmRepeatSummary), donde recién ahí se resuelve/crea el
        // cliente y se insertan las reservas.
        setBusy(false);
        setRepeatSummary({ addAnother, okDates, failedDates });
        return;
      }

      const resolvedClientId = await createClientIfNeeded();
      await commitCreate(okDates, addAnother, resolvedClientId, isEdit ? (appointment?.recurring_series_id ?? null) : null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Confirma la creación de la serie desde el resumen: crea primero el row
  // en recurring_series (fuente de verdad para "editar/finalizar
  // recurrencia" y para el top-up de series sin fecha de finalización) y
  // recién después cada turno ya validado, vinculado a esa serie.
  const confirmRepeatSummary = async () => {
    if (!repeatSummary) return;
    if (repeatSummary.okDates.length === 0) {
      toast.error("Ninguna fecha pudo generarse — no se creó nada.");
      setRepeatSummary(null);
      return;
    }
    setBusy(true);
    try {
      const resolvedClientId = await createClientIfNeeded();
      const fullClientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim() || clientPhone.trim();
      const lastDate = repeatSummary.okDates[repeatSummary.okDates.length - 1];

      const { data: seriesRow, error: seriesError } = await supabase
        .from("recurring_series")
        .insert({
          business_id: businessId,
          client_id: resolvedClientId || null,
          client_name: fullClientName,
          employee_id: employeeId || null,
          service_name: serviceName.trim(),
          service_price: Number(price) || 0,
          duration_min: Number(duration) || 30,
          weekdays: repeat.weekdays,
          every_weeks: repeat.everyWeeks,
          start_time: `${hourValue}:${minuteValue}`,
          end_mode: repeat.endMode,
          end_count: repeat.endMode === "count" ? Number(repeat.count) || null : null,
          end_until: repeat.endMode === "until" && repeat.until ? repeat.until : null,
          last_generated_until: lastDate ? lastDate.toISOString().slice(0, 10) : null,
          created_by_name: createdByName,
          created_by_role: createdByRole,
        } as Record<string, unknown>)
        .select()
        .single();
      if (seriesError) throw new Error(seriesError.message);

      await commitCreate(repeatSummary.okDates, repeatSummary.addAnother, resolvedClientId, seriesRow.id as string);
      setRepeatSummary(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hourOptions = Array.from({ length: 24 }, (_, i) => pad(i));
  const minuteOptions = Array.from({ length: 12 }, (_, i) => pad(i * 5));

  const previewClientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim() || clientPhone.trim();

  // Misma validación que corre adentro de submit() (líneas de arriba), pero
  // acá en modo "lectura" para habilitar/deshabilitar el botón de forma
  // proactiva en vez de dejar que el usuario lo toque y recién ahí se
  // entere por un toast de qué le falta.
  const isFormValid =
    (clientId
      ? true
      : !!clientPhone.trim() && !!clientFirstName.trim() && !!clientLastName.trim()) &&
    !!employeeId &&
    !!serviceName.trim() &&
    !!dateValue && !!hourValue && !!minuteValue;

  return (
    <>
    <Wrapper
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Editar reserva" : "Nueva reserva"}
      footer={
        <>
          <Button variant="outline" className="h-11 flex-1" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button className="h-11 flex-1 px-5" onClick={() => submit(false)} disabled={busy || !isFormValid}>
            {busy ? <Loader2 className="size-4 mr-2 animate-spin" /> : null}
            {isEdit ? "Guardar cambios" : "Guardar reserva"}
          </Button>
        </>
      }
    >
        <div className={"grid gap-4" + (presentation === "premium" ? " [&_section]:rounded-2xl [&_section]:border-white/10 [&_section]:bg-white/[0.03] [&_section]:p-4 [&_section]:[background-image:radial-gradient(110%_90%_at_100%_0%,rgba(79,125,255,0.16),transparent_62%),radial-gradient(90%_80%_at_0%_100%,rgba(139,92,246,0.12),transparent_65%)] [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:normal-case [&_h3]:tracking-normal [&_h3]:text-white [&_label]:text-sm [&_label]:font-semibold [&_label]:normal-case [&_label]:tracking-normal [&_label]:text-white [&_input]:h-10 [&_input]:rounded-lg [&_input]:border-white/10 [&_input]:bg-white/[0.04] [&_button[role=combobox]]:h-10 [&_button[role=combobox]]:rounded-lg [&_button[role=combobox]]:border-white/10 [&_button[role=combobox]]:bg-white/[0.04]" : "")}>
          {/* Fecha y hora — compact */}
          <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground uppercase tracking-wider"><CalendarDays className="h-3.5 w-3.5 text-primary" /> Fecha y hora</h3>
              {!isEdit && (
                <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setRepeatOpen(true)}>
                  <Repeat2 className="h-3.5 w-3.5 mr-1" /> Repetir
                </Button>
              )}
            </div>
            <div className="space-y-2">
              <AppointmentDatePicker value={dateValue} onChange={setDateValue} maxDate={isEdit ? null : bookingWindowEnd} />
              {/* "hs" describe el horario completo (hora : minuto), no un
                  selector individual — así no se lee raro como "14 hs". */}
              <div className="flex items-center gap-1.5">
                <Select value={hourValue} onValueChange={setHourValue}>
                  <SelectTrigger className="h-9 flex-1 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {hourOptions.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                  </SelectContent>
                </Select>
                <span className="text-sm font-semibold text-muted-foreground">:</span>
                <Select value={minuteValue} onValueChange={setMinuteValue}>
                  <SelectTrigger className="h-9 flex-1 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {minuteOptions.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
                <span className="shrink-0 text-sm font-medium text-muted-foreground">hs</span>
              </div>
            </div>
            {repeat.enabled && !isEdit && (
              <Badge variant="secondary" className="w-fit text-xs">Repite {repeat.weekdays.length} día(s)</Badge>
            )}
          </section>

          {/* Este turno pertenece a una recurrencia — elegir si el cambio
              aplica solo acá o también a los siguientes de la serie. Nunca
              afecta el patrón de días/horario (eso es "Editar recurrencia"
              desde la ficha del cliente). */}
          {isEdit && appointment?.recurring_series_id && (
            <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Este turno es parte de una recurrencia
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditScope("only")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-medium transition",
                    editScope === "only" ? "border-primary bg-primary/10 text-foreground" : "border-white/10 text-muted-foreground hover:bg-white/5",
                  )}
                >
                  Solo este turno
                </button>
                <button
                  type="button"
                  onClick={() => setEditScope("following")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-medium transition",
                    editScope === "following" ? "border-primary bg-primary/10 text-foreground" : "border-white/10 text-muted-foreground hover:bg-white/5",
                  )}
                >
                  Este y los siguientes
                </button>
              </div>
            </section>
          )}

          {/* Cliente — buscar primero entre los existentes (teléfono/nombre/
              apellido); "Agregar cliente" recién ahí despliega el alta
              (Teléfono/Nombre/Apellido, los tres obligatorios). Elegir un
              cliente existente oculta el alta — nunca se muestran los dos
              a la vez, para no duplicar. El teléfono sigue siendo el
              identificador principal: si matchea uno existente mientras se
              está dando de alta (matchedClient), se vincula solo. Sin mail
              ni "cómo nos conoció" acá — eso sigue siendo exclusivo de la
              reserva pública. */}
          <section className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2.5">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cliente</h3>

            {clientId ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-400/[0.06] px-3 py-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {`${clientFirstName} ${clientLastName}`.trim() || "Sin nombre"}
                  </p>
                  {clientPhone && <p className="truncate text-xs text-muted-foreground">{clientPhone}</p>}
                </div>
                <button
                  type="button"
                  onClick={clearClientSelection}
                  className="shrink-0 text-xs text-muted-foreground hover:text-foreground border border-white/10 rounded-md px-2 py-1 bg-white/[0.04] hover:bg-white/[0.08] transition-colors"
                >
                  Cambiar
                </button>
              </div>
            ) : null}
            {clientId && telefonoFalta && !isEdit ? (
              <div className="grid gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] p-2.5">
                <p className="text-xs text-amber-200">Este cliente no tiene un teléfono real. Pedíselo y cargalo para agendar.</p>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    className="pl-8 h-9"
                    type="tel"
                    inputMode="tel"
                    value={telefonoReal}
                    onChange={(e) => setTelefonoReal(limpiarTelefono(e.target.value))}
                    placeholder="Teléfono real *"
                  />
                </div>
              </div>
            ) : null}
            {clientId ? null : (
              <div className="grid gap-2">
                <ClientPicker
                  value={clientSearchQuery}
                  onChange={setClientSearchQuery}
                  onPick={pickExistingClient}
                  businessId={businessId}
                />

                {!showNewClientForm ? (
                  <button
                    type="button"
                    onClick={startNewClient}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar cliente
                  </button>
                ) : (
                  <div className="grid gap-2 rounded-lg border border-white/10 bg-white/[0.015] p-2.5">
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                      <Input
                        className="pl-8 h-9"
                        type="tel"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(limpiarTelefono(e.target.value))}
                        placeholder="Teléfono *"
                        autoFocus
                      />
                    </div>

                    {matchedClient && (
                      <div className="flex items-center gap-1.5 text-xs text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Cliente existente — datos completados automáticamente
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <Input className="h-8 text-sm" value={clientFirstName} onChange={(e) => setClientFirstName(e.target.value)} placeholder="Nombre *" />
                      <Input className="h-8 text-sm" value={clientLastName} onChange={(e) => setClientLastName(e.target.value)} placeholder="Apellido *" />
                    </div>
                    <Input
                      className="h-8 text-sm"
                      type="email"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="Email (opcional, para enviarle la confirmación)"
                    />
                    <AcquisitionSourceField
                      value={clientOrigen}
                      onChange={setClientOrigen}
                      customValue={clientOrigenOtro}
                      onCustomChange={setClientOrigenOtro}
                      questionLabel="¿Cómo nos conoció? (opcional)"
                      otroBelow
                      triggerClassName="h-8 text-sm"
                      inputClassName="h-8 text-sm"
                    />
                  </div>
                )}
              </div>
            )}
            {isEdit && clientId ? <EnviarAvisoCliente clientId={clientId} /> : null}
          </section>

          {/* Servicio (y Profesional, solo cuando hay más de uno para elegir) */}
          <section className="rounded-xl border border-white/10 bg-white/[0.025] p-3 space-y-3">
            <h3 className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground uppercase tracking-wider">
              <Scissors className="h-3.5 w-3.5 text-primary" />
              {employees.length > 1 ? "Profesional y servicio" : "Servicio"}
            </h3>
            <div className="space-y-3">
              {employees.length > 1 && (
                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Profesional</Label>
                  <Select value={employeeId} onValueChange={setEmployeeId}>
                    <SelectTrigger className="h-10 text-sm w-full"><SelectValue placeholder="Profesional" /></SelectTrigger>
                    <SelectContent>
                      {employees
                        .filter((e) => e.is_active !== false || e.id === employeeId)
                        .map((e) => <SelectItem key={e.id} value={e.id}>{e.full_name ?? e.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Servicio</Label>
                <Select value={serviceId} onValueChange={pickService}>
                  <SelectTrigger className="h-10 text-sm w-full border-white/20 hover:border-white/30 transition-colors [&>svg]:opacity-80 data-[placeholder]:text-white/55">
                    <SelectValue placeholder="Elegí un servicio" />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {selectedService && validPromotions.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Promoción</Label>
                  <Select value={promotionId || "none"} onValueChange={(v) => setPromotionId(v === "none" ? "" : v)}>
                    <SelectTrigger className="h-9 text-sm w-full"><SelectValue placeholder="Sin promoción" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sin promoción</SelectItem>
                      {validPromotions.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} ({p.discountType === "percent" ? `-${Number(p.discountValue) || 0}%` : `-$${(Number(p.discountValue) || 0).toLocaleString("es-AR")}`})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            {requiresDeposit && !dejaSena && (
              <div className="rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-3 py-2 text-xs">
                🟡 Requiere seña: ${Math.round(depositAmount).toLocaleString("es-AR")}
              </div>
            )}
            {!isEdit && senasConfig?.enabled && !dejaSena && (
              <button
                type="button"
                onClick={() => {
                  setSenaMonto(requiresDeposit && depositAmount > 0 ? String(Math.round(depositAmount)) : "");
                  setDejaSena(true);
                }}
                className="flex h-11 w-full items-center justify-center rounded-full border border-amber-300/55 bg-amber-400/10 text-sm font-semibold text-amber-200 transition hover:bg-amber-400/20"
              >
                + Dejar seña
              </button>
            )}
            {!isEdit && dejaSena && (
              <div className="space-y-2.5 rounded-2xl border border-amber-300/35 bg-amber-400/[0.07] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">Seña recibida</span>
                  <button type="button" onClick={limpiarSena} className="text-xs font-semibold text-white/60 underline-offset-2 hover:underline">
                    Quitar seña
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={conPuntos(senaMonto)}
                  onChange={(e) => setSenaMonto(soloDigitos(e.target.value))}
                  placeholder="Monto ($)"
                  aria-label="Monto de la seña"
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-base font-semibold tabular-nums text-white outline-none placeholder:text-white/40 focus:border-violet-400/50"
                />
                <div className="grid grid-cols-2 gap-2">
                  {([["cash", "Efectivo"], ["transfer", "Transferencia"]] as const).map(([valor, texto]) => (
                    <button
                      key={valor}
                      type="button"
                      aria-pressed={senaMedio === valor}
                      onClick={() => setSenaMedio(valor)}
                      className={`h-11 rounded-full border text-sm font-semibold transition ${
                        senaMedio === valor ? "border-amber-300/60 bg-amber-400/20 text-amber-200" : "border-white/10 bg-white/[0.04] text-white/65"
                      }`}
                    >
                      {texto}
                    </button>
                  ))}
                </div>
                {senaMedio === "transfer" && (
                  <div className="space-y-1.5">
                    <label className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-dashed border-white/25 bg-white/[0.04] px-3 text-sm font-semibold text-white/85">
                      <span className="truncate">
                        {preparandoFoto ? "Preparando…" : senaFoto ? `✓ ${senaFoto.nombre}` : "Adjuntar comprobante (opcional)"}
                      </span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="sr-only"
                        onChange={(e) => {
                          void elegirFoto(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {senaFoto && (
                      <button type="button" onClick={() => setSenaFoto(null)} className="w-full text-center text-xs font-semibold text-white/60 underline-offset-2 hover:underline">
                        Quitar comprobante
                      </button>
                    )}
                  </div>
                )}
                <div className="text-xs text-white/55">Entra en Caja y se descuenta sola al cobrar el turno.</div>
              </div>
            )}
            {isEdit && (
              <Select value={status} onValueChange={(v) => setStatus(v as ApptStatus)}>
                <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pendiente</SelectItem>
                  <SelectItem value="confirmed">Confirmado</SelectItem>
                </SelectContent>
              </Select>
            )}
          </section>

          {/* Nota — simple, expands only if needed */}
          <div>
            <Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Agregar nota..." className="min-h-10 text-sm resize-none" />
          </div>
        </div>

        {/* Premium summary — solo desktop. En mobile el formulario ya
            muestra fecha/hora, cliente, servicio y nota arriba: repetir
            todo eso acá abajo en una tarjeta aparte era puro scroll extra
            sin info nueva. !isMobileView evita el render directamente (no
            un className hidden que igual reserve el espacio). */}
        {!isMobileView && (serviceName || previewClientName) && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3 text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Resumen</div>

            {serviceName && (
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  {services.find(s => s.id === serviceId)?.image_url ? (
                    <ServiceImage
                      src={services.find(s => s.id === serviceId)?.image_url}
                      alt={serviceName || "Servicio"}
                      position={services.find(s => s.id === serviceId)?.image_position}
                      className="h-12 w-12 rounded-2xl ring-1 ring-white/10"
                    />
                  ) : (
                    <Scissors className="h-4 w-4 shrink-0 text-emerald-300/75" />
                  )}
                  <span className="truncate font-medium text-foreground">{serviceName}</span>
                </div>
                {price ? (
                  <span className={cn("shrink-0 font-semibold text-foreground", selectedPromotion && "text-muted-foreground line-through")}>
                    ${Number(price).toLocaleString("es-AR")}
                  </span>
                ) : null}
              </div>
            )}

            {selectedPromotion && (
              <div className="mt-1.5 flex items-center justify-between gap-3 text-xs">
                <span className="text-violet-300">{selectedPromotion.name}: {promotionDiscountLabel}</span>
                <span className="font-semibold text-foreground">Total estimado: ${Math.round(discountedPrice).toLocaleString("es-AR")}</span>
              </div>
            )}

            <div className="mt-3 grid gap-2 text-xs text-muted-foreground">
              {previewClientName && (
                <div className="flex items-center gap-2">
                  <UserRound className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate text-foreground/85">{previewClientName}</span>
                </div>
              )}

              {employees.find(e => e.id === employeeId) && (
                <div className="flex items-center gap-2">
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate text-foreground/85">{employees.find(e => e.id === employeeId)?.full_name ?? employees.find(e => e.id === employeeId)?.name ?? ""}</span>
                </div>
              )}

              {dateValue && (
                <div className="flex items-center gap-2">
                  <Clock3 className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-foreground/85">{dateValue} · {hourValue}:{minuteValue}</span>
                </div>
              )}

              {serviceId && services.find(s => s.id === serviceId) && (
                <div className="pt-1 text-[11px] text-muted-foreground">
                  Duración {Number(services.find(s => s.id === serviceId)?.duration ?? 30)} min
                </div>
              )}
            </div>
          </div>
        )}

    </Wrapper>

      <Wrapper
        open={repeatOpen}
        onOpenChange={setRepeatOpen}
        title="Repetir turno"
        subtitle="Configurá los días y hasta cuándo se repite esta reserva."
        footer={
          <>
            <Button variant="ghost" className="h-9" onClick={() => setRepeatOpen(false)}>Cancelar</Button>
            <Button className="h-9" onClick={() => { setRepeat((r) => ({ ...r, enabled: true })); setRepeatOpen(false); }}>Aceptar</Button>
          </>
        }
      >
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label>Repetir todos los:</Label>
              <div className="grid grid-cols-2 gap-2">
                {WEEKDAYS.map((day) => (
                  <label key={day.value} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm">
                    <Checkbox
                      checked={repeat.weekdays.includes(day.value)}
                      onCheckedChange={(checked) => {
                        setRepeat((current) => ({
                          ...current,
                          weekdays: checked
                            ? Array.from(new Set([...current.weekdays, day.value]))
                            : current.weekdays.filter((value) => value !== day.value),
                        }));
                      }}
                    />
                    {day.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Finaliza</Label>
              <Select value={repeat.endMode} onValueChange={(v) => setRepeat((r) => ({ ...r, endMode: v as "count" | "until" | "none" }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="count">Después de X visitas</SelectItem>
                  <SelectItem value="until">En una fecha</SelectItem>
                  <SelectItem value="none">Sin fecha de finalización</SelectItem>
                </SelectContent>
              </Select>
              {repeat.endMode === "count" ? (
                <Input type="number" min={1} value={repeat.count} onChange={(e) => setRepeat((r) => ({ ...r, count: Number(e.target.value) || 1 }))} />
              ) : repeat.endMode === "until" ? (
                <Input type="date" value={repeat.until} onChange={(e) => setRepeat((r) => ({ ...r, until: e.target.value }))} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  La recurrencia queda activa y se va completando sola — se puede
                  detener en cualquier momento desde la ficha del cliente.
                </p>
              )}
            </div>
          </div>
      </Wrapper>

      {breakConfirmOpen && typeof document !== "undefined" && createPortal(
        // createPortal: a diferencia de los <Wrapper> de arriba (que ya
        // portalean vía AgendaCenteredModal/Radix Sheet), este div vive
        // directo dentro de <AppShell>, que envuelve la página en un <div
        // className="relative z-10"> — sin portal queda atrapado compitiendo
        // solo contra sus hermanos ahí adentro, nunca contra la barra
        // inferior de navegación (fixed, z-40, hermana de <main>).
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => {
            setBreakConfirmOpen(false);
            setPendingSubmit(null);
          }}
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
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => {
                  setBreakConfirmOpen(false);
                  setPendingSubmit(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                className="h-11 flex-1"
                onClick={() => {
                  const addAnother = pendingSubmit?.addAnother ?? false;
                  setBreakConfirmOpen(false);
                  setPendingSubmit(null);
                  submit(addAnother, true);
                }}
              >
                Continuar
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {repeatSummary && typeof document !== "undefined" && createPortal(
        // Mismo motivo de portal que breakConfirmOpen — ver comentario arriba.
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setRepeatSummary(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#15161c] ring-1 ring-white/10 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-lg font-semibold">
              {repeatSummary.okDates.length > 0
                ? `Se ${repeatSummary.okDates.length === 1 ? "creará" : "crearán"} ${repeatSummary.okDates.length} reserva${repeatSummary.okDates.length === 1 ? "" : "s"}`
                : "No se puede crear la recurrencia"}
            </div>
            {repeatSummary.failedDates.length > 0 && (
              <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto rounded-xl bg-amber-500/[0.06] p-2.5 ring-1 ring-amber-400/20">
                <p className="text-xs font-semibold text-amber-300">
                  {repeatSummary.failedDates.length} fecha{repeatSummary.failedDates.length === 1 ? "" : "s"} no se {repeatSummary.failedDates.length === 1 ? "pudo" : "pudieron"} generar:
                </p>
                {repeatSummary.failedDates.map(({ date, reason }, i) => (
                  <p key={i} className="text-xs text-muted-foreground">
                    {date.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}: {reason}
                  </p>
                ))}
              </div>
            )}
            <div className="mt-5 flex items-center gap-2">
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => setRepeatSummary(null)}
                disabled={busy}
              >
                Volver
              </Button>
              <Button
                className="h-11 flex-1"
                onClick={confirmRepeatSummary}
                disabled={busy || repeatSummary.okDates.length === 0}
              >
                {busy ? <Loader2 className="size-4 mr-2 animate-spin" /> : null}
                Confirmar
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
