import * as React from "react";
import { toast } from "sonner";
import { CalendarDays, Check, ChevronDown, ChevronRight, Info, Loader2, Minus, Plus, SlidersHorizontal, Tag, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { guardarConfigActual, leerConfigActual } from "@/lib/config-sucursal";
import { sucursalSecundariaActiva, useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Toggle, ConfirmDialog } from "@/components/settings/shared";
import { OPCIONES_COMISION, conPuntos, elegirComision, faltaCompletar, opcionComision, resumenDias, resumenProfesional, type OpcionComision } from "@/lib/resumen-servicio";
import { resumenCondiciones, resumenDescuento, resumenProfesionales, resumenVigencia } from "@/lib/resumen-promo";
import { SelectClippr } from "@/components/ui/select-clippr";
import { DateClippr } from "@/components/ui/date-clippr";
import { DAY_KEYS, normalizeSchedule, type DayKey } from "@/lib/availability";
import {
  backfillPromotionVigencia,
  type Promotion,
  type PromotionDiscountType,
  type ServiceOverrideConfig,
} from "@/lib/service-pricing";
import {
  normalizeServiceScheduleConfig,
  type ServiceDayWindow,
  type ServiceWindowMap,
} from "@/lib/service-schedule";

// Pestañas del editor de un servicio: Profesionales (quién lo hace, precio y comisión), Horarios (días y
// horas del servicio y por profesional) y Promo. Cada una guarda por su cuenta, sobre los mismos datos que
// antes se editaban en Equipo y Promociones — nada se duplica ni se pierde.

type Emp = { id: string; name: string; avatarUrl: string | null; commissionPct: number | null; commissionEnabled: boolean };
type Schedule = Record<string, any>;

const DAY_LABEL: Record<DayKey, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};
const WEEK: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const inputCls = "pr-campo h-11 w-full min-w-0 rounded-xl px-3 text-base font-semibold outline-none";
const cardCls = "cj-tarjeta p-3.5";
const saveBtnCls = "pr-guardar h-11 w-full rounded-full text-sm font-bold";

/** Apartado dentro de una tarjeta, separado del anterior por una línea. */
function Bloque({ titulo, derecha, children }: { titulo: string; derecha?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="cj-linea border-t py-3 first:border-t-0">
      <div className={cn("flex items-center justify-between gap-3", children ? "mb-2" : "")}>
        <span className="cj-texto text-sm font-bold">{titulo}</span>
        {derecha}
      </div>
      {children}
    </div>
  );
}

// Estado de guardado de una pestaña, que el botón Guardar de la ventana del servicio usa.
export type TabSaveApi = { dirty: boolean; saving: boolean; save: () => Promise<unknown>; onDelete?: () => void; detalle?: DetallePromo };
/** Promoción abierta: la ventana pasa a ser «Editar promoción», con flecha para volver a la lista. */
export type DetallePromo = { titulo: string; volver: () => void };
function useRegisterTab(register: ((api: TabSaveApi | null) => void) | undefined, dirty: boolean, saving: boolean, save: () => Promise<unknown>, onDelete?: (() => void) | null, detalle?: DetallePromo | null) {
  const saveRef = React.useRef(save);
  saveRef.current = save;
  const deleteRef = React.useRef(onDelete);
  deleteRef.current = onDelete;
  const canDelete = !!onDelete;
  const volverRef = React.useRef(detalle?.volver);
  volverRef.current = detalle?.volver;
  const titulo = detalle?.titulo;
  React.useEffect(() => {
    register?.({ dirty, saving, save: () => saveRef.current(), onDelete: canDelete ? () => deleteRef.current?.() : undefined, detalle: titulo ? { titulo, volver: () => volverRef.current?.() } : undefined });
  }, [register, dirty, saving, canDelete, titulo]);
  React.useEffect(() => () => register?.(null), [register]);
}

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

// Cache en memoria: al cambiar de pestaña se muestra lo ya cargado al instante y se revisa en segundo plano.
const employeesCache = new Map<string, Emp[]>();
const scheduleCache = new Map<string, Schedule>();
// Cada sucursal tiene su configuración: la copia en memoria de una nunca se muestra en otra.
const claveConfig = (businessId: string) => `${businessId}|${sucursalSecundariaActiva() ?? ""}`;
const promoCache = new Map<string, { schedule: Schedule; names: Record<string, string> }>();

async function fetchEmployees(businessId: string, branchId: string | null): Promise<Emp[]> {
  let q = supabase.from("employees").select("id,full_name,avatar_url,is_active,commission_pct,commission_enabled").eq("business_id", businessId);
  if (branchId) q = q.eq("branch_id", branchId);
  const { data } = await q.order("full_name");
  const list = ((data ?? []) as Array<{ id: string; full_name: string | null; avatar_url: string | null; is_active: boolean | null; commission_pct: number | string | null; commission_enabled: boolean | null }>)
    .filter((e) => e.is_active !== false)
    .map((e) => ({
      id: e.id,
      name: e.full_name ?? "Sin nombre",
      avatarUrl: e.avatar_url,
      commissionPct: e.commission_pct == null || e.commission_pct === "" ? null : Number(e.commission_pct),
      commissionEnabled: e.commission_enabled !== false,
    }));
  employeesCache.set(`${businessId}|${branchId ?? ""}`, list);
  return list;
}

async function fetchSchedule(businessId: string): Promise<Schedule> {
  const clave = claveConfig(businessId);
  const { data, error } = await leerConfigActual(businessId!);
  const schedule = (data?.schedule ?? {}) as Schedule;
  if (!error) scheduleCache.set(clave, schedule);
  return schedule;
}

async function fetchPromoData(businessId: string, branchId: string) {
  const [{ data: bs }, { data: svc }] = await Promise.all([
    supabase.from("branch_settings" as any).select("schedule").eq("business_id", businessId).eq("branch_id", branchId).maybeSingle(),
    supabase.from("price_catalog").select("id,name").eq("business_id", businessId).not("duration_min", "is", null).is("deleted_at", null),
  ]);
  const names: Record<string, string> = {};
  for (const x of (svc ?? []) as Array<{ id: string; name: string }>) names[x.id] = x.name;
  const out = { schedule: ((bs as any)?.schedule ?? {}) as Schedule, names };
  promoCache.set(`${businessId}|${branchId}`, out);
  return out;
}

// Se llama al abrir la ventana del servicio: deja listo lo que usan las pestañas.
export function prefetchServiceConfig(businessId: string | null, branchId: string | null) {
  if (!businessId) return;
  void fetchEmployees(businessId, branchId);
  void fetchSchedule(businessId);
  if (branchId) void fetchPromoData(businessId, branchId);
}

function useBranchEmployees() {
  const { businessId, activeBranchId } = useAuth();
  const key = businessId ? `${businessId}|${activeBranchId ?? ""}` : "";
  const cached = key ? employeesCache.get(key) : undefined;
  const [employees, setEmployees] = React.useState<Emp[]>(cached ?? []);
  const [loading, setLoading] = React.useState(!cached);
  React.useEffect(() => {
    if (!businessId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void fetchEmployees(businessId, activeBranchId).then((list) => {
      if (cancelled) return;
      // Si no cambió nada se conserva la misma lista: así las pestañas no recargan ni pisan lo que se está editando.
      setEmployees((cur) => (JSON.stringify(cur) === JSON.stringify(list) ? cur : list));
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [businessId, activeBranchId]);
  return { employees, loading, businessId, activeBranchId };
}

// Devuelve lo último que se vio al instante (y lo actualiza en segundo plano).
async function readBusinessSchedule(businessId: string): Promise<Schedule> {
  const cached = scheduleCache.get(claveConfig(businessId));
  if (cached) {
    void fetchSchedule(businessId);
    return cached;
  }
  return fetchSchedule(businessId);
}

// Lee el horario del negocio justo antes de escribir y solo cambia lo que `mutate` toca.
async function patchBusinessSchedule(businessId: string, mutate: (schedule: Schedule) => Schedule): Promise<string | null> {
  const clave = claveConfig(businessId);
  const { data, error: errorLectura } = await leerConfigActual(businessId);
  if (errorLectura) return "no se pudo leer la configuración guardada (no se guardó nada)";
  const existing = (data?.schedule ?? {}) as Schedule;
  const next = mutate({ ...existing });
  const { error } = await guardarConfigActual(businessId!, next);
  if (!error) scheduleCache.set(clave, next);
  return error ? error.message : null;
}

function Loading() {
  return (
    <div className="cj-suave grid place-items-center py-10">
      <Loader2 className="h-6 w-6 animate-spin" />
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="cj-tarjeta cj-suave p-4 text-center text-sm">{children}</p>;
}

// ─────────────────────────────── Profesionales ───────────────────────────────

type StaffDraft = { offers: boolean; generates: boolean; ownPrice: boolean; price: string; effPrice: string; commMode: "percent" | "fixed"; commValue: string; ownComm: boolean };

const DEFAULT_OVERRIDE: ServiceOverrideConfig = {
  enabled: true,
  useStandardDuration: true,
  duration_min: "",
  useStandardPrice: true,
  price: "",
  useStandardEffectivePrice: true,
  effectivePrice: "",
};

export function ServiceProfessionalsTab({ serviceId, listPrice, cashPrice, comisionNueva, onRegister }: {
  serviceId: string;
  listPrice: number;
  cashPrice: number;
  /** La comisión escrita en Datos (puede no estar guardada todavía): manda sobre la guardada, así se ve al instante. */
  comisionNueva?: { mode: "percent" | "fixed"; value: string };
  onRegister?: (api: TabSaveApi | null) => void;
}) {
  const { employees, loading, businessId } = useBranchEmployees();
  const [draft, setDraft] = React.useState<Record<string, StaffDraft>>({});
  const [ready, setReady] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [comisionGuardada, setServiceComm] = React.useState("");
  const serviceComm = comisionNueva ? (comisionNueva.value.trim() ? (comisionNueva.mode === "fixed" ? `$${conPuntos(comisionNueva.value.trim())}` : `${comisionNueva.value}%`) : "") : comisionGuardada;
  // Un solo profesional desplegado a la vez.
  const [abierto, setAbierto] = React.useState<string | null>(null);
  const [snap, setSnap] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!businessId || loading) return;
    let cancelled = false;
    void readBusinessSchedule(businessId).then((schedule) => {
      if (cancelled) return;
      const star = (schedule._employeeCommissions ?? {})["*"]?.[serviceId];
      setServiceComm(star && String(star.value ?? "").trim() ? (star.mode === "fixed" ? `$${conPuntos(String(star.value).trim())}` : `${star.value}%`) : "");
      const overrides = (schedule._employeeServiceOverrides ?? {}) as Record<string, Record<string, ServiceOverrideConfig>>;
      const commissions = (schedule._employeeCommissions ?? {}) as Record<string, Record<string, { mode?: string; value?: string }>>;
      const next: Record<string, StaffDraft> = {};
      for (const e of employees) {
        const ov = overrides[e.id]?.[serviceId];
        const cm = commissions[e.id]?.[serviceId];
        next[e.id] = {
          offers: ov?.enabled !== false,
          // Quien tiene la comisión apagada en la base hoy no genera comisión en ningún servicio.
          generates: e.commissionEnabled && !(cm as { noCommission?: boolean } | undefined)?.noCommission,
          ownPrice: !!ov && ov.useStandardPrice === false,
          price: ov?.price ?? "",
          effPrice: ov && ov.useStandardEffectivePrice === false ? ov.effectivePrice ?? "" : "",
          commMode: cm?.mode === "fixed" && String(cm?.value ?? "").trim() !== "" ? "fixed" : "percent",
          // El «0» que se guarda con «Sin comisión» no es un valor elegido.
          commValue: (cm as { noCommission?: boolean } | undefined)?.noCommission ? "" : String(cm?.value ?? ""),
          ownComm: !(cm as { noCommission?: boolean } | undefined)?.noCommission && String(cm?.value ?? "").trim() !== "",
        };
      }
      setDraft(next);
      setSnap(JSON.stringify(next));
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [businessId, loading, employees, serviceId]);

  const update = (id: string, patch: Partial<StaffDraft>) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  async function save() {
    if (!businessId) return;
    // Solo se escribe lo que se tocó: el resto del equipo conserva su configuración tal como está guardada.
    const original = JSON.parse(snap ?? "{}") as Record<string, StaffDraft>;
    const cambio = (id: string, campos: Array<keyof StaffDraft>) => !original[id] || campos.some((c) => original[id][c] !== draft[id][c]);
    const tocados = employees.filter((e) => draft[e.id] && cambio(e.id, Object.keys(draft[e.id]) as Array<keyof StaffDraft>));
    for (const e of tocados) {
      const falta = faltaCompletar(draft[e.id]);
      if (falta) {
        setAbierto(e.id);
        toast.error(`${e.name}: falta ${falta}`);
        return;
      }
    }
    setSaving(true);
    const needsAll = employees.some((e) => !e.commissionEnabled && draft[e.id]?.offers && draft[e.id]?.generates);
    const otherServiceIds: string[] = needsAll
      ? (((await supabase.from("price_catalog").select("id").eq("business_id", businessId).not("duration_min", "is", null).is("deleted_at", null)).data ?? []) as Array<{ id: string }>).map((r) => r.id)
      : [];
    const error = await patchBusinessSchedule(businessId, (schedule) => {
      const overrides = { ...(schedule._employeeServiceOverrides ?? {}) } as Record<string, Record<string, ServiceOverrideConfig>>;
      const commissions = { ...(schedule._employeeCommissions ?? {}) } as Record<string, Record<string, unknown>>;
      for (const e of tocados) {
        const d = draft[e.id];
        const prevOv = overrides[e.id]?.[serviceId] ?? DEFAULT_OVERRIDE;
        overrides[e.id] = {
          ...(overrides[e.id] ?? {}),
          [serviceId]: {
            ...prevOv,
            enabled: d.offers,
            useStandardPrice: !(d.offers && d.ownPrice && d.price.trim() !== ""),
            price: d.offers && d.ownPrice ? d.price.trim() : "",
            useStandardEffectivePrice: !(d.offers && d.ownPrice && d.effPrice.trim() !== ""),
            effectivePrice: d.offers && d.ownPrice ? d.effPrice.trim() : "",
          },
        };
        if (!cambio(e.id, ["offers", "generates", "ownComm", "commMode", "commValue"])) continue;
        const empCommissions = { ...(commissions[e.id] ?? {}) };
        if (d.offers && !d.generates) empCommissions[serviceId] = { enabled: true, mode: "fixed", value: "0", noCommission: true };
        else if (d.offers && d.ownComm && d.commValue.trim() !== "") empCommissions[serviceId] = { enabled: true, mode: d.commMode, value: d.commValue.trim() };
        else delete empCommissions[serviceId];
        commissions[e.id] = empCommissions;
      }
      // Quien tenía la comisión apagada en la base y ahora genera en este servicio: se enciende su comisión
      // y en el resto de sus servicios queda sin comisión, para que no cobre donde antes no cobraba.
      for (const e of employees) {
        const d = draft[e.id];
        if (!d || e.commissionEnabled || !d.offers || !d.generates) continue;
        const empCommissions = { ...(commissions[e.id] ?? {}) };
        for (const sid of otherServiceIds) {
          if (sid !== serviceId && !empCommissions[sid]) empCommissions[sid] = { enabled: true, mode: "fixed", value: "0", noCommission: true };
        }
        commissions[e.id] = empCommissions;
      }
      return { ...schedule, _employeeServiceOverrides: overrides, _employeeCommissions: commissions };
    });
    let errorGeneral: string | null = null;
    if (!error) {
      for (const e of employees) {
        const d = draft[e.id];
        if (!d) continue;
        if (!e.commissionEnabled && d.offers && d.generates) {
          const { error: enErr } = await supabase.from("employees").update({ commission_enabled: true }).eq("id", e.id);
          if (enErr) errorGeneral = enErr.message;
        }
      }
    }
    setSaving(false);
    if (error || errorGeneral) return toast.error("No se pudo guardar: " + (error ?? errorGeneral));
    employeesCache.clear();
    setSnap(JSON.stringify(draft));
    toast.success("Profesionales guardados");
  }

  useRegisterTab(onRegister, snap !== null && JSON.stringify(draft) !== snap, saving, save);

  if (loading || !ready) return <Loading />;
  if (employees.length === 0) return <Empty>No hay profesionales activos en esta sucursal.</Empty>;

  return (
    <section className="cj-tarjeta px-3.5 pt-3.5">
      <h4 className="cj-texto text-base font-bold">Profesionales del servicio</h4>
      <p className="cj-suave mb-2 mt-0.5 text-sm">Elegí quiénes realizan este servicio.</p>
      {employees.map((e) => {
        const d = draft[e.id];
        if (!d) return null;
        const expandido = abierto === e.id;
        return (
          <div key={e.id} className="cj-linea border-t">
            <div className="flex items-center gap-2.5 py-2.5">
              <button type="button" disabled={!d.offers} aria-expanded={expandido && d.offers} onClick={() => setAbierto(expandido ? null : e.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <img src={e.avatarUrl || "/avatar-barbero.webp"} alt="" className={cn("h-10 w-10 shrink-0 rounded-full object-cover", !d.offers && "opacity-50")} />
                <span className="min-w-0 flex-1">
                  <span className="cj-texto block truncate text-base font-bold leading-tight">{e.name}</span>
                  <span className="cj-suave block text-xs leading-snug">{resumenProfesional(d, serviceComm)}</span>
                </span>
              </button>
              {/* Único interruptor: si el profesional realiza el servicio. */}
              <Toggle on={d.offers} onChange={(v) => update(e.id, { offers: v })} />
              <button
                type="button"
                aria-label={`Ver precio y comisión de ${e.name}`}
                aria-expanded={expandido}
                disabled={!d.offers}
                onClick={() => setAbierto(expandido ? null : e.id)}
                className={cn("-mr-1 shrink-0 p-1", !d.offers && "invisible")}
              >
                <ChevronDown className={cn("cj-violeta h-4 w-4 transition-transform", expandido && "rotate-180")} />
              </button>
            </div>
            {expandido && d.offers ? (
              <div className="pb-3">
                <Bloque titulo="Precio">
                  <SelectClippr
                    ariaLabel="Precio"
                    opciones={[
                      { id: "servicio", label: "Precio del servicio" },
                      { id: "propio", label: "Precio personalizado" },
                    ]}
                    valor={d.ownPrice ? "propio" : "servicio"}
                    onChange={(v) => update(e.id, { ownPrice: v === "propio" })}
                  />
                  {d.ownPrice ? (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="block min-w-0">
                        <span className="cj-suave mb-1 block text-xs font-semibold">Lista</span>
                        <span className="relative block">
                          <span className="cj-suave pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">$</span>
                          <input
                            inputMode="numeric"
                            value={conPuntos(d.price)}
                            onChange={(ev) => update(e.id, { price: ev.target.value.replace(/\D/g, "") })}
                            placeholder={conPuntos(String(listPrice))}
                            className={cn(inputCls, "pl-7")}
                          />
                        </span>
                      </label>
                      <label className="block min-w-0">
                        <span className="cj-suave mb-1 block text-xs font-semibold">Efectivo</span>
                        <span className="relative block">
                          <span className="cj-suave pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">$</span>
                          <input
                            inputMode="numeric"
                            value={conPuntos(d.effPrice)}
                            onChange={(ev) => update(e.id, { effPrice: ev.target.value.replace(/\D/g, "") })}
                            placeholder={cashPrice > 0 ? conPuntos(String(cashPrice)) : "Igual a lista"}
                            className={cn(inputCls, "pl-7")}
                          />
                        </span>
                      </label>
                    </div>
                  ) : (
                    <p className="cj-suave mt-1.5 text-sm">
                      Lista {money(listPrice)}
                      {cashPrice > 0 ? ` · Efectivo ${money(cashPrice)}` : ""}
                    </p>
                  )}
                </Bloque>
                <Bloque titulo="Comisión">
                  <SelectClippr
                    ariaLabel="Comisión"
                    opciones={OPCIONES_COMISION}
                    valor={opcionComision(d)}
                    onChange={(v) => update(e.id, elegirComision(d, v as OpcionComision))}
                  />
                  {!d.generates ? null : d.ownComm ? (
                    <div className="relative mt-2">
                      {d.commMode === "fixed" ? <span className="cj-suave pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">$</span> : null}
                      <input
                        inputMode="decimal"
                        aria-label={d.commMode === "fixed" ? "Importe de la comisión" : "Porcentaje de la comisión"}
                        value={d.commMode === "fixed" ? conPuntos(d.commValue) : d.commValue}
                        onChange={(ev) => update(e.id, { commValue: ev.target.value.replace(d.commMode === "fixed" ? /\D/g : /[^\d.,]/g, "") })}
                        placeholder={d.commMode === "fixed" ? "Ej.: 5.000" : "Ej.: 50"}
                        className={cn(inputCls, d.commMode === "fixed" ? "pl-7" : "pr-8")}
                      />
                      {d.commMode === "percent" ? <span className="cj-suave pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm">%</span> : null}
                    </div>
                  ) : serviceComm ? (
                    <p className="cj-suave mt-1.5 text-sm">{serviceComm}</p>
                  ) : (
                    <p className="cj-amarillo mt-1.5 text-sm">El servicio no tiene comisión cargada: este profesional no gana nada hasta que la cargues en Datos o elijas una personalizada.</p>
                  )}
                </Bloque>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

// ─────────────────────────────────── Horarios ───────────────────────────────

const DEFAULT_WINDOW: ServiceDayWindow = { enabled: true, start: "00:00", end: "23:59" };

function fullWeek(map?: ServiceWindowMap): ServiceWindowMap {
  const out: ServiceWindowMap = {};
  for (const k of DAY_KEYS) out[k] = map?.[k] ?? { ...DEFAULT_WINDOW };
  return out;
}

// Días del local que no abren: no se pueden elegir.
function useClosedDays(businessId: string | null | undefined): Set<DayKey> {
  const [closed, setClosed] = React.useState<Set<DayKey>>(new Set());
  React.useEffect(() => {
    if (!businessId) return;
    let cancelled = false;
    void readBusinessSchedule(businessId).then((schedule) => {
      if (cancelled) return;
      const local = normalizeSchedule(schedule);
      setClosed(new Set(DAY_KEYS.filter((k) => !local[k]?.enabled)));
    });
    return () => {
      cancelled = true;
    };
  }, [businessId]);
  return closed;
}

function DaysPicker({
  value,
  onChange,
  closed,
  resumen,
}: {
  value: Partial<Record<DayKey, { enabled: boolean }>>;
  onChange: (k: DayKey, enabled: boolean) => void;
  closed: Set<DayKey>;
  resumen?: string;
}) {
  const elegidos = WEEK.filter((k) => !closed.has(k) && (value[k]?.enabled ?? true)).length;
  return (
    <div>
      <div className="grid grid-cols-7 gap-1">
        {WEEK.map((k) => {
          const isClosed = closed.has(k);
          const on = !isClosed && (value[k]?.enabled ?? true);
          return (
            <button
              key={k}
              type="button"
              disabled={isClosed}
              aria-pressed={on}
              aria-label={`${DAY_LABEL[k]}${isClosed ? ": el local no abre" : ""}`}
              onClick={() => onChange(k, !on)}
              className="pr-opcion flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl !px-0 text-xs font-bold disabled:opacity-35"
            >
              {DAY_LABEL[k].slice(0, 3)}
              {on ? <Check className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            </button>
          );
        })}
      </div>
      <p className="cj-suave mt-2 text-xs">
        {resumen ?? (elegidos === 1 ? "1 día seleccionado" : `${elegidos} días seleccionados`)}
        {closed.size > 0 ? ` · El local no abre: ${WEEK.filter((k) => closed.has(k)).map((k) => DAY_LABEL[k].toLowerCase()).join(", ")}` : ""}
      </p>
    </div>
  );
}

/** «Días disponibles», dentro de Datos. Se guarda con el botón de la ventana. */
export function ServiceDaysField({ serviceId, onRegister }: { serviceId: string; onRegister?: (api: TabSaveApi | null) => void }) {
  const { businessId, activeBranchId } = useAuth();
  const [closed, setClosed] = React.useState<Set<DayKey>>(new Set());
  const [saving, setSaving] = React.useState(false);
  const [svcDays, setSvcDays] = React.useState<ServiceWindowMap>(fullWeek());
  const [snap, setSnap] = React.useState<string | null>(null);
  const curSnap = JSON.stringify(svcDays);
  const [fallo, setFallo] = React.useState(false);
  const tocado = React.useRef(false);

  React.useEffect(() => {
    if (!businessId) return;
    let cancelled = false;
    tocado.current = false;
    setSnap(null);
    const mostrar = (schedule: Schedule) => {
      // Lo que llega en segundo plano nunca pisa lo que ya se tocó.
      if (cancelled || tocado.current) return;
      const dias = fullWeek(normalizeServiceScheduleConfig(schedule).service[serviceId]);
      const local = normalizeSchedule(schedule);
      setClosed(new Set(DAY_KEYS.filter((k) => !local[k]?.enabled)));
      setSvcDays(dias);
      setSnap(JSON.stringify(dias));
    };
    const clave = claveConfig(businessId);
    const enMemoria = scheduleCache.get(clave);
    if (enMemoria) mostrar(enMemoria);
    setFallo(false);
    void fetchSchedule(businessId).then(() => {
      // Si la lectura falló no hay copia: no se muestran días inventados que después se puedan guardar.
      const leida = scheduleCache.get(clave);
      if (leida) mostrar(leida);
      else if (!cancelled) setFallo(true);
    });
    return () => {
      cancelled = true;
    };
  }, [businessId, activeBranchId, serviceId]);

  async function save() {
    if (!businessId) return;
    setSaving(true);
    const error = await patchBusinessSchedule(businessId, (schedule) => {
      const svc = { ...(schedule._serviceSchedules ?? {}) } as Record<string, unknown>;
      const custom = WEEK.some((k) => !closed.has(k) && !svcDays[k]?.enabled);
      if (custom) {
        const next = { ...svcDays };
        for (const k of closed) next[k] = { ...(next[k] ?? DEFAULT_WINDOW), enabled: false };
        svc[serviceId] = next;
      }
      else delete svc[serviceId];
      return { ...schedule, _serviceSchedules: svc };
    });
    setSaving(false);
    if (error) return toast.error("No se pudo guardar: " + error);
    setSnap(curSnap);
    toast.success("Días guardados");
  }

  useRegisterTab(onRegister, snap !== null && curSnap !== snap, saving, save);

  if (fallo) return <p className="cj-suave text-sm">No se pudieron cargar los días. Cerrá y volvé a abrir el servicio.</p>;
  if (snap === null) return <Loading />;

  return (
    <DaysPicker
      value={svcDays}
      closed={closed}
      resumen={resumenDias(WEEK.filter((k) => !closed.has(k) && svcDays[k]?.enabled !== false).map((k) => WEEK.indexOf(k)))}
      onChange={(k, enabled) => {
        tocado.current = true;
        setSvcDays((d) => ({ ...d, [k]: { ...(d[k] ?? DEFAULT_WINDOW), enabled } }));
      }}
    />
  );
}

// ───────────────────────────────────── Promo ─────────────────────────────────

type ApartadoId = "info" | "descuento" | "vigencia" | "profesionales" | "condiciones";

/** Apartado desplegable de «Editar promoción»: cerrado muestra su resumen. */
function Apartado({ titulo, resumen, alerta = false, Icon, abierto, onToggle, children }: {
  titulo: string;
  resumen: string;
  alerta?: boolean;
  Icon: React.ComponentType<{ className?: string }>;
  abierto: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="cj-tarjeta overflow-hidden">
      <button type="button" aria-expanded={abierto} onClick={onToggle} className="flex min-h-14 w-full touch-manipulation items-center gap-3 px-3.5 py-2.5 text-left">
        <Icon className="cj-violeta h-5 w-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-base font-bold leading-tight">{titulo}</span>
          <span className={cn("mt-0.5 block text-sm leading-snug", alerta ? "cj-amarillo" : "cj-suave")}>{resumen}</span>
        </span>
        <ChevronDown className={cn("cj-suave h-5 w-5 shrink-0 transition-transform", abierto && "rotate-180")} />
      </button>
      {abierto ? <div className="cj-linea border-t px-3.5">{children}</div> : null}
    </section>
  );
}

type PromoKind = "percent" | "fixed" | "final";

type PromoDraft = {
  id: string | null;
  name: string;
  description: string;
  active: boolean;
  kind: PromoKind;
  value: string;
  requiresCode: boolean;
  code: string;
  employeeIds: string[];
  hasVigencia: boolean;
  startDate: string;
  endDate: string;
  days: Promotion["days"];
  useMaxTotal: boolean;
  maxTotal: string;
  useMaxPerClient: boolean;
  maxPerClient: string;
  groupSize: string; // "" = promo común
  daysSpecial: boolean; // false = todos los días
};

function defaultDays(): Promotion["days"] {
  const d = {} as Promotion["days"];
  for (const k of DAY_KEYS) d[k] = { enabled: true, start: "", end: "" };
  return d;
}

function draftFromPromo(p: Promotion): PromoDraft {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? "",
    active: p.active,
    kind: p.discountType === "percent" ? "percent" : "fixed",
    value: p.discountValue,
    requiresCode: p.requiresCode,
    code: p.code,
    employeeIds: p.employeeIds,
    hasVigencia: p.hasVigencia,
    startDate: p.startDate,
    endDate: p.endDate,
    days: p.days ?? defaultDays(),
    useMaxTotal: p.maxUsesTotal != null,
    maxTotal: p.maxUsesTotal != null ? String(p.maxUsesTotal) : "",
    useMaxPerClient: p.maxUsesPerClient != null,
    maxPerClient: p.maxUsesPerClient != null ? String(p.maxUsesPerClient) : "",
    groupSize: (p.groupSize ?? 0) >= 2 ? String(p.groupSize) : "",
    daysSpecial: Object.values(p.days ?? {}).some((d) => !d.enabled || d.start || d.end),
  };
}

export function ServicePromoTab({ serviceId, serviceName, listPrice, onRegister }: { serviceId: string; serviceName: string; listPrice: number; onRegister?: (api: TabSaveApi | null) => void }) {
  const { employees, loading, businessId, activeBranchId } = useBranchEmployees();
  const closed = useClosedDays(businessId);
  const [promos, setPromos] = React.useState<Promotion[]>([]);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [ready, setReady] = React.useState(false);
  const [draft, setDraft] = React.useState<PromoDraft | null>(null);
  const [draftSnap, setDraftSnap] = React.useState("");
  const [confirmBack, setConfirmBack] = React.useState(false);
  const [apartado, setApartado] = React.useState<ApartadoId | null>(null);
  const openDraft = (d: PromoDraft) => {
    // Una promo nueva arranca en lo único obligatorio; una existente, con todo cerrado.
    setApartado(d.id ? null : "descuento");
    setDraftSnap(JSON.stringify(d));
    setDraft(d);
  };
  const [saving, setSaving] = React.useState(false);

  const applyPromoData = React.useCallback((d: { schedule: Schedule; names: Record<string, string> }) => {
    setPromos((Array.isArray(d.schedule._promotions) ? (d.schedule._promotions as Promotion[]) : []).map(backfillPromotionVigencia));
    setNames(d.names);
    setReady(true);
  }, []);
  const load = React.useCallback(async () => {
    if (!businessId || !activeBranchId) {
      setReady(true);
      return;
    }
    const cached = promoCache.get(`${businessId}|${activeBranchId}`);
    if (cached) applyPromoData(cached);
    applyPromoData(await fetchPromoData(businessId, activeBranchId));
  }, [businessId, activeBranchId, applyPromoData]);
  React.useEffect(() => {
    void load();
  }, [load]);

  // Se guarda leyendo lo último de la base, para no pisar promos de otros servicios ni sus contadores de uso.
  async function persist(mutate: (current: Promotion[]) => Promotion[]): Promise<boolean> {
    if (!businessId || !activeBranchId) return false;
    const { data: row, error: errorLectura } = await supabase
      .from("branch_settings" as any)
      .select("schedule")
      .eq("business_id", businessId)
      .eq("branch_id", activeBranchId)
      .maybeSingle();
    if (errorLectura) {
      toast.error("No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo.");
      return false;
    }
    const existing = ((row as any)?.schedule ?? {}) as Schedule;
    const current = Array.isArray(existing._promotions) ? (existing._promotions as Promotion[]) : [];
    const next = mutate(current);
    const { error } = await supabase
      .from("branch_settings" as any)
      .upsert({ business_id: businessId, branch_id: activeBranchId, schedule: { ...existing, _promotions: next } }, { onConflict: "business_id,branch_id" });
    if (error) {
      toast.error("No se pudo guardar: " + error.message);
      return false;
    }
    setPromos(next.map(backfillPromotionVigencia));
    return true;
  }

  const mine = promos.filter((p) => p.serviceIds.includes(serviceId));

  function newDraft(): PromoDraft {
    return {
      id: null,
      name: `Promo ${serviceName}`,
      description: "",
      active: true,
      kind: "percent",
      value: "",
      requiresCode: false,
      code: "",
      employeeIds: employees.map((e) => e.id),
      hasVigencia: false,
      startDate: "",
      endDate: "",
      days: defaultDays(),
      groupSize: "",
      daysSpecial: false,
      useMaxTotal: false,
      maxTotal: "",
      useMaxPerClient: false,
      maxPerClient: "",
    };
  }

  async function save() {
    if (!draft) return;
    const falta = (id: ApartadoId, mensaje: string) => {
      setApartado(id);
      toast.error(mensaje);
    };
    if (!draft.name.trim()) return falta("info", "Ingresá un nombre");
    let discountType: PromotionDiscountType = draft.kind === "percent" ? "percent" : "fixed";
    let discountValue = draft.value;
    if (draft.kind === "final") {
      const finalPrice = Number(draft.value) || 0;
      if (finalPrice <= 0 || finalPrice >= listPrice) return falta("descuento", `El precio de la promo tiene que ser menor a ${money(listPrice)}`);
      discountValue = String(Math.round(listPrice - finalPrice));
    }
    if (!discountValue || Number(discountValue) <= 0) return falta("descuento", "Ingresá el descuento o el precio de la promo");
    if (draft.requiresCode && !draft.code.trim()) return falta("condiciones", "Ingresá un código");
    setSaving(true);
    const ok = await persist((current) => {
      const prev = current.find((p) => p.id === draft.id) ?? null;
      const daysCustom = draft.daysSpecial && WEEK.some((k) => !closed.has(k) && (!draft.days[k]?.enabled || !!draft.days[k]?.start || !!draft.days[k]?.end));
      const promo: Promotion = {
        id: prev?.id ?? crypto.randomUUID(),
        name: draft.name.trim(),
        imageUrl: prev?.imageUrl ?? null,
        description: draft.description.trim(),
        active: draft.active,
        discountType,
        discountValue,
        requiresCode: draft.requiresCode,
        code: draft.code.trim().toUpperCase(),
        serviceIds: prev?.serviceIds ?? [serviceId],
        categoryNames: prev?.categoryNames ?? [],
        employeeIds: draft.employeeIds,
        hasVigencia: draft.hasVigencia || daysCustom,
        startDate: draft.hasVigencia ? draft.startDate : "",
        endDate: draft.hasVigencia ? draft.endDate : "",
        days: daysCustom ? draft.days : defaultDays(),
        maxUsesTotal: draft.useMaxTotal ? Math.max(0, Number(draft.maxTotal) || 0) : null,
        maxUsesPerClient: draft.useMaxPerClient ? Math.max(0, Number(draft.maxPerClient) || 0) : null,
        ...(draft.groupSize ? { groupSize: Math.max(2, Number(draft.groupSize) || 2) } : {}),
        usageCount: prev?.usageCount ?? 0,
        usedByClient: prev?.usedByClient ?? {},
      };
      return prev ? current.map((p) => (p.id === promo.id ? promo : p)) : [...current, promo];
    });
    setSaving(false);
    if (ok) {
      toast.success("Promo guardada");
      setDraft(null);
    }
  }

  async function removeFromThisService(p: Promotion) {
    const shared = p.serviceIds.length > 1;
    const ok = await persist((current) =>
      shared
        ? current.map((x) => (x.id === p.id ? { ...x, serviceIds: x.serviceIds.filter((id) => id !== serviceId) } : x))
        : current.filter((x) => x.id !== p.id),
    );
    if (ok) {
      toast.success(shared ? "Servicio quitado de la promo" : "Promo eliminada");
      setDraft(null);
    }
  }

  useRegisterTab(
    onRegister,
    !!draft && JSON.stringify(draft) !== draftSnap,
    saving,
    save,
    draft && !promos.some((p) => p.id === draft.id)
      ? () => setDraft(null)
      : draft
      ? () => {
          const p = promos.find((x) => x.id === draft.id);
          if (p && window.confirm(p.serviceIds.length > 1 ? "¿Quitar este servicio de la promo?" : "¿Eliminar la promo? No se puede deshacer.")) void removeFromThisService(p);
        }
      : null,
    draft
      ? {
          titulo: draft.id ? "Editar promoción" : "Nueva promoción",
          volver: () => (JSON.stringify(draft) !== draftSnap ? setConfirmBack(true) : setDraft(null)),
        }
      : null,
  );

  if (loading || !ready) return <Loading />;

  if (draft) {
    const editingPromo = promos.find((p) => p.id === draft.id) ?? null;
    const otherServices = editingPromo ? editingPromo.serviceIds.filter((id) => id !== serviceId).map((id) => names[id]).filter(Boolean) : [];
    const set = (patch: Partial<PromoDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
    const setDay = (k: DayKey, patch: Partial<Promotion["days"][DayKey]>) => setDraft((d) => (d ? { ...d, days: { ...d.days, [k]: { ...d.days[k], ...patch } } } : d));
    // Solo cuentan los que trabajan hoy en la sucursal: la promo puede conservar a alguien que ya no está.
    const elegidos = employees.filter((e) => draft.employeeIds.includes(e.id)).length;
    const diasElegidos = WEEK.filter((k) => !closed.has(k) && draft.days[k]?.enabled !== false).map((k) => WEEK.indexOf(k));
    const plegar = (id: ApartadoId) => ({ abierto: apartado === id, onToggle: () => setApartado(apartado === id ? null : id) });
    const finalPreview = draft.kind === "final" ? Number(draft.value) || 0 : draft.kind === "percent" ? listPrice * (1 - (Number(draft.value) || 0) / 100) : listPrice - (Number(draft.value) || 0);
    return (
      <div className="space-y-2.5">
        <ConfirmDialog
          open={confirmBack}
          title="Cambios sin guardar"
          message="Si salís ahora se pierden los cambios de esta promo."
          confirmLabel="Salir sin guardar"
          onConfirm={() => {
            setConfirmBack(false);
            setDraft(null);
          }}
          onCancel={() => setConfirmBack(false)}
        />
        {otherServices.length > 0 ? (
          <p className="cj-tarjeta cj-amarillo p-3 text-sm">
            Esta promo también vale para: {otherServices.join(", ")}. Si la cambiás, cambia en todos.
          </p>
        ) : null}
        <div className="flex items-center gap-3 px-1 py-1">
          <div className="min-w-0 flex-1">
            <h4 className="cj-texto break-words text-lg font-bold leading-tight">{draft.name.trim() || "Promo sin nombre"}</h4>
            <span className={cn("text-sm font-semibold", draft.active ? "cj-verde" : "cj-suave")}>{draft.active ? "Activa" : "Apagada"}</span>
          </div>
          <Toggle on={draft.active} onChange={(v) => set({ active: v })} />
        </div>
        <Apartado titulo="Información" Icon={Info} resumen={draft.description.trim() ? "Nombre y descripción" : "Nombre · Sin descripción"} {...plegar("info")}>
          <div className="space-y-2 py-3">
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Nombre de la promo" aria-label="Nombre de la promo" className={inputCls} />
            <textarea
              value={draft.description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="Descripción (la ve el cliente al tocar la i)"
              aria-label="Descripción"
              rows={4}
              className={cn(inputCls, "h-auto py-2.5 font-normal")}
            />
          </div>
        </Apartado>
        <Apartado titulo="Descuento" Icon={Tag} resumen={resumenDescuento(draft)} {...plegar("descuento")}>
          <Bloque titulo="Tipo de promo">
            <SelectClippr
              opciones={[
                { id: "comun", label: "Individual" },
                { id: "grupo", label: "Para grupos de amigos" },
              ]}
              valor={draft.groupSize ? "grupo" : "comun"}
              onChange={(v) => set({ groupSize: v === "grupo" ? draft.groupSize || "2" : "" })}
            />
            {draft.groupSize ? (
              <label className="mt-2 block">
                <span className="cj-suave mb-1 block text-xs font-semibold">Cantidad de personas</span>
                <input
                  inputMode="numeric"
                  value={draft.groupSize}
                  onChange={(e) => set({ groupSize: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                  placeholder="Ej: 2"
                  className={inputCls}
                />
              </label>
            ) : null}
          </Bloque>
          <Bloque titulo="Importe y precio final">
            <SelectClippr
              opciones={[
                { id: "percent", label: "Descuento en %" },
                { id: "fixed", label: "Descuento en $" },
                { id: "final", label: "Precio final de la promo" },
              ]}
              valor={draft.kind}
              onChange={(v) => set({ kind: v as PromoKind, value: "" })}
            />
            <input
              inputMode="numeric"
              value={conPuntos(draft.value)}
              onChange={(e) => set({ value: e.target.value.replace(/\D/g, "") })}
              placeholder={draft.kind === "percent" ? "Ej: 20" : "Ej: 5.000"}
              className={cn(inputCls, "mt-2")}
            />
            {draft.value ? (
              <p className="cj-suave mt-1.5 text-sm">
                Lista {money(listPrice)} → <b className="cj-verde">{money(Math.max(0, finalPreview))}</b>
              </p>
            ) : null}
            {draft.groupSize ? <p className="cj-suave mt-1 text-sm">El descuento es por persona.</p> : null}
          </Bloque>
        </Apartado>
        <Apartado titulo="Vigencia y días" Icon={CalendarDays} resumen={resumenVigencia(draft, diasElegidos)} {...plegar("vigencia")}>
          <Bloque titulo="Vigencia">
            <SelectClippr
              opciones={[
                { id: "siempre", label: "Siempre vigente" },
                { id: "fechas", label: "Con fechas" },
              ]}
              valor={draft.hasVigencia ? "fechas" : "siempre"}
              onChange={(v) => set({ hasVigencia: v === "fechas" })}
            />
            {draft.hasVigencia ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <div className="cj-suave mb-1 text-xs font-semibold">Desde</div>
                  <DateClippr value={draft.startDate} onChange={(v) => set({ startDate: v })} placeholder="Sin inicio" className="pr-campo h-11 text-base" />
                </div>
                <div>
                  <div className="cj-suave mb-1 text-xs font-semibold">Hasta</div>
                  <DateClippr value={draft.endDate} onChange={(v) => set({ endDate: v })} placeholder="Sin fin" className="pr-campo h-11 text-base" />
                </div>
              </div>
            ) : null}
          </Bloque>
          <Bloque titulo="Días">
            <SelectClippr
              opciones={[
                { id: "siempre", label: "Siempre" },
                { id: "especiales", label: "Días especiales" },
              ]}
              valor={draft.daysSpecial ? "especiales" : "siempre"}
              onChange={(v) => set({ daysSpecial: v === "especiales" })}
            />
            {draft.daysSpecial ? (
              <div className="mt-2">
                <DaysPicker value={draft.days} closed={closed} onChange={(k, enabled) => setDay(k, { enabled })} />
              </div>
            ) : null}
          </Bloque>
        </Apartado>
        <Apartado titulo="Profesionales" Icon={Users} resumen={resumenProfesionales(elegidos, employees.length)} alerta={elegidos === 0} {...plegar("profesionales")}>
          <div className="py-3">
            <div className="flex flex-wrap gap-1.5">
              {employees.map((e) => {
                const on = draft.employeeIds.includes(e.id);
                return (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ employeeIds: on ? draft.employeeIds.filter((x) => x !== e.id) : [...draft.employeeIds, e.id] })}
                    className="pr-opcion rounded-full px-3 py-1.5 text-sm font-semibold"
                  >
                    {e.name}
                  </button>
                );
              })}
            </div>
          </div>
        </Apartado>
        <Apartado titulo="Condiciones adicionales" Icon={SlidersHorizontal} resumen={resumenCondiciones(draft)} {...plegar("condiciones")}>
          <Bloque titulo="Pide un código" derecha={<Toggle on={draft.requiresCode} onChange={(v) => set({ requiresCode: v })} />}>
            {draft.requiresCode ? <input value={draft.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="CÓDIGO" className={cn(inputCls, "uppercase")} /> : null}
          </Bloque>
          <Bloque titulo="Límite de usos" derecha={<Toggle on={draft.useMaxTotal} onChange={(v) => set({ useMaxTotal: v })} />}>
            {draft.useMaxTotal ? <input inputMode="numeric" value={draft.maxTotal} onChange={(e) => set({ maxTotal: e.target.value.replace(/\D/g, "") })} placeholder="Ej: 100" className={inputCls} /> : null}
          </Bloque>
          <Bloque titulo="Límite por cliente" derecha={<Toggle on={draft.useMaxPerClient} onChange={(v) => set({ useMaxPerClient: v })} />}>
            {draft.useMaxPerClient ? <input inputMode="numeric" value={draft.maxPerClient} onChange={(e) => set({ maxPerClient: e.target.value.replace(/\D/g, "") })} placeholder="Ej: 1" className={inputCls} /> : null}
          </Bloque>
        </Apartado>
        {editingPromo ? (
          <p className="cj-suave px-1 pt-1 text-sm">
            Usos registrados <b className="cj-texto ml-1 text-lg">{editingPromo.usageCount.toLocaleString("es-AR")}</b>
          </p>
        ) : null}
      </div>
    );
  }

  const activas = mine.filter((p) => p.active).length;
  return (
    <section className="cj-tarjeta p-3.5">
      <div className="flex items-center justify-between gap-3 pb-2">
        <h4 className="cj-texto text-base font-bold">Promociones</h4>
        <span className="cj-suave text-sm">{activas === 1 ? "1 activa" : `${activas} activas`}</span>
      </div>
      {mine.length === 0 ? <p className="cj-linea cj-suave border-t py-4 text-center text-sm">Este servicio no tiene promo.</p> : null}
      {mine.map((p) => {
        const grupo = (p.groupSize ?? 0) >= 2;
        const Icono = grupo ? Users : Tag;
        return (
          <button key={p.id} type="button" onClick={() => openDraft(draftFromPromo(p))} className="cj-linea flex w-full items-center gap-3 border-t py-2.5 text-left">
            <span className="pr-campo grid h-10 w-10 shrink-0 place-items-center rounded-xl">
              <Icono className="cj-violeta h-4.5 w-4.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="cj-texto block truncate text-base font-bold leading-tight">{p.name}</span>
              <span className="cj-suave block text-xs leading-snug">
                {p.discountType === "percent" ? `${p.discountValue}% de descuento` : `${money(Number(p.discountValue) || 0)} de descuento`}
                {p.requiresCode ? ` · Código ${p.code}` : ""}
                {p.maxUsesTotal != null ? ` · ${p.usageCount}/${p.maxUsesTotal} usos` : p.usageCount ? ` · ${p.usageCount} usos` : ""}
              </span>
              <span className={cn("block text-xs font-semibold", p.active ? "cj-verde" : "cj-suave")}>
                {p.active ? "Activa" : "Apagada"}
                {grupo ? ` · Grupos de ${p.groupSize}` : ""}
              </span>
            </span>
            <ChevronRight className="cj-violeta h-4 w-4 shrink-0" />
          </button>
        );
      })}
      <button type="button" onClick={() => openDraft(newDraft())} className={cn(saveBtnCls, "mt-2 flex items-center justify-center gap-2")}>
        <Plus className="h-4 w-4" /> Nueva promoción
      </button>
    </section>
  );
}
