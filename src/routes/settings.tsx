import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import React from "react";
import { useAuth } from "@/hooks/use-auth";
import { AccessDenied, usePermGuard } from "@/hooks/use-perm-guard";
import { AppShell } from "@/components/app-shell";
import { usaClippi } from "@/components/clippi/clippi-assistant";
import { abrirClippi } from "@/lib/clippi-burbuja";
import { Topbar } from "@/components/topbar";
import { PerfilCabecera } from "@/components/settings/perfil-cabecera";
import { BarraSucursal } from "@/components/branch-selector";
import { AparienciaSection } from "@/components/settings/apariencia-section";
import { SunMoon } from "lucide-react";
import { readLightMode, setTema } from "@/lib/color-mode";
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
  Sparkles,
  ChevronRight,
  LogOut,
  ChevronLeft,
  User as UserIcon,
  Package,
  Cloud,
  RefreshCw,
  Headphones,
  Lock,
  Users,
  UserPlus,
  CheckCircle2,
  XCircle,
  Star,
  Gift,
  ShieldCheck,
  Moon,
  Sun,
  Loader2,
  Percent,
  CalendarCheck,
  Briefcase,
  Undo2,
  Wallet,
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
import { FidelizacionSection } from "@/components/settings/fidelizacion-section";
import { EquipoSection } from "@/components/settings/equipo-section";
import { BolsaSection } from "@/components/settings/bolsa-section";
import { SucursalesSection } from "@/components/settings/sucursales-section";
import { ClimaSection } from "@/components/settings/clima-section";
import { ReglasTardanzaSection } from "@/components/settings/reglas-tardanza-section";
import { ServiciosSection, CatalogoSection } from "@/components/settings/price-catalog-section";
import { PromotionsSection } from "@/components/settings/promotions-section";
import { SenasSection } from "@/components/settings/senas-section";
import { MediosPagoSection } from "@/components/settings/medios-pago-section";
import { CalculoComisionesSection } from "@/components/settings/calculo-comisiones-section";
import { SeguridadSection } from "@/components/settings/seguridad-section";
import { MiSuscripcionSection } from "@/components/settings/mi-suscripcion-section";
import { PanelEmbajador } from "@/components/embajador/panel-embajador";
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
  | "embajador"
  | "branding"
  | "resenas"
  | "fidelizacion"
  | "landing"
  | "horarios"
  | "equipo"
  | "bolsa"
  | "servicios"
  | "catalogo"
  | "promociones"
  | "senas"
  | "mediospago"
  | "comisiones"
  | "sucursales"
  | "tardanza"
  | "clima"
  | "plan"
  | "seguridad"
  | "apariencia"
  | "clippi"
  | "terminos"
  | "privacidad"
  | "reembolsos";

type NavItem = {
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  /** Tono del ícono (0–360): cada opción tiene el suyo y se mantiene en modo claro y oscuro. */
  hue: number;
  /** Abre otra pantalla en vez de una sección (documentos legales). */
  to?: "/terminos" | "/privacidad" | "/reembolsos";
  /** Imagen en lugar del ícono (Clippi usa su avatar). */
  imagen?: string;
  /** Solo para quien usa a Clippi (dueño y administrador general). */
  soloClippi?: boolean;
  /** Solo para el propietario (la suscripción es suya). */
  permiso?: "plan";
};

// Colores: tonos suaves y todos distintos. En oscuro brillan sobre fondo tenue; en claro van sobre un fondo pastel.
export const TINTE = "text-[oklch(0.82_0.12_var(--h))]";
export const BRILLO = "from-[oklch(0.82_0.12_var(--h)/0.22)] to-[oklch(0.7_0.12_var(--h)/0.05)]";

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: "General",
    items: [
      { id: "branding", label: "Página pública", icon: Globe, hue: 295 },
      { id: "senas", label: "Reservas | Señas", icon: CalendarCheck, hue: 128 },
      { id: "resenas", label: "Reseñas", icon: Star, hue: 88 },
      { id: "fidelizacion", label: "Fidelización", icon: Gift, hue: 320 },
    ],
  },
  {
    label: "Operaciones",
    items: [
      { id: "servicios", label: "Servicios", icon: Zap, hue: 160 },
      { id: "catalogo", label: "Productos", icon: Package, hue: 60 },
      { id: "mediospago", label: "Medios de pago", icon: Wallet, hue: 175 },
      { id: "comisiones", label: "Cálculo de comisiones", icon: Percent, hue: 190 },
      { id: "equipo", label: "Equipo", icon: Users, hue: 215 },
      { id: "bolsa", label: "Bolsa de trabajo", icon: Briefcase, hue: 270 },
      { id: "tardanza", label: "Tardanzas", icon: AlarmClock, hue: 32 },
      { id: "clima", label: "Clima", icon: Cloud, hue: 225 },
      { id: "sucursales", label: "Sucursales", icon: Building2, hue: 245 },
    ],
  },
  {
    label: "Sistema",
    items: [
      { id: "plan", label: "Mi suscripción", icon: CreditCard, hue: 300, permiso: "plan" },
      { id: "embajador", label: "Recomendá y ganá", icon: Gift, hue: 320 },
      { id: "seguridad", label: "Seguridad", icon: Lock, hue: 10 },
      { id: "apariencia", label: "Apariencia", icon: SunMoon, hue: 75 },
    ],
  },
  // «Integraciones» (Mercado Pago) todavía no existe: no se muestra hasta que esté implementado.
  {
    label: "Soporte",
    items: [{ id: "clippi", label: "Asistente Clippi", icon: Headphones, hue: 330, imagen: "/clippi-v4.webp", soloClippi: true }],
  },
  {
    label: "Legal",
    items: [
      { id: "terminos", label: "Términos y condiciones", icon: FileText, hue: 255, to: "/terminos" },
      { id: "privacidad", label: "Política de privacidad", icon: ShieldCheck, hue: 150, to: "/privacidad" },
      { id: "reembolsos", label: "Reembolsos y cancelaciones", icon: Undo2, hue: 45, to: "/reembolsos" },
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



// Apariencia no va como tarjeta: es una fila con switch (ver FilaModoOscuro).
const tarjetasDe = (items: NavItem[]) => items.filter((it) => it.id !== "apariencia");

function FilaModoOscuro() {
  const [oscuro, setOscuro] = useState(false);
  useEffect(() => setOscuro(!readLightMode(true)), []);
  const cambiar = () => {
    const siguiente = !oscuro;
    setTema(siguiente ? "oscuro" : "claro");
    setOscuro(siguiente);
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={oscuro}
      onClick={cambiar}
      style={{ "--h": 280 } as React.CSSProperties}
      className="ajuste-tarjeta mt-2.5 flex h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 text-left lg:hidden"
    >
      <Moon className={cn("ajuste-tarjeta-icono h-5 w-5 shrink-0", TINTE)} strokeWidth={1.9} />
      <span className="flex-1 text-[15px] font-semibold">Modo oscuro</span>
      <span className={cn("modo-switch relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors", oscuro && "modo-switch-on")}>
        <span className={cn("absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all", oscuro ? "left-[21px]" : "left-[3px]")} />
      </span>
    </button>
  );
}

// Configuración exige su permiso (Equipo): sin él no se entra ni escribiendo la dirección. El propietario siempre entra.
function SettingsPage() {
  const hasAccess = usePermGuard("configuracion");
  if (!hasAccess) return <AccessDenied />;
  return <SettingsContent />;
}

function SettingsContent() {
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

  const { profile, signOut, activeBranchId } = useAuth();
  const navigate = useNavigate();
  // Mi suscripción: solo el propietario lo ve, aunque otra persona tenga Configuración habilitada.
  const esPropietario = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  // Cada persona ve solo lo que le corresponde: Soporte (Clippi) es para quien usa al asistente.
  const gruposVisibles = useMemo(
    () =>
      groups
        .map((g) => ({ ...g, items: g.items.filter((it) => (!it.soloClippi || usaClippi(profile?.role)) && (!it.permiso || esPropietario)) }))
        .filter((g) => g.items.length > 0),
    [profile?.role, esPropietario],
  );
  const { section: seccionPedida } = Route.useSearch();
  // «Cuenta» se unificó en «Mi suscripción»: los enlaces viejos abren la sección nueva.
  const sectionParam = seccionPedida === "cuenta" ? "plan" : seccionPedida;
  useEffect(() => {
    if (!sectionParam || !groups.some((g) => g.items.some((i) => i.id === sectionParam))) return;
    // Clippi no tiene pantalla propia: el enlace abre directamente el chat.
    if (sectionParam === "clippi") {
      abrirClippi();
      return;
    }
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

  // Un toque: Clippi abre el chat (y vuelve a mostrar la burbuja) sin pasar por una pantalla intermedia.
  function abrirItem(it: NavItem) {
    if (it.id === "clippi") return abrirClippi();
    if (it.to) return guardLeave(() => void navigate({ to: it.to! }));
    requestSectionChange(it.id);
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
              <aside className={cn("space-y-5 max-lg:space-y-4 max-lg:pb-[calc(7rem+env(safe-area-inset-bottom,0px))]", mobileDrilledIn ? "hidden lg:block" : "block animate-fade-up")}>
                <PerfilCabecera />
                <BarraSucursal />
                {gruposVisibles.map((g) => {
                  // En el celular las funciones principales van en tarjetas de dos columnas; Soporte y Legal, en lista.
                  const enGrilla = g.label !== "Soporte" && g.label !== "Legal";
                  return (
                  <div key={g.label}>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70 px-3 mb-2 max-lg:px-1 max-lg:text-[11px] max-lg:font-semibold">
                      {g.label}
                    </div>
                    {enGrilla ? (
                      <>
                      <div className="grid auto-rows-fr grid-cols-2 gap-2.5 lg:hidden">
                        {tarjetasDe(g.items).map((it, idx, lista) => {
                          const Icon = it.icon;
                          // Si la sección tiene un número impar de opciones, la última ocupa el ancho completo (sin huecos).
                          const ancha = lista.length % 2 === 1 && idx === lista.length - 1;
                          return (
                            <button
                              key={it.id}
                              type="button"
                              style={{ "--h": it.hue } as React.CSSProperties}
                              onClick={() => abrirItem(it)}
                              className={cn("ajuste-tarjeta relative flex min-h-[74px] flex-col items-start justify-start gap-1.5 rounded-2xl px-3.5 py-3 text-left transition active:scale-[0.98]", ancha && "col-span-2")}
                            >
                              <Icon className={cn("ajuste-tarjeta-icono h-[22px] w-[22px] shrink-0", TINTE)} strokeWidth={1.9} />
                              <span className="min-w-0 break-words text-[15px] font-semibold leading-[1.2]">{it.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      {/* Apariencia: fila compacta con el switch, sin abrir otra pantalla. */}
                      {g.items.some((it) => it.id === "apariencia") ? <FilaModoOscuro /> : null}
                      </>
                    ) : null}
                    <div className={cn("ajuste-grupo space-y-1", enGrilla && "hidden lg:block", !enGrilla && "ajuste-lista")}>
                      {g.items.map((it) => {
                        const isActive = active === it.id && !it.to;
                        const Icon = it.icon;
                        return (
                          <button
                            key={it.id}
                            style={{ "--h": it.hue } as React.CSSProperties}
                            onClick={() => abrirItem(it)}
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
                                  className={cn("pointer-events-none absolute inset-0 hidden rounded-xl bg-gradient-to-r opacity-60 blur-md lg:block", BRILLO)}
                                />
                                <span
                                  aria-hidden
                                  className={cn("pointer-events-none absolute -left-1 bottom-2 top-2 hidden w-[3px] rounded-full bg-current shadow-[0_0_12px_currentColor] lg:block", TINTE)}
                                />
                              </>
                            ) : null}
                            <span
                              className={cn(
                                "ajuste-icono h-8 w-8 rounded-lg grid place-items-center bg-gradient-to-br ring-1 transition-all shrink-0",
                                BRILLO,
                                isActive
                                  ? "relative ring-current/40 shadow-[0_0_22px_-2px_currentColor]"
                                  : "relative ring-white/10 shadow-[0_0_12px_-6px_currentColor] group-hover:ring-white/20 group-hover:shadow-[0_0_16px_-4px_currentColor]",
                                TINTE,
                              )}
                            >
                              {it.imagen ? (
                                <img src={it.imagen} alt="" className="no-invert h-7 w-7 rounded-full border border-violet-400/60 bg-white object-cover" />
                              ) : (
                                <Icon className={cn("h-4 w-4", TINTE)} strokeWidth={2} />
                              )}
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
                  );
                })}
                {/* Cerrar sesión al final de Configuración: texto rojo centrado, sin aspecto de botón. */}
                <button
                  type="button"
                  onClick={() => guardLeave(() => void signOut())}
                  className="cj-rojo mx-auto flex items-center justify-center gap-2 py-2 text-[15px] font-semibold transition active:opacity-70"
                >
                  <LogOut className="h-4 w-4" />
                  Cerrar sesión
                </button>
                {/* Pie: interfaz (celular o escritorio, según el ancho) y versión. El identificador del build queda solo en data-build. */}
                <div
                  data-build={String(__APP_BUILD_ID__)}
                  className="pie-version pt-1 text-center text-[10.5px] font-semibold uppercase tracking-[0.14em]"
                >
                  <span className="lg:hidden">Clippr Mobile · V{__APP_VERSION__}</span>
                  <span className="hidden lg:inline">Clippr Web · V{__APP_VERSION__}</span>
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

                {/* Al cambiar de sucursal la sección se vuelve a montar desde cero: nunca queda en pantalla (ni se
                    autoguarda) lo de una sucursal con la otra elegida. */}
                <React.Fragment key={`${sectionEpoch}-${activeBranchId ?? ""}`}>
                {active === "branding" && <BrandingSection />}
                {active === "resenas" && <ResenasSection />}
                {active === "fidelizacion" && <FidelizacionSection />}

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
                {active === "mediospago" && <MediosPagoSection />}
                {active === "comisiones" && <CalculoComisionesSection />}
                {active === "sucursales" && <SucursalesSection />}
                {active === "clima" && <ClimaSection />}
                {active === "tardanza" && <ReglasTardanzaSection />}
                {active === "plan" && esPropietario && <MiSuscripcionSection />}
                {active === "embajador" && <PanelEmbajador />}
                {active === "seguridad" && <SeguridadSection />}
                {active === "apariencia" && <AparienciaSection />}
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
