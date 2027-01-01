import { HorariosSection } from "@/components/settings/horarios-section";
import { conPuntos, soloDigitos } from "@/lib/monto-input";
import { DEFAULT_SENAS_MESSAGE as DEFAULT_MESSAGE } from "@/lib/senas-default-message";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, ChevronRight, Info, Landmark, Lock, UserPlus, UserX, Loader2, MessageSquareText, Store, UserRound, Users, Wallet, X } from "lucide-react";
import { condicionEnConflicto, condicionesAdicionales, condicionesSena, mensajeAdicionalSena, mensajeEnConflicto } from "@/lib/senas-default-message";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Field, Toggle, inputCls as inputBase, useUnsavedGuard } from "@/components/settings/shared";
// Campos legibles en modo claro y oscuro (la ventana usa el fondo del tema).
const inputCls = cn(inputBase, "h-12 bg-transparent text-base ring-violet-400/30");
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
  /** Condiciones adicionales del negocio, una por renglón. */
  condiciones: string;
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
  condiciones: "",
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
    condiciones: condicionesAdicionales(r.condiciones).join("\n"),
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
        on ? "bg-violet-500/20 ring-violet-400/50" : "bg-white/[0.03] ring-violet-400/20 hover:bg-white/[0.06]",
      )}
    >
      <div className="text-sm font-semibold">{title}</div>
      {hint && <div className="mt-0.5 text-xs cj-suave">{hint}</div>}
    </button>
  );
}

const pesosAR = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const textoImporte = (r: { amount_type: "percent" | "fixed"; amount_value: number }) =>
  r.amount_type === "fixed" ? pesosAR(r.amount_value) : r.amount_value >= 100 ? "Pago total" : `${r.amount_value}%`;

const ordinal = (n: number) => (n === 1 ? "primera" : n === 2 ? "segunda" : n === 3 ? "tercera" : n === 4 ? "cuarta" : "quinta");
type ReglaClave = "all" | "first" | "noshow";
const REGLAS: Record<ReglaClave, { titulo: string; icono: React.ComponentType<{ className?: string }>; texto: string }> = {
  all: { titulo: "Todos los clientes", icono: Users, texto: "Solicitá una seña a cualquier cliente que reserve." },
  first: { titulo: "Clientes nuevos", icono: UserPlus, texto: "Solicitá una seña en el primer turno de cada cliente." },
  noshow: { titulo: "Clientes con inasistencias", icono: UserX, texto: "Solicitá una seña a quienes hayan faltado a un turno." },
};
const resumenServicios = (rule: SenasRule, services: Service[]) => {
  const n = services.filter((s) => rule.services.includes(s.id)).length;
  if (services.length > 0 && n === services.length) return "Todos los servicios";
  return n === 0 ? "Sin servicios" : `${n} ${n === 1 ? "servicio" : "servicios"}`;
};

// Tarjeta de una regla: título, interruptor, resumen y «Configurar» (la configuración va en su propia pantalla).
function RuleCard({ clave, rule, services, onToggle, onConfigurar }: { clave: ReglaClave; rule: SenasRule; services: Service[]; onToggle: (v: boolean) => void; onConfigurar: () => void }) {
  const { titulo, icono: Icono } = REGLAS[clave];
  const sinServicios = rule.enabled && rule.services.length === 0;
  return (
    <div className="cj-tarjeta rounded-2xl px-4">
      <div className="flex items-center gap-3 py-3.5">
        <Icono className="h-5 w-5 shrink-0 cj-violeta" />
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold leading-tight">{titulo}</div>
          <div className={cn("text-sm", sinServicios ? "text-amber-500" : "cj-suave")}>
            {rule.enabled ? `${resumenServicios(rule, services)} · ${textoImporte(rule)}` : "Desactivada"}
          </div>
        </div>
        <Toggle on={rule.enabled} onChange={onToggle} />
      </div>
      <button type="button" onClick={onConfigurar} className="cj-linea flex w-full items-center justify-between border-t py-3 text-left text-base font-semibold cj-violeta">
        Configurar
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
}

const marca = (on: boolean) =>
  cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition", on ? "border-violet-500 bg-violet-500 text-white" : "border-current opacity-40");

// Pantalla de una regla: servicios, importe y (inasistencias) condiciones. Sin desplegables.
function RuleEditor({
  clave,
  rule,
  services,
  min,
  resetAfter,
  onPatch,
  onToggleService,
}: {
  clave: ReglaClave;
  rule: SenasRule;
  services: Service[];
  min?: number;
  resetAfter?: number;
  onPatch: (patch: Partial<SenasRule> & { min?: number; reset_after?: number }) => void;
  onToggleService: (id: string) => void;
}) {
  const todos = services.length > 0 && services.every((s) => rule.services.includes(s.id));
  const tipo: "percent" | "fixed" | "total" = rule.amount_type === "fixed" ? "fixed" : rule.amount_value >= 100 ? "total" : "percent";
  const titulo = "mb-2 text-base font-semibold";
  const selectCls = cn(inputCls, "font-semibold");
  return (
    <div className="space-y-5">
      <p className="text-sm cj-suave">{REGLAS[clave].texto}</p>

      {min !== undefined && (
        <section>
          <h4 className={titulo}>¿Cuándo solicitarla?</h4>
          <select value={min} onChange={(e) => onPatch({ min: Number(e.target.value) })} className={selectCls}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                Desde la {ordinal(n)} inasistencia
              </option>
            ))}
          </select>
        </section>
      )}

      <section>
        <h4 className={titulo}>¿En qué servicios?</h4>
        {services.length === 0 ? (
          <p className="text-sm cj-suave">Todavía no hay servicios cargados en esta sucursal.</p>
        ) : (
          <div>
            <button type="button" onClick={() => onPatch({ services: todos ? [] : services.map((s) => s.id) })} className="flex w-full items-center gap-3 py-2.5 text-left font-semibold">
              <span className={marca(todos)}>{todos && <Check className="h-4 w-4" />}</span>
              Todos los servicios
            </button>
            {services.map((s) => {
              const on = rule.services.includes(s.id);
              return (
                <button key={s.id} type="button" onClick={() => onToggleService(s.id)} className="flex w-full items-center gap-3 py-2.5 pl-3 text-left">
                  <span className={marca(on)}>{on && <Check className="h-4 w-4" />}</span>
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="cj-linea border-t pt-4">
        <h4 className={titulo}>¿Cuánto cobrar?</h4>
        {(
          [
            ["percent", "Porcentaje del servicio"],
            ["fixed", "Monto fijo"],
            ["total", "Pago total"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() =>
              onPatch(
                k === "total"
                  ? { amount_type: "percent", amount_value: 100 }
                  : k === "percent"
                    ? { amount_type: "percent", amount_value: tipo === "percent" ? rule.amount_value : 30 }
                    : { amount_type: "fixed", amount_value: tipo === "fixed" ? rule.amount_value : 5000 },
              )
            }
            className="flex w-full items-center gap-3 py-2.5 text-left"
          >
            <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border-2", tipo === k ? "border-violet-500" : "border-current opacity-40")}>
              {tipo === k && <span className="h-3 w-3 rounded-full bg-violet-500" />}
            </span>
            {l}
          </button>
        ))}
        {tipo !== "total" && (
          <div className="mt-2 flex items-center gap-2">
            {tipo === "fixed" && <span className="text-lg font-semibold">$</span>}
            <input
              type="text"
              inputMode="numeric"
              value={tipo === "percent" ? String(rule.amount_value || "") : conPuntos(rule.amount_value || "")}
              onChange={(e) => {
                const n = Number(soloDigitos(e.target.value)) || 0;
                onPatch({ amount_value: tipo === "percent" ? Math.min(99, n) : n });
              }}
              className={inputCls}
            />
            {tipo === "percent" && <span className="text-lg font-semibold">%</span>}
          </div>
        )}
      </section>

      {resetAfter !== undefined && (
        <section className="cj-linea border-t pt-4">
          <h4 className={titulo}>¿Cuándo dejar de solicitarla?</h4>
          <select value={resetAfter} onChange={(e) => onPatch({ reset_after: Number(e.target.value) })} className={selectCls}>
            <option value={0}>Nunca</option>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                Después de {n} {n === 1 ? "visita" : "visitas"} sin faltar
              </option>
            ))}
          </select>
        </section>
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
  const [reglaAbierta, setReglaAbierta] = useState<ReglaClave | null>(null);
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

  const conflictoCondicion = condicionEnConflicto(cfg.condiciones);
  const conflictoMensaje = mensajeEnConflicto(cfg.message);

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
        condiciones: condicionesAdicionales(cfg.condiciones).join("\n"),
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
    { id: "mensaje", icono: MessageSquareText, titulo: "Condiciones para el cliente", resumen: "Automáticas, adicionales y mensaje" },
  ];
  const tituloVentana = opciones.find((o) => o.id === ventana)?.titulo ?? "";
  const ejemplo = 12500;
  const [verDatos, setVerDatos] = [datosAbiertos, setDatosAbiertos];

  return (
    <div className="space-y-4 pb-6">
      <HorariosSection parte="reservas" registrarGuardado={registrarGuardadoHorarios} onDirtyChange={setHorariosDirty} />

      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider cj-suave">Configuración de señas</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <div className="flex items-center gap-3 py-3">
            <Wallet className="h-5 w-5 shrink-0 text-emerald-300" />
            <div className="min-w-0 flex-1">
              <div className="text-base font-semibold leading-tight">Solicitar seña</div>
              <div className="text-sm cj-suave">Solicitá un pago anticipado para reservar.</div>
            </div>
            <Toggle on={cfg.enabled} onChange={(v) => set("enabled", v)} />
          </div>
          <div className={cn("transition-opacity", off && "pointer-events-none opacity-40")}>
            {opciones.map(({ id, icono: Icono, titulo, resumen }) => (
              <button key={id} type="button" onClick={() => setVentana(id)} className="flex w-full items-center gap-3 border-t cj-linea py-3 text-left">
                <Icono className="h-5 w-5 shrink-0 cj-violeta" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-tight">{titulo}</span>
                  <span className="block break-words text-sm cj-suave">{resumen}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 cj-suave" />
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
              className="cj-hoja cj-texto flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl shadow-2xl ring-1 ring-violet-400/30"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="cj-linea flex shrink-0 items-center justify-between border-b py-2 pl-5 pr-2">
                {ventana === "reglas" && reglaAbierta ? (
                  <button type="button" onClick={() => setReglaAbierta(null)} className="-ml-2 flex min-w-0 items-center gap-2 text-left">
                    <ArrowLeft className="h-5 w-5 shrink-0" />
                    <h3 className="truncate text-lg font-semibold">{REGLAS[reglaAbierta].titulo}</h3>
                  </button>
                ) : (
                  <h3 className="text-lg font-semibold">{tituloVentana}</h3>
                )}
                <button type="button" onClick={cerrarSinGuardar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full cj-suave">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
                {ventana === "reglas" && !reglaAbierta && (
                  <>
                    <p className="text-sm cj-suave">Configurá cuándo solicitar un pago anticipado.</p>
                    {(["all", "first", "noshow"] as ReglaClave[]).map((k) => (
                      <RuleCard
                        key={k}
                        clave={k}
                        rule={cfg.rules[k]}
                        services={services}
                        onToggle={(v) => patchRule(k, { enabled: v })}
                        onConfigurar={() => setReglaAbierta(k)}
                      />
                    ))}
                    <p className="flex items-start gap-2 text-sm cj-suave">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      Si coinciden varias reglas, se aplica la seña de mayor importe.
                    </p>
                  </>
                )}
                {ventana === "reglas" && reglaAbierta && (
                  <RuleEditor
                    clave={reglaAbierta}
                    rule={cfg.rules[reglaAbierta]}
                    services={services}
                    min={reglaAbierta === "noshow" ? cfg.rules.noshow.min : undefined}
                    resetAfter={reglaAbierta === "noshow" ? cfg.rules.noshow.reset_after : undefined}
                    onPatch={(patch) => patchRule(reglaAbierta, patch)}
                    onToggleService={(id) => toggleRuleService(reglaAbierta, id)}
                  />
                )}

                {ventana === "pago" && (
                  <>
                    <div className="text-sm font-semibold cj-suave">Medio de pago</div>
                    <div className="rounded-2xl bg-white/[0.03] ring-1 ring-violet-400/20">
                      <button type="button" onClick={() => setVerDatos(!verDatos)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                        <Landmark className="h-5 w-5 shrink-0 cj-violeta" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-semibold">Transferencia bancaria</span>
                          <span className={cn("block text-sm", datosBancarios ? "cj-suave" : "text-amber-300")}>
                            {datosBancarios ? "Datos bancarios configurados" : "Falta cargar el alias o el CBU"}
                          </span>
                        </span>
                        <ChevronRight className={cn("h-5 w-5 shrink-0 cj-suave transition", verDatos && "rotate-90")} />
                      </button>
                      {verDatos && (
                        <div className="grid gap-3 border-t cj-linea p-4 sm:grid-cols-2">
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
                    <div className="pt-1 text-sm font-semibold cj-suave">¿Cómo se confirma el turno?</div>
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
                    <div className="pt-1 text-sm font-semibold cj-suave">Tiempo para enviar el comprobante</div>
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
                    <p className="text-xs cj-suave">Si no envía el comprobante a tiempo, se libera el turno. Si lo envía, queda reservado hasta su revisión.</p>
                  </>
                )}

                {ventana === "reparto" && (
                  <>
                    <p className="text-sm cj-suave">¿Cómo se reparte el dinero cuando se decide retener una seña?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-2xl bg-white/[0.03] p-4 text-center ring-1 ring-violet-400/20">
                        <Store className="mx-auto h-5 w-5 cj-violeta" />
                        <div className="mt-1 text-3xl font-extrabold cj-violeta">{100 - profPct}%</div>
                        <div className="text-sm cj-texto opacity-80">Negocio</div>
                      </div>
                      <div className="rounded-2xl bg-white/[0.03] p-4 text-center ring-1 ring-violet-400/20">
                        <UserRound className="mx-auto h-5 w-5 text-emerald-300" />
                        <div className="mt-1 text-3xl font-extrabold text-emerald-300">{profPct}%</div>
                        <div className="text-sm cj-texto opacity-80">Profesional</div>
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
                          className={cn("h-9 flex-1 rounded-full text-sm font-semibold ring-1", profPct === v ? "bg-violet-500 text-white ring-violet-500" : "cj-texto ring-violet-400/30")}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1.5 border-t cj-linea pt-3">
                      <div className="text-sm cj-suave">Ejemplo con una seña de {pesosAR(ejemplo)}</div>
                      <div className="flex justify-between text-base">
                        <span>Negocio</span>
                        <span className="font-bold">{pesosAR((ejemplo * (100 - profPct)) / 100)}</span>
                      </div>
                      <div className="flex justify-between text-base">
                        <span>Profesional</span>
                        <span className="font-bold">{pesosAR((ejemplo * profPct) / 100)}</span>
                      </div>
                    </div>
                    <p className="text-xs cj-suave">Podés modificar la distribución al resolver cada seña retenida.</p>
                  </>
                )}

                {ventana === "mensaje" && (
                  <>
                    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-violet-400/20">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-base font-semibold">Condiciones de reserva</div>
                        <Lock className="h-[18px] w-[18px] shrink-0 cj-suave" role="img" aria-label="No se pueden editar" />
                      </div>
                      <p className="mt-0.5 text-sm cj-suave">Se generan automáticamente según tus reglas de reservas y señas.</p>
                      <ul className="cj-linea mt-3 list-disc space-y-1.5 border-t pl-5 pt-3 text-sm leading-6">
                        {condicionesAdicionales(condicionesSena(plazos.minCancel, plazos.minReschedule)).map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    </div>
                    <Field label="Condiciones adicionales (opcional)">
                      <textarea
                        value={cfg.condiciones}
                        onChange={(e) => set("condiciones", e.target.value)}
                        rows={3}
                        maxLength={600}
                        placeholder="Ej: La tolerancia de llegada tarde es de 10 minutos."
                        aria-invalid={!!conflictoCondicion}
                        className={cn(inputCls, "h-auto resize-y py-2.5", conflictoCondicion && "ring-amber-400/70")}
                      />
                    </Field>
                    {conflictoCondicion ? (
                      <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-amber-600 dark:text-amber-300">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>«{conflictoCondicion}» habla de señas, cancelaciones o ausencias, que ya están en las condiciones automáticas. Sacalo o cambialo para guardar.</span>
                      </p>
                    ) : (
                      <p className="text-xs cj-suave">Escribí una por renglón. Se aplican a los turnos nuevos: los ya reservados conservan las suyas.</p>
                    )}
                    <Field label="Mensaje personalizado (opcional)">
                      <textarea
                        value={cfg.message}
                        onChange={(e) => set("message", e.target.value)}
                        rows={2}
                        placeholder="Ej: ¡Muchas gracias! Te esperamos. 🙌"
                        className={cn(inputCls, "h-auto resize-y py-2.5", conflictoMensaje && "ring-amber-400/70")}
                      />
                    </Field>
                    {conflictoMensaje ? (
                      <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-amber-600 dark:text-amber-300">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>«{conflictoMensaje}» puede contradecir las condiciones automáticas. Sacalo o cambialo para guardar.</span>
                      </p>
                    ) : null}
                    <p className="text-xs cj-suave">El cliente ve todo junto cuando se le pide la seña. Los plazos se cambian en Reglas de reservas.</p>
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 border-t cj-linea px-5 py-4">
                <button
                  type="button"
                  disabled={saving || (ventana === "mensaje" && !!(conflictoCondicion || conflictoMensaje))}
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
