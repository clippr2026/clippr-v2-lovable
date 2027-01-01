import * as React from "react";
import { BarraSucursal } from "@/components/branch-selector";
import { whatsappHref } from "@/lib/contacto-valido";
import { createPortal } from "react-dom";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Topbar } from "@/components/topbar";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { useAuth } from "@/hooks/use-auth";
import { AccessDenied, usePermGuard } from "@/hooks/use-perm-guard";
import { fmtAR, pctDelta } from "@/components/dashboard/use-dashboard-data";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useClientsData, type Client } from "@/hooks/use-clients-data";
import { ADVISOR_MONTHS_SELECTABLE, useAdvisorAnalytics, type AdvisorAnalytics } from "@/hooks/use-advisor-analytics";
import type { HealthIndicator } from "@/lib/health-score";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { monthBounds, monthLabel as monthLabelES, shiftMonth } from "@/lib/monthly-performance";
import { MesSelector, RendimientoMensual } from "@/components/advisor/rendimiento-mensual";
import { ClientesPerdidosCard } from "@/components/advisor/clientes-perdidos-card";
import { ResumenAcciones } from "@/components/advisor/diagnostico-cards";
import { RadiografiaSection } from "@/components/advisor/indicadores-destacados";
import { SimuladorPrecios } from "@/components/advisor/simulador-precios-panel";
import { SimuladorDestacado } from "@/components/advisor/simulador-destacado";
import { OcupacionMesCard } from "@/components/advisor/ocupacion-mes-card";
import { MEASURABLE_CHANNELS } from "@/lib/acquisition-channels";
import { AcquisitionChannelIcon } from "@/components/acquisition-channel-icon";
import { DateRangePicker, type DateRange } from "@/components/date-range-picker";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import type {
  Recommendation,
  RecommendationContact,
  RecommendationTone,
  RecommendationPriority,
} from "@/lib/ai-recommendation-engine";
import { Info,
  Brain,
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Sparkles,
  TrendingUp,
  Users,
  DollarSign,
  TrendingDown,
  ChevronDown,
  Gauge,
  ChevronLeft,
  ArrowRight,
  Activity,
  CalendarDays,
  Scissors,
  Gem,
  Package,
  Crown,
  Clock,
  CalendarX,
  Megaphone,
  CircleHelp,
  X,
} from "lucide-react";

export const Route = createFileRoute("/advisor")({
  head: () => ({
    meta: [
      { title: "Asesor IA — Clippr" },
      { name: "description", content: "Análisis inteligente para mejorar el negocio." },
    ],
  }),
  // Accesos guardados a la antigua pestaña Simuladores (?tab=simuladores) abren el Simulador de precios.
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: AdvisorRoute,
});


type InfoModalContent = {
  title: string;
  description: string;
  points: string[];
};

const INFO_CONTENT = {
  health: {
    title: "Salud del negocio",
    description:
      "Resume la salud general del negocio en un puntaje simple de 0 a 100, combinando rentabilidad, clientes, ocupación y oportunidades pendientes.",
    points: [
      "82/100 indica que el negocio está saludable, pero todavía tiene margen para crecer.",
      "El puntaje sube cuando mejora la utilidad, aumentan los clientes, se ocupa mejor la agenda y baja la cantidad de oportunidades perdidas.",
      "Los factores de la derecha muestran qué está empujando el resultado: utilidad, captación de clientes y ocupación.",
      "Las alertas inferiores marcan oportunidades concretas: clientes para recuperar y turnos disponibles sin ocupar.",
      "Este diagnóstico sirve para decidir rápido dónde enfocar acciones comerciales esta semana.",
    ],
  },
  growth: {
    title: "Evolución del negocio",
    description:
      "Mide cómo evolucionó la utilidad del negocio frente al mes anterior — tanto mejoras como caídas.",
    points: [
      "Fórmula: utilidad actual vs utilidad del mes anterior.",
      "Utilidad = facturación - gastos - comisiones.",
      "Clientes, ticket y ocupación explican qué impulsó la evolución.",
    ],
  },
  clients: {
    title: "Clientes nuevos",
    description: "Compara los clientes atendidos este mes contra el mes anterior.",
    points: [
      "Ejemplo: 45 clientes vs 39 clientes.",
      "Sirve para ver si el negocio atrae más movimiento.",
      "No reemplaza la utilidad: solo explica parte del crecimiento.",
    ],
  },
  ticket: {
    title: "Ticket promedio",
    description: "Muestra cuánto gasta en promedio cada cliente.",
    points: [
      "Fórmula: facturación total dividida por clientes atendidos.",
      "Si sube el ticket, podés ganar más sin sumar más turnos.",
      "También ayuda a detectar oportunidades de combos o productos.",
    ],
  },
  occupancy: {
    title: "Ocupación",
    description: "Indica qué porcentaje de horarios disponibles fueron utilizados.",
    points: [
      "Fórmula: horarios ocupados divididos por horarios disponibles.",
      "Una ocupación baja muestra espacios que se pueden llenar.",
      "Una ocupación alta permite pensar en subir precios o sumar equipo.",
    ],
  },
  simuladores: {
    title: "Cómo funcionan los simuladores",
    description:
      "Cada simulador proyecta qué pasaría con tu negocio si tomás una decisión concreta (subir precios, contratar, invertir en publicidad, etc.), antes de que la tomes.",
    points: [
      "Qué analiza: el impacto esperado de la decisión en facturación, utilidad y ocupación, comparado contra seguir como estás hoy.",
      "Qué datos usa: tus servicios, clientes, agenda y horarios.",
      "Cómo calcula: proyecciones con supuestos conservadores — utilidad ~45% sobre facturación y ~55% en productos.",
      "Qué beneficio aporta: te deja comparar escenarios reales de tu propio negocio antes de invertir tiempo o plata en una decisión.",
    ],
  },
} satisfies Record<string, InfoModalContent>;

// Íconos por clave de indicador de la Radiografía del local (los valores
// reales vienen de useAdvisorAnalytics).

const RADAR_STYLES: Record<
  "ok" | "warn" | "alert" | "bad",
  { icon: string; ring: string; text: string; bg: string }
> = {
  ok: {
    icon: "text-emerald-300",
    ring: "border-emerald-400/20 bg-emerald-400/[0.05]",
    text: "text-emerald-200",
    bg: "bg-emerald-400/10",
  },
  warn: {
    icon: "text-amber-300",
    ring: "border-amber-400/20 bg-amber-400/[0.05]",
    text: "text-amber-200",
    bg: "bg-amber-400/10",
  },
  alert: {
    icon: "text-orange-300",
    ring: "border-orange-400/20 bg-orange-400/[0.05]",
    text: "text-orange-200",
    bg: "bg-orange-400/10",
  },
  bad: {
    icon: "text-rose-300",
    ring: "border-rose-400/20 bg-rose-400/[0.05]",
    text: "text-rose-200",
    bg: "bg-rose-400/10",
  },
};

function AdvisorRoute() {
  // El Asesor IA tiene su propio permiso en Equipo (no depende del de Inicio).
  const hasAccess = usePermGuard("asesor_ia");
  const { loading, session } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const vieneDeSimuladores = search.tab === "simuladores";
  const [advisorTab, setAdvisorTab] = React.useState<"acciones" | "analisis">(vieneDeSimuladores ? "acciones" : "analisis");
  // Simulador de precios abierto dentro de Gerente IA (el mes y la sucursal que se miraban se conservan).
  const [verSimulador, setVerSimulador] = React.useState(vieneDeSimuladores);
  // El análisis se inicia una vez por día; las demás veces que se entra, el Asesor abre normal. Mientras no se haga,
  // no se muestran las pestañas.
  const [introDone, setIntroDone] = React.useState(analisisHechoHoy);
  // La pantalla se arma después del primer dibujo: así el toque en la barra marca el ícono en el acto, sin esperar
  // los cálculos del análisis.
  const [pintado, setPintado] = React.useState(false);
  React.useEffect(() => {
    let espera = 0;
    const cuadro = requestAnimationFrame(() => {
      espera = window.setTimeout(() => setPintado(true), 0);
    });
    return () => {
      cancelAnimationFrame(cuadro);
      window.clearTimeout(espera);
    };
  }, []);
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  if (!hasAccess) return <AccessDenied />;

  if (loading || !session) {
    return (
      <div className="min-h-screen grid place-items-center bg-background">
        <ClipprLoader size="screen" delayMs={130} />
      </div>
    );
  }

  return (
    <AppShell>
      {/* adv-detalle: fondos sólidos y bordes suaves en todo el Asesor, sin resplandores ni degradados. */}
      <div className="app-premium-shell adv-detalle">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <Topbar title="Asesor IA" subtitle="Estado y crecimiento de tu negocio" />
          {introDone && (
            // Dos pestañas del mismo ancho, centradas. Sin efectos de hover ni desplazamientos: en el celular el primer
            // toque se gastaba en el "hover" y hacía falta tocar dos veces.
            <div className="flex w-full justify-center">
              <div
                role="tablist"
                className="cj-menu grid w-full max-w-sm grid-cols-2 gap-1.5 rounded-full p-1.5"
              >
                {(
                  [
                    { key: "analisis", icon: BarChart2, label: "Análisis" },
                    { key: "acciones", icon: Brain, label: "Diagnóstico" },
                  ] as const
                ).map((t) => {
                  const active = advisorTab === t.key;
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setAdvisorTab(t.key);
                        setVerSimulador(false);
                      }}
                      aria-pressed={active}
                      className="cj-chip flex h-11 touch-manipulation items-center justify-center gap-2 rounded-full! text-sm!"
                    >
                      <Icon className="h-4 w-4" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {/* Adentro del Asesor (no en la pantalla de inicio). */}
        {introDone && <BarraSucursal className="mt-3" />}

        {!pintado ? (
          <div className="grid min-h-[50vh] place-items-center">
            <ClipprLoader size="screen" delayMs={130} />
          </div>
        ) : (
          <AdvisorContent
            advisorTab={advisorTab}
            setAdvisorTab={setAdvisorTab}
            introDone={introDone}
            setIntroDone={setIntroDone}
            verSimulador={verSimulador}
            setVerSimulador={setVerSimulador}
          />
        )}
      </div>
    </AppShell>
  );
}

function AdvisorContent({
  advisorTab,
  setAdvisorTab,
  introDone,
  setIntroDone,
  verSimulador,
  setVerSimulador,
}: {
  advisorTab: "acciones" | "analisis";
  setAdvisorTab: (t: "acciones" | "analisis") => void;
  verSimulador: boolean;
  setVerSimulador: (v: boolean) => void;
  introDone: boolean;
  setIntroDone: (v: boolean) => void;
}) {
  const { businessId, activeBranchId } = useAuth();
  const [iniciado, setIniciado] = React.useState(false);
  // El simulador abierto desde las recomendaciones de Análisis vuelve a Análisis al cerrarlo.
  const [volverAAnalisis, setVolverAAnalisis] = React.useState(false);
  const finishIntro = React.useCallback(() => {
    guardarAnalisisHoy();
    setIntroDone(true);
  }, [setIntroDone]);
  const [infoModal, setInfoModal] = React.useState<InfoModalContent | null>(null);
  // Mes elegido en Evolución del negocio: manda sobre las tres tarjetas grandes (Evolución,
  // Salud del negocio y Radiografía del local) — al cambiarlo cambian todos sus datos.
  const currentMonthKey = cajaDateKeyBA().slice(0, 7);
  const [selectedMonthKey, setSelectedMonthKey] = React.useState(currentMonthKey);
  const analytics = useAdvisorAnalytics(businessId, selectedMonthKey);
  // Si falla la carga, se salta la presentación y se muestran las pestañas con el aviso de error.
  React.useEffect(() => {
    if (analytics.entry.error) setIntroDone(true);
  }, [analytics.entry.error, setIntroDone]);
  const healthHeadline =
    analytics.health == null
      ? "Sin datos suficientes"
      : analytics.health >= 80
        ? "Excelente"
        : analytics.health >= 65
          ? "Muy bien"
          : analytics.health >= 50
            ? "Aceptable"
            : "Necesita atención";
  // Sin animación de conteo: redibujaba toda la pantalla en cada cuadro y la dejaba trabada al abrir.
  const animatedHealth = Math.round(analytics.health ?? 0);

  // La primera vez de cada día se pide "Iniciar análisis" y corre la presentación; después abre normal. Si la carga
  // falla, se pasa directo al aviso con Reintentar.
  if (!introDone && !analytics.entry.error && !iniciado) {
    return <AdvisorInicio onStart={() => setIniciado(true)} />;
  }
  if (!introDone && !analytics.entry.error) {
    return (
      <AdvisorIntro
        loaded={{
          ventas: analytics.entry.ventas === "ready",
          clientes: analytics.entry.clientes === "ready",
          turnos: analytics.entry.turnos === "ready",
        }}
        onDone={finishIntro}
      />
    );
  }

  return (
    <div className="space-y-5 sm:space-y-7 max-w-5xl mx-auto w-full">
      {/* Un solo selector de mes para Análisis y Gerente IA (el simulador no depende del mes). */}
      {!(advisorTab === "acciones" && verSimulador) && (
        <MesSelector
          monthKey={selectedMonthKey}
          onMonthKeyChange={setSelectedMonthKey}
          minMonthKey={shiftMonth(currentMonthKey, -(ADVISOR_MONTHS_SELECTABLE - 1))}
        />
      )}
      {advisorTab === "acciones" && verSimulador && (
        <SimuladorPrecios
          businessId={businessId}
          branchId={activeBranchId}
          onBack={() => {
            setVerSimulador(false);
            if (volverAAnalisis) setAdvisorTab("analisis");
            setVolverAAnalisis(false);
          }}
        />
      )}

      {advisorTab === "acciones" && !verSimulador && (
        <GrowthManagerTab
          onOpenSimulador={() => {
            setVolverAAnalisis(false);
            setVerSimulador(true);
          }}
          analytics={analytics}
          businessId={businessId}
          selectedMonthKey={selectedMonthKey}
          onMonthKeyChange={setSelectedMonthKey}
          minMonthKey={shiftMonth(currentMonthKey, -(ADVISOR_MONTHS_SELECTABLE - 1))}
          animatedHealth={animatedHealth}
          healthHeadline={healthHeadline}
        />
      )}

      {advisorTab === "analisis" && (
        <>
          <AdvisorEntryNotice analytics={analytics} />
          {/* ── EVOLUCIÓN DEL NEGOCIO ─────────────────────────────── */}
          {/* Mismo fix que Salud del negocio: overflow-hidden contiene el
              glow decorativo (-inset-x-6) para que no fuerce scroll
              horizontal en toda la página. */}
          {/* Margen abajo: lo último puede quedar por encima de la burbuja de Clippi. */}
          <div className="pb-16 lg:pb-0">
            <h2 className="cj-texto px-0.5 text-2xl font-bold tracking-tight">Resumen del negocio</h2>
            <RendimientoMensual
              monthKey={selectedMonthKey}
              ocupacion={analytics.current?.hasData ? analytics.current.ocupacion : null}
              ocupacionAnterior={analytics.previous?.hasData ? analytics.previous.ocupacion : null}
              ocupacionCargando={analytics.loading}
              resumen={
                analytics.entry.error ? null : (
                  <ResumenAcciones
                    cargando={analytics.loading}
                    businessId={businessId}
                    monthKey={selectedMonthKey}
                    nuevos={analytics.nuevos}
                    ocupacion={analytics.current?.hasData ? analytics.current.ocupacion : null}
                    diasHabituales={analytics.diasHabituales}
                    anterior={analytics.previous?.hasData ? analytics.previous.ocupacion : null}
                    vsLabel={analytics.vsLabel}
                    hoy={cajaDateKeyBA()}
                    onSimular={() => {
                      setVolverAAnalisis(true);
                      setAdvisorTab("acciones");
                      setVerSimulador(true);
                    }}
                  />
                )
              }
            />
          </div>
          {/* /Evolución */}


          {/* /Historial */}

          {infoModal ? <InfoModal content={infoModal} onClose={() => setInfoModal(null)} /> : null}
        </>
      )}
    </div>
  );
}

// El análisis se inicia una vez por día (día de Buenos Aires); el resto de las entradas abren normal.
const ANALISIS_DIA_KEY = "clippr_advisor_analisis_dia";
function analisisHechoHoy(): boolean {
  try {
    return localStorage.getItem(ANALISIS_DIA_KEY) === cajaDateKeyBA();
  } catch {
    return false;
  }
}
function guardarAnalisisHoy() {
  try {
    localStorage.setItem(ANALISIS_DIA_KEY, cajaDateKeyBA());
  } catch {
    /* sin almacenamiento: se vuelve a pedir */
  }
}

// Pantalla de inicio del Asesor IA.
function AdvisorInicio({ onStart }: { onStart: () => void }) {
  return (
    <div className="relative flex min-h-[calc(100svh-164px-env(safe-area-inset-bottom))] items-center justify-center px-1 py-3 sm:min-h-[68vh]">
      <div className="cj-tarjeta w-full max-w-md p-6 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-violet-500/15">
          <Brain className="cj-violeta h-8 w-8" />
        </div>
        <h1 className="cj-texto mt-4 font-display text-2xl font-bold tracking-tight">Asesor IA</h1>
        <p className="cj-suave mx-auto mt-2 max-w-xs text-sm leading-relaxed">
          Descubrí cómo está tu negocio, identificá oportunidades y tomá mejores decisiones.
        </p>
        <button
          type="button"
          onClick={onStart}
          className="fg-principal mt-6 inline-flex h-12 w-full items-center justify-center rounded-full text-base font-bold transition active:scale-[0.99]"
        >
          Iniciar análisis
        </button>
      </div>
    </div>
  );
}

// Presentación al entrar al Asesor IA. El porcentaje es el avance real: cada paso se tilda cuando llegan sus datos
// (ventas y agenda llegan juntas) y el diagnóstico, cuando están todos. No avanza solo.
function AdvisorIntro({
  loaded,
  onDone,
}: {
  loaded: { ventas: boolean; clientes: boolean; turnos: boolean };
  onDone: () => void;
}) {
  const pasos = [
    { label: "Analizando ventas", icon: BarChart2, ok: loaded.ventas },
    { label: "Analizando clientes", icon: Users, ok: loaded.clientes },
    { label: "Analizando agenda", icon: CalendarDays, ok: loaded.turnos },
    { label: "Preparando tu diagnóstico", icon: Brain, ok: loaded.ventas && loaded.clientes && loaded.turnos },
  ];
  const pct = Math.round((pasos.filter((p) => p.ok).length / pasos.length) * 100);
  const terminado = pct >= 100;

  React.useEffect(() => {
    if (!terminado) return;
    // Un instante para ver el 100% antes de mostrar el resultado.
    const id = window.setTimeout(onDone, 700);
    return () => window.clearTimeout(id);
  }, [terminado, onDone]);

  return (
    <div className="relative flex min-h-[calc(100svh-164px-env(safe-area-inset-bottom))] items-center justify-center px-1 py-3 sm:min-h-[68vh]">
      <div className="cj-tarjeta w-full max-w-md p-5 sm:p-6">
        <div className="flex flex-col items-center text-center">
          <Brain className="cj-violeta h-10 w-10 animate-pulse" />
          <h2 className="cj-texto mt-3 font-display text-xl font-bold tracking-tight sm:text-2xl">Analizando tu negocio</h2>
          <p className="cj-suave mt-1 text-sm">Preparando tu diagnóstico…</p>
        </div>

        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="cj-suave">Progreso</span>
            <span className="cj-texto font-bold tabular-nums">{pct}%</span>
          </div>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-violet-500/15">
            <div className="h-full rounded-full bg-violet-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <ul className="mt-4 space-y-3.5">
          {pasos.map((item, i) => {
            const Icon = item.icon;
            // El diagnóstico recién empieza cuando están los tres anteriores.
            const enCurso = !item.ok && (i < pasos.length - 1 || pasos.slice(0, -1).every((p) => p.ok));
            return (
              <li key={item.label} className={cn("flex items-center gap-3", !item.ok && !enCurso && "opacity-55")}>
                <Icon className="cj-violeta h-5 w-5 shrink-0" />
                <span className={cn("flex-1 text-sm font-semibold", item.ok ? "cj-texto" : "cj-suave")}>{item.label}</span>
                {item.ok ? (
                  <CheckCircle2 className="cj-verde h-5 w-5" />
                ) : enCurso ? (
                  <Loader2 className="cj-violeta h-5 w-5 animate-spin" />
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

// Avisos de la entrada al Asesor IA, una vez terminada la carga: error (con Reintentar) o sucursal sin movimientos.
function AdvisorEntryNotice({ analytics }: { analytics: AdvisorAnalytics }) {
  const { entry } = analytics;
  const marco = "relative overflow-hidden rounded-[22px] border p-4 sm:p-5 animate-in fade-in slide-in-from-bottom-1 duration-300";
  if (entry.error) {
    return (
      <div className={cn(marco, "border-rose-400/30 bg-rose-400/[0.07]")}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-300" />
            <p className="text-sm font-semibold text-rose-100">No pude cargar el análisis</p>
          </div>
          <button
            type="button"
            onClick={entry.retry}
            className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white ring-1 ring-white/15 hover:bg-white/15"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }
  if (entry.emptyBranch) {
    return (
      <div className={cn(marco, "border-white/12 bg-white/[0.035]")}>
        <div className="flex items-center gap-3">
          <Brain className="h-5 w-5 shrink-0 text-white/50" />
          <p className="text-sm font-semibold text-white/80">Todavía no tengo movimientos para analizar en esta sucursal</p>
        </div>
      </div>
    );
  }
  return null;
}

function getTodayKey() {
  const date = new Date();
  return date.toISOString().slice(0, 10);
}


function GlassCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "glass rounded-3xl bg-white/[0.025] ring-1 ring-white/[0.08] shadow-[0_18px_70px_-45px_rgba(99,102,241,0.65)]",
        className,
      )}
    >
      {children}
    </div>
  );
}



function InfoModal({ content, onClose }: { content: InfoModalContent; onClose: () => void }) {
  const readablePoints = content.points.map((point) => {
    const [lead, ...rest] = point.split(":");
    const hasLead = rest.length > 0 && lead.length < 72;
    return {
      lead: hasLead ? lead : null,
      text: hasLead ? rest.join(":").trim() : point,
    };
  });

  // Bloquea el scroll de fondo mientras el modal está montado y restaura
  // exactamente el scrollY al desmontar (se abre/cierra vía render
  // condicional, así que el mount/unmount de este componente coincide
  // siempre con abrir/cerrar el modal).
  useBodyScrollLock(true);

  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [content]);

  // Botón/gesto de "volver" del teléfono: al abrir el modal se agrega una
  // entrada extra al historial; si el usuario vuelve con el botón físico o
  // el gesto del navegador, ese popstate cierra el modal en vez de navegar
  // fuera de Asesor IA. Si se cierra con la X o tocando afuera, se
  // consume esa misma entrada con history.back() para no dejarla colgada
  // (evita que un "volver" posterior, ya con el modal cerrado, quede
  // pisando una entrada vacía).
  const closedByBackRef = React.useRef(false);
  React.useEffect(() => {
    window.history.pushState({ clipprInfoModal: true }, "");
    const handlePopState = () => {
      closedByBackRef.current = true;
      onClose();
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (!closedByBackRef.current) window.history.back();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Portal a document.body: el árbol de la página vive dentro de
  // `<div className="relative z-10">` en AppShell — como ese div SÍ tiene
  // position:relative + z-index propio, crea su propio contexto de
  // apilamiento en la raíz del documento, y ese contexto completo (con
  // z-10) queda por DEBAJO del header/bottom-nav mobile de AppSidebar
  // (z-40, ambos fixed/sticky, hermanos de <main> a nivel raíz). Ningún
  // z-index interno de este modal podía "escapar" ese contexto — por más
  // alto que fuera, seguía compitiendo puertas adentro de un contenedor
  // que ya perdía contra el header/nav. Por eso la X y el final del
  // contenido quedaban tapados por la barra inferior pase lo que pase.
  // Con createPortal a document.body el modal sale de ese árbol por
  // completo y su z-index sí compite en la raíz del documento.
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/70 px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] backdrop-blur-md sm:items-center"
      onClick={onClose}
    >
      <div
        // El overlay ya reserva max(1rem, safe-area) arriba y abajo con su
        // propio padding (pt-/pb- de la clase de afuera) — este cálculo
        // espeja exactamente esa misma reserva para no restarla dos veces
        // (lo que dejaría la tarjeta más baja de lo necesario).
        className="relative flex max-h-[calc(100dvh-max(1rem,env(safe-area-inset-top,0px))-max(1rem,env(safe-area-inset-bottom,0px)))] w-full max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/12 bg-[#080713]/96 shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_38px_130px_-58px_rgba(124,58,237,0.95)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-violet-400/16 [-webkit-mask-image:radial-gradient(closest-side,#000,transparent)] [mask-image:radial-gradient(closest-side,#000,transparent)]" />
        <div className="pointer-events-none absolute -left-24 bottom-0 h-56 w-56 rounded-full bg-emerald-400/12 [-webkit-mask-image:radial-gradient(closest-side,#000,transparent)] [mask-image:radial-gradient(closest-side,#000,transparent)]" />
        {/* Solo esta barra chica (título + X) queda fija — el resto,
            incluida la descripción, es parte del mismo scroll interno de
            abajo. Antes el título Y la descripción completa vivían en el
            header fijo, lo que en mobile podía ocupar media pantalla de
            contenido estático. */}
        <div className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <h2 className="min-w-0 truncate font-display text-base font-bold tracking-tight text-white">
            {content.title}
          </h2>
          {/* size-11 = 44×44px: área táctil mínima recomendada en iOS. */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-white/60 transition hover:bg-white/[0.10] hover:text-white active:bg-white/[0.14]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* pb grande con safe-area propio (120px + safe-area, no unos
            pocos px): el padding-bottom chico no alcanzaba para que el
            último bloque (la tarjeta roja) quedara totalmente visible al
            llegar al final del scroll en iPhone — entre el home indicator
            y la barra de Safari le comen espacio real al final del scroll
            interno aunque el overlay de afuera ya tenga su propio padding
            de safe-area. overscroll-contain: el scroll de este contenedor
            nunca se lo pasa al fondo (además del bloqueo de body ya
            aplicado con useBodyScrollLock). */}
        <div
          ref={scrollRef}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-[calc(120px+env(safe-area-inset-bottom,0px))] pt-5"
        >
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/25 bg-violet-300/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-violet-200">
              <CircleHelp className="h-3.5 w-3.5" />
              Cómo funciona
            </div>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/62">
              {content.description}
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-emerald-300/18 bg-emerald-300/[0.055] p-4">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-300">
                  Qué analiza
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Datos reales del negocio, clientes, agenda, ventas y evolución del período.
                </p>
              </div>
              <div className="rounded-2xl border border-sky-300/18 bg-sky-300/[0.055] p-4">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-300">
                  Cómo lo calcula
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Compara resultados actuales contra períodos anteriores y detecta cambios relevantes.
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/18 bg-violet-300/[0.055] p-4">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-300">
                  Para qué sirve
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Ayuda a decidir rápido dónde enfocar acciones para mejorar el negocio.
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                <Brain className="h-4 w-4 text-violet-300" />
                Lectura simple
              </div>
              <div className="space-y-2.5">
                {readablePoints.map((point, index) => (
                  <div
                    key={`${point.text}-${index}`}
                    className="flex gap-3 rounded-xl border border-white/[0.07] bg-black/18 p-3 text-sm leading-relaxed text-white/72"
                  >
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/[0.07] text-[11px] font-bold text-white/70">
                      {index + 1}
                    </span>
                    <span>
                      {point.lead ? (
                        <>
                          <span className="font-semibold text-white">{point.lead}:</span>{" "}
                          {point.text}
                        </>
                      ) : (
                        point.text
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-300/15 bg-emerald-300/[0.045] px-3 py-2 text-xs leading-relaxed text-emerald-100/80">
                <span className="font-bold text-emerald-300">Verde:</span> va bien o mejora.
              </div>
              <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.045] px-3 py-2 text-xs leading-relaxed text-amber-100/80">
                <span className="font-bold text-amber-300">Naranja:</span> requiere atención.
              </div>
              <div className="rounded-xl border border-rose-300/15 bg-rose-300/[0.045] px-3 py-2 text-xs leading-relaxed text-rose-100/80">
                <span className="font-bold text-rose-300">Rojo:</span> puede estar costando plata.
              </div>
            </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── SIMULADOR DE PRECIOS ────────────────────────────────────────────────────

type SimuladorProps = {
  servicios: number;
  facturacion: number;
  ticket: number;
  clientes: number;
  ocupacion: number;
  businessId?: string | null;
};

type IARecomendacion = {
  nivel: "recomendado" | "evaluar" | "no_recomendado" | "progresivo" | "alto_riesgo";
  resumen: string;
  score: number;
  confianza: number;
  factores: { label: string; value: number; estado: "positivo" | "neutral" | "riesgo" }[];
  razones: string[];
  sugerencia: string;
};

type ProfSimResult = {
  nivel: "recomendado" | "evaluar" | "no_recomendado";
  resumen: string;
  facturacionPotencial: number;
  explicacionFacturacion: string;
};

const PRIORITY_META: Record<
  RecommendationPriority,
  { label: string; emoji: string; chip: string }
> = {
  alta: { label: "Alta", emoji: "🔥", chip: "bg-rose-500/15 text-rose-200 ring-rose-400/35" },
  media: { label: "Media", emoji: "🟡", chip: "bg-amber-400/15 text-amber-100 ring-amber-300/30" },
  baja: {
    label: "Baja",
    emoji: "🟢",
    chip: "bg-emerald-400/15 text-emerald-100 ring-emerald-300/30",
  },
};









// ─────────────────────── Salud del negocio (Gerente IA) ───────────────────────
const ICONO_INDICADOR = { rentabilidad: TrendingUp, retencion: Users, ocupacion: Gauge } as const;

const tonoPuntos = (ratio: number) =>
  ratio >= 0.7 ? { texto: "cj-verde", barra: "bg-emerald-400" } : ratio >= 0.4 ? { texto: "cj-amarillo", barra: "bg-amber-400" } : { texto: "cj-rojo", barra: "bg-rose-400" };

/** Un pulso de 1,6 s y 5 s de pausa; cada ícono late un rato después que el anterior. Mismos tiempos que `.info-pulso`. */
const CICLO_PULSO = 6600;
const ESCALON_PULSO = 700;

function IndicadorSalud({ ind, orden, inicio }: { ind: HealthIndicator; orden: number; inicio: number }) {
  const [open, setOpen] = React.useState(false);
  // Al cerrar el detalle espera su próximo turno, así los íconos nunca quedan latiendo a la vez.
  const espera = React.useMemo(() => {
    if (open) return 0;
    const turno = inicio + orden * ESCALON_PULSO;
    const ahora = performance.now();
    return Math.round(turno + Math.max(0, Math.ceil((ahora - turno) / CICLO_PULSO)) * CICLO_PULSO - ahora);
  }, [open, inicio, orden]);
  const ratio = ind.pts != null ? ind.pts / ind.max : 0;
  const tono = tonoPuntos(ratio);
  const Icon = ICONO_INDICADOR[ind.key];
  return (
    <div className="cj-linea border-t">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full touch-manipulation items-start gap-3 py-2.5 text-left">
        <Icon className="cj-violeta mt-0.5 size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="cj-texto text-[15px] font-semibold">{ind.label}</span>
            <span className={cn("shrink-0 whitespace-nowrap text-sm font-bold tabular-nums", ind.pts != null ? tono.texto : "cj-suave")}>
              {ind.pts ?? "—"} / {ind.max}
            </span>
          </span>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-violet-500/15">
            {ind.pts != null && <span className={cn("block h-full rounded-full", tono.barra)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />}
          </span>
          <span className="cj-suave mt-1 block text-[13px] leading-snug">
            {ind.valueText}
            {ind.state !== "calculado" && <b className="cj-amarillo"> · {ind.state === "parcial" ? "Parcial" : "Datos insuficientes"}</b>}
          </span>
        </span>
        {/* Avisa que hay una explicación: el pulso se detiene al abrirla. */}
        <span aria-hidden className={cn("cj-violeta relative -mr-1.5 mt-0.5 size-5 shrink-0", !open && "info-pulso")} style={{ "--espera": `${espera}ms` } as React.CSSProperties}>
          <Info className="size-5" />
        </span>
        <ChevronDown className={cn("cj-suave mt-0.5 size-5 shrink-0 transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      <div inert={!open} className={cn("grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none", open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0")}>
        <div className="min-h-0 overflow-hidden">
          <div className="cj-suave space-y-2 pb-3 pl-8 text-sm leading-relaxed">
            {ind.datos.length > 0 && (
              <div>
                <b className="cj-texto">Datos que se usaron:</b>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {ind.datos.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            <p>
              <b className="cj-texto">Puntos obtenidos:</b>{" "}
              {ind.pts != null ? `${ind.pts} de ${ind.max}${ind.evaluable < ind.max ? ` (se pudieron evaluar ${ind.evaluable})` : ""}` : "todavía no se puede evaluar"}
            </p>
            <p>
              <b className="cj-texto">Máximo:</b> {ind.escala}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function SaludSection({
  analytics,
  animatedHealth,
  healthHeadline,
}: {
  analytics: AdvisorAnalytics;
  animatedHealth: number;
  healthHeadline: string;
}) {
  const [inicioPulso] = React.useState(() => performance.now() + 900);
  const score = analytics.healthScore;
  const tono = analytics.health == null ? "cj-suave" : analytics.health >= 65 ? "cj-verde" : analytics.health >= 50 ? "cj-amarillo" : "cj-rojo";
  const largo = 2 * Math.PI * 84;
  return (
    <section className="cj-tarjeta px-4 pt-4">
      <h2 className="cj-texto text-lg font-bold">Salud del negocio</h2>
      {analytics.analysisNote && <p className="cj-amarillo mt-1 text-[13px] leading-snug">{analytics.analysisNote}</p>}
      <div className="flex items-center justify-center gap-5 py-2.5">
        <div className="relative grid shrink-0 place-items-center">
          <svg width="96" height="96" viewBox="0 0 200 200" className="-rotate-90">
            <circle cx="100" cy="100" r="84" fill="none" stroke="rgba(139,92,246,0.15)" strokeWidth="16" />
            <circle cx="100" cy="100" r="84" fill="none" stroke="currentColor" strokeWidth="16" strokeLinecap="round" strokeDasharray={largo} strokeDashoffset={largo * (1 - animatedHealth / 100)} className={tono} />
          </svg>
          <div className="absolute flex flex-col items-center">
            <span className={cn("font-display text-3xl font-semibold leading-none tabular-nums", tono)}>{score?.total == null ? "—" : Math.round(score.total)}</span>
            <span className="cj-suave mt-0.5 text-[11px]">de {score?.partial ? score.available : 100}</span>
          </div>
        </div>
        <div className="min-w-0">
          <div className={cn("text-xl font-semibold leading-tight", tono)}>{healthHeadline}</div>
          {score?.partial && <p className="cj-amarillo mt-1 text-[13px] leading-snug">Resultado parcial: se pudieron evaluar {score.available} de 100 puntos</p>}
          {score?.requiereAtencion && <p className="cj-rojo mt-1 text-[13px] font-semibold">Requiere atención</p>}
        </div>
      </div>
      <h3 className="cj-texto pb-1 text-[15px] font-bold">Indicadores de salud</h3>
      {score ? (
        score.indicators.map((ind, i) => <IndicadorSalud key={ind.key} ind={ind} orden={i} inicio={inicioPulso} />)
      ) : (
        <p className="cj-suave pb-4 text-sm">Todavía no hay datos para calcular la salud del negocio.</p>
      )}
    </section>
  );
}

type GrowthManagerTabProps = {
  onOpenSimulador: () => void;
  analytics: AdvisorAnalytics;
  businessId: string | null | undefined;
  selectedMonthKey: string;
  onMonthKeyChange: (k: string) => void;
  minMonthKey: string;
  animatedHealth: number;
  healthHeadline: string;
};

function GrowthManagerTab({ onOpenSimulador, analytics, businessId, selectedMonthKey, onMonthKeyChange, minMonthKey, animatedHealth, healthHeadline }: GrowthManagerTabProps) {
  // Diagnóstico: salud + radar arriba; clientes para recuperar y radiografía del equipo al final. Nada se repite con Análisis.
  const diagnostico = (
    <>
      <SaludSection
        analytics={analytics}
        animatedHealth={animatedHealth}
        healthHeadline={healthHeadline}
      />
    </>
  );
  const ocupacion = analytics.current?.hasData ? analytics.current.ocupacion : null;
  const detalleFinal = (
    <>
      <RadiografiaSection monthKey={selectedMonthKey} horarios={analytics.radiografia} diasHabituales={analytics.diasHabituales} />
      <OcupacionMesCard
        ocupacion={ocupacion}
        anterior={analytics.previous?.hasData ? analytics.previous.ocupacion : null}
        monthKey={selectedMonthKey}
        hoy={cajaDateKeyBA()}
        diasHabituales={analytics.diasHabituales}
      />
      <ClientesPerdidosCard
        businessId={businessId}
        monthKey={selectedMonthKey}
        ticket={analytics.current?.ticket ?? null}
      />
    </>
  );

  if (analytics.loading) {
    return (
      <div className="grid place-items-center py-24">
        <ClipprLoader size="screen" delayMs={130} />
      </div>
    );
  }

  return (
    // La barra inferior ya tiene su lugar en el marco de la app; este margen es solo para que Clippi no tape el final.
    <div className="mt-5 space-y-5 pb-12 lg:pb-0">
      {diagnostico}
      {detalleFinal}

      <SimuladorDestacado onOpen={onOpenSimulador} />
    </div>
  );
}
