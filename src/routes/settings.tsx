import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import React from "react";
import { useAuth } from "@/hooks/use-auth";
import { AppShell } from "@/components/app-shell";
import { usaClippi } from "@/components/clippi/clippi-assistant";
import { abrirClippi, leerBurbuja } from "@/lib/clippi-burbuja";
import { Topbar } from "@/components/topbar";
import {
  Check,
  MapPin,
  Phone,
  Globe,
  X,
  FileText,
  Image as ImageIcon,
  Building2,
  Upload,
  Copy,
  Timer,
  CalendarDays,
  AlarmClock,
  Plus,
  Trash2,
  ChevronDown,
  Mail,
  Instagram,
  GripVertical,
  Zap,
  CreditCard,
  Rocket,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  User as UserIcon,
  Store,
  Cloud,
  RefreshCw,
  Headphones,
  Lock,
  Users,
  UserPlus,
  CheckCircle2,
  XCircle,
  Star,
  ShieldCheck,
  Moon,
  Sun,
  Loader2,
  Percent,
  Banknote,
  Briefcase,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ServiceImage } from "@/components/ui/service-image";
import { SpecialHoursEditor } from "@/components/settings/special-hours-editor";
import type {
  SpecialDateMap,
  EmployeeSpecialDateMap,
} from "@/components/agenda/use-agenda-data";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { BrandingSection } from "@/components/settings/branding-section";
import { ResenasSection } from "@/components/settings/resenas-section";
import { EquipoSection } from "@/components/settings/equipo-section";
import { BolsaSection } from "@/components/settings/bolsa-section";
import { SucursalesSection } from "@/components/settings/sucursales-section";
import { ReglasTardanzaSection } from "@/components/settings/reglas-tardanza-section";
import { ServiciosSection, CatalogoSection } from "@/components/settings/price-catalog-section";
import { PromotionsSection } from "@/components/settings/promotions-section";
import { SenasSection } from "@/components/settings/senas-section";
import { CuentaSection } from "@/components/settings/cuenta-section";
import { SeguridadSection } from "@/components/settings/seguridad-section";
import { PlanSection } from "@/components/settings/plan-section";
import {
  SectionCard,
  reportSaveStatus,
  getUnsavedGuard,
  processImage,
  Toggle,
  ConfirmDialog,
  Field,
  inputCls,
  normalizePublicBooleanMap,
  getPublicVisibility,
  type PriceRow,
} from "@/components/settings/shared";



type SectionId =
  | "branding"
  | "resenas"
  | "landing"
  | "horarios"
  | "equipo"
  | "bolsa"
  | "servicios"
  | "catalogo"
  | "promociones"
  | "senas"
  | "sucursales"
  | "tardanza"
  | "cuenta"
  | "plan"
  | "seguridad";

type NavItem = {
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tint: string;
  glow: string;
};

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: "General",
    items: [
      {
        id: "branding",
        label: "Página de reservas",
        icon: Globe,
        tint: "text-white",
        glow: "from-[oklch(0.7_0.25_300/0.25)] to-[oklch(0.55_0.27_285/0.05)]",
      },
      {
        id: "resenas",
        label: "Reseñas y reputación",
        icon: Star,
        tint: "text-[oklch(0.85_0.17_85)]",
        glow: "from-[oklch(0.85_0.17_85/0.25)] to-[oklch(0.75_0.18_70/0.05)]",
      },
    ],
  },
  {
    label: "Operaciones",
    items: [
      {
        id: "servicios",
        label: "Servicios",
        icon: Zap,
        tint: "text-[oklch(0.85_0.18_160)]",
        glow: "from-[oklch(0.85_0.18_160/0.25)] to-[oklch(0.7_0.2_170/0.05)]",
      },
      {
        id: "catalogo",
        label: "Catálogo",
        icon: Store,
        tint: "text-[oklch(0.82_0.14_75)]",
        glow: "from-[oklch(0.82_0.14_75/0.25)] to-[oklch(0.78_0.17_55/0.05)]",
      },
      {
        id: "equipo",
        label: "Equipo",
        icon: Users,
        tint: "text-[oklch(0.82_0.16_200)]",
        glow: "from-[oklch(0.82_0.16_200/0.25)] to-[oklch(0.7_0.2_220/0.05)]",
      },
      {
        id: "bolsa",
        label: "Bolsa de trabajo",
        icon: Briefcase,
        tint: "text-[oklch(0.8_0.16_300)]",
        glow: "from-[oklch(0.8_0.16_300/0.25)] to-[oklch(0.68_0.2_290/0.05)]",
      },
      {
        id: "senas",
        label: "Reservas",
        icon: Banknote,
        tint: "text-[oklch(0.85_0.17_140)]",
        glow: "from-[oklch(0.85_0.17_140/0.25)] to-[oklch(0.72_0.19_150/0.05)]",
      },
    ],
  },
  {
    label: "Sistema",
    items: [
      {
        id: "sucursales" as const,
        label: "Sucursales",
        icon: Building2,
        tint: "text-[oklch(0.8_0.14_240)]",
        glow: "from-[oklch(0.8_0.14_240/0.25)] to-[oklch(0.68_0.18_255/0.05)]",
      },
      {
        id: "tardanza" as const,
        label: "Reglas de tardanza",
        icon: AlarmClock,
        tint: "text-[oklch(0.78_0.18_50)]",
        glow: "from-[oklch(0.78_0.18_50/0.25)] to-[oklch(0.7_0.2_30/0.05)]",
      },
      {
        id: "cuenta" as const,
        label: "Cuenta",
        icon: CreditCard,
        tint: "text-[oklch(0.82_0.16_210)]",
        glow: "from-[oklch(0.82_0.16_210/0.25)] to-[oklch(0.68_0.20_230/0.05)]",
      },
      {
        id: "seguridad" as const,
        label: "Seguridad",
        icon: Lock,
        tint: "text-[oklch(0.75_0.18_25)]",
        glow: "from-[oklch(0.75_0.18_25/0.25)] to-[oklch(0.65_0.2_10/0.05)]",
      },
    ],
  },
];

// ─────────── shared bits ───────────


// ─────────── Indicador de guardado discreto ───────────
// Reemplaza los toasts de "Guardado" para autoguardados. Cada guardado en
// segundo plano dispara este evento en vez de toast.success/toast.error;
// SaveStatusIndicator (montado una sola vez en SettingsPage) lo escucha y
// muestra "Guardando…" / "Guardado" abajo a la derecha, desapareciendo solo.

function SaveStatusIndicator() {
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        { status?: "saving" | "saved" } | undefined;
      if (!detail?.status) return;
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setStatus(detail.status);
      if (detail.status === "saved") {
        hideTimerRef.current = window.setTimeout(() => setStatus("idle"), 1600);
      }
    };
    window.addEventListener("clippr:save-status", handler);
    return () => {
      window.removeEventListener("clippr:save-status", handler);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (status === "idle") return null;

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-xs text-white/80 ring-1 ring-white/10 backdrop-blur-sm animate-fade-up">
      {status === "saving" ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Guardando…
        </>
      ) : (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          Guardado
        </>
      )}
    </div>
  );
}



function SettingsPage() {
  const [active, setActive] = useState<SectionId>("branding");
  const sectionRef = useRef<HTMLElement>(null);
  // Evita el scroll automático en el montaje inicial de la página — solo
  // debe dispararse cuando el usuario elige una sección desde el menú.
  const skipNextScrollRef = useRef(true);
  // Solo mobile: false = pantalla principal (lista de accesos, como
  // Configuración del iPhone), true = adentro de una sección con su propio
  // header y botón volver. En desktop este flag se ignora por completo —
  // aside y section siguen lado a lado, sin drill-down.
  const [mobileDrilledIn, setMobileDrilledIn] = useState(false);

  const { profile, user } = useAuth();
  // Si la burbuja de Clippi está oculta, la opción se llama "Mostrar asistente Clippi" (la vuelve a mostrar y abre el chat).
  const [clippiOculto, setClippiOculto] = useState(false);
  useEffect(() => setClippiOculto(Boolean(user?.id) && leerBurbuja(user!.id).guardada), [user?.id]);
  const { section: sectionParam } = Route.useSearch();
  useEffect(() => {
    if (!sectionParam || !groups.some((g) => g.items.some((i) => i.id === sectionParam))) return;
    setActive(sectionParam as SectionId);
    setMobileDrilledIn(true);
  }, [sectionParam]);

  function saveCurrentSection() {
    window.dispatchEvent(
      new CustomEvent("clippr:save-settings", {
        detail: { section: active, silent: true },
      }),
    );
  }

  // Secciones con guardado explícito (Señas) registran una guardia: si hay
  // cambios sin guardar, se pregunta antes de salir (modal con los colores
  // de Clippr) y recién después se ejecuta la navegación pendiente.
  // Se incrementa al descartar cambios: la sección se monta de nuevo y recarga lo guardado.
  const [sectionEpoch, setSectionEpoch] = useState(0);
  const [leavePrompt, setLeavePrompt] = useState<{ proceed: () => void } | null>(null);

  function guardLeave(proceed: () => void) {
    const guard = getUnsavedGuard();
    if (guard?.isDirty()) {
      setLeavePrompt({ proceed });
      return;
    }
    proceed();
  }

  function requestSectionChange(section: SectionId) {
    if (section !== active) {
      guardLeave(() => doSectionChange(section));
      return;
    }
    doSectionChange(section);
  }

  function doSectionChange(section: SectionId) {
    setMobileDrilledIn(true);
    if (section === active) return;
    // Guardado silencioso al cambiar de sección. No bloquea la navegación
    // ni muestra el modal de "Tenés cambios sin guardar". Los modales/paneles
    // con botón propio siguen guardando con su acción explícita.
    saveCurrentSection();
    setActive(section);
  }

  function goBackToList() {
    guardLeave(() => {
      saveCurrentSection();
      setMobileDrilledIn(false);
    });
  }

  // En desktop aside/section están lado a lado — con el drill-down mobile
  // (ver mobileDrilledIn) ya no hace falta reacomodar el scroll al cambiar
  // de sección: la sección entra como pantalla completa nueva, siempre
  // arriba de todo, no hay nada "más abajo" a lo que bajar. Este efecto
  // queda solo por si algún día algo cambia `active` sin pasar por
  // requestSectionChange/mobileDrilledIn.
  useEffect(() => {
    if (skipNextScrollRef.current) {
      skipNextScrollRef.current = false;
      return;
    }
    if (window.matchMedia("(min-width: 1024px)").matches) {
      sectionRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }, [active]);

  const activeItem = groups.flatMap((g) => g.items).find((it) => it.id === active);

  return (
    <AppShell>
      <SaveStatusIndicator />
      <ConfirmDialog
        open={leavePrompt !== null}
        title="Tenés cambios sin guardar"
        message="Si salís ahora, los cambios de esta pantalla se pierden."
        confirmLabel="Salir sin guardar"
        danger={false}
        onCancel={() => setLeavePrompt(null)}
        onConfirm={() => {
          const next = leavePrompt;
          setLeavePrompt(null);
          setSectionEpoch((n) => n + 1);
          next?.proceed();
        }}
      />
      <div className="settings-compact-page -mt-4 sm:-mt-5 lg:-mt-6">
        {/* mt-7 fijo (no responsive) para separar el título del header
            superior sin tocar el resto del espaciado de Topbar. El grid de
            abajo (aside + section) lo sigue en el flujo normal, así que
            todo el bloque izquierdo baja junto — la sección de la derecha
            se compensa más abajo con -mt-7 para quedar donde ya estaba. */}
        <div className="mt-7">
          <Topbar
            title="Configuración"
            subtitle="Tu negocio"
            action={null}
          />
        </div>
        <div className="app-premium-shell -mt-3 sm:-mt-4 lg:-mt-5">
          <div className="pointer-events-none absolute left-1/2 top-[-120px] z-[-1] h-[620px] w-screen -translate-x-1/2 bg-[radial-gradient(circle_at_17%_4%,rgb(139_92_246_/_0.34),transparent_38%),radial-gradient(circle_at_76%_0%,rgb(79_125_255_/_0.30),transparent_36%),radial-gradient(circle_at_46%_96%,rgb(255_123_229_/_0.14),transparent_50%)] blur-[16px]" />
          <div className="space-y-6 animate-fade-up">
            <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] lg:items-start gap-6">
              {/* Sidebar — en mobile es la PANTALLA PRINCIPAL (lista de
                  accesos, como Configuración del iPhone): visible mientras
                  !mobileDrilledIn, se oculta por completo al entrar a una
                  sección (no queda atrás con scroll). En desktop siempre
                  visible, lado a lado con la sección — mobileDrilledIn no
                  se usa ahí. */}
              <aside className={cn("space-y-5", mobileDrilledIn ? "hidden lg:block" : "block animate-fade-up")}>
                {usaClippi(profile?.role) && (
                  // Abre el chat; no es una sección de Configuración.
                  <button
                    type="button"
                    onClick={() => {
                      abrirClippi();
                      setClippiOculto(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-violet-400/40 bg-violet-500/10 px-2.5 py-2.5 text-left transition hover:bg-violet-500/20 active:scale-[0.99]"
                  >
                    <img src="/clippi-v4.webp" alt="" className="no-invert h-11 w-11 shrink-0 rounded-full border border-violet-400/70 bg-white object-cover shadow-[0_0_16px_-4px_rgba(139,92,246,0.9)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-foreground">{clippiOculto ? "Mostrar asistente Clippi" : "Clippi"}</span>
                      <span className="block text-xs text-muted-foreground">
                        {clippiOculto ? "Vuelve a aparecer abajo a la derecha" : "Hablá con tu asistente"}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                  </button>
                )}
                {groups.map((g) => (
                  <div key={g.label}>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70 px-3 mb-2">
                      {g.label}
                    </div>
                    <div className="ajuste-grupo space-y-1">
                      {g.items.map((it) => {
                        const isActive = active === it.id;
                        const Icon = it.icon;
                        return (
                          <button
                            key={it.id}
                            onClick={() => requestSectionChange(it.id)}
                            className={cn(
                              "ajuste-item relative w-full flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm transition-all group",
                              isActive
                                ? "lg:bg-white/[0.07] lg:ring-1 lg:ring-white/15 text-foreground"
                                : "text-muted-foreground hover:text-foreground hover:bg-white/[0.05]",
                            )}
                          >
                            {/* Neón del ítem activo (desktop): halo del color de la sección + barra lateral. */}
                            {isActive ? (
                              <>
                                <span
                                  aria-hidden
                                  className={cn("pointer-events-none absolute inset-0 hidden rounded-xl bg-gradient-to-r opacity-60 blur-md lg:block", it.glow)}
                                />
                                <span
                                  aria-hidden
                                  className={cn("pointer-events-none absolute -left-1 bottom-2 top-2 hidden w-[3px] rounded-full bg-current shadow-[0_0_12px_currentColor] lg:block", it.tint)}
                                />
                              </>
                            ) : null}
                            <span
                              className={cn(
                                "ajuste-icono h-8 w-8 rounded-lg grid place-items-center bg-gradient-to-br ring-1 transition-all shrink-0",
                                it.glow,
                                isActive
                                  ? "relative ring-current/40 shadow-[0_0_22px_-2px_currentColor]"
                                  : "relative ring-white/10 shadow-[0_0_12px_-6px_currentColor] group-hover:ring-white/20 group-hover:shadow-[0_0_16px_-4px_currentColor]",
                                it.tint,
                              )}
                            >
                              <Icon
                                className={cn("h-4 w-4", it.tint)}
                                strokeWidth={2}
                              />
                            </span>
                            <span className={cn("relative flex-1 text-left", isActive && "font-semibold")}>
                              {it.label}
                            </span>
                            {/* Flecha ">" — solo mobile, patrón de lista tipo
                                iOS. En desktop el estado activo ya se ve por
                                el resaltado de fondo, no hace falta. */}
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 lg:hidden" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="px-3 pt-3 text-[11px] text-muted-foreground/60">
                  Clippr v1.0.0
                </div>
              </aside>

              {/* Content — en mobile es una PANTALLA APARTE (no apilada
                  debajo del aside): oculta mientras !mobileDrilledIn, y al
                  entrar ocupa toda la pantalla con su propio header (← +
                  título) arriba. Sin esto la sección quedaba debajo del
                  aside en el mismo scroll, que era el salto/scroll chico
                  que había que corregir. lg:-mt-7 cancela el mt-7 agregado
                  arriba del Topbar, para que esta columna no se mueva de
                  donde ya estaba — solo aplica en desktop. */}
              <section
                ref={sectionRef}
                className={cn(
                  "space-y-6 lg:-mt-7",
                  mobileDrilledIn ? "block animate-[slide-in-right_0.28s_ease-out]" : "hidden lg:block",
                )}
              >
                {/* Header de pantalla — solo mobile. Desktop ya muestra el
                    título dentro de cada *Section (sin cambios). */}
                <div className="flex items-center gap-2 lg:hidden">
                  <button
                    type="button"
                    onClick={goBackToList}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-foreground/80 transition hover:bg-white/[0.06] active:scale-95"
                    aria-label="Volver a Configuración"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <h1 className="text-lg font-semibold text-foreground">
                    {activeItem?.label ?? "Configuración"}
                  </h1>
                  {/* Cada sección puede sumar acá una acción (ej. el ojo de Página de reservas). */}
                  <div id="ajuste-accion" className="ml-auto flex" />
                </div>

                <React.Fragment key={sectionEpoch}>
                {active === "branding" && <BrandingSection />}
                {active === "resenas" && <ResenasSection />}

                {active === "equipo" && <EquipoSection />}
                {active === "bolsa" && (
                  <BolsaSection
                    onAccept={(req) => {
                      try {
                        sessionStorage.setItem("clippr:accept-join", JSON.stringify(req));
                      } catch {
                        /* sin sessionStorage */
                      }
                      requestSectionChange("equipo");
                    }}
                  />
                )}
                {active === "servicios" && <ServiciosSection />}

                {active === "catalogo" && <CatalogoSection />}
                {active === "promociones" && <PromotionsSection />}
                {active === "senas" && <SenasSection />}
                {active === "sucursales" && <SucursalesSection />}
                {active === "tardanza" && <ReglasTardanzaSection />}
                {active === "cuenta" && <CuentaSection />}
                {active === "plan" && <PlanSection />}
                {active === "seguridad" && <SeguridadSection />}
                </React.Fragment>
              </section>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export const Route = createFileRoute("/settings")({
  // ?section=bolsa abre esa sección directo (lo usan las tarjetas de Inicio).
  validateSearch: (search: Record<string, unknown>): { section?: string; resena?: string } => ({
    ...(typeof search.section === "string" ? { section: search.section } : {}),
    ...(typeof search.resena === "string" ? { resena: search.resena } : {}),
  }),
  component: SettingsPage,
});
