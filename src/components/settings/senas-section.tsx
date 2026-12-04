import { HorariosSection } from "@/components/settings/horarios-section";
import { DEFAULT_SENAS_MESSAGE as DEFAULT_MESSAGE } from "@/lib/senas-default-message";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { ChevronRight, Landmark, Loader2, MessageSquareText, Percent, ReceiptText, Timer, Users, Wallet, X } from "lucide-react";
import { condicionesSena, mensajeAdicionalSena } from "@/lib/senas-default-message";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Field, Toggle, inputCls, useUnsavedGuard } from "@/components/settings/shared";
import { guardarSenasConfig, leerSenasConfig, sucursalSecundaria } from "@/lib/config-sucursal";

// Se guarda en business_settings.senas_config (JSON). Los campos que esta pantalla
// no maneja (por ejemplo el texto viejo "msg") se conservan al guardar.
// Una regla de seña: a qué clientes aplica (según la regla) y en qué servicios.
type SenasRule = { enabled: boolean; all_services: boolean; services: string[] };
type SenasConfig = {
  enabled: boolean;
  rules: {
    all: SenasRule; // a cualquier cliente
    first: SenasRule; // clientes que vienen por primera vez
    noshow: SenasRule & { min: number }; // clientes que faltaron `min` veces o más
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


const emptyRule = (): SenasRule => ({ enabled: false, all_services: false, services: [] });

const DEFAULTS: SenasConfig = {
  enabled: false,
  rules: { all: emptyRule(), first: emptyRule(), noshow: { ...emptyRule(), min: 1 } },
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

function ruleFromRaw(x: any): SenasRule {
  return { enabled: !!x?.enabled, all_services: !!x?.all_services, services: strList(x?.services) };
}

// Configuración anterior (scope + trigger + lista "siempre") → las tres reglas de hoy.
function rulesFromLegacy(r: Record<string, any>): SenasConfig["rules"] {
  const allServices = r.scope === "all";
  const services = strList(r.services);
  const always = strList(r.always_services);
  const noShowMin = Math.max(0, Number(r.no_show_min) || 0);
  if (r.trigger === "conditional") {
    return {
      all: { enabled: always.length > 0, all_services: false, services: always },
      first: { enabled: !!r.first_time, all_services: allServices, services },
      noshow: { enabled: noShowMin > 0, all_services: allServices, services, min: noShowMin || 1 },
    };
  }
  return {
    all: { enabled: true, all_services: allServices, services: [...new Set([...services, ...always])] },
    first: emptyRule(),
    noshow: { ...emptyRule(), min: 1 },
  };
}

function fromRaw(raw: Record<string, any> | null): SenasConfig {
  const r = raw ?? {};
  const t = (r.payment?.transfer ?? {}) as Record<string, any>;
  const type = r.amount_type === "fixed" ? "fixed" : "percent";
  const rules: SenasConfig["rules"] = r.rules
    ? {
        all: ruleFromRaw(r.rules.all),
        first: ruleFromRaw(r.rules.first),
        noshow: { ...ruleFromRaw(r.rules.noshow), min: Math.max(1, Number(r.rules.noshow?.min) || 1) },
      }
    : rulesFromLegacy(r);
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
                    on ? "bg-primary/20 text-foreground ring-primary/60" : "bg-white/[0.03] text-muted-foreground ring-white/10",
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

// Un caso (interruptor): al activarlo aparecen los servicios para elegir.
function RuleBlock({
  title,
  hint,
  rule,
  grouped,
  takenByOthers,
  onPatch,
  onToggleService,
}: {
  title: string;
  hint: string;
  rule: SenasRule;
  grouped: [string, Service[]][];
  takenByOthers: Set<string>;
  onPatch: (patch: Partial<SenasRule>) => void;
  onToggleService: (id: string) => void;
}) {
  return (
    <div className={cn("rounded-xl p-3 ring-1 transition", rule.enabled ? "bg-violet-500/10 ring-violet-400/40" : "bg-white/[0.03] ring-white/10")}>
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
        <Toggle on={rule.enabled} onChange={(v) => onPatch({ enabled: v })} />
      </label>
      {rule.enabled && (
        <div className="mt-3">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">¿En qué servicios?</div>
          <ServiceChips grouped={grouped} selected={rule.services} onToggle={onToggleService} hidden={takenByOthers} />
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
  type Ventana = "quien" | "importe" | "pago" | "validacion" | "tiempo" | "reparto" | "mensaje";
  const [ventana, setVentanaAbierta] = useState<Ventana | null>(null);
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
  const takenBy = (key: RuleKey) =>
    new Set((Object.keys(cfg.rules) as RuleKey[]).filter((k) => k !== key).flatMap((k) => cfg.rules[k].services));
  const patchRule = (key: RuleKey, patch: Partial<SenasRule> & { min?: number }) => {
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
    if (active.some(([, r]) => r.services.length === 0)) return "En cada caso activado, elegí al menos un servicio.";
    if (cfg.amount_type === "percent" && (cfg.amount_value <= 0 || cfg.amount_value > 100))
      return "El porcentaje de la seña debe estar entre 1 y 100.";
    if (cfg.amount_type === "fixed" && cfg.amount_value <= 0) return "El monto de la seña debe ser mayor a 0.";
    const t = cfg.payment.transfer;
    if (!t.enabled) return "Activá la transferencia para que el cliente sepa cómo pagar.";
    if (!t.alias.trim() && !t.cbu.trim()) return "Cargá el alias o el CBU/CVU donde reciben las señas.";
    return null;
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
          // Con una falta alcanza.
          noshow: { ...cfg.rules.noshow, all_services: false, min: 1 },
        },
        amount_type: cfg.amount_type,
        amount_value: cfg.amount_value,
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
  const example = cfg.amount_type === "percent" ? Math.round((25000 * Math.min(cfg.amount_value, 100)) / 100) : Math.min(cfg.amount_value, 25000);

  // Resúmenes de cada opción (se ven en la lista; cada una abre su ventana).
  const nombresRegla: Record<RuleKey, string> = { all: "Todos los clientes", first: "Clientes nuevos", noshow: "Clientes con inasistencias" };
  // Una regla sin servicios no pide seña: no se muestra como activa.
  const reglasActivas = (Object.keys(cfg.rules) as RuleKey[])
    .filter((k) => cfg.rules[k].enabled && cfg.rules[k].services.length > 0)
    .map((k) => nombresRegla[k]);
  const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
  const profPct = cfg.lost_dist === "custom" ? cfg.lost_prof : cfg.lost_dist === "professional" ? 100 : cfg.lost_dist === "split" ? 50 : 0;
  const t = cfg.payment.transfer;
  const opciones: { id: Ventana; icono: React.ComponentType<{ className?: string }>; titulo: string; resumen: string }[] = [
    { id: "quien", icono: Users, titulo: "¿A quién se le solicita?", resumen: reglasActivas.length ? reglasActivas.join(" · ") : "Sin configurar" },
    {
      id: "importe",
      icono: Percent,
      titulo: "Importe de la seña",
      resumen: cfg.amount_type === "fixed" ? `Monto fijo · ${pesos(cfg.amount_value)}` : cfg.amount_value >= 100 ? "Pago total" : `Porcentaje · ${cfg.amount_value}% del servicio`,
    },
    { id: "pago", icono: Landmark, titulo: "Medios de pago", resumen: t.enabled ? `Transferencia bancaria${t.alias.trim() ? ` · ${t.alias.trim()}` : t.cbu.trim() ? "" : " · falta el alias"}` : "Sin medio de pago" },
    { id: "validacion", icono: ReceiptText, titulo: "Validación del pago", resumen: cfg.proof_mode === "auto" ? "Confirmación al recibir el comprobante" : "Revisión manual" },
    { id: "tiempo", icono: Timer, titulo: "Tiempo para pagar", resumen: HOLD_OPTIONS.find((o) => o.v === cfg.hold_minutes)?.l ?? `${cfg.hold_minutes} minutos` },
    { id: "reparto", icono: Wallet, titulo: "Distribución de señas retenidas", resumen: `${100 - profPct}% negocio · ${profPct}% profesional` },
    { id: "mensaje", icono: MessageSquareText, titulo: "Mensaje para el cliente", resumen: mensajeAdicionalSena(cfg.message) ? "Condiciones automáticas y mensaje propio" : "Condiciones automáticas" },
  ];
  const tituloVentana = opciones.find((o) => o.id === ventana)?.titulo ?? "";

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
              <div className="text-sm text-white/55">Se descuenta del cobro final; la comisión del profesional se calcula al realizarse el turno.</div>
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
                {ventana === "quien" && (
                  <>
                    <p className="text-sm text-white/60">
                      Activá cada caso y elegí en qué servicios se pide. Un servicio va en un solo caso: los que ya elegiste en otro no aparecen.
                    </p>
                    <RuleBlock
                      title="Todos los clientes"
                      hint="Se pide siempre, sin importar quién reserve."
                      rule={cfg.rules.all}
                      grouped={grouped}
                      takenByOthers={takenBy("all")}
                      onPatch={(patch) => patchRule("all", patch)}
                      onToggleService={(id) => toggleRuleService("all", id)}
                    />
                    <RuleBlock
                      title="Clientes nuevos"
                      hint="Solo en su primer turno."
                      rule={cfg.rules.first}
                      grouped={grouped}
                      takenByOthers={takenBy("first")}
                      onPatch={(patch) => patchRule("first", patch)}
                      onToggleService={(id) => toggleRuleService("first", id)}
                    />
                    <RuleBlock
                      title="Clientes con inasistencias"
                      hint="Si faltaron al menos una vez a un turno."
                      rule={cfg.rules.noshow}
                      grouped={grouped}
                      takenByOthers={takenBy("noshow")}
                      onPatch={(patch) => patchRule("noshow", patch)}
                      onToggleService={(id) => toggleRuleService("noshow", id)}
                    />
                  </>
                )}

                {ventana === "importe" && (
                  <>
                    <div className="grid gap-2">
                      <Choice
                        on={cfg.amount_type === "percent" && cfg.amount_value === 100}
                        onClick={() => { set("amount_type", "percent"); set("amount_value", 100); }}
                        title="Pago total"
                      />
                      <Choice
                        on={cfg.amount_type === "percent" && cfg.amount_value !== 100}
                        onClick={() => { set("amount_type", "percent"); if (cfg.amount_value === 100) set("amount_value", 30); }}
                        title="Porcentaje"
                      />
                      <Choice on={cfg.amount_type === "fixed"} onClick={() => set("amount_type", "fixed")} title="Monto fijo" />
                    </div>
                    {!(cfg.amount_type === "percent" && cfg.amount_value === 100) && (
                      <div className="max-w-[200px]">
                        <Field label={cfg.amount_type === "percent" ? "Porcentaje (%)" : "Monto ($)"}>
                          <input
                            type="number"
                            min={1}
                            value={cfg.amount_value || ""}
                            onChange={(e) => set("amount_value", Number(e.target.value))}
                            className={inputCls}
                          />
                        </Field>
                      </div>
                    )}
                    <p className="text-xs text-white/55">Ejemplo: en un servicio de $25.000 se pediría ${example.toLocaleString("es-AR")}.</p>
                  </>
                )}

                {ventana === "pago" && (
                  <>
                    <div className="text-sm font-semibold">Transferencia bancaria</div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Alias">
                        <input value={t.alias} onChange={(e) => setTransfer({ alias: e.target.value })} className={inputCls} />
                      </Field>
                      <Field label="CBU / CVU">
                        <input value={t.cbu} onChange={(e) => setTransfer({ cbu: e.target.value })} className={inputCls} inputMode="numeric" />
                      </Field>
                      <Field label="Titular">
                        <input value={t.holder} onChange={(e) => setTransfer({ holder: e.target.value })} className={inputCls} />
                      </Field>
                      <Field label="Banco (opcional)">
                        <input value={t.bank} onChange={(e) => setTransfer({ bank: e.target.value })} className={inputCls} />
                      </Field>
                    </div>
                  </>
                )}

                {ventana === "validacion" && (
                  <div className="grid gap-2">
                    <Choice
                      on={cfg.proof_mode === "auto"}
                      onClick={() => set("proof_mode", "auto")}
                      title="Confirmación al recibir el comprobante"
                      hint="El turno se confirma apenas el cliente sube el comprobante. No verifica que el dinero se haya acreditado en tu cuenta."
                    />
                    <Choice
                      on={cfg.proof_mode === "review"}
                      onClick={() => set("proof_mode", "review")}
                      title="Revisión manual"
                      hint="El turno queda pendiente hasta que revises y apruebes el comprobante."
                    />
                  </div>
                )}

                {ventana === "tiempo" && (
                  <>
                    <p className="text-sm text-white/60">Si el cliente no paga a tiempo, el turno puede liberarse.</p>
                    <div className="grid grid-cols-2 gap-2">
                      {HOLD_OPTIONS.map((o) => (
                        <Choice key={o.v} on={cfg.hold_minutes === o.v} onClick={() => set("hold_minutes", o.v)} title={o.l} />
                      ))}
                    </div>
                  </>
                )}

                {ventana === "reparto" && (
                  <>
                    <p className="text-sm text-white/60">
                      Cuando un turno con seña se cancela o el cliente no asiste, la app te pregunta si la retenés o la devolvés. Si la
                      retenés, así se reparte por defecto (podés cambiarlo en cada turno):
                    </p>
                    <div className="grid gap-2">
                      <Choice on={cfg.lost_dist === "local"} onClick={() => set("lost_dist", "local")} title="100% negocio" />
                      <Choice on={cfg.lost_dist === "professional"} onClick={() => set("lost_dist", "professional")} title="100% profesional" />
                      <Choice on={cfg.lost_dist === "split"} onClick={() => set("lost_dist", "split")} title="50% negocio · 50% profesional" />
                      <Choice on={cfg.lost_dist === "custom"} onClick={() => set("lost_dist", "custom")} title="Otro reparto" />
                    </div>
                    {cfg.lost_dist === "custom" && (
                      <div className="max-w-[220px]">
                        <Field label="Para el profesional (%)" hint={`El negocio recibe el ${100 - cfg.lost_prof}%.`}>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={cfg.lost_prof}
                            onChange={(e) => set("lost_prof", Math.min(100, Math.max(0, Number(e.target.value))))}
                            className={inputCls}
                          />
                        </Field>
                      </div>
                    )}
                    <p className="text-xs text-white/55">
                      Si el cliente cancela dentro del plazo de «Cancelar hasta» (Reglas de reservas, arriba en esta misma pantalla), la app te sugiere devolverla.
                    </p>
                  </>
                )}

                {ventana === "mensaje" && (
                  <>
                    <div>
                      <div className="mb-1 text-sm font-semibold">Condiciones (automáticas)</div>
                      <p className="mb-1.5 text-xs text-white/55">Se arman con los plazos de Reglas de reservas, así nunca se contradicen.</p>
                      <p className="whitespace-pre-line rounded-xl bg-white/[0.04] p-3 text-sm text-white/80 ring-1 ring-white/10">
                        {condicionesSena(plazos.minCancel, plazos.minReschedule)}
                      </p>
                    </div>
                    <Field label="Mensaje adicional (opcional)" hint="Solo información propia del negocio; se muestra debajo de las condiciones, que se arman solas.">
                      <textarea
                        value={cfg.message}
                        onChange={(e) => set("message", e.target.value)}
                        rows={4}
                        placeholder="Ej: ¡Muchas gracias! Te esperamos."
                        className={cn(inputCls, "h-auto resize-y py-2.5")}
                      />
                    </Field>
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={cerrarSinGuardar}
                  className="h-12 flex-1 rounded-full bg-white/5 px-4 text-base text-white/70 ring-1 ring-white/10 disabled:opacity-50"
                >
                  Cancelar
                </button>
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
                  {saving ? "Guardando…" : "Guardar"}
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
