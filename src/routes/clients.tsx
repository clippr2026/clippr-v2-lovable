import { AvatarCliente } from "@/components/clientes/avatar-cliente";
import { usePuedeVerWhatsapp } from "@/hooks/use-ver-whatsapp";
import { EditarCliente } from "@/components/clientes/editar-cliente";
import { AccessDenied, usePermGuard } from "@/hooks/use-perm-guard";
import { fechasDelPatron, repartir, turnosReprogramables } from "@/lib/reprogramar-serie";
import { cargarValoresDeServicios } from "@/components/agenda/use-agenda-data";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { ResumenClientes } from "@/components/clientes/resumen-clientes";
import { BarraSucursal } from "@/components/branch-selector";
import { FilaCliente } from "@/components/clientes/fila-cliente";
import { ListadoGrupo } from "@/components/clientes/listado-grupo";
import { ComoNosConocieron } from "@/components/clientes/como-nos-conocieron";
import { ZonaAproximada } from "@/components/clientes/zona-aproximada";
import { SelectorOrden } from "@/components/clientes/selector-orden";
import { SeccionPlegable } from "@/components/advisor/seccion-plegable";
import { diaAR } from "@/lib/fecha-ar";
import { estadoDeHistorial, textoUltimaVisita, textoVisitas, type PagoDeDeuda } from "@/lib/clientes-vista";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { useClientBarberos } from "@/components/clientes/barbero-cliente";
import { GRUPOS_CLIENTE, GrupoHistorial, esFidelizado, grupoInfo, useClientGroups, useRegresoNuevos, type ClientGrupo, type ListaClientes } from "@/components/clientes/grupo-cliente";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { AppShell } from "@/components/app-shell";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import {
  Cake,
  Mail,
  MoreHorizontal,
  Megaphone,
  Phone,
  Search,
  Star,
  Pencil,
  Trash2,
  UserRound,
  StickyNote,
  Scissors,
  UsersRound,
  Clock3,
  BarChart3,
  CalendarCheck,
  Wallet,
  CalendarDays,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { ACQUISITION_CHANNELS } from "@/lib/acquisition-channels";
import { AcquisitionChannelIcon } from "@/components/acquisition-channel-icon";
import {
  useClientsPage,
  useClientDetail,
  fetchAllClientRows,
  useDeleteClient,
  useUpdateClientNotes,
  type Client,
  type ClientPayment,
  type ClientListRow,
  type ClientStatus,
} from "@/hooks/use-clients-data";
import { useAuth } from "@/hooks/use-auth";
import { PAY_METHOD_LABEL, type PayMethod } from "@/components/cash-register/register-payment";
import { cancelAppointment, checkOverlap, getMaxAdvanceDays, saveAppointment } from "@/components/agenda/use-agenda-data";
import { WEEKDAYS, type RepeatWeekday } from "@/lib/recurring-schedule";
import { DeudaClienteTarjeta } from "@/components/clients/deuda-clientes-banner";
import { FichaFidelizacionCliente } from "@/components/fidelizacion/ficha-fidelizacion";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { emailValido, whatsappHref } from "@/lib/contacto-valido";

// "Reservas recurrentes" (ficha del cliente) — misma tabla que arma
// appointment-dialog.tsx al confirmar "Repetir turno".
type RecurringSeriesRow = {
  id: string;
  employee_id: string | null;
  service_name: string;
  service_price: number | null;
  duration_min: number;
  weekdays: number[];
  every_weeks: number;
  start_time: string;
  end_mode: "count" | "until" | "none";
  end_count: number | null;
  end_until: string | null;
  status: "active" | "finished";
};

const RECURRING_WEEKDAY_LABEL: Record<number, string> = {
  0: "domingos", 1: "lunes", 2: "martes", 3: "miércoles", 4: "jueves", 5: "viernes", 6: "sábados",
};

function recurringSeriesSummary(s: RecurringSeriesRow): string {
  const days = (s.weekdays ?? []).map((d) => RECURRING_WEEKDAY_LABEL[d] ?? "").filter(Boolean).join(", ");
  const cadence = s.every_weeks > 1 ? ` (cada ${s.every_weeks} semanas)` : "";
  const end =
    s.end_mode === "none"
      ? "Sin fecha de finalización"
      : s.end_mode === "until" && s.end_until
        ? `Hasta ${new Date(`${s.end_until}T12:00:00`).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })}`
        : s.end_mode === "count" && s.end_count
          ? `${s.end_count} visitas`
          : "";
  return `${days ? `${days.charAt(0).toUpperCase()}${days.slice(1)}` : "Sin días"}${cadence} · ${s.start_time}hs${end ? ` · ${end}` : ""}`;
}

export const Route = createFileRoute("/clients")({
  // Deep link desde Agenda ("Ficha" de un turno, ver handleFicha en
  // agenda.tsx): clientId abre esa ficha directo al entrar, sin pasar por
  // el listado general. agendaDate ("YYYY-MM-DD") es solo para volver a
  // Agenda con la misma fecha al cerrar esa ficha puntual.
  validateSearch: (
    search: Record<string, unknown>,
  ): { clientId?: string; agendaDate?: string; q?: string; openRecurring?: string; grupo?: string } => ({
    clientId: typeof search.clientId === "string" ? search.clientId : undefined,
    agendaDate: typeof search.agendaDate === "string" ? search.agendaDate : undefined,
    // Fallback cuando el turno de origen no tenía client_id: solo precarga
    // la búsqueda, nunca abre una ficha por nombre (puede haber homónimos).
    q: typeof search.q === "string" ? search.q : undefined,
    // "Ver recurrencia" desde el detalle del turno (agenda.tsx): abre la
    // ficha directo en la pestaña "reservas" para ver la sección de
    // Reservas recurrentes sin un paso extra.
    openRecurring: typeof search.openRecurring === "string" ? search.openRecurring : undefined,
    // Abre directo el listado de un grupo (desde el Asesor IA): una_visita, perdido, etc.
    grupo: typeof search.grupo === "string" ? search.grupo : undefined,
  }),
  component: ClientsPageGuarded,
});


/** Cuándo y cómo se fue pagando una venta que quedó con deuda. */
function PagosDeDeuda({ cobros, className }: { cobros?: PagoDeDeuda[]; className?: string }) {
  if (!cobros?.length) return null;
  return (
    <div className={cn("cj-suave space-y-0.5 pt-1.5 text-[12.5px]", className)}>
      {cobros.map((c) => (
        <div key={c.fecha + c.monto}>
          {["Pagó $" + c.monto.toLocaleString("es-AR") + " el " + diaAR(c.fecha).split("-").reverse().join("/"), formatPayMethodLabel(c.medio)].filter(Boolean).join(" · ")}
        </div>
      ))}
    </div>
  );
}

function statusBadge(s: ClientStatus) {
  const map = {
    vip: {
      label: "VIP",
      cls: "bg-gradient-to-r from-amber-300/20 to-violet-400/15 text-amber-100 ring-amber-300/40",
    },
    nuevo: { label: "NUEVO", cls: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30" },
    activo: { label: "ACTIVO", cls: "bg-cyan-400/10 text-cyan-300 ring-cyan-400/30" },
    inactivo: { label: "INACTIVO", cls: "bg-white/5 text-muted-foreground ring-white/10" },
    perdido: { label: "PERDIDO", cls: "bg-rose-400/10 text-rose-300 ring-rose-400/30" },
  } as const;
  const c = map[s];
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[9px] font-bold tracking-[0.18em] ring-1",
        c.cls,
      )}
    >
      {c.label}
    </span>
  );
}

function vipTagBadge(tag: Client["vipTag"]) {
  if (tag === "vip") {
    return (
      <span className="rounded-full bg-gradient-to-r from-amber-300/20 to-violet-400/15 px-2 py-0.5 text-[9px] font-bold tracking-[0.18em] text-amber-100 ring-1 ring-amber-300/40">
        👑 VIP
      </span>
    );
  }
  if (tag === "ex_vip") {
    return (
      <span className="rounded-full bg-white/5 px-2 py-0.5 text-[9px] font-bold tracking-[0.18em] text-amber-200 ring-1 ring-amber-300/25">
        👑 EX VIP
      </span>
    );
  }
  return null;
}

function Rating({ value }: { value: number }) {
  return (
    <div className="flex gap-[3px]">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={cn(
            "h-3 w-3",
            i < value
              ? "fill-violet-300 text-violet-300 drop-shadow-[0_0_4px_rgba(139,92,246,0.6)]"
              : "text-white/15",
          )}
        />
      ))}
    </div>
  );
}

function formatClientSince(date?: string | null) {
  if (!date) return "Sin fecha";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "Sin fecha";
  return parsed.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Solo día y mes — un cumpleaños no necesita mostrar la edad.
function formatBirthday(date?: string | null): string | null {
  if (!date) return null;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("es-AR", { day: "2-digit", month: "long" });
}

function formatApptDateTime(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

// "10%" o "$5.000" — null si no hay descuento real para no mostrar "0%".
function formatDiscountLabel(discountType?: string | null, discountValue?: string | null): string | null {
  if (!discountType || discountValue == null) return null;
  const value = Number(discountValue);
  if (!Number.isFinite(value) || value <= 0) return null;
  return discountType === "percent" ? `${value}%` : `$${value.toLocaleString("es-AR")}`;
}

function formatPayMethodLabel(method?: string | null): string | null {
  if (!method) return null;
  return PAY_METHOD_LABEL[method as PayMethod] ?? method;
}

type ClientDetailPanelProps = {
  client: Client;
  onDelete: (client: Client) => void;
  onSaveNotes: (clientId: string, notes: string) => Promise<void>;
  savingNotes: boolean;
  businessId: string | null;
  profile: ReturnType<typeof useAuth>["profile"];
  initialTab?: "resumen" | "reservas" | "grupos";
  /** Serie a abrir apenas se cargan las recurrencias («Recurrencia» desde un turno). */
  abrirSerie?: string;
  onSerieAbierta?: () => void;
};

// Memoizado: el padre re-renderiza en cada tecla de búsqueda, cambio de orden,
// etc. Sin este límite, toda la ficha del cliente (header, métricas, historial)
// se recalculaba y re-renderizaba en cada una de esas teclas aunque nada acá
// hubiera cambiado. Ahora solo re-renderiza cuando cambia el cliente
// seleccionado o el estado de guardado de notas.
const ClientDetailPanel = memo(function ClientDetailPanel({
  client,
  onDelete,
  onSaveNotes,
  savingNotes,
  businessId,
  profile,
  initialTab,
  abrirSerie,
  onSerieAbierta,
}: ClientDetailPanelProps) {
  const puedeVerWhatsapp = usePuedeVerWhatsapp();
  const { data: gruposFicha } = useClientGroups(businessId);
  const { data: barberosFicha } = useClientBarberos(businessId);
  const [tab, setTab] = useState<"resumen" | "reservas" | "grupos">(initialTab ?? "resumen");
  // Reserva cobrada actualmente expandida (para ver el detalle del pago) —
  // una sola a la vez, se resetea al cambiar de cliente igual que el resto
  // del estado local del panel.
  const [menuOpen, setMenuOpen] = useState(false);
  const [editandoDatos, setEditandoDatos] = useState(false);
  const [noteDraft, setNoteDraft] = useState(client.notes ?? "");
  // El cuadro de escritura solo se muestra al crear la primera nota o
  // mientras se edita una existente — una vez guardada, se ve solo el texto.
  const [isEditingNote, setIsEditingNote] = useState(false);

  useEffect(() => {
    setNoteDraft(client.notes ?? "");
    setIsEditingNote(false);
    setMenuOpen(false);
    if (initialTab) setTab(initialTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id, client.notes]);

  // ── Reservas recurrentes ("Repetir turno") ──────────────────────────────
  const [recurringSeries, setRecurringSeries] = useState<RecurringSeriesRow[]>([]);
  const [seriesEmployees, setSeriesEmployees] = useState<{ id: string; name: string }[]>([]);
  const [finalizingSeriesId, setFinalizingSeriesId] = useState<string | null>(null);
  const [editingSeries, setEditingSeries] = useState<RecurringSeriesRow | null>(null);

  useEffect(() => {
    if (!businessId) {
      setRecurringSeries([]);
      return;
    }
    let cancelled = false;
    supabase
      .from("recurring_series" as any)
      .select("*")
      .eq("business_id", businessId)
      .eq("client_id", client.id)
      .eq("status", "active")
      .then(({ data, error }: any) => {
        if (cancelled) return;
        const series = !error && data ? (data as RecurringSeriesRow[]) : [];
        setRecurringSeries(series);
        if (abrirSerie && !error) {
          const serie = series.find((s) => s.id === abrirSerie);
          if (serie) setEditingSeries(serie);
          else toast.info("Esa recurrencia ya está finalizada.");
          onSerieAbierta?.();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client.id, businessId]);

  // Profesionales — solo se piden si hace falta (hay al menos una serie
  // activa), para no sumar una consulta más a la ficha en el caso común.
  useEffect(() => {
    if (!businessId || recurringSeries.length === 0 || seriesEmployees.length > 0) return;
    supabase
      .from("employees")
      .select("id,full_name")
      .eq("business_id", businessId)
      .then(({ data, error }) => {
        if (!error && data) {
          setSeriesEmployees(data.map((e) => ({ id: e.id, name: e.full_name ?? "Profesional" })));
        }
      });
  }, [businessId, recurringSeries.length, seriesEmployees.length]);

  async function handleFinalizeSeries(series: RecurringSeriesRow) {
    if (!(await confirmarClippr({ titulo: "¿Detener las reservas futuras?", texto: "Se detienen las reservas futuras de esta recurrencia. No afecta turnos pasados ni ya cobrados.", confirmar: "Detener", destructivo: true }))) return;
    setFinalizingSeriesId(series.id);
    try {
      const nowIso = new Date().toISOString();
      const { data: futureAppts, error: fetchError } = await supabase
        .from("appointments")
        .select("id")
        .eq("recurring_series_id", series.id)
        .gt("starts_at", nowIso)
        .not("status", "in", "(charged,cancelled)");
      if (fetchError) throw new Error(fetchError.message);

      for (const a of futureAppts ?? []) {
        try {
          await cancelAppointment(a.id, {
            userId: profile?.id ?? null,
            name: profile?.full_name ?? "Recepción",
            role: profile?.role ?? null,
            reason: "Recurrencia finalizada",
          });
        } catch {
          // Best-effort: un turno que falle no debe frenar el resto.
        }
      }

      const { error: seriesError } = await supabase
        .from("recurring_series" as any)
        .update({ status: "finished", updated_at: new Date().toISOString() })
        .eq("id", series.id);
      if (seriesError) throw new Error(seriesError.message);

      setRecurringSeries((prev) => prev.filter((s) => s.id !== series.id));
      toast.success("Recurrencia finalizada");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setFinalizingSeriesId(null);
    }
  }

  // "Editar recurrencia" — edita TODO el patrón (días, cada cuántas
  // semanas, horario, condición de finalización) además de
  // servicio/precio/duración/profesional. Si el patrón no cambió, solo
  // actualiza contenido en los turnos futuros ya generados (rápido, no
  // toca fechas). Si el patrón SÍ cambió, borra las ocurrencias futuras
  // viejas (nunca pasadas/cobradas/completadas) y genera las nuevas según
  // el patrón nuevo, validando que no choquen con otro turno.
  const [seriesEditForm, setSeriesEditForm] = useState({
    serviceName: "",
    employeeId: "",
    weekdays: [] as number[],
    everyWeeks: "1",
    startTime: "09:00",
    endMode: "count" as "count" | "until" | "none",
    count: "4",
    until: "",
  });
  const [savingSeriesEdit, setSavingSeriesEdit] = useState(false);

  useEffect(() => {
    if (!editingSeries) return;
    setSeriesEditForm({
      serviceName: editingSeries.service_name,
      employeeId: editingSeries.employee_id ?? "",
      weekdays: editingSeries.weekdays ?? [],
      everyWeeks: String(editingSeries.every_weeks ?? 1),
      startTime: editingSeries.start_time ?? "09:00",
      endMode: editingSeries.end_mode,
      count: String(editingSeries.end_count ?? 4),
      until: editingSeries.end_until ?? "",
    });
  }, [editingSeries]);

  async function handleSaveSeriesEdit() {
    if (!editingSeries || !businessId) return;
    const newWeekdays = [...seriesEditForm.weekdays].sort();
    if (newWeekdays.length === 0) {
      toast.error("Elegí al menos un día de la semana.");
      return;
    }
    const nombreServicio = seriesEditForm.serviceName.trim() || editingSeries.service_name;
    const actuales = (await cargarValoresDeServicios(businessId).catch(() => null))?.(nombreServicio, seriesEditForm.employeeId || null);
    const contentPatch = {
      service_name: nombreServicio,
      service_price: actuales?.price ?? (Number(editingSeries.service_price) || 0),
      duration_min: actuales?.duration_min ?? (Number(editingSeries.duration_min) || 30),
      employee_id: seriesEditForm.employeeId || null,
    };
    const oldWeekdays = [...(editingSeries.weekdays ?? [])].sort();
    const patternChanged =
      JSON.stringify(newWeekdays) !== JSON.stringify(oldWeekdays) ||
      Number(seriesEditForm.everyWeeks) !== editingSeries.every_weeks ||
      seriesEditForm.startTime !== editingSeries.start_time ||
      seriesEditForm.endMode !== editingSeries.end_mode ||
      (seriesEditForm.endMode === "count" && Number(seriesEditForm.count) !== editingSeries.end_count) ||
      (seriesEditForm.endMode === "until" && seriesEditForm.until !== editingSeries.end_until);

    setSavingSeriesEdit(true);
    try {
      // Todos los turnos de la serie: los futuros reservados o confirmados son los que se reprograman.
      const { data: filas, error: filasError } = await supabase
        .from("appointments")
        .select("id,starts_at,status,branch_id")
        .eq("recurring_series_id", editingSeries.id);
      if (filasError) throw new Error(filasError.message);
      const deLaSerie = (filas ?? []) as { id: string; starts_at: string; status: string; branch_id: string | null }[];
      const ahora = new Date();
      const agendados = turnosReprogramables(deLaSerie, ahora);
      const cambios = (fecha: Date) => ({
        ...contentPatch,
        starts_at: fecha.toISOString(),
        ends_at: new Date(fecha.getTime() + contentPatch.duration_min * 60_000).toISOString(),
        updated_at: new Date().toISOString(),
      });

      if (!patternChanged) {
        // Mismas fechas: solo cambian los datos del turno.
        let fallaron = 0;
        for (const turno of agendados) {
          const { error } = await supabase.from("appointments").update(cambios(new Date(turno.starts_at))).eq("id", turno.id);
          if (error) fallaron++;
        }
        const { error: seriesError } = await supabase
          .from("recurring_series" as any)
          .update({ ...contentPatch, updated_at: new Date().toISOString() })
          .eq("id", editingSeries.id);
        if (seriesError) throw new Error(seriesError.message);

        setRecurringSeries((prev) => prev.map((s) => (s.id === editingSeries.id ? { ...s, ...contentPatch } : s)));
        if (fallaron > 0) toast.error(`${fallaron} turno(s) no se pudieron actualizar porque se superponen con otro.`, { duration: 10000 });
        else toast.success("Recurrencia actualizada");
        setEditingSeries(null);
        return;
      }

      const everyWeeks = Math.max(1, Number(seriesEditForm.everyWeeks) || 1);
      // Solo se agenda dentro del límite de anticipación (Configuración → Horarios); el resto se
      // agenda solo a medida que se liberan días.
      const advanceDays = await getMaxAdvanceDays(businessId);
      const windowEnd = new Date();
      windowEnd.setDate(windowEnd.getDate() + advanceDays);
      windowEnd.setHours(23, 59, 59, 0);
      const fechas = fechasDelPatron({
        repeat: {
          weekdays: newWeekdays as RepeatWeekday[],
          everyWeeks,
          endMode: seriesEditForm.endMode,
          count: Number(seriesEditForm.count) || 1,
          until: seriesEditForm.until,
        },
        hora: seriesEditForm.startTime,
        ahora,
        proximoActual: agendados[0] ? new Date(agendados[0].starts_at) : null,
        limite: windowEnd,
        yaUsados: deLaSerie.length - agendados.length,
      });

      // Choques con otros turnos del profesional (los de esta serie que se mueven no cuentan).
      const seMueven = new Set(agendados.map((t) => t.id));
      // Días en que el negocio está cerrado (Cierres): no se agenda nada ahí.
      const sucursal = deLaSerie[0]?.branch_id ?? null;
      const { data: cierres, error: cierresError } = await supabase
        .from("closures" as any)
        .select("branch_id,start_date,end_date")
        .eq("business_id", businessId)
        .gte("end_date", ahora.toLocaleDateString("sv-SE"));
      if (cierresError) throw new Error(cierresError.message);
      const cerrado = (fecha: Date) => {
        const dia = fecha.toLocaleDateString("sv-SE");
        return ((cierres ?? []) as unknown as { branch_id: string | null; start_date: string; end_date: string }[]).some(
          (c) => (c.branch_id ?? null) === sucursal && c.start_date <= dia && c.end_date >= dia,
        );
      };
      const libres: Date[] = [];
      let skipped = 0;
      for (const date of fechas) {
        if (cerrado(date)) {
          skipped++;
          continue;
        }
        if (contentPatch.employee_id) {
          const conflict = await checkOverlap(contentPatch.employee_id, date.toISOString(), contentPatch.duration_min, null, seMueven);
          if (conflict) {
            skipped++;
            continue;
          }
        }
        libres.push(date);
      }
      if (libres.length === 0) {
        toast.error(
          skipped > 0
            ? "Ese horario está ocupado o cerrado en todas las fechas. No se cambió nada."
            : "Con ese patrón no quedan fechas para agendar. No se cambió nada.",
        );
        return;
      }

      const plan = repartir(agendados, libres);
      // Los que sobran se quitan, salvo los que tienen seña (borrar el turno borraría la seña).
      let conSena = new Set<string>();
      if (plan.sobran.length > 0) {
        const { data: senas, error } = await (supabase.from("appointment_deposits" as any) as any)
          .select("appointment_id")
          .in("appointment_id", plan.sobran.map((t) => t.id));
        if (error) throw new Error(error.message);
        conSena = new Set(((senas ?? []) as { appointment_id: string }[]).map((d) => d.appointment_id));
      }
      const quitar = plan.sobran.filter((t) => !conSena.has(t.id));
      const plural = (n: number) => `${n} turno${n === 1 ? "" : "s"}`;
      const resumen = [
        plan.mover.length ? `Se reprograman ${plural(plan.mover.length)}` : "",
        plan.crear.length ? `se crean ${plural(plan.crear.length)}` : "",
        quitar.length ? `se quitan ${plural(quitar.length)}` : "",
      ].filter(Boolean).join(", ");
      const primera = libres[0].toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit" });
      const texto =
        `${resumen.charAt(0).toUpperCase()}${resumen.slice(1)}. Rige desde el ${primera} a las ${seriesEditForm.startTime}.` +
        (skipped > 0 ? ` ${skipped} fecha(s) quedan afuera porque el horario está ocupado o el negocio está cerrado.` : "") +
        (conSena.size > 0 ? ` ${conSena.size} turno(s) con seña quedan donde están: revisalos en la Agenda.` : "");
      if (!(await confirmarClippr({ titulo: "¿Reprogramar los turnos?", texto, confirmar: "Confirmar" }))) return;

      if (quitar.length > 0) {
        const { error: deleteError } = await supabase.from("appointments").delete().in("id", quitar.map((t) => t.id));
        if (deleteError) throw new Error(deleteError.message);
      }
      // Un turno puede ocupar por un instante el lugar de otro que todavía no se movió: se reintenta.
      let pendientes = plan.mover;
      for (let vuelta = 0; vuelta < 3 && pendientes.length > 0; vuelta++) {
        const quedan: typeof pendientes = [];
        for (const m of [...pendientes].reverse()) {
          const { error } = await supabase.from("appointments").update(cambios(m.fecha)).eq("id", m.turno.id);
          if (error) quedan.unshift(m);
        }
        pendientes = quedan;
      }
      let sinCrear = 0;
      for (const date of plan.crear) {
        try {
          await saveAppointment({
            business_id: businessId,
            branch_id: sucursal,
            client_id: client.id,
            client_name: client.name,
            employee_id: contentPatch.employee_id,
            service_name: contentPatch.service_name,
            service_price: contentPatch.service_price,
            duration_min: contentPatch.duration_min,
            starts_at: date.toISOString(),
            status: "pending",
            recurring_series_id: editingSeries.id,
          });
        } catch {
          // Una fecha que falla (ej. día cerrado) no debe frenar el resto.
          sinCrear++;
        }
      }

      const seriesPatch = {
        ...contentPatch,
        weekdays: newWeekdays,
        every_weeks: everyWeeks,
        start_time: seriesEditForm.startTime,
        end_mode: seriesEditForm.endMode,
        end_count: seriesEditForm.endMode === "count" ? Number(seriesEditForm.count) || null : null,
        end_until: seriesEditForm.endMode === "until" && seriesEditForm.until ? seriesEditForm.until : null,
        last_generated_until: libres[libres.length - 1].toISOString().slice(0, 10),
      };
      const { error: seriesError } = await supabase
        .from("recurring_series" as any)
        .update({ ...seriesPatch, updated_at: new Date().toISOString() })
        .eq("id", editingSeries.id);
      if (seriesError) throw new Error(seriesError.message);

      setRecurringSeries((prev) => prev.map((s) => (s.id === editingSeries.id ? { ...s, ...seriesPatch } : s)));
      if (pendientes.length + sinCrear > 0) {
        toast.error(
          `Recurrencia actualizada, pero ${pendientes.length} turno(s) no se pudieron mover y ${sinCrear} no se pudieron crear. Revisá la Agenda.`,
          { duration: 12000 },
        );
      } else {
        toast.success("Turnos reprogramados");
      }
      setEditingSeries(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingSeriesEdit(false);
    }
  }

  async function handleSaveNote() {
    await onSaveNotes(client.id, noteDraft);
    setIsEditingNote(false);
  }

  function handleEditNote() {
    setNoteDraft(client.notes ?? "");
    setIsEditingNote(true);
  }

  function handleCancelEditNote() {
    setNoteDraft(client.notes ?? "");
    setIsEditingNote(false);
  }

  async function handleDeleteNote() {
    await onSaveNotes(client.id, "");
    setNoteDraft("");
    setIsEditingNote(false);
  }

  // Visitas = días distintos con pago (dos pagos el mismo día son una visita), igual que los grupos.
  const visitasDias = gruposFicha?.porCliente.get(client.id)?.dias_visitas ?? client.visits;

  // Historial = turnos + ventas sin turno (servicios y productos). Una venta del mismo día que un turno va debajo de ese turno.
  const timeline = useMemo(() => {
    const dia = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
    const sueltas = client.history.filter((p) => !p.appointmentId);
    const usadas = new Set<string>();
    const items: Array<
      | { tipo: "turno"; fecha: number; r: Client["reservations"][number]; ventas: ClientPayment[] }
      | { tipo: "venta"; fecha: number; p: ClientPayment }
    > = client.reservations.map((r) => {
      const ventas = sueltas.filter((p) => !usadas.has(p.id) && dia(p.date) === dia(r.date));
      ventas.forEach((p) => usadas.add(p.id));
      return { tipo: "turno" as const, fecha: new Date(r.date).getTime(), r, ventas };
    });
    sueltas.filter((p) => !usadas.has(p.id)).forEach((p) => items.push({ tipo: "venta", fecha: new Date(p.date).getTime(), p }));
    return items.sort((a, b) => b.fecha - a.fecha);
  }, [client.history, client.reservations]);
  // Valor, última visita y visitas salen de la misma base que la clasificación y el listado.
  const filaGrupo = gruposFicha?.porCliente.get(client.id);
  const valorHistorico = Number(filaGrupo?.gasto ?? client.spent);
  const ultimaVisita = (filaGrupo ? textoUltimaVisita(filaGrupo.ultima_visita, cajaDateKeyBA()) : client.lastVisit) ?? "—";
  const grupoFicha = grupoInfo(filaGrupo?.grupo);
  const ticket = visitasDias ? Math.round(valorHistorico / visitasDias) : 0;
  const since = formatClientSince(client.created_at);
  const birthday = formatBirthday(client.birth_date);
  const favoriteServices = client.favoriteServices;
  const hasNote = Boolean((client.notes ?? "").trim());

  return (
    <>
    <div className="flex flex-col">
      <div className="cj-linea relative border-b px-4 pb-4 pt-[max(0.9rem,env(safe-area-inset-top))] sm:px-6">
        <div className="flex items-center gap-3 pr-24">
          <AvatarCliente className="size-14" />
          <div className="min-w-0">
            <h2 className="cj-texto break-words text-xl font-bold leading-tight">{client.name}</h2>
            <p className="text-sm font-semibold leading-snug">
              {grupoFicha && (
                <span className="cli-color" style={{ "--cli": grupoFicha.rgb } as CSSProperties}>
                  {grupoFicha.corto.charAt(0) + grupoFicha.corto.slice(1).toLowerCase()}
                </span>
              )}
              {client.origen && <span className="cj-suave">{grupoFicha ? " · " : ""}{client.origen === "online" ? "Reserva online" : "Reserva manual"}</span>}
            </p>
          </div>
        </div>
        {/* Menú junto a la X de la ficha. El profesional no edita ni borra datos de clientes. */}
        {profile?.role !== "profesional" && (
        <div className="absolute right-[4.25rem] top-[max(0.9rem,env(safe-area-inset-top))]">
          <button type="button" aria-label="Más opciones" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)} className="cj-texto grid size-11 touch-manipulation place-items-center rounded-full">
            <MoreHorizontal className="size-5" />
          </button>
          {menuOpen && (
            <div className="cj-tarjeta absolute right-0 top-12 z-20 w-44 rounded-xl! p-1.5 shadow-2xl">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setEditandoDatos(true);
                }}
                className="cj-texto inline-flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-semibold"
              >
                <Pencil className="h-4 w-4" />
                Editar datos
              </button>
              <button type="button" onClick={() => onDelete(client)} className="cj-rojo inline-flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-semibold">
                <Trash2 className="h-4 w-4" />
                Eliminar
              </button>
            </div>
          )}
          {editandoDatos && <EditarCliente businessId={businessId} cliente={client} onCerrar={() => setEditandoDatos(false)} />}
        </div>
        )}
        <div className="cj-suave mt-3 space-y-1 text-sm">
          <div className="flex items-center gap-2">
            <CalendarDays className="cj-violeta size-4 shrink-0" />
            <span>
              Cliente desde <span className="cj-texto font-semibold">{since}</span>
            </span>
          </div>
          {client.acquisitionSource && (
            <div className="flex items-start gap-2">
              {(() => {
                const channel = ACQUISITION_CHANNELS.find((c) => c.id === client.acquisitionSource);
                return channel ? <AcquisitionChannelIcon channel={channel} className="mt-0.5 h-4 w-4 shrink-0" /> : <Megaphone className="cj-violeta mt-0.5 size-4 shrink-0" />;
              })()}
              <div>
                <span>
                  Nos conoció por{" "}
                  <span className="cj-texto font-semibold">{ACQUISITION_CHANNELS.find((c) => c.id === client.acquisitionSource)?.label ?? client.acquisitionSource}</span>
                </span>
                {/* Texto libre de "Otro": campo propio de adquisición, nunca una nota. */}
                {client.acquisitionSourceCustom?.trim() && <div className="text-xs">{client.acquisitionSourceCustom.trim()}</div>}
              </div>
            </div>
          )}
          {birthday && (
            <div className="flex items-center gap-2">
              <Cake className="cj-violeta size-4 shrink-0" />
              <span>{birthday}</span>
            </div>
          )}
        </div>
        {((puedeVerWhatsapp && client.phone) || client.email) && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {puedeVerWhatsapp && client.phone &&
              (whatsappHref(client.phone) ? (
                // Tocar abre el chat de WhatsApp con el cliente.
                <a href={whatsappHref(client.phone)!} target="_blank" rel="noreferrer" className="cj-ganancia flex min-w-0 flex-col items-center rounded-2xl border px-2 py-2">
                  <span className="cj-verde flex items-center gap-1.5 text-sm font-bold">
                    <WhatsAppIcon className="h-4 w-4" style={{ color: "#25D366" }} /> WhatsApp
                  </span>
                  <span className="cj-suave max-w-full truncate text-[12.5px]">{client.phone}</span>
                </a>
              ) : (
                <div className="cj-tarjeta flex min-w-0 flex-col items-center rounded-2xl! px-2 py-2">
                  <span className="cj-texto flex items-center gap-1.5 text-sm font-bold">
                    <Phone className="cj-violeta h-4 w-4" /> Teléfono
                  </span>
                  <span className="cj-suave max-w-full truncate text-[12.5px]">{client.phone}</span>
                </div>
              ))}
            {client.email &&
              (() => {
                const contenido = (
                  <>
                    <span className="cj-texto flex items-center gap-1.5 text-sm font-bold">
                      <Mail className="cj-violeta h-4 w-4" /> Email
                    </span>
                    <span className="cj-suave max-w-full truncate text-[12.5px]">{client.email}</span>
                  </>
                );
                const clase = "cj-tarjeta flex min-w-0 flex-col items-center rounded-2xl! px-2 py-2";
                // Tocar abre un mensaje nuevo para el cliente.
                return emailValido(client.email) ? (
                  <a href={`mailto:${client.email.trim()}`} className={clase}>{contenido}</a>
                ) : (
                  <div className={clase}>{contenido}</div>
                );
              })()}
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-3 sm:px-6">
        <div className="cj-menu grid grid-cols-3 gap-1 rounded-full p-1.5">
          {(["resumen", "reservas", "grupos"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className="cj-chip min-h-10 touch-manipulation whitespace-nowrap text-sm!">
              {t === "reservas" ? "Historial" : t === "grupos" ? "Evolución" : "Resumen"}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
        <div>
          <div className={cn("space-y-2.5", tab !== "resumen" && "hidden")}>
            <DeudaClienteTarjeta clientId={client.id} clientName={client.name} />
            <FichaFidelizacionCliente clientId={client.id} />

            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["Valor histórico", `$${valorHistorico.toLocaleString("es-AR")}`, Wallet],
                  ["Visitas", String(visitasDias), CalendarCheck],
                  ["Ticket promedio", `$${ticket.toLocaleString("es-AR")}`, BarChart3],
                  ["Última visita", ultimaVisita.charAt(0).toUpperCase() + ultimaVisita.slice(1), Clock3],
                ] as const
              ).map(([titulo, valor, Icono]) => (
                <div key={titulo} className="cj-tarjeta rounded-2xl! px-3.5 py-3">
                  <div className="flex items-center gap-1.5">
                    <Icono className="cj-violeta size-4 shrink-0" />
                    <span className="cj-suave text-[13px]">{titulo}</span>
                  </div>
                  <div className="cj-texto mt-1 font-display text-xl font-semibold tabular-nums">{valor}</div>
                </div>
              ))}
            </div>

            <SeccionPlegable titulo="Profesionales habituales" Icon={UsersRound}>
              {(() => {
                const info = barberosFicha?.info.get(client.id);
                if (!info?.conteo?.length) return <p className="cj-suave py-2 text-sm">Todavía no tiene atenciones con un profesional.</p>;
                return (
                  <>
                    {info.conteo.map(([id, n]) => (
                      <div key={id} className="cj-linea flex items-center justify-between gap-3 border-b py-2.5">
                        <span className="cj-texto truncate text-sm font-medium">{barberosFicha!.nombres.get(id) ?? "Sin nombre"}</span>
                        <span className="cj-suave shrink-0 text-[13px]">
                          {n} {n === 1 ? "atención" : "atenciones"}
                        </span>
                      </div>
                    ))}
                    <p className="cj-suave pt-2 text-[12.5px] leading-snug">Cada turno o venta cuenta como una atención; dos en el mismo día suman una sola visita.</p>
                  </>
                );
              })()}
            </SeccionPlegable>

            <SeccionPlegable titulo="Servicios favoritos" Icon={Scissors}>
              {favoriteServices.length === 0 ? (
                <p className="cj-suave py-2 text-sm">Todavía no hay servicios suficientes para detectar favoritos.</p>
              ) : (
                favoriteServices.map((item) => (
                  <div key={item.service} className="cj-linea flex items-center justify-between gap-3 border-b py-2.5 last:border-b-0">
                    <span className="cj-texto min-w-0 truncate text-sm font-medium">{item.service}</span>
                    <span className="cj-suave shrink-0 text-[13px]">
                      {item.count} {item.count === 1 ? "vez" : "veces"} · ${item.amount.toLocaleString("es-AR")}
                    </span>
                  </div>
                ))
              )}
            </SeccionPlegable>

            {/* Notas internas: solo la nota que escribió un usuario (clients.notes). Con una guardada se ve el texto; el
                cuadro de escritura aparece para crearla o editarla. */}
            <SeccionPlegable titulo={hasNote ? "Notas internas (1)" : "Notas internas"} Icon={StickyNote}>
              <div className="pt-2">
              {hasNote && !isEditingNote ? (
                <div className="flex items-start justify-between gap-3">
                  <p className="cj-texto whitespace-pre-wrap text-sm leading-relaxed">{client.notes}</p>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={handleEditNote}
                      className="cj-violeta min-h-11 text-[13px] font-semibold"
                    >
                      Editar nota
                    </button>
                    <button
                      onClick={handleDeleteNote}
                      disabled={savingNotes}
                      aria-label="Eliminar nota"
                      className="cj-suave grid size-11 place-items-center rounded-full disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Agregá notas internas del cliente..."
                    className="cj-tarjeta cj-texto min-h-[68px] w-full rounded-xl! p-3 text-base focus:outline-none focus:ring-2 focus:ring-violet-400/40"
                  />
                  <div className="flex justify-end gap-2 mt-2">
                    {hasNote && (
                      <button
                        onClick={handleCancelEditNote}
                        disabled={savingNotes}
                        className="cj-suave h-11 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      onClick={handleSaveNote}
                      disabled={savingNotes}
                      className="cj-simulador-boton h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-50"
                    >
                      {savingNotes ? "Guardando…" : "Guardar nota"}
                    </button>
                  </div>
                </>
              )}
              </div>
            </SeccionPlegable>
          </div>
          <div className={cn(tab !== "grupos" && "hidden")}>
            <GrupoHistorial clientId={client.id} activo={tab === "grupos"} />
          </div>
          <div className={cn("space-y-2", tab !== "reservas" && "hidden")}>
            {recurringSeries.length > 0 && (
              <div className="space-y-2">
                <div className="cj-texto text-sm font-semibold">Reservas recurrentes</div>
                {recurringSeries.map((s) => {
                  const empName = s.employee_id ? seriesEmployees.find((e) => e.id === s.employee_id)?.name : null;
                  return (
                    <div key={s.id} className="cj-simulador space-y-2 rounded-2xl! p-3">
                      <div className="min-w-0">
                        <div className="cj-texto truncate text-sm font-semibold">{s.service_name}</div>
                        <div className="cj-suave text-[13px]">
                          {recurringSeriesSummary(s)}
                          {empName ? ` · ${empName}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingSeries(s)}
                          className="cj-tarjeta cj-texto min-h-10 rounded-xl! px-3 text-[13px] font-semibold"
                        >
                          Editar recurrencia
                        </button>
                        <button
                          type="button"
                          disabled={finalizingSeriesId === s.id}
                          onClick={() => handleFinalizeSeries(s)}
                          className="cj-perdida cj-rojo min-h-10 rounded-xl border px-3 text-[13px] font-semibold disabled:opacity-50"
                        >
                          {finalizingSeriesId === s.id ? "Finalizando…" : "Finalizar recurrencia"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {timeline.length === 0 ? (
              <div className="cj-tarjeta cj-suave rounded-2xl! p-4 text-sm">Sin movimientos todavía.</div>
            ) : (
              timeline.map((it) => {
                if (it.tipo === "venta") {
                  const v = it.p;
                  const estado = estadoDeHistorial(null, v.estado);
                  return (
                    <div key={v.id} className="cj-tarjeta rounded-2xl! p-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="cj-texto text-sm font-semibold">
                            {v.service}
                            {v.esProducto && <span className="cj-violeta ml-2 text-[12px] font-semibold">Producto</span>}
                          </div>
                          {v.productos?.map((n) => (
                            <div key={n} className="cj-suave truncate text-[13px]">{n}</div>
                          ))}
                          <div className="cj-suave text-[12.5px]">
                            {formatApptDateTime(v.date)}
                            {v.employeeName ? ` · ${v.employeeName}` : ""}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className={cn("cj-texto text-sm font-bold tabular-nums", estado.tono === "rojo" && "line-through")}>${v.amount.toLocaleString("es-AR")}</div>
                          <div className={`cj-${estado.tono} text-[12.5px] font-semibold`}>{estado.texto}</div>
                          {formatPayMethodLabel(v.method) && <div className="cj-suave text-[12px]">{formatPayMethodLabel(v.method)}</div>}
                        </div>
                      </div>
                      <PagosDeDeuda cobros={v.cobros} />
                    </div>
                  );
                }
                const r = it.r;
                // Lo que se muestra es lo que de verdad se cobró (con descuento
                // por efectivo, promo, etc.), no el precio de lista del turno.
                const cobrado = r.status === "charged" && r.payment ? r.payment.amount : r.price;
                const methodLabel = r.status === "charged" ? formatPayMethodLabel(r.payment?.method) : null;
                const estado = estadoDeHistorial(r.status, r.status === "charged" ? r.payment?.estado : null);
                return (
                  <div key={r.id} className="cj-tarjeta overflow-hidden rounded-2xl!">
                    <div className="flex w-full items-start justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="cj-texto text-sm font-semibold">{r.service}</div>
                        {client.history
                          .filter((h) => h.appointmentId === r.id)
                          .flatMap((h) => h.productos ?? [])
                          .map((n, i) => (
                            <div key={`${n}-${i}`} className="cj-suave truncate text-[13px]">{n}</div>
                          ))}
                        <div className="cj-suave text-[12.5px]">
                          {formatApptDateTime(r.date)}
                          {r.employeeName ? ` · ${r.employeeName}` : ""}
                        </div>
                        {r.zona && <div className="cj-suave text-[12.5px]">Zona aprox.: {r.zona}</div>}
                      </div>
                      <div className="shrink-0 text-right">
                        {cobrado != null && (
                          <div className={cn("cj-texto text-sm font-bold tabular-nums", estado.texto === "Anulado" && "line-through")}>${cobrado.toLocaleString("es-AR")}</div>
                        )}
                        <div className={`cj-${estado.tono} text-[12.5px] font-semibold`}>{estado.texto}</div>
                        {methodLabel && <div className="cj-suave text-[12px]">{methodLabel}</div>}
                      </div>
                    </div>
                    <PagosDeDeuda className="px-3.5 pb-3" cobros={client.history.filter((h) => h.appointmentId === r.id).flatMap((h) => h.cobros ?? [])} />
                    {it.ventas.length > 0 && (
                      <div className="cj-linea space-y-1.5 border-t px-3.5 py-2.5">
                        {it.ventas.map((v) => {
                          const e = estadoDeHistorial(null, v.estado);
                          return (
                            <div key={v.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                              <span className="cj-suave min-w-0 truncate">
                                + {v.service}
                                {v.esProducto && <span className="cj-violeta ml-2 font-semibold">Producto</span>}
                                {e.texto !== "Cobrado" && <span className={`cj-${e.tono} ml-2 font-semibold`}>{e.texto}</span>}
                              </span>
                              <span className={cn("cj-texto shrink-0 tabular-nums", e.tono === "rojo" && "line-through")}>${v.amount.toLocaleString("es-AR")}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>

    {editingSeries && (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        onClick={() => setEditingSeries(null)}
      >
        <div
          className="cj-hoja cj-linea flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="shrink-0 border-b border-white/10 px-5 pb-3 pt-5">
            <div className="text-lg font-semibold">Editar recurrencia</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Si cambiás días, horario o cada cuánto se repite, esos turnos futuros se regeneran con el patrón nuevo.
            </p>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Repetir todos los:</label>
              <div className="grid grid-cols-2 gap-1.5">
                {WEEKDAYS.map((day) => (
                  <label key={day.value} className="flex items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={seriesEditForm.weekdays.includes(day.value)}
                      onChange={(e) =>
                        setSeriesEditForm((f) => ({
                          ...f,
                          weekdays: e.target.checked
                            ? Array.from(new Set([...f.weekdays, day.value]))
                            : f.weekdays.filter((d) => d !== day.value),
                        }))
                      }
                    />
                    {day.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0 space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Horario</label>
                <input
                  type="time"
                  value={seriesEditForm.startTime}
                  onChange={(e) => setSeriesEditForm((f) => ({ ...f, startTime: e.target.value }))}
                  className="block h-11 w-full min-w-0 max-w-full appearance-none rounded-lg bg-white/5 px-3 py-[10px] text-left leading-6 [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:h-6 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40 [&::-webkit-date-and-time-value]:text-left"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Cada (semanas)</label>
                <input
                  type="number"
                  min={1}
                  value={seriesEditForm.everyWeeks}
                  onChange={(e) => setSeriesEditForm((f) => ({ ...f, everyWeeks: e.target.value }))}
                  className="block h-11 w-full min-w-0 max-w-full appearance-none rounded-lg bg-white/5 px-3 text-left text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40 [&::-webkit-date-and-time-value]:text-left"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Finaliza</label>
              <select
                value={seriesEditForm.endMode}
                onChange={(e) => setSeriesEditForm((f) => ({ ...f, endMode: e.target.value as "count" | "until" | "none" }))}
                className="w-full rounded-lg bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40"
              >
                <option value="count">Después de X visitas</option>
                <option value="until">En una fecha</option>
                <option value="none">Sin fecha de finalización</option>
              </select>
              {seriesEditForm.endMode === "count" ? (
                <input
                  type="number"
                  min={1}
                  value={seriesEditForm.count}
                  onChange={(e) => setSeriesEditForm((f) => ({ ...f, count: e.target.value }))}
                  className="w-full rounded-lg bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40"
                />
              ) : seriesEditForm.endMode === "until" ? (
                <input
                  type="date"
                  value={seriesEditForm.until}
                  onChange={(e) => setSeriesEditForm((f) => ({ ...f, until: e.target.value }))}
                  className="w-full rounded-lg bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40"
                />
              ) : null}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Servicio</label>
              <input
                value={seriesEditForm.serviceName}
                onChange={(e) => setSeriesEditForm((f) => ({ ...f, serviceName: e.target.value }))}
                className="w-full rounded-lg bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40"
              />
            </div>
            <p className="text-xs text-muted-foreground">El precio y la duración son los vigentes del servicio.</p>
            {seriesEmployees.length > 0 && (
              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Profesional</label>
                <select
                  value={seriesEditForm.employeeId}
                  onChange={(e) => setSeriesEditForm((f) => ({ ...f, employeeId: e.target.value }))}
                  className="w-full rounded-lg bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-primary/40"
                >
                  <option value="">Sin asignar</option>
                  {seriesEmployees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => setEditingSeries(null)}
              className="h-10 flex-1 rounded-xl bg-white/5 ring-1 ring-white/10 text-sm text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={savingSeriesEdit}
              onClick={handleSaveSeriesEdit}
              className="cj-simulador-boton h-11 flex-1 rounded-xl text-sm font-semibold disabled:opacity-50"
            >
              {savingSeriesEdit ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
});

type ClientDetailModalProps = {
  open: boolean;
  loading: boolean;
  client: Client | null;
  onClose: () => void;
  onDelete: (client: Client) => void;
  onSaveNotes: (clientId: string, notes: string) => Promise<void>;
  savingNotes: boolean;
  businessId: string | null;
  profile: ReturnType<typeof useAuth>["profile"];
  // "Ver recurrencia" desde el detalle del turno — fuerza la pestaña
  // "reservas" al abrir esta ficha puntual.
  initialTab?: "resumen" | "reservas" | "grupos";
  abrirSerie?: string;
  onSerieAbierta?: () => void;
};

function ClientDetailModal({
  open,
  loading,
  client,
  onClose,
  onDelete,
  onSaveNotes,
  savingNotes,
  businessId,
  profile,
  initialTab,
  abrirSerie,
  onSerieAbierta,
}: ClientDetailModalProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  if (typeof document === "undefined") return null;

  return createPortal(
    // pointer-events-auto: si se abre desde otra pantalla que se está cerrando, igual responde.
    <div className="pointer-events-auto fixed inset-0 z-[300] flex items-stretch justify-center bg-black/75 sm:items-center sm:p-4" onClick={onClose}>
      <div className="cli-panel cj-hoja cj-linea relative flex h-[100dvh] w-full flex-col overflow-hidden sm:h-[88dvh] sm:max-w-2xl sm:rounded-[28px] sm:border" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          className="cj-tarjeta cj-texto absolute right-3 top-[max(0.9rem,env(safe-area-inset-top))] z-10 grid size-11 touch-manipulation place-items-center rounded-full!"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {client ? (
            <ClientDetailPanel
              client={client}
              onDelete={onDelete}
              onSaveNotes={onSaveNotes}
              savingNotes={savingNotes}
              businessId={businessId}
              profile={profile}
              initialTab={initialTab}
              abrirSerie={abrirSerie}
              onSerieAbierta={onSerieAbierta}
            />
          ) : (
            <div className="grid min-h-[280px] place-items-center p-6">
              <div className="text-center space-y-3">
                {loading ? (
                  <>
                    <UserRound className="mx-auto h-8 w-8 text-muted-foreground animate-pulse" />
                    <div className="text-lg font-display text-muted-foreground">Cargando cliente…</div>
                  </>
                ) : (
                  <>
                    <UserRound className="mx-auto h-8 w-8 text-muted-foreground" />
                    <div className="text-lg font-display">No se encontró el cliente</div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Sin el permiso de esta sección (por ejemplo, una cuenta Profesional), no se muestra aunque entre por el link.
function ClientsPageGuarded() {
  const { permissions, profile, loading } = useAuth();
  const { clientId } = Route.useSearch();
  const esDueno = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  // Quien tiene Agenda pero no «Clientes» (por ejemplo una recepcionista) puede abrir la ficha del cliente de un turno:
  // se muestra solo esa ficha, sin el listado, y al cerrarla vuelve a la Agenda.
  const soloFicha = !loading && !esDueno && permissions.clientes !== true && permissions.agenda === true && !!clientId;
  if (soloFicha) return <ClientsPage soloFicha />;
  return <ClientsPageConPermiso />;
}

function ClientsPageConPermiso() {
  const hasAccess = usePermGuard("clientes");
  if (!hasAccess) return <AccessDenied />;
  return <ClientsPage />;
}

function ClientsPage({ soloFicha = false }: { soloFicha?: boolean }) {
  const { businessId, profile } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const deleteClient = useDeleteClient(businessId);
  const updateNotes = useUpdateClientNotes(businessId);
  // Deep link desde Agenda ("Ficha" de un turno): abre esa ficha puntual sin
  // pasar por el listado. Se capturan en el primer render y no se vuelven a
  // leer del search param — si el usuario cierra la ficha y abre otra desde
  // la lista normal, esa segunda ya no "vuelve a Agenda" al cerrarla (ver
  // onClose de ClientDetailModal más abajo). openRecurring: mismo criterio,
  // para "Ver recurrencia" desde el detalle del turno.
  const [deepLink] = useState(() => ({
    clientId: search.clientId,
    agendaDate: search.agendaDate,
    openRecurring: search.openRecurring,
  }));

  // La recurrencia pedida desde un turno se abre una sola vez.
  const serieAbierta = useRef(false);
  const [query, setQuery] = useState(() => search.q ?? "");
  const [sort, setSort] = useState<"gasto" | "recientes" | "nombre">("gasto");
  const [selected, setSelected] = useState<string | null>(() => deepLink.clientId ?? null);
  const [segmentModal, setSegmentModal] = useState<{ grupo: ListaClientes; clients: ClientListRow[]; loading?: boolean } | null>(null);
  const [acquisitionModalOpen, setAcquisitionModalOpen] = useState(false);
  const [zonaAbierta, setZonaAbierta] = useState(false);
  // Debounce the search so we don't hit the server on every keystroke.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => clearTimeout(t);
  }, [query]);

  // Server-side: sort by name/recientes (gasto is sorted client-side over the
  // already-loaded pages, since spend is an aggregate).
  // All three sorts (incl. "gasto") are now resolved server-side by the RPC.
  const {
    data: pageData,
    isLoading,
    isError: listadoConError,
    error: listadoError,
    refetch: reintentarListado,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useClientsPage(businessId, debouncedQuery, sort);

  const { data: grupos } = useClientGroups(businessId);
  const { data: regreso } = useRegresoNuevos(businessId);
  const { data: barberos } = useClientBarberos(businessId);
  const { data: currentDetail, isLoading: detailLoading } = useClientDetail(businessId, selected);

  const clients = useMemo<ClientListRow[]>(
    () => (pageData?.pages ?? []).flatMap((p) => p.rows),
    [pageData],
  );
  const genericos = grupos?.genericos;
  const total = Math.max(0, (pageData?.pages?.[0]?.total ?? 0) - (genericos?.size ?? 0));
  // Registrados: todos los clientes (sin las fichas genéricas), sin importar la búsqueda.
  const registrados = grupos ? [...grupos.porCliente.keys()].filter((id) => !grupos.genericos.has(id)).length : null;

  // Ya no se auto-selecciona el primer cliente de la lista al cargar: el
  // detalle ahora es un modal (ver ClientDetailModal más abajo), y un modal
  // solo debe abrirse por una acción explícita del usuario (tocar una
  // tarjeta), nunca solo. Antes tenía sentido porque el panel de detalle
  // era un panel siempre visible al lado de la lista en desktop.

  // Search + sorting (nombre/recientes/gasto) all happen server-side now.
  // La ficha genérica ("Sin agendar") junta ventas de personas que no se agendaron: no es un cliente.
  const filtered = useMemo(() => {
    const base = genericos && genericos.size > 0 ? clients.filter((c) => !genericos.has(c.id)) : clients;
    if (sort !== "gasto" || !grupos) return base;
    // El monto que se ve en cada tarjeta sale de los grupos (visita = servicio): se ordena por ese mismo monto.
    const shown = (c: ClientListRow) => Number(grupos.porCliente.get(c.id)?.gasto ?? c.spent);
    return [...base].sort((a, b) => shown(b) - shown(a));
  }, [clients, genericos, sort, grupos]);


  const current = currentDetail ?? null;

  const showGroup = useCallback(
    async (_titulo: string, grupo: ListaClientes) => {
      setSegmentModal({ grupo, clients: [], loading: true });
      if (!businessId) {
        setSegmentModal({ grupo, clients: [], loading: false });
        return;
      }
      try {
        const [rows, g] = await Promise.all([fetchAllClientRows(businessId), Promise.resolve(grupos?.porCliente)]);
        const del = rows.filter((r) => {
          const d = g?.get(r.id);
          return !!d && (grupo === "fidelizados" ? esFidelizado(d.grupo) : d.grupo === grupo);
        });
        // Si mientras cargaba se cerró la pantalla, no se vuelve a abrir.
        setSegmentModal((actual) => (actual?.grupo === grupo ? { grupo, clients: del, loading: false } : actual));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Error cargando clientes");
        setSegmentModal((actual) => (actual?.grupo === grupo ? { grupo, clients: [], loading: false } : actual));
      }
    },
    [businessId, grupos],
  );

  // Deep link desde el Asesor IA: /clients?grupo=una_visita abre el listado de ese grupo apenas cargan los grupos.
  const grupoDeepLinkHecho = useRef(false);
  useEffect(() => {
    if (grupoDeepLinkHecho.current || !search.grupo || !grupos) return;
    const g = GRUPOS_CLIENTE.find((x) => x.key === search.grupo);
    grupoDeepLinkHecho.current = true;
    if (g) void showGroup(g.label, g.key);
    navigate({ to: "/clients", search: {} as never, replace: true });
  }, [search.grupo, grupos, showGroup, navigate]);

  const handleDeleteClient = useCallback(
    async (client: Client) => {
      if (!(await confirmarClippr({ titulo: `¿Eliminar a ${client.name}?`, texto: "Se borra la ficha del cliente.", confirmar: "Eliminar", destructivo: true }))) return;
      await deleteClient.mutateAsync(client.id);
      toast.success("Cliente eliminado");
      setSelected((cur) => (cur === client.id ? null : cur));
    },
    [deleteClient],
  );

  const saveNotes = useCallback(
    async (clientId: string, notes: string) => {
      await updateNotes.mutateAsync({ clientId, notes });
      toast.success("Nota guardada");
    },
    [updateNotes],
  );

  // Cierra la ficha. Si es la que se abrió por deep link desde Agenda, vuelve
  // ahí con la misma fecha que se estaba viendo en vez de dejar al usuario
  // en el listado general de Clientes — si mientras tanto abrió otra ficha
  // distinta desde la lista normal, `selected` ya no coincide con
  // `deepLink.clientId` y este cierre se comporta como cualquier otro.
  const closeClientDetail = useCallback(() => {
    if (deepLink.clientId && deepLink.agendaDate && selected === deepLink.clientId) {
      navigate({ to: "/agenda", search: { date: deepLink.agendaDate } as never });
      return;
    }
    setSelected(null);
  }, [deepLink, selected, navigate]);

  // La ficha del cliente (la usa el listado y también el acceso directo desde un turno de la Agenda).
  const modalFicha = selected
    ? createPortal(

          <ClientDetailModal
            open
            loading={detailLoading}
            client={current}
            onClose={closeClientDetail}
            onDelete={handleDeleteClient}
            onSaveNotes={saveNotes}
            savingNotes={updateNotes.isPending}
            businessId={businessId}
            profile={profile}
            initialTab={deepLink.openRecurring && current?.id === deepLink.clientId ? "reservas" : undefined}
            abrirSerie={!serieAbierta.current && current?.id === deepLink.clientId ? deepLink.openRecurring : undefined}
            onSerieAbierta={() => {
              serieAbierta.current = true;
            }}
          />,
          document.body,
      )
    : null;

  if (soloFicha) {
    return (
      <AppShell>
        <div className="min-h-[60vh]" />
        {modalFicha}
      </AppShell>
    );
  }

  if (listadoConError && clients.length === 0) {
    return (
      <AppShell>
        <div className="mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-24 text-center">
          <UserRound className="h-8 w-8 text-muted-foreground" />
          <div className="font-display text-lg">No se pudieron cargar los clientes</div>
          <p className="text-sm text-muted-foreground">{(listadoError as Error | null)?.message ?? "Error desconocido"}</p>
          <button type="button" onClick={() => void reintentarListado()} className="mt-1 h-11 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-6 text-sm font-bold text-white">
            Reintentar
          </button>
        </div>
      </AppShell>
    );
  }

  if (isLoading && clients.length === 0) {
    return (
      <AppShell>
        <div className="grid place-items-center py-32">
          <ClipprLoader size="screen" delayMs={130} />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="app-premium-shell">
        {/* Celular: la página se desplaza de forma natural (AppShell ya deja lugar para la barra inferior).
            Computadora (lg+): el listado se desplaza dentro de su panel. */}
        <div className="cli-panel lg:h-[calc(100dvh-92px)] lg:overflow-hidden animate-fade-up flex flex-col gap-3 pb-2 lg:pb-0">
          <BarraSucursal className="pt-1" />
          <ResumenClientes
            registrados={registrados}
            counts={grupos?.counts ?? {}}
            seleccionado={segmentModal?.grupo ?? null}
            regreso={regreso ?? null}
            onGrupo={showGroup}
            onOrigen={() => setAcquisitionModalOpen(true)}
            onZona={() => setZonaAbierta(true)}
          />
          <div className="flex min-h-0 flex-col gap-2 lg:flex-1 lg:overflow-hidden">
            <div className="relative">
              <Search className="cj-suave pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar clientes…"
                aria-label="Buscar por nombre, teléfono o servicio"
                className="cj-tarjeta cj-texto h-12 w-full rounded-2xl! pl-10 pr-3 text-base focus:outline-none focus:ring-2 focus:ring-violet-400/50"
              />
            </div>
            <div className="flex items-center justify-between gap-3 px-1">
              <span className="cj-suave text-sm tabular-nums">{total} cliente{total === 1 ? "" : "s"}</span>
              <SelectorOrden
                valor={sort}
                onChange={setSort}
                opciones={[
                  { id: "gasto", nombre: "Mayor valor histórico" },
                  { id: "recientes", nombre: "Recientes" },
                  { id: "nombre", nombre: "Nombre" },
                ]}
              />
            </div>
            <div className="space-y-2 lg:flex-1 lg:overflow-y-auto">
              {filtered.map((c) => {
                const v = grupos?.porCliente.get(c.id)?.dias_visitas ?? c.visits;
                return (
                  <FilaCliente
                    key={c.id}
                    nombre={c.name}
                    // La última visita sale de la misma base que la clasificación (así no se contradicen).
                    detalle={`${textoVisitas(v)} · ${(grupos?.porCliente.has(c.id) ? textoUltimaVisita(grupos.porCliente.get(c.id)!.ultima_visita, cajaDateKeyBA()) : c.lastVisit) ?? "sin visitas"}`}
                    grupo={grupos?.porCliente.get(c.id)?.grupo}
                    valor={Number(grupos?.porCliente.get(c.id)?.gasto ?? c.spent)}
                    seleccionada={selected === c.id}
                    onClick={() => setSelected(c.id)}
                  />
                );
              })}
              {isLoading && (
                <div className="grid place-items-center py-10">
                  <ClipprLoader size="screen" delayMs={130} />
                </div>
              )}
              {!isLoading && filtered.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-14 text-center">
                  {debouncedQuery ? (
                    <>
                      <Search className="cj-suave h-6 w-6" />
                      <div className="cj-suave text-sm">Sin resultados para “{debouncedQuery}”.</div>
                    </>
                  ) : (
                    <>
                      <UserRound className="cj-suave h-7 w-7" />
                      <div className="cj-texto text-sm font-medium">Todavía no tenés clientes</div>
                      <div className="cj-suave max-w-[220px] text-xs">Se van a ir sumando solos con las ventas y las reservas.</div>
                    </>
                  )}
                </div>
              )}
              {!isLoading && hasNextPage && (
                <div className="space-y-2 pt-1">
                  <p className="cj-suave text-center text-[13px] tabular-nums">Mostrando {filtered.length} de {total} clientes</p>
                  <button
                    type="button"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="cj-tarjeta cj-texto h-12 w-full touch-manipulation rounded-2xl! text-[15px] font-semibold disabled:opacity-50"
                  >
                    {isFetchingNextPage ? "Cargando…" : "Cargar más clientes"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

      {/* Detalle del cliente: modal superpuesto, no contenido normal de la
          página. Portal a document.body + useBodyScrollLock — mismo motivo
          que AgendaCenteredModal (src/components/agenda/agenda-drawer.tsx):
          sin portal, un modal fixed adentro de un contenedor con su propio
          stacking context puede terminar tapado por hermanos fixed del
          árbol raíz (barra inferior, etc.) aunque su z-index sea mayor en
          el papel. No se reusa AgendaCenteredModal tal cual porque
          ClientDetailPanel ya trae su propio header (avatar, nombre,
          estado) — un segundo título arriba sería un header duplicado; acá
          solo se agrega la X de cierre flotante sobre ese header propio.
          useBodyScrollLock además deja al usuario en el mismo scroll del
          listado al cerrar (no hace falta recordar la posición a mano). */}
      {modalFicha}

      <ComoNosConocieron businessId={businessId} abierta={acquisitionModalOpen} onClose={() => setAcquisitionModalOpen(false)} onCliente={setSelected} />
      <ZonaAproximada businessId={businessId} abierta={zonaAbierta} onClose={() => setZonaAbierta(false)} onCliente={setSelected} />

      <ListadoGrupo
        grupo={segmentModal?.grupo ?? null}
        clientes={segmentModal?.clients ?? []}
        cargando={!!segmentModal?.loading}
        datos={grupos?.porCliente}
        barberos={barberos}
        onClose={() => setSegmentModal(null)}
        onCliente={(id) => {
          setSegmentModal(null);
          setSelected(id);
        }}
      />
      </div>
    </AppShell>
  );
}
