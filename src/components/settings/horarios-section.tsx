import React, { useState, useEffect, useRef } from "react";
import { SelectClippr } from "@/components/ui/select-clippr";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { sucursalSecundaria } from "@/lib/config-sucursal";
import { CalendarDays, CalendarClock, ChevronDown, Copy, AlarmClock, CalendarSync, Clock3 } from "lucide-react";
import { copiarHorario } from "@/lib/copiar-horario";
import { cn } from "@/lib/utils";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { SectionCard, Toggle, FloatingSaveButton, useUnsavedGuard } from "@/components/settings/shared";

// ─────────── Horarios ───────────
const DAYS = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];

type ReservationSettings = {
  maxAdvance: string;
  minAdvance: string;
  minCancel: string;
  minReschedule: string;
};

const DEFAULT_RESERVATION_SETTINGS: ReservationSettings = {
  maxAdvance: "30",
  minAdvance: "60",
  minCancel: "3",
  minReschedule: "3",
};

// Opciones de los selectores. maxAdvance en días, minAdvance en minutos, minCancel y minReschedule en horas.
const MAX_ADVANCE_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "1 día" },
  { value: 7, label: "1 semana" },
  { value: 14, label: "2 semanas" },
  { value: 21, label: "3 semanas" },
  { value: 30, label: "1 mes" },
  { value: 60, label: "2 meses" },
];
const MIN_ADVANCE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Sin anticipación" },
  { value: 30, label: "30 minutos" },
  { value: 60, label: "1 hora" },
  { value: 120, label: "2 horas" },
  { value: 240, label: "4 horas" },
  { value: 720, label: "12 horas" },
  { value: 1440, label: "1 día" },
  { value: 2880, label: "2 días" },
];
const MIN_CANCEL_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Sin límite" },
  { value: 1, label: "1 hora" },
  { value: 2, label: "2 horas" },
  { value: 3, label: "3 horas" },
  { value: 4, label: "4 horas" },
  { value: 12, label: "12 horas" },
  { value: 24, label: "1 día" },
  { value: 48, label: "2 días" },
];

const DEFAULT_DAYS = DAYS.map((d, i) => ({
  name: d,
  open: "11:00",
  close: "20:00",
  // Descanso del local ese día (vacío = sin descanso).
  breakStart: "",
  breakEnd: "",
  enabled: i < 6,
}));

// `parte`: "horarios" (días y descanso del local, en Página de reservas) o "reservas" (turnos y reservas de clientes,
// en Reservas). Cada una guarda solo lo suyo, así dos pantallas no se pisan entre sí.
export function HorariosSection({
  parte = "horarios",
  onDraft,
  registrarGuardado,
  onDirtyChange,
}: {
  parte?: "horarios" | "reservas";
  /** Los horarios tal como se van editando (sin guardar): alimentan la vista previa de la página pública. */
  onDraft?: (schedule: Record<string, { enabled: boolean; start: string; end: string; breakStart?: string; breakEnd?: string }>) => void;
  /** Si se pasa, no muestra su propio botón Guardar: el que la contiene guarda llamando a esta función. */
  registrarGuardado?: (guardar: () => Promise<boolean>) => void;
  onDirtyChange?: (dirty: boolean) => void;
} = {}) {
  const { businessId, activeBranchId, profile, branches } = useAuth();
  // Una sucursal secundaria arranca de cero: los días que todavía no configuró se ven cerrados.
  const esSecundaria = !!sucursalSecundaria(branches, activeBranchId);
  const diasBase = esSecundaria ? DEFAULT_DAYS.map((d) => ({ ...d, enabled: false })) : DEFAULT_DAYS;
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [reservationSettings, setReservationSettings] =
    useState<ReservationSettings>(DEFAULT_RESERVATION_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const [loading, setLoading] = useState(true);
  // Día desplegado y días elegidos para «Copiar a otros días».
  const [abierto, setAbierto] = useState<number | null>(null);
  const [copiando, setCopiando] = useState<number[] | null>(null);
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;
  useEffect(() => {
    if (loading || !onDraftRef.current) return;
    const m: Record<string, { enabled: boolean; start: string; end: string; breakStart?: string; breakEnd?: string }> = {};
    days.forEach((d, i) => {
      m[dayKeys[i]] = {
        enabled: d.enabled,
        start: d.open,
        end: d.close,
        ...(d.breakStart && d.breakEnd ? { breakStart: d.breakStart, breakEnd: d.breakEnd } : {}),
      };
    });
    onDraftRef.current(m);
  }, [days, loading]);
  const dayKeys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
  // true justo después de una carga (mount o cambio de sucursal): el
  // próximo cambio de `days`/`reservationSettings` que ese setState
  // dispare es el propio eco de la carga, no una edición real del
  // usuario — el auto-save de abajo lo salta una vez y se apaga solo.
  // Sin esto, cambiar de sucursal podía llegar a guardar por un instante
  // el horario de la sucursal anterior en la fila de la nueva (carrera
  // entre el fetch async y el auto-save de 550ms).
  const skipNextAutoSaveRef = useRef(false);
  const baselineRef = useRef<string | null>(null);

  const timeToMinutes = (value: string) => {
    const [hours, minutes] = value.split(":").map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
    return hours * 60 + minutes;
  };

  const normalizeCloseTime = (open: string, close: string) => {
    const openMin = timeToMinutes(open);
    const closeMin = timeToMinutes(close);
    if (openMin == null || closeMin == null || closeMin <= openMin)
      return "20:00";
    return close;
  };

  useEffect(() => {
    if (!businessId || !activeBranchId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    supabase
      .from("branch_settings" as any)
      .select("schedule")
      .eq("business_id", businessId)
      .eq("branch_id", activeBranchId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        skipNextAutoSaveRef.current = true;
        setDirty(false);
        const schedule = data?.schedule as
          Record<string, any> | null | undefined;
        if (schedule && typeof schedule === "object") {
          setDays(
            diasBase.map((day, i) => {
              const saved = schedule[dayKeys[i]];
              if (!saved || typeof saved !== "object") return day;
              const open =
                typeof saved.start === "string" ? saved.start : day.open;
              const close =
                typeof saved.end === "string" ? saved.end : day.close;
              return {
                ...day,
                open,
                close: normalizeCloseTime(open, close),
                breakStart: typeof saved.breakStart === "string" ? saved.breakStart : "",
                breakEnd: typeof saved.breakEnd === "string" ? saved.breakEnd : "",
                enabled: saved.enabled !== false,
              };
            }),
          );
          const settings = schedule._settings;
          setReservationSettings(
            settings && typeof settings === "object"
              ? {
                  maxAdvance: String(
                    settings.maxAdvance ?? DEFAULT_RESERVATION_SETTINGS.maxAdvance,
                  ),
                  minAdvance: String(
                    settings.minAdvance ?? DEFAULT_RESERVATION_SETTINGS.minAdvance,
                  ),
                  minCancel: String(
                    settings.minCancel ?? DEFAULT_RESERVATION_SETTINGS.minCancel,
                  ),
                  minReschedule: String(
                    settings.minReschedule ?? DEFAULT_RESERVATION_SETTINGS.minReschedule,
                  ),
                }
              : DEFAULT_RESERVATION_SETTINGS,
          );
        } else {
          // Esta sucursal todavía no tiene horario propio configurado —
          // nunca mostrar el de la sucursal anterior, arranca en blanco
          // (default), igual que un negocio nuevo.
          setDays([...diasBase]);
          setReservationSettings({ ...DEFAULT_RESERVATION_SETTINGS });
        }
        setLoading(false);
      }, () => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, activeBranchId, esSecundaria]);

  const saveRef = useRef<() => Promise<boolean>>(async () => true);
  useEffect(() => {
    registrarGuardado?.(() => saveRef.current());
  }, [registrarGuardado]);

  async function saveSchedule(): Promise<boolean> {
    if (!businessId) return void toast.error("No se encontró el negocio"), false;
    if (!activeBranchId) return void toast.error("No se encontró la sucursal"), false;

    const invalidDay = parte !== "horarios" ? undefined : days.find((day) => {
      if (!day.enabled) return false;
      const openMin = timeToMinutes(day.open);
      const closeMin = timeToMinutes(day.close);
      return openMin == null || closeMin == null || closeMin <= openMin;
    });

    const invalidBreak = parte !== "horarios" ? undefined : days.find((day) => {
      if (!day.enabled || (!day.breakStart && !day.breakEnd)) return false;
      const b0 = timeToMinutes(day.breakStart);
      const b1 = timeToMinutes(day.breakEnd);
      const o = timeToMinutes(day.open);
      const c = timeToMinutes(day.close);
      return b0 == null || b1 == null || o == null || c == null || b1 <= b0 || b0 < o || b1 > c;
    });
    if (invalidBreak) {
      toast.error(`El descanso del ${invalidBreak.name.toLowerCase()} tiene que estar dentro del horario de atención.`);
      return false;
    }

    if (invalidDay) {
      toast.error(
        "El horario de cierre debe ser posterior al horario de apertura.",
      );
      return false;
    }

    setSaving(true);
    // IMPORTANTE: leer el schedule existente y MERGEAR. Antes se reconstruía
    // desde cero y el upsert pisaba el resto de sub-configs (_employeeSchedules,
    // _branding, _caja, especiales, etc.).
    const { data: existingRow, error: errorLectura } = await supabase
      .from("branch_settings" as any)
      .select("schedule")
      .eq("business_id", businessId)
      .eq("branch_id", activeBranchId)
      .maybeSingle();
    // Sin la configuración actual no se guarda: escribir sobre una lectura fallida borraría el resto.
    if (errorLectura) {
      setSaving(false);
      toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
      return false;
    }
    const existing = (existingRow?.schedule ?? {}) as Record<string, any>;

    const schedule: Record<string, any> = { ...existing };
    if (parte === "horarios") {
      days.forEach((day, i) => {
        // Esta pantalla no tiene control de "descanso" del negocio (eso vive
        // en Equipo → Horarios, por profesional). Antes se pisaba acá un
        // breakStart/breakEnd fijo en 12:00-13:00 en CADA guardado, invisible
        // para el usuario — resolveDaySchedule lo unía al descanso propio de
        // cada profesional y terminaba mostrando dos bloques de descanso en la
        // Agenda. Se preserva lo que ya hubiera (si alguna vez se cargó por
        // otra vía) en vez de reescribirlo con un valor inventado.
        const prevDay = (existing[dayKeys[i]] ?? {}) as Record<string, unknown>;
        const { breakStart: _bs, breakEnd: _be, ...restoDia } = prevDay as Record<string, unknown>;
        schedule[dayKeys[i]] = {
          ...restoDia,
          enabled: day.enabled,
          start: day.open,
          end: day.close,
          // Descanso del local: solo si están los dos horarios.
          ...(day.breakStart && day.breakEnd ? { breakStart: day.breakStart, breakEnd: day.breakEnd } : {}),
        };
      });
    }

    const asNumber = (v: string, fallback: number) => {
      const n = Number(v);
      return v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    if (parte === "reservas") schedule._settings = {
      maxAdvance: Math.max(1, asNumber(reservationSettings.maxAdvance, 30)),
      minAdvance: asNumber(reservationSettings.minAdvance, 60),
      minCancel: asNumber(reservationSettings.minCancel, 3),
      minReschedule: asNumber(reservationSettings.minReschedule, 3),
    };
    const { error } = await supabase
      .from("branch_settings" as any)
      .upsert(
        { business_id: businessId, branch_id: activeBranchId, schedule },
        { onConflict: "business_id,branch_id" },
      );

    setSaving(false);
    if (error) {
      toast.error("Error guardando horarios: " + error.message);
      return false;
    }
    baselineRef.current = JSON.stringify({ days, reservationSettings });
    setDirty(false);
    toast.success("Guardado");
    return true;
  }

  saveRef.current = saveSchedule;

  useEffect(() => {
    if (loading || !businessId || !activeBranchId) return;

    const foto = JSON.stringify({ days, reservationSettings });
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      baselineRef.current = foto;
      setDirty(false);
      return;
    }

    // Hay cambios solo si lo de la pantalla difiere de lo último cargado o guardado.
    if (baselineRef.current === null) return;
    setDirty(foto !== baselineRef.current);
  }, [loading, businessId, activeBranchId, days, reservationSettings]);

  const reservationRows: {
    key: keyof ReservationSettings;
    icon: typeof CalendarDays;
    title: string;
    hint: string;
    options: { value: number; label: string }[];
    unit: string;
  }[] = [
    {
      key: "minAdvance",
      icon: Clock3,
      title: "Anticipación mínima",
      hint: "Cuánto antes del turno puede reservar el cliente",
      options: MIN_ADVANCE_OPTIONS,
      unit: "min",
    },
    {
      key: "maxAdvance",
      icon: CalendarDays,
      title: "Anticipación máxima",
      hint: "Con cuánta anticipación puede reservar el cliente como máximo",
      options: MAX_ADVANCE_OPTIONS,
      unit: "días",
    },
    {
      key: "minCancel",
      icon: AlarmClock,
      title: "Cancelar hasta",
      hint: "Hasta cuánto antes del turno el cliente puede cancelar",
      options: MIN_CANCEL_OPTIONS,
      unit: "horas",
    },
    {
      key: "minReschedule",
      icon: CalendarSync,
      title: "Reprogramar hasta",
      hint: "Hasta cuánto antes del turno el cliente puede reprogramar",
      options: MIN_CANCEL_OPTIONS,
      unit: "horas",
    },
  ];

  if (loading) {
    return (
      <div className="grid place-items-center py-20">
        <ClipprLoader size="screen" delayMs={130} />
      </div>
    );
  }

  return (
    <>
      {/* Oculto en mobile: la pantalla de Configuración ya muestra "←
          Horarios" arriba (drill-down tipo iOS, ver settings.tsx) —
          repetir el mismo título acá era redundante. En desktop no hay
          ese header de vuelta, así que sigue siendo la única referencia. */}
      {parte === "horarios" && (
        <section className="cj-tarjeta px-3.5 pb-1 pt-3.5">
          <h2 className="cj-texto flex items-center gap-2 pb-2 text-base font-bold">
            <CalendarClock className="cj-violeta h-4.5 w-4.5" />
            Horarios del local
          </h2>
          {days.map((d, i) => {
            const expandido = d.enabled && abierto === i;
            const cambiar = (cambios: Partial<(typeof days)[number]>) =>
              setDays((s) => s.map((x, idx) => (idx === i ? { ...x, ...cambios } : x)));
            const campo = (valor: string, etiqueta: string, alCambiar: (v: string) => void) => (
              <label className="block min-w-0">
                <span className="cj-suave mb-1 block text-xs font-semibold">{etiqueta}</span>
                <input type="time" value={valor} onChange={(e) => alCambiar(e.target.value)} className="pr-campo flex h-11 min-h-0 w-full min-w-0 max-w-full appearance-none items-center rounded-xl px-3 py-0 text-base font-semibold leading-none outline-none disabled:cursor-not-allowed [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:text-left" />
              </label>
            );
            return (
              <div key={d.name} className="cj-linea border-t">
                <div className="flex items-center gap-3 py-2.5">
                  <button
                    type="button"
                    disabled={!d.enabled}
                    aria-expanded={expandido}
                    onClick={() => {
                      setCopiando(null);
                      setAbierto(expandido ? null : i);
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                  >
                    <span className="min-w-0">
                      <span className={cn("block text-base font-bold leading-tight", d.enabled ? "cj-texto" : "cj-suave")}>{d.name}</span>
                      <span className="cj-suave mt-0.5 block text-sm leading-snug">
                        {d.enabled ? `${d.open} a ${d.close}` : "Cerrado"}
                        {d.enabled && d.breakStart && d.breakEnd ? ` · Descanso ${d.breakStart} a ${d.breakEnd}` : ""}
                      </span>
                    </span>
                    {d.enabled ? <ChevronDown className={cn("cj-suave h-4 w-4 shrink-0 transition-transform", expandido && "rotate-180")} /> : null}
                  </button>
                  <Toggle on={d.enabled} onChange={(v) => cambiar({ enabled: v, close: v ? normalizeCloseTime(d.open, d.close) : d.close })} />
                </div>
                {expandido ? (
                  <div className="space-y-3 pb-3.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                      {campo(d.open, "Apertura", (open) => cambiar({ open }))}
                      {campo(d.close, "Cierre", (close) => cambiar({ close }))}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="cj-texto text-sm font-semibold">Descanso</span>
                      <Toggle
                        on={Boolean(d.breakStart || d.breakEnd)}
                        onChange={(v) => cambiar({ breakStart: v ? "13:00" : "", breakEnd: v ? "14:00" : "" })}
                      />
                    </div>
                    {d.breakStart || d.breakEnd ? (
                      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                        {campo(d.breakStart, "Desde", (breakStart) => cambiar({ breakStart }))}
                        {campo(d.breakEnd, "Hasta", (breakEnd) => cambiar({ breakEnd }))}
                      </div>
                    ) : null}
                    {copiando === null ? (
                      <button type="button" onClick={() => setCopiando([])} className="cj-violeta flex items-center gap-2 text-sm font-semibold">
                        <Copy className="h-4 w-4" />
                        Copiar a otros días
                      </button>
                    ) : (
                      <div className="cj-linea space-y-2.5 border-t pt-3">
                        <div className="flex items-center justify-between gap-3">
                          <span className="cj-texto text-sm font-semibold">Copiar a otros días</span>
                          <button
                            type="button"
                            onClick={() => setCopiando(days.map((_, x) => x).filter((x) => x !== i))}
                            className="cj-violeta text-sm font-semibold"
                          >
                            Elegir todos
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {days.map((otro, x) =>
                            x === i ? null : (
                              <button
                                key={otro.name}
                                type="button"
                                aria-pressed={copiando.includes(x)}
                                onClick={() => setCopiando(copiando.includes(x) ? copiando.filter((n) => n !== x) : [...copiando, x])}
                                className="pr-opcion rounded-full px-3 py-1.5 text-sm font-semibold"
                              >
                                {otro.name}
                              </button>
                            ),
                          )}
                        </div>
                        <p className="cj-suave text-xs">Los días elegidos quedan abiertos con este horario y descanso.</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => setCopiando(null)} className="pr-opcion h-11 rounded-full text-sm font-bold">
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={copiando.length === 0}
                            onClick={() => {
                              setDays((s) => copiarHorario(s, i, copiando));
                              toast.success(copiando.length === 1 ? "Horario copiado a 1 día" : `Horario copiado a ${copiando.length} días`);
                              setCopiando(null);
                            }}
                            className="pr-guardar h-11 rounded-full text-sm font-bold disabled:opacity-40"
                          >
                            Copiar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      )}

      {parte === "reservas" && (
      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Reglas de reservas</div>
        <div className="cj-tarjeta rounded-2xl px-3.5 pb-1 pt-3">
          <p className="text-sm text-white/55">Aplica únicamente a las reservas realizadas desde la página pública.</p>
          {reservationRows.map((r) => {
            const Icon = r.icon;
            const actual = reservationSettings[r.key];
            const opciones = [
              // Si había un valor guardado que no está en la lista (de antes), se conserva.
              ...(!r.options.some((o) => String(o.value) === actual) ? [{ id: actual, label: `${actual} ${r.unit}` }] : []),
              ...r.options.map((o) => ({ id: String(o.value), label: o.label })),
            ];
            return (
              <div key={r.key} className="flex items-center gap-3 border-t border-white/10 py-2.5">
                <Icon className="h-5 w-5 shrink-0 text-violet-300" />
                <span className="min-w-0 flex-1 text-base font-semibold leading-tight">{r.title}</span>
                <SelectClippr
                  className="w-36 shrink-0"
                  ariaLabel={r.title}
                  opciones={opciones}
                  valor={actual}
                  onChange={(v) => setReservationSettings((state) => ({ ...state, [r.key]: v }))}
                />
              </div>
            );
          })}
        </div>
      </section>
      )}
      {!registrarGuardado && <FloatingSaveButton visible={dirty} saving={saving} onClick={() => void saveSchedule()} />}
    </>
  );
}
