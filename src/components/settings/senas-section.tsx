import { HorariosSection } from "@/components/settings/horarios-section";
import { DEFAULT_SENAS_MESSAGE as DEFAULT_MESSAGE } from "@/lib/senas-default-message";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Info, Landmark, Loader2, MessageSquareText, Store, UserRound, Users, Wallet, X } from "lucide-react";
import { condicionesSena, mensajeAdicionalSena } from "@/lib/senas-default-message";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Field, Toggle, inputCls, useUnsavedGuard } from "@/components/settings/shared";
import { guardarSenasConfig, leerSenasConfig, sucursalSecundaria } from "@/lib/config-sucursal";

// Se guarda en business_settings.senas_config (JSON). Los campos que esta pantalla
// no maneja (por ejemplo el texto viejo "msg") se conservan al guardar.
// Una regla de seña: a qué clientes aplica (según la regla) y en qué servicios.
// Cada regla tiene su propio importe (si coinciden varias, el servidor pide el mayor, sin sumarlas).
type SenasRule = { enabled: boolean; all_services: boolean; services: string[]; amount_type: "percent" | "fixed"; amount_value: number };
type SenasConfig = {
  enabled: boolean;
  rules: {
    all: SenasRule; // a cualquier cliente
    first: SenasRule; // clientes que vienen por primera vez
    // clientes que faltaron `min` veces o más; `reset_after` visitas seguidas sin faltar después: se deja de pedir (0 = nunca).
    noshow: SenasRule & { min: number; reset_after: number };
  };
  amount_type: "percent" | "fixed";
  amount_value: number;
  proof_mode: "review" | "auto";
  hold_minutes: number;
  lost_dist: "local" | "professional" | "split" | "custom";
  lost_prof: number;
  message: string;
  payment: {
    transfer: { enabled: boolean; alias: string; cbu: string; holder: string; bank: string };
  };
};

type Service = { id: string; name: string; category: string | null };


const emptyRule = (): SenasRule => ({ enabled: false, all_services: false, services: [], amount_type: "percent", amount_value: 30 });

const DEFAULTS: SenasConfig = {
  enabled: false,
  rules: { all: emptyRule(), first: emptyRule(), noshow: { ...emptyRule(), min: 1, reset_after: 0 } },
  amount_type: "percent",
  amount_value: 30,
  proof_mode: "review",
  hold_minutes: 30,
  lost_dist: "local",
  lost_prof: 0,
  message: DEFAULT_MESSAGE,
  payment: { transfer: { enabled: true, alias: "", cbu: "", holder: "", bank: "" } },
};

const HOLD_OPTIONS = [
  { v: 30, l: "30 minutos" },
  { v: 60, l: "1 hora" },
  { v: 120, l: "2 horas" },
  { v: 240, l: "4 horas" },
  { v: 720, l: "12 horas" },
  { v: 1440, l: "24 horas" },
];

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// Sin importe propio (configuración anterior), la regla toma el importe general.
function ruleFromRaw(x: any, tipo: "percent" | "fixed", valor: number): SenasRule {
  const t = x?.amount_type === "fixed" ? "fixed" : x?.amount_type === "percent" ? "percent" : tipo;
  const v = Number(x?.amount_value) > 0 ? Number(x.amount_value) : valor;
  return { enabled: !!x?.enabled, all_services: !!x?.all_services, services: strList(x?.services), amount_type: t, amount_value: v };
}

// Configuración anterior (scope + trigger + lista "siempre") → las tres reglas de hoy.
function rulesFromLegacy(r: Record<string, any>, tipo: "percent" | "fixed", valor: number): SenasConfig["rules"] {
  const imp = { amount_type: tipo, amount_value: valor };
  const allServices = r.scope === "all";
  const services = strList(r.services);
  const always = strList(r.always_services);
  const noShowMin = Math.max(0, Number(r.no_show_min) || 0);
  if (r.trigger === "conditional") {
    return {
      all: { enabled: always.length > 0, all_services: false, services: always, ...imp },
      first: { enabled: !!r.first_time, all_services: allServices, services, ...imp },
      noshow: { enabled: noShowMin > 0, all_services: allServices, services, min: noShowMin || 1, reset_after: 0, ...imp },
    };
  }
  return {
    all: { enabled: true, all_services: allServices, services: [...new Set([...services, ...always])], ...imp },
    first: { ...emptyRule(), ...imp },
    noshow: { ...emptyRule(), ...imp, min: 1, reset_after: 0 },
  };
}

function fromRaw(raw: Record<string, any> | null): SenasConfig {
  const r = raw ?? {};
  const t = (r.payment?.transfer ?? {}) as Record<string, any>;
  const type = r.amount_type === "fixed" ? "fixed" : "percent";
  const valor = Number(r.amount_value) > 0 ? Number(r.amount_value) : DEFAULTS.amount_value;
  const rules: SenasConfig["rules"] = r.rules
    ? {
        all: ruleFromRaw(r.rules.all, type, valor),
        first: ruleFromRaw(r.rules.first, type, valor),
        noshow: {
          ...ruleFromRaw(r.rules.noshow, type, valor),
          min: Math.max(1, Number(r.rules.noshow?.min) || 1),
          reset_after: Math.max(0, Number(r.rules.noshow?.reset_after) || 0),
        },
      }
    : rulesFromLegacy(r, type, valor);
  return {
    enabled: !!r.enabled,
    rules,
    amount_type: type,
    amount_value: Number(r.amount_value) > 0 ? Number(r.amount_value) : DEFAULTS.amount_value,
    proof_mode: r.proof_mode === "auto" ? "auto" : "review",
    hold_minutes: Number(r.hold_minutes) > 0 ? Number(r.hold_minutes) : DEFAULTS.hold_minutes,
    lost_dist: ["local", "professional", "split", "custom"].includes(r.lost_dist) ? r.lost_dist : "local",
    lost_prof: Math.min(100, Math.max(0, Number(r.lost_prof) || 0)),
    message: mensajeAdicionalSena(typeof r.message === "string" ? r.message : typeof r.msg === "string" ? r.msg : DEFAULT_MESSAGE),
    payment: {
      transfer: {
        enabled: t.enabled !== false,
        alias: String(t.alias ?? ""),
        cbu: String(t.cbu ?? ""),
        holder: String(t.holder ?? ""),
        bank: String(t.bank ?? ""),
      },
    },
  };
}

function Choice({
  on,
  onClick,
  title,
  hint,
}: {
  on: boolean;
  onClick: () => void;
  title: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-xl px-3.5 py-3 text-left ring-1 transition",
        on ? "bg-violet-500/20 ring-violet-400/50" : "bg-white/[0.03] ring-white/10 hover:bg-white/[0.06]",
      )}
    >
      <div className="text-sm font-semibold">{title}</div>
      {hint && <div className="mt-0.5 text-xs text-white/55">{hint}</div>}
    </button>
  );
}

function ServiceChips({
  grouped,
  selected,
  onToggle,
  hidden,
}: {
  grouped: [string, Service[]][];
  selected: string[];
  onToggle: (id: string) => void;
  /** Servicios ya elegidos en otro caso: no se ofrecen acá (un servicio va en un solo caso). */
  hidden?: Set<string>;
}) {
  const visible = grouped
    .map(([cat, list]) => [cat, list.filter((s) => selected.includes(s.id) || !hidden?.has(s.id))] as [string, Service[]])
    .filter(([, list]) => list.length > 0);
  return (
    <div className="mt-3 space-y-3">
      {grouped.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay servicios cargados.</p>}
      {grouped.length > 0 && visible.length === 0 && (
        <p className="text-sm text-muted-foreground">Ya elegiste todos los servicios en los otros casos.</p>
      )}
      {visible.map(([cat, list]) => (
        <div key={cat}>
          <div className="mb-1.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">{cat}</div>
          <div className="flex flex-wrap gap-2">
            {list.map((s) => {
              const on = selected.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onToggle(s.id)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition",
                    on ? "bg-violet-500/25 text-white ring-violet-400/60" : "bg-white/[0.03] text-muted-foreground ring-white/10",
                  )}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const pesosAR = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const textoImporte = (r: { amount_type: "percent" | "fixed"; amount_value: number }) =>
  r.amount_type === "fixed" ? pesosAR(r.amount_value) : r.amount_value >= 100 ? "Pago total" : `${r.amount_value}%`;

const ordinal = (n: number) => (n === 1 ? "primera" : n === 2 ? "segunda" : n === 3 ? "tercera" : `${n}.ª`);

// Una regla, resumida y desplegable (una sola abierta a la vez): interruptor, resumen y, al abrirla,
// servicios, importe y (inasistencias) cuántas faltas hacen falta y cuándo se deja de pedir.
function RuleBlock({
  title,
  rule,
  services,
  grouped,
  min,
  resetAfter,
  abierta,
  onAbrir,
  onPatch,
  onToggleService,
}: {
  title: string;
  rule: SenasRule;
  services: Service[];
  grouped: [string, Service[]][];
  min?: number;
  resetAfter?: number;
  abierta: boolean;
  onAbrir: (v: boolean) => void;
  onPatch: (patch: Partial<SenasRule> & { min?: number; reset_after?: number }) => void;
  onToggleService: (id: string) => void;
}) {
  const [detalle, setDetalle] = useState<"servicios" | "importe" | null>(null);
  const todos = services.length > 0 && services.every((s) => rule.services.includes(s.id));
  const elegidos = services.filter((s) => rule.services.includes(s.id));
  const resumenServicios = todos ? "Todos los servicios" : elegidos.length === 0 ? "Sin servicios" : `${elegidos.length} ${elegidos.length === 1 ? "servicio" : "servicios"}`;
  const fila = "flex w-full items-center justify-between gap-3 border-t border-white/10 py-3 text-left";
  const selectCls = "rounded-full bg-white/[0.06] px-3 py-2 text-base font-semibold text-violet-300 ring-1 ring-white/10";
  return (
    <div className={cn("rounded-2xl px-4 ring-1 transition", abierta ? "bg-violet-500/[0.07] ring-violet-400/40" : "bg-white/[0.03] ring-white/10")}>
      <div className="flex items-center justify-between gap-3 pt-3.5">
        <span className="text-base font-semibold">{title}</span>
        <Toggle
          on={rule.enabled}
          onChange={(v) => {
            onPatch({ enabled: v });
            onAbrir(v);
          }}
        />
      </div>
      <button type="button" disabled={!rule.enabled} onClick={() => onAbrir(!abierta)} className="flex w-full items-center justify-between gap-3 pb-3.5 pt-1 text-left disabled:opacity-60">
        <span className="min-w-0">
          {rule.enabled ? (
            <>
              <span className={cn("block truncate text-base", elegidos.length === 0 ? "text-amber-300" : "text-violet-300")}>
                {resumenServicios} · {textoImporte(rule)}
              </span>
              {min !== undefined && (
                <span className="block text-sm text-white/55">
                  Desde la {ordinal(min)} inasistencia{resetAfter ? ` · se deja de pedir tras ${resetAfter} ${resetAfter === 1 ? "visita" : "visitas"}` : ""}
                </span>
              )}
            </>
          ) : (
            <span className="block text-sm text-white/45">Desactivada</span>
          )}
        </span>
        {rule.enabled && <ChevronDown className={cn("h-5 w-5 shrink-0 text-white/45 transition", abierta && "rotate-180")} />}
      </button>
      {rule.enabled && abierta && (
        <div className="pb-1">
          <button type="button" className={fila} onClick={() => setDetalle(detalle === "servicios" ? null : "servicios")}>
            <span className="text-base">Servicios</span>
            <span className={cn("flex items-center gap-1 text-base font-semibold", elegidos.length === 0 ? "text-amber-300" : "text-violet-300")}>
              {todos ? "Todos" : elegidos.length === 0 ? "Elegí servicios" : `${elegidos.length} ${elegidos.length === 1 ? "seleccionado" : "seleccionados"}`}
              <ChevronRight className={cn("h-5 w-5 text-white/45 transition", detalle === "servicios" && "rotate-90")} />
            </span>
          </button>
          {detalle === "servicios" && (
            <div className="pb-3">
              <button
                type="button"
                onClick={() => onPatch({ services: todos ? [] : services.map((s) => s.id) })}
                className={cn("rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition", todos ? "bg-violet-500/25 text-white ring-violet-400/60" : "bg-white/[0.03] text-muted-foreground ring-white/10")}
              >
                Todos los servicios
              </button>
              <ServiceChips grouped={grouped} selected={rule.services} onToggle={onToggleService} />
            </div>
          )}
          <button type="button" className={fila} onClick={() => setDetalle(detalle === "importe" ? null : "importe")}>
            <span className="text-base">Importe de la seña</span>
            <span className="flex items-center gap-1 text-base font-semibold text-violet-300">
              {textoImporte(rule)}
              <ChevronRight className={cn("h-5 w-5 text-white/45 transition", detalle === "importe" && "rotate-90")} />
            </span>
          </button>
          {detalle === "importe" && (
            <div className="space-y-2.5 pb-3">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["percent", "Porcentaje"],
                    ["fixed", "Monto fijo"],
                    ["total", "Pago total"],
                  ] as const
                ).map(([k, l]) => {
                  const on = k === "total" ? rule.amount_type === "percent" && rule.amount_value >= 100 : k === "percent" ? rule.amount_type === "percent" && rule.amount_value < 100 : rule.amount_type === "fixed";
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        onPatch(
                          k === "total"
                            ? { amount_type: "percent", amount_value: 100 }
                            : k === "percent"
                              ? { amount_type: "percent", amount_value: rule.amount_type === "percent" && rule.amount_value < 100 ? rule.amount_value : 30 }
                              : { amount_type: "fixed", amount_value: rule.amount_type === "fixed" ? rule.amount_value : 5000 },
                        )
                      }
                      className={cn("h-10 rounded-full text-sm font-semibold ring-1", on ? "bg-violet-500/25 text-white ring-violet-400/60" : "bg-white/[0.03] text-white/70 ring-white/10")}
                    >
                      {l}
                    </button>
                  );
                })}
              </div>
              {!(rule.amount_type === "percent" && rule.amount_value >= 100) && (
                <div className="flex items-center gap-2">
                  {rule.amount_type === "fixed" && <span className="text-white/60">$</span>}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={rule.amount_type === "percent" ? 99 : undefined}
                    value={rule.amount_value || ""}
                    onChange={(e) => onPatch({ amount_value: Number(e.target.value) })}
                    className={cn(inputCls, "max-w-[160px]")}
                  />
                  {rule.amount_type === "percent" && <span className="text-white/60">% del servicio</span>}
                </div>
              )}
            </div>
          )}
          {min !== undefined && (
            <>
              <div className={fila}>
                <span className="text-base">Inasistencias necesarias</span>
                <select value={min} onChange={(e) => onPatch({ min: Number(e.target.value) })} className={selectCls}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="border-t border-white/10 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-base">Dejar de solicitar después de</span>
                  <select value={resetAfter ?? 0} onChange={(e) => onPatch({ reset_after: Number(e.target.value) })} className={selectCls}>
                    <option value={0}>Nunca</option>
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? "visita" : "visitas"}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-sm text-white/55">
                  {resetAfter ? "Visitas consecutivas sin inasistencias." : "Se le sigue pidiendo seña aunque vuelva a venir bien."}
                </p>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function SenasSection() {
  const { businessId, activeBranchId, branches } = useAuth();
  // Señas por sucursal: se guarda siempre donde se leyó (si se cambia de sucursal en el medio, no se pisa otra).
  const secundaria = sucursalSecundaria(branches, activeBranchId);
  const origenSenas = useRef<string | null | undefined>(undefined);
  const [cfg, setCfg] = useState<SenasConfig>(DEFAULTS);
  const [raw, setRaw] = useState<Record<string, any>>({});
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Opción de señas abierta en su ventana.
  type Ventana = "reglas" | "pago" | "reparto" | "mensaje";
  const [ventana, setVentanaAbierta] = useState<Ventana | null>(null);
  // Pago y confirmación: los datos bancarios se despliegan al tocar la transferencia.
  const [datosAbiertos, setDatosAbiertos] = useState(false);
  // Reglas de señas: cerradas por defecto y una sola abierta a la vez.
  const [reglaAbierta, setReglaAbierta] = useState<"all" | "first" | "noshow" | null>(null);
  const antesDeVentana = useRef<{ cfg: SenasConfig; dirty: boolean } | null>(null);
  // Reglas de reservas (arriba) se guardan con el mismo botón de abajo.
  const [horariosDirty, setHorariosDirty] = useState(false);
  const guardarHorarios = useRef<(() => Promise<boolean>) | null>(null);
  const registrarGuardadoHorarios = useCallback((fn: () => Promise<boolean>) => {
    guardarHorarios.current = fn;
  }, []);
  // Plazos de Reglas de reservas (sucursal activa): para mostrar las condiciones automáticas de la seña.
  const [plazos, setPlazos] = useState({ minCancel: 3, minReschedule: 3 });
  useEffect(() => {
    if (ventana !== "mensaje" || !businessId) return;
    void (async () => {
      let q = (supabase.from("branch_settings" as any) as any).select("schedule").eq("business_id", businessId);
      if (activeBranchId) q = q.eq("branch_id", activeBranchId);
      const { data } = await q.limit(1).maybeSingle();
      const st = ((data?.schedule ?? {}) as Record<string, any>)._settings ?? {};
      const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
      setPlazos({ minCancel: num(st.minCancel, 3), minReschedule: num(st.minReschedule, 3) });
    })();
  }, [ventana, businessId, activeBranchId]);

  useUnsavedGuard(dirty);
  const setVentana = (v: Ventana | null) => {
    if (v) antesDeVentana.current = { cfg, dirty };
    setReglaAbierta(null);
    setVentanaAbierta(v);
  };
  const cerrarSinGuardar = () => {
    if (antesDeVentana.current) {
      setCfg(antesDeVentana.current.cfg);
      setDirty(antesDeVentana.current.dirty);
    }
    antesDeVentana.current = null;
    setVentanaAbierta(null);
  };

  const load = useCallback(async () => {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    let svcQuery = supabase
      .from("price_catalog")
      .select("id,name,category")
      .eq("business_id", businessId)
      .not("duration_min", "is", null)
      .is("deleted_at", null)
      .order("name", { ascending: true });
    if (activeBranchId) svcQuery = svcQuery.eq("branch_id", activeBranchId);
    const [{ data: settings }, { data: svc }] = await Promise.all([
      leerSenasConfig(businessId, secundaria),
      svcQuery,
    ]);
    origenSenas.current = secundaria;
    const stored = ((settings as any)?.senas_config ?? {}) as Record<string, any>;
    const svcList = ((svc ?? []) as Service[]).filter((s) => !!s.name);
    const loaded = fromRaw(stored);
    // Una regla anterior que valía para "todos los servicios" pasa a la lista explícita.
    const allIds = svcList.map((s) => s.id);
    if (loaded.rules.all.all_services) loaded.rules.all = { ...loaded.rules.all, all_services: false, services: allIds };
    if (loaded.rules.first.all_services) loaded.rules.first = { ...loaded.rules.first, all_services: false, services: allIds };
    if (loaded.rules.noshow.all_services) loaded.rules.noshow = { ...loaded.rules.noshow, all_services: false, services: allIds };
    setRaw(stored);
    setCfg(loaded);
    setServices(svcList);
    setDirty(false);
    setLoading(false);
  }, [businessId, activeBranchId, secundaria]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof SenasConfig>(key: K, value: SenasConfig[K]) => {
    setCfg((c) => ({ ...c, [key]: value }));
    setDirty(true);
  };
  const setTransfer = (patch: Partial<SenasConfig["payment"]["transfer"]>) => {
    setCfg((c) => ({ ...c, payment: { ...c.payment, transfer: { ...c.payment.transfer, ...patch } } }));
    setDirty(true);
  };

  const grouped = useMemo(() => {
    const map = new Map<string, Service[]>();
    for (const s of services) {
      const k = s.category?.trim() || "Servicios";
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return [...map.entries()];
  }, [services]);

  type RuleKey = keyof SenasConfig["rules"];
  const patchRule = (key: RuleKey, patch: Partial<SenasRule> & { min?: number; reset_after?: number }) => {
    setCfg((c) => ({ ...c, rules: { ...c.rules, [key]: { ...c.rules[key], ...patch } } }));
    setDirty(true);
  };
  const toggleRuleService = (key: RuleKey, id: string) => {
    const cur = cfg.rules[key].services;
    patchRule(key, { services: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };

  const validate = (): string | null => {
    if (!cfg.enabled) return null;
    const active = (Object.entries(cfg.rules) as [RuleKey, SenasRule][]).filter(([, r]) => r.enabled);
    if (active.length === 0) return "Activá al menos un caso en el que se pida seña.";
    if (active.some(([, r]) => r.services.length === 0)) return "En cada regla activada, elegí al menos un servicio.";
    if (active.some(([, r]) => r.amount_type === "percent" && (r.amount_value <= 0 || r.amount_value > 100)))
      return "El porcentaje de la seña debe estar entre 1 y 100.";
    if (active.some(([, r]) => r.amount_type === "fixed" && r.amount_value <= 0)) return "El monto de la seña debe ser mayor a 0.";
    const t = cfg.payment.transfer;
    if (!t.enabled) return "Activá la transferencia para que el cliente sepa cómo pagar.";
    if (!t.alias.trim() && !t.cbu.trim()) return "Cargá el alias o el CBU/CVU donde reciben las señas.";
    return null;
  };

  const importeGeneral = (["all", "first", "noshow"] as RuleKey[]).map((k) => cfg.rules[k]).find((r) => r.enabled) ?? {
    amount_type: cfg.amount_type,
    amount_value: cfg.amount_value,
  };
  const save = async (): Promise<boolean> => {
    if (!businessId) return false;
    const problem = validate();
    if (problem) {
      toast.error(problem);
      return false;
    }
    setSaving(true);
    try {
      const next = {
        ...raw,
        enabled: cfg.enabled,
        // Los campos de la configuración anterior (scope, services, trigger…) quedan como estaban:
        // con `rules` presente la base los ignora.
        rules: {
          all: { ...cfg.rules.all, all_services: false },
          first: { ...cfg.rules.first, all_services: false },
          noshow: {
            ...cfg.rules.noshow,
            all_services: false,
            min: Math.max(1, cfg.rules.noshow.min || 1),
            reset_after: Math.max(0, cfg.rules.noshow.reset_after || 0),
          },
        },
        // Importe general (pantallas que todavía no miran cada regla): el de la primera regla activa.
        amount_type: importeGeneral.amount_type,
        amount_value: importeGeneral.amount_value,
        proof_mode: cfg.proof_mode,
        hold_minutes: cfg.hold_minutes,
        lost_dist: cfg.lost_dist,
        lost_prof: cfg.lost_dist === "custom" ? cfg.lost_prof : cfg.lost_dist === "professional" ? 100 : cfg.lost_dist === "split" ? 50 : 0,
        lost_local: cfg.lost_dist === "custom" ? 100 - cfg.lost_prof : cfg.lost_dist === "professional" ? 0 : cfg.lost_dist === "split" ? 50 : 100,
        // Solo el texto personalizado: las condiciones las arma la app con los plazos.
        message: mensajeAdicionalSena(cfg.message),
        payment: {
          ...(raw.payment ?? {}),
          transfer: {
            enabled: cfg.payment.transfer.enabled,
            alias: cfg.payment.transfer.alias.trim(),
            cbu: cfg.payment.transfer.cbu.trim(),
            holder: cfg.payment.transfer.holder.trim(),
            bank: cfg.payment.transfer.bank.trim(),
          },
        },
      };
      if (origenSenas.current === undefined || origenSenas.current !== secundaria) {
        throw new Error("Cambiaste de sucursal mientras se guardaba. Volvé a intentarlo.");
      }
      const { error } = await guardarSenasConfig(businessId, origenSenas.current, next);
      if (error) throw new Error(error.message);
      setRaw(next);
      setDirty(false);
      toast.success("Configuración de señas guardada");
      return true;
    } catch (e) {
      toast.error(`No se pudo guardar: ${(e as Error).message}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const guardarPantalla = async () => {
    if (horariosDirty && guardarHorarios.current && !(await guardarHorarios.current())) return;
    if (dirty) await save();
  };

  if (loading) {
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const off = !cfg.enabled;

  // Resúmenes de cada opción (se ven en la lista; cada una abre su ventana).
  const nombresRegla: Record<RuleKey, string> = { all: "Todos", first: "Nuevos", noshow: "Con inasistencias" };
  // Una regla sin servicios no pide seña: no se muestra como activa.
  const reglasActivas = (Object.keys(cfg.rules) as RuleKey[])
    .filter((k) => cfg.rules[k].enabled && cfg.rules[k].services.length > 0)
    .map((k) => `${nombresRegla[k]} ${textoImporte(cfg.rules[k])}`);
  const profPct = cfg.lost_dist === "custom" ? cfg.lost_prof : cfg.lost_dist === "professional" ? 100 : cfg.lost_dist === "split" ? 50 : 0;
  const setProf = (n: number) => {
    const v = Math.min(100, Math.max(0, Math.round(n)));
    setCfg((c) => ({ ...c, lost_prof: v, lost_dist: v === 0 ? "local" : v === 100 ? "professional" : v === 50 ? "split" : "custom" }));
    setDirty(true);
  };
  const t = cfg.payment.transfer;
  const datosBancarios = !!(t.alias.trim() || t.cbu.trim());
  const tiempo = HOLD_OPTIONS.find((o) => o.v === cfg.hold_minutes)?.l ?? `${cfg.hold_minutes} minutos`;
  const opciones: { id: Ventana; icono: React.ComponentType<{ className?: string }>; titulo: string; resumen: string }[] = [
    { id: "reglas", icono: Users, titulo: "Reglas de señas", resumen: reglasActivas.length ? reglasActivas.join(" · ") : "Clientes, servicios e importes" },
    {
      id: "pago",
      icono: Landmark,
      titulo: "Pago y confirmación",
      resumen: `${datosBancarios ? "Transferencia" : "Falta el alias"} · ${cfg.proof_mode === "auto" ? "Al recibir el comprobante" : "Revisión manual"} · ${tiempo.replace("minutos", "min")}`,
    },
    { id: "reparto", icono: Wallet, titulo: "Señas retenidas", resumen: `${100 - profPct}% negocio · ${profPct}% profesional` },
    { id: "mensaje", icono: MessageSquareText, titulo: "Condiciones para el cliente", resumen: "Condiciones y mensaje personalizado" },
  ];
  const tituloVentana = opciones.find((o) => o.id === ventana)?.titulo ?? "";
  const ejemplo = 12500;
  const [verDatos, setVerDatos] = [datosAbiertos, setDatosAbiertos];

  return (
    <div className="space-y-4 pb-6">
      <HorariosSection parte="reservas" registrarGuardado={registrarGuardadoHorarios} onDirtyChange={setHorariosDirty} />

      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Configuración de señas</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <div className="flex items-center gap-3 py-3">
            <Wallet className="h-5 w-5 shrink-0 text-emerald-300" />
            <div className="min-w-0 flex-1">
              <div className="text-base font-semibold leading-tight">Solicitar seña</div>
              <div className="text-sm text-white/55">Solicitá un pago anticipado para reservar.</div>
            </div>
            <Toggle on={cfg.enabled} onChange={(v) => set("enabled", v)} />
          </div>
          <div className={cn("transition-opacity", off && "pointer-events-none opacity-40")}>
            {opciones.map(({ id, icono: Icono, titulo, resumen }) => (
              <button key={id} type="button" onClick={() => setVentana(id)} className="flex w-full items-center gap-3 border-t border-white/10 py-3 text-left">
                <Icono className="h-5 w-5 shrink-0 text-violet-300" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-tight">{titulo}</span>
                  <span className="block break-words text-sm text-white/55">{resumen}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-white/45" />
              </button>
            ))}
          </div>
        </div>
      </section>

      {ventana && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-sm"
            onClick={() => !saving && cerrarSinGuardar()}
          >
            <div
              className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-[#08070f] text-white shadow-2xl ring-1 ring-violet-400/30"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
                <h3 className="text-lg font-semibold">{tituloVentana}</h3>
                <button type="button" onClick={cerrarSinGuardar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/70">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
                {ventana === "reglas" && (
                  <>
                    <p className="text-sm text-white/60">Elegí a quién solicitar una seña, en qué servicios y cuánto cobrar.</p>
                    <RuleBlock
                      title="Todos los clientes"
                      rule={cfg.rules.all}
                      services={services}
                      grouped={grouped}
                      abierta={reglaAbierta === "all"}
                      onAbrir={(v) => setReglaAbierta(v ? "all" : null)}
                      onPatch={(patch) => patchRule("all", patch)}
                      onToggleService={(id) => toggleRuleService("all", id)}
                    />
                    <RuleBlock
                      title="Clientes nuevos"
                      rule={cfg.rules.first}
                      services={services}
                      grouped={grouped}
                      abierta={reglaAbierta === "first"}
                      onAbrir={(v) => setReglaAbierta(v ? "first" : null)}
                      onPatch={(patch) => patchRule("first", patch)}
                      onToggleService={(id) => toggleRuleService("first", id)}
                    />
                    <RuleBlock
                      title="Clientes con inasistencias"
                      rule={cfg.rules.noshow}
                      services={services}
                      grouped={grouped}
                      min={cfg.rules.noshow.min}
                      resetAfter={cfg.rules.noshow.reset_after}
                      abierta={reglaAbierta === "noshow"}
                      onAbrir={(v) => setReglaAbierta(v ? "noshow" : null)}
                      onPatch={(patch) => patchRule("noshow", patch)}
                      onToggleService={(id) => toggleRuleService("noshow", id)}
                    />
                    <p className="flex items-start gap-2 text-sm text-white/55">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      Si coinciden varias reglas, se aplica la seña de mayor importe.
                    </p>
                  </>
                )}

                {ventana === "pago" && (
                  <>
                    <div className="text-sm font-semibold text-white/60">Medio de pago</div>
                    <div className="rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
                      <button type="button" onClick={() => setVerDatos(!verDatos)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                        <Landmark className="h-5 w-5 shrink-0 text-violet-300" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-semibold">Transferencia bancaria</span>
                          <span className={cn("block text-sm", datosBancarios ? "text-white/55" : "text-amber-300")}>
                            {datosBancarios ? "Datos bancarios configurados" : "Falta cargar el alias o el CBU"}
                          </span>
                        </span>
                        <ChevronRight className={cn("h-5 w-5 shrink-0 text-white/45 transition", verDatos && "rotate-90")} />
                      </button>
                      {verDatos && (
                        <div className="grid gap-3 border-t border-white/10 p-4 sm:grid-cols-2">
                          <Field label="Alias">
                            <input value={t.alias} onChange={(e) => setTransfer({ alias: e.target.value, enabled: true })} className={inputCls} />
                          </Field>
                          <Field label="CBU / CVU">
                            <input value={t.cbu} onChange={(e) => setTransfer({ cbu: e.target.value, enabled: true })} className={inputCls} inputMode="numeric" />
                          </Field>
                          <Field label="Titular">
                            <input value={t.holder} onChange={(e) => setTransfer({ holder: e.target.value })} className={inputCls} />
                          </Field>
                          <Field label="Banco (opcional)">
                            <input value={t.bank} onChange={(e) => setTransfer({ bank: e.target.value })} className={inputCls} />
                          </Field>
                        </div>
                      )}
                    </div>
                    <div className="pt-1 text-sm font-semibold text-white/60">¿Cómo se confirma el turno?</div>
                    <div className="grid gap-2">
                      <Choice
                        on={cfg.proof_mode === "review"}
                        onClick={() => set("proof_mode", "review")}
                        title="Revisión manual"
                        hint="Confirmás el turno después de verificar el pago."
                      />
                      <Choice
                        on={cfg.proof_mode === "auto"}
                        onClick={() => set("proof_mode", "auto")}
                        title="Al recibir el comprobante"
                        hint="Confirma el turno sin verificar la acreditación del dinero."
                      />
                    </div>
                    <div className="pt-1 text-sm font-semibold text-white/60">Tiempo para enviar el comprobante</div>
                    <select
                      value={cfg.hold_minutes}
                      onChange={(e) => set("hold_minutes", Number(e.target.value))}
                      className={cn(inputCls, "font-semibold")}
                    >
                      {HOLD_OPTIONS.map((o) => (
                        <option key={o.v} value={o.v}>
                          {o.l}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-white/55">Si no envía el comprobante a tiempo, se libera el turno. Si lo envía, queda reservado hasta su revisión.</p>
                  </>
                )}

                {ventana === "reparto" && (
                  <>
                    <p className="text-sm text-white/60">¿Cómo se reparte el dinero cuando se decide retener una seña?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-2xl bg-white/[0.03] p-4 text-center ring-1 ring-white/10">
                        <Store className="mx-auto h-5 w-5 text-violet-300" />
                        <div className="mt-1 text-3xl font-extrabold text-violet-300">{100 - profPct}%</div>
                        <div className="text-sm text-white/70">Negocio</div>
                      </div>
                      <div className="rounded-2xl bg-white/[0.03] p-4 text-center ring-1 ring-white/10">
                        <UserRound className="mx-auto h-5 w-5 text-emerald-300" />
                        <div className="mt-1 text-3xl font-extrabold text-emerald-300">{profPct}%</div>
                        <div className="text-sm text-white/70">Profesional</div>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={100 - profPct}
                      onChange={(e) => setProf(100 - Number(e.target.value))}
                      aria-label="Parte del negocio"
                      className="w-full accent-violet-400"
                    />
                    <div className="flex gap-2">
                      {(
                        [
                          ["Profesional", 100],
                          ["50 / 50", 50],
                          ["Negocio", 0],
                        ] as const
                      ).map(([l, v]) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setProf(v)}
                          className={cn("h-9 flex-1 rounded-full text-sm font-semibold ring-1", profPct === v ? "bg-white text-black ring-white" : "bg-white/[0.03] text-white/80 ring-white/15")}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1.5 border-t border-white/10 pt-3">
                      <div className="text-sm text-white/55">Ejemplo con una seña de {pesosAR(ejemplo)}</div>
                      <div className="flex justify-between text-base">
                        <span>Negocio</span>
                        <span className="font-bold">{pesosAR((ejemplo * (100 - profPct)) / 100)}</span>
                      </div>
                      <div className="flex justify-between text-base">
                        <span>Profesional</span>
                        <span className="font-bold">{pesosAR((ejemplo * profPct) / 100)}</span>
                      </div>
                    </div>
                    <p className="text-xs text-white/55">Podés modificar la distribución al resolver cada seña retenida.</p>
                  </>
                )}

                {ventana === "mensaje" && (
                  <>
                    <p className="text-sm text-white/60">Vista previa de lo que verá el cliente al reservar.</p>
                    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                      <div className="mb-1.5 text-base font-semibold">Condiciones de reserva</div>
                      <p className="whitespace-pre-line text-sm leading-6 text-white/80">{condicionesSena(plazos.minCancel, plazos.minReschedule)}</p>
                    </div>
                    <Field label="Mensaje personalizado (opcional)">
                      <textarea
                        value={cfg.message}
                        onChange={(e) => set("message", e.target.value)}
                        rows={3}
                        placeholder="Ej: ¡Muchas gracias! Te esperamos. 🙌"
                        className={cn(inputCls, "h-auto resize-y py-2.5")}
                      />
                    </Field>
                    <p className="text-xs text-white/55">Los plazos se actualizan automáticamente según las reglas de reservas.</p>
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void save().then((ok) => {
                      if (!ok) return;
                      antesDeVentana.current = null;
                      setVentanaAbierta(null);
                    })
                  }
                  className="h-12 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
                >
                  {saving ? "Guardando…" : "Guardar cambios"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {(dirty || horariosDirty) && !ventana ? (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+6rem)] z-30 md:bottom-6">
          <button
            type="button"
            disabled={saving}
            onClick={() => void guardarPantalla()}
            className="h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-semibold text-white shadow-lg shadow-violet-500/25 disabled:opacity-50"
          >
            {saving ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
