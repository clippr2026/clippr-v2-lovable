import { enlaceNegocio } from "@/lib/enlaces-publicos";
import { PushAvisosButton } from "@/components/push-avisos-button";
import * as React from "react";
import { useCuentaBloqueada } from "@/components/suscripcion/aviso-suscripcion";
import { createPortal } from "react-dom";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Calendar,
  Users,
  DollarSign,
  Settings,
  UserCog,
  Brain,
  Globe,
  Copy,
  Share2,
  ExternalLink,
  LogOut, UserRound, Unlink, Moon, Gift,
  User as UserIcon,
  ClipboardList,
} from "lucide-react";
import { CampanitaNotificaciones } from "@/components/notificaciones-centro";
import { ConfirmarDesvinculacion, TarjetaNegocio, useMiNegocio } from "@/components/equipo/mi-negocio";
import { PerfilWwwMenu } from "@/components/equipo/perfil-www-menu";
import { SelectorEnlaces, type EnlaceReserva } from "@/components/equipo/selector-enlaces";
import { cn } from "@/lib/utils";
import { alActualizarPerfil } from "@/lib/perfil-profesional";
import { leerConfigActual } from "@/lib/config-sucursal";
import { guardarMantenimiento } from "@/lib/estado-pagina-publica";
import { ESTILO_ROL } from "@/components/settings/perfil-cabecera";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, type PermKey } from "@/hooks/use-auth";
import { esRecepcion, NOMBRE_ROL } from "@/lib/puestos";
import { BranchSelector } from "@/components/branch-selector";
import { accesoEmbajador } from "@/lib/embajador";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { readTema, setTema } from "@/lib/color-mode";

const ALL_NAV: Array<{
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permKey?: PermKey;
  badge?: string;
}> = [
  { label: "Inicio", to: "/dashboard", icon: LayoutDashboard, permKey: "dashboard" },
  { label: "Agenda", to: "/agenda", icon: Calendar, permKey: "agenda" },
  { label: "Caja", to: "/cash-register", icon: DollarSign, permKey: "caja" },
  { label: "Mi Panel", to: "/professionals", icon: ClipboardList, permKey: "profesionales" },
  { label: "Asesor IA", to: "/advisor", icon: Brain, badge: "Nuevo", permKey: "asesor_ia" },
  { label: "Clientes", to: "/clients", icon: Users, permKey: "clientes" },
  { label: "Configuración", to: "/settings", icon: Settings, permKey: "configuracion" },
];

// Rutas que ya muestran su propio banner de sección en mobile (ver
// MobileSectionBanner) — Topbar (topbar.tsx) lo usa para no repetir el
// mismo nombre como título grande debajo. Cualquier ruta que NO esté acá
// (ej. /reports, /inventory) no tiene banner, así que su Topbar mantiene el
// título siempre visible, en cualquier tamaño de pantalla.
export const MOBILE_BANNER_ROUTES: string[] = ALL_NAV.map((item) => item.to);

// Orden de prioridad de la barra inferior móvil, por rol — no es una lista
// única: cada rol usa la app distinto (un profesional entra a su agenda
// primero, un recepcionista a Agenda/Caja/Clientes, un dueño a todo). El
// permiso real sigue siendo el mismo de siempre (`permissions`/`isOwner`);
// esto solo decide en qué orden se evalúan para elegir cuáles entran en los
// primeros 4 slots antes de mandar el resto a "Más".
const MOBILE_NAV_ORDER_DEFAULT: PermKey[] = [
  "dashboard", "agenda", "caja", "clientes", "profesionales", "asesor_ia", "configuracion",
];
const MOBILE_NAV_ORDER_PROFESIONAL: PermKey[] = [
  "profesionales", "clientes", "dashboard", "agenda", "caja", "asesor_ia", "configuracion",
];
const MOBILE_NAV_ORDER_RECEPCIONISTA: PermKey[] = [
  "agenda", "caja", "clientes", "dashboard", "profesionales", "asesor_ia", "configuracion",
];

// Etiquetas de rol para el menú de perfil. Los roles de equipo (Admin.
// General, Socio, etc.) vienen de Configuración → Equipo → Accesos; "owner"
// es el dueño de la cuenta que creó el negocio (no pasa por team_members).
const ROLE_LABELS: Record<string, string> = NOMBRE_ROL;

function Brand() {
  return (
    <Link to="/dashboard" className="flex items-center gap-2.5 shrink-0">
      <img
        src="/clippr-powered-logo.webp"
        alt="Clippr"
        loading="eager"
        decoding="async"
        className="h-[37px] w-[37px] object-contain"
      />
      <div className="font-display text-[18.5px] font-semibold leading-none tracking-tight">Clippr</div>
    </Link>
  );
}

function NavItems({ onNavigate, vertical }: { onNavigate?: () => void; vertical?: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { permissions, profile, loading } = useAuth();
  // Mientras loading es true, profile todavía es null — isOwner de abajo
  // (`!profile?.role || ...`) lo trataría como dueño/admin y mostraría el
  // nav completo por un instante hasta que el rol real (ej. profesional)
  // se resuelva. No renderizar nada hasta conocer el rol evita ese flash.
  if (loading) return null;
  const isOwner = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const nav = ALL_NAV.filter((item) => {
    if (!item.permKey) return true; // Configuración always visible
    // "Profesionales" se muestra siempre: con perfil de barbero abre su panel; sin perfil muestra
    // un aviso de que es solo para barberos.
    if (item.permKey === "profesionales") return true;
    if (isOwner) return true;
    return permissions[item.permKey] === true;
  });
  return (
    <nav className={cn(vertical ? "flex flex-col gap-1" : "flex items-center gap-1")}>
      {nav.map((item) => {
        const active = pathname === item.to;
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={cn(
              "relative flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-medium transition-all whitespace-nowrap",
              active
                ? "text-foreground bg-gradient-to-r from-primary/20 to-accent/15 ring-1 ring-primary/30 shadow-[0_4px_18px_-8px_oklch(0.7_0.25_290/0.6)]"
                : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04]",
            )}
          >
            <Icon className={cn("h-4 w-4", active && "text-primary")} />
            <span>{item.label}</span>
            {item.badge && (
              <span className="ml-1 rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                {item.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}


// Foto que se muestra cuando la cuenta no tiene una cargada.
const AVATAR_PREDETERMINADO = "/avatar-barbero.webp";

function UserMenu() {
  const { user, profile, signOut, permissions } = useAuth();
  const userId = user?.id ?? null;
  const employeeId = (profile as { employee_id?: string | null } | null)?.employee_id ?? null;
  // Foto de perfil: la de la ficha de barbero vinculada a la cuenta y, si no hay, la del perfil
  // profesional. Sin ninguna, la imagen predeterminada. null = todavía averiguando.
  const [foto, setFoto] = React.useState<string | null>(null);
  const [versionFoto, setVersionFoto] = React.useState(0);
  React.useEffect(() => alActualizarPerfil(() => setVersionFoto((n) => n + 1)), []);
  React.useEffect(() => {
    let cancelled = false;
    if (versionFoto === 0) setFoto(null);
    if (!userId) return;
    void (async () => {
      let url: string | null = null;
      if (employeeId) {
        const { data } = await supabase.from("employees").select("avatar_url").eq("id", employeeId).maybeSingle();
        url = (data as { avatar_url?: string | null } | null)?.avatar_url || null;
      }
      if (!url) {
        const { data } = await (supabase as any).from("professional_profiles").select("avatar_url").eq("user_id", userId).maybeSingle();
        url = (data as { avatar_url?: string | null } | null)?.avatar_url || null;
      }
      if (!cancelled) setFoto(url || AVATAR_PREDETERMINADO);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, employeeId, versionFoto]);
  const avatar = (className: string) =>
    foto ? (
      <img
        src={foto}
        alt=""
        // Si la foto cargada no abre, queda la predeterminada.
        onError={() => setFoto(AVATAR_PREDETERMINADO)}
        className={cn("shrink-0 rounded-full object-cover ring-1 ring-white/15", className)}
      />
    ) : (
      <span className={cn("shrink-0 rounded-full bg-white/10", className)} />
    );
  const roleLabel = (profile?.role && ROLE_LABELS[profile.role]) || "Sin rol asignado";
  const negocio = useMiNegocio(userId);
  const [saliendo, setSaliendo] = React.useState(false);
  // Cuenta vencida: «Recomendá y ganá» queda accesible desde este menú (es de la cuenta personal, no del negocio).
  const cuentaBloqueada = useCuentaBloqueada();

  return (
    <>
    {saliendo && negocio ? <ConfirmarDesvinculacion negocio={negocio} onClose={() => setSaliendo(false)} /> : null}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Cuenta"
          data-libre
          className="grid h-11 w-11 place-items-center rounded-full transition active:scale-[0.96]"
        >
          {avatar("foto-cabecera h-11 w-11 ring-2 ring-white/15")}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        className="menu-tema w-64 max-w-[calc(100vw-2rem)] rounded-2xl border-white/10 bg-[oklch(0.10_0.025_265/0.98)] p-3 shadow-2xl shadow-black/40 backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 px-1 py-1.5">
          {avatar("h-11 w-11")}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-white">
              {profile?.full_name || "Usuario"}
            </div>
            <div className="truncate text-xs text-white/50">{profile?.email || "—"}</div>
            {(() => {
              // Mismo color e ícono del rol que en Configuración (Propietario en amarillo con corona).
              const estilo = ESTILO_ROL[roleLabel] ?? null;
              const Icono = estilo?.icono;
              return (
                <div
                  className="menu-rol mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1"
                  style={estilo ? { color: estilo.color, backgroundColor: `${estilo.color}1f`, ["--tw-ring-color" as string]: `${estilo.color}55` } : undefined}
                >
                  {Icono ? <Icono className="h-3 w-3" /> : null}
                  {roleLabel}
                </div>
              );
            })()}
          </div>
        </div>
        <DropdownMenuSeparator className="my-2" />
        {negocio ? (
          <>
            <TarjetaNegocio negocio={negocio} />
            <DropdownMenuSeparator className="my-2" />
          </>
        ) : null}
        <PushAvisosButton app="clippr" className="w-full" />
        {/* «Recomendá y ganá» para quien no lo tiene en Configuración ni en Mi Panel: el mismo panel. */}
        {accesoEmbajador({ role: profile?.role, employeeId, permissions }) === "menu" || cuentaBloqueada ? (
          <DropdownMenuItem asChild className="h-11 cursor-pointer">
            <Link to="/recomenda-y-gana">
              <Gift className="h-4 w-4 mr-2 text-violet-300" /> Recomendá y ganá
            </Link>
          </DropdownMenuItem>
        ) : null}
        <ModoOscuroItem />
        {negocio?.puede_irse ? (
          <DropdownMenuItem onClick={() => setSaliendo(true)} className="cj-rojo h-11 cursor-pointer">
            <Unlink className="h-4 w-4 mr-2" /> Desvincularme del negocio
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => signOut()} style={{ color: "#ffffff" }} className="mt-2 h-11 cursor-pointer justify-center rounded-full bg-red-800 font-bold focus:bg-red-900 data-[highlighted]:bg-red-900">
          <LogOut className="h-4 w-4 mr-2" style={{ color: "#ffffff" }} /> <span style={{ color: "#ffffff" }}>Cerrar sesión</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

/** Modo oscuro activado o desactivado, desde el menú de la cuenta (se guarda en este dispositivo). */
function ModoOscuroItem() {
  const [oscuro, setOscuro] = React.useState(false);
  React.useEffect(() => setOscuro(readTema() === "oscuro"), []);
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        const nuevo = !oscuro;
        setTema(nuevo ? "oscuro" : "claro");
        setOscuro(nuevo);
      }}
      className="cj-texto h-11 cursor-pointer bg-transparent focus:bg-transparent data-[highlighted]:bg-transparent"
    >
      <Moon className="h-4 w-4 mr-2" />
      <span className="flex-1">Modo oscuro</span>
      <span
        role="switch"
        aria-checked={oscuro}
        aria-label="Modo oscuro"
        className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors", oscuro ? "bg-violet-600" : "bg-slate-300")}
      >
        <span className={cn("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", oscuro ? "translate-x-5" : "translate-x-0.5")} />
      </span>
    </DropdownMenuItem>
  );
}

function PublicSiteMenu() {
  const { businessId, activeBranchId, branches, sucursalFija, permissions, profile } = useAuth();
  // Poner la página en mantenimiento u online es parte de Configuración: sin ese permiso se ve el estado, sin cambiarlo.
  const puedeCambiarEstado = !profile?.role || profile.role === "owner" || profile.role === "admin_general" || permissions.configuracion === true;
  // Sucursal secundaria: su propio estado y su propio enlace (myclippr.com/<negocio>/<sucursal>).
  const secundaria = branches.find((b) => b.id === activeBranchId && !b.is_principal) ?? null;
  const [slug, setSlug] = React.useState<string>("");
  const [maintenance, setMaintenance] = React.useState(false);
  const [savingMaintenance, setSavingMaintenance] = React.useState(false);

  const [slugNegocio, setSlugNegocio] = React.useState("");
  const [slugsSucursal, setSlugsSucursal] = React.useState<Record<string, string>>({});
  const loadSiteState = React.useCallback(() => {
    if (!businessId) return;

    void Promise.all([
      supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle(),
      secundaria ? (supabase.from("branches" as any) as any).select("slug").eq("id", secundaria.id).maybeSingle() : Promise.resolve({ data: null }),
      (supabase.from("branches" as any) as any).select("id,slug").eq("business_id", businessId),
    ]).then(([neg, suc, todas]: any[]) => {
      const base = ((neg.data?.slug as string) || "").trim();
      const rama = ((suc?.data?.slug as string) || "").trim();
      setSlug(secundaria ? (base && rama ? `${base}/${rama}` : "") : base);
      setSlugNegocio(base);
      setSlugsSucursal(Object.fromEntries(((todas.data ?? []) as Array<{ id: string; slug: string | null }>).filter((b) => b.slug).map((b) => [b.id, b.slug as string])));
    });

    leerConfigActual(businessId)
      .then(({ data }) => {
        const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
        const publicStatus = (schedule._publicSiteStatus ?? {}) as Record<string, unknown>;
        setMaintenance(publicStatus.maintenance === true);
      });
  }, [businessId, secundaria?.id]);

  React.useEffect(() => {
    if (!businessId) return;
    loadSiteState();

    const onUpdated = (e: Event) => {
      const s = (e as CustomEvent).detail?.slug;
      if (typeof s === "string") setSlug(s);
      loadSiteState();
    };

    window.addEventListener("clippr:slug-updated", onUpdated);
    window.addEventListener("clippr:public-site-status-updated", loadSiteState);
    return () => {
      window.removeEventListener("clippr:slug-updated", onUpdated);
      window.removeEventListener("clippr:public-site-status-updated", loadSiteState);
    };
  }, [businessId, loadSiteState]);

  const publicSiteOrigin = import.meta.env.DEV ? window.location.origin : "https://myclippr.com";
  // «negocio/sucursal» en una secundaria: el enlace del negocio más el de la sucursal.
  const publicUrl = slug
    ? slug.includes("/")
      ? `${enlaceNegocio(publicSiteOrigin, slug.split("/")[0])}/${slug.split("/")[1]}`
      : enlaceNegocio(publicSiteOrigin, slug)
    : "";
  const publicUrlShort = slug ? publicUrl.replace(/^https?:\/\//, "") : "Configurá la URL pública";
  const sucursalesActivas = branches.filter((x) => x.is_active);
  const variasSucursales = sucursalesActivas.length > 1;
  const slugSucursalActiva = activeBranchId ? slugsSucursal[activeBranchId] : "";
  const urlTodas = slugNegocio ? enlaceNegocio(publicSiteOrigin, slugNegocio) : "";
  const urlSucursal = slugNegocio && slugSucursalActiva ? `${enlaceNegocio(publicSiteOrigin, slugNegocio)}/${slugSucursalActiva}` : publicUrl;
  const nombreSucursalActiva = branches.find((x) => x.id === activeBranchId)?.name.replace(/^sucursal\s+/i, "") ?? "";
  // Solo los enlaces que le corresponden: quien está fijo en una sucursal ve únicamente la suya; el resto, todas y cada una.
  const urlDe = (id: string) => (slugNegocio && slugsSucursal[id] ? `${enlaceNegocio(publicSiteOrigin, slugNegocio)}/${slugsSucursal[id]}` : "");
  const enlaces: EnlaceReserva[] = variasSucursales
    ? [
        ...(sucursalFija ? [] : [{ id: "todas", titulo: "Todas las sucursales", descripcion: "Quien reserve elige la sucursal.", url: urlTodas }]),
        ...sucursalesActivas
          .filter((b) => !sucursalFija || b.id === sucursalFija)
          .map((b) => ({ id: b.id, titulo: `Sucursal ${b.name.replace(/^sucursal\s+/i, "")}`, descripcion: "Página de la sucursal, con sus servicios.", url: urlDe(b.id) })),
      ]
    : [{ id: "unico", titulo: "Reservas online", descripcion: "Página pública de tu negocio.", url: publicUrl }];

  async function copiarEnlace(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo copiar el link");
    }
  }
  async function compartirEnlace(url: string) {
    const nav = navigator as Navigator & { share?: (data: { title?: string; url?: string }) => Promise<void> };
    if (typeof nav.share === "function") {
      try {
        await nav.share({ title: "Reservá tu turno", url });
      } catch {
        // El usuario canceló el menú de compartir.
      }
      return;
    }
    return copiarEnlace(url);
  }

  async function updateMaintenance(nextMaintenance: boolean) {
    if (!businessId) return toast.error("No se encontró el negocio");

    setMaintenance(nextMaintenance);
    setSavingMaintenance(true);

    // Mismo guardado que Configuración: en la sucursal elegida, y solo cuenta si quedó en la base.
    const persisted = await guardarMantenimiento(businessId, nextMaintenance);
    const error = null;

    setSavingMaintenance(false);

    if (error || !persisted) {
      setMaintenance(!nextMaintenance);
      return toast.error("No se pudo guardar el estado del sitio público. Probá de nuevo.");
    }

    window.dispatchEvent(
      new CustomEvent("clippr:public-site-status-updated", {
        detail: { maintenance: nextMaintenance },
      }),
    );

    toast.success(nextMaintenance ? "Sitio en mantenimiento" : "Sitio online");
  }

  async function copyLink() {
    if (!slug) return toast.error("Primero configurá la página pública");
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo copiar el link");
    }
  }

  function openSite() {
    if (!slug) return toast.error("Primero configurá la página pública");
    window.open(publicUrl, "_blank", "noopener,noreferrer");
  }

  async function share() {
    if (!slug) return toast.error("Primero configurá la página pública");

    const nav = navigator as Navigator & {
      share?: (data: { title?: string; url?: string }) => Promise<void>;
    };

    if (typeof nav.share === "function") {
      try {
        await nav.share({ title: "Reservá tu turno", url: publicUrl });
      } catch {
        // El usuario canceló el menú de compartir.
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo compartir el link");
    }
  }

  const actionCls =
    "inline-flex items-center justify-center gap-2 rounded-2xl bg-white/[0.09] px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-45";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={maintenance ? "Reservas online: en mantenimiento" : "Reservas online"}
          className="boton-cabecera relative grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition hover:bg-white/[0.1] active:scale-95"
          title={maintenance ? "Página pública en mantenimiento" : "Página pública activa"}
        >
          <Globe className="h-4 w-4" />
          {maintenance ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-yellow-400 ring-2 ring-black" aria-hidden /> : null}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        className="menu-tema w-[calc(100vw-2rem)] sm:w-[430px] rounded-3xl border-violet-300/20 bg-[oklch(0.2_0.045_280/0.98)] p-5 shadow-2xl shadow-black/40 backdrop-blur-xl"
      >
        {/* Fila 1: ícono + título (se trunca si hace falta) a la izquierda,
            badge de estado siempre a la derecha, sin superponerse — mismo
            patrón que Stripe/Linear/Vercel. Fila 2: subtítulo, alineado bajo
            el título (no bajo el ícono). Sin posiciones absolutas acá, todo
            resuelto con flex para que nunca puedan invadirse. */}
        <div className="flex items-center gap-2">
          <Globe className="h-6 w-6 shrink-0 text-white/80" />
          <div className="min-w-0 truncate text-lg font-semibold leading-tight text-white">Enlaces de reservas</div>
        </div>
        <SelectorEnlaces
          enlaces={enlaces}
          inicial={enlaces[0]?.id}
          pie={
            <button
              type="button"
              disabled={savingMaintenance || !slug || !puedeCambiarEstado}
              onClick={() => updateMaintenance(!maintenance)}
              className={[
                "mt-3 flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2 text-sm font-semibold ring-1 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45",
                maintenance ? "bg-yellow-400/12 text-yellow-300 ring-yellow-400/40" : "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40",
              ].join(" ")}
              title={maintenance ? "Pasar sitio a online" : "Poner sitio en mantenimiento"}
            >
              <span className="min-w-0 truncate text-left">{variasSucursales ? `Sucursal ${nombreSucursalActiva}` : "Reservas online"}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="whitespace-nowrap">{maintenance ? "Mantenimiento" : "Online"}</span>
                <span className={["relative h-6 w-11 shrink-0 rounded-full ring-1 transition", maintenance ? "bg-yellow-400/25 ring-yellow-300/40" : "bg-emerald-500/30 ring-emerald-400/40"].join(" ")}>
                  <span className={["absolute top-0.5 h-5 w-5 rounded-full shadow-lg transition-all", maintenance ? "left-0.5 bg-yellow-300" : "left-[22px] bg-emerald-400"].join(" ")} />
                </span>
              </span>
            </button>
          }
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Nombres cortos para la barra de abajo del celular (entran 7 en el ancho de la pantalla).
const MOBILE_NAV_SHORT_LABEL: Record<string, string> = {
  Profesionales: "Profes.",
  "Asesor IA": "Asesor IA",
  Configuración: "Config.",
};

// Orden de izquierda a derecha en la barra de abajo (Inicio va aparte, siempre al medio).
const MOBILE_BAR_ORDER: PermKey[] = ["clientes", "profesionales", "agenda", "caja", "asesor_ia", "configuracion"];

type MobileNavEntry = {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permKey: PermKey;
};

// Mismo alto/posición que la nav real (evita salto de layout cuando el rol
// se resuelve), pero sin ningún label ni ícono real — nada que insinúe qué
// rol tiene la cuenta mientras todavía no se sabe.
function MobileBottomNavSkeleton() {
  return (
    <nav
      className="app-barra no-invert lg:hidden fixed inset-x-3 z-40 rounded-full border border-white/10 bg-[rgba(10,10,16,0.78)] backdrop-blur-2xl"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" }}
    >
      <div className="grid h-[58px] grid-cols-7">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center justify-center">
            <div className="h-[22px] w-[22px] rounded-full bg-white/[0.06] animate-pulse" />
          </div>
        ))}
      </div>
    </nav>
  );
}

// Ítems de la barra inferior según rol y permisos. Con un solo ítem (por
// ejemplo, un profesional que solo tiene "Mi Panel") la barra no se muestra:
// no hay nada que elegir. La usan la barra y el AppShell (para no reservar el
// espacio de la barra cuando no aparece).
export function useMobileNavItems() {
  const { permissions, profile, jobTitle, loading } = useAuth();
  const isOwner = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const atiendeClientes = !!profile?.employee_id;
  const isProfessional = profile?.role === "profesional" || atiendeClientes;

  const order =
    profile?.role === "profesional"
      ? MOBILE_NAV_ORDER_PROFESIONAL
      : esRecepcion({ role: profile?.role, job_title: jobTitle })
        ? MOBILE_NAV_ORDER_RECEPCIONISTA
        : MOBILE_NAV_ORDER_DEFAULT;

  // Ya no se recorta a 4 + "Más": los 7 módulos entran directo en la barra,
  // sin texto debajo — el nombre de la sección se ve arriba, en
  // MobileSectionBanner. Si por permisos quedan menos de 7, el grid se
  // redistribuye solo (repeat(items.length, 1fr) siempre ocupa el 100% del
  // ancho, centrado, sin scroll horizontal).
  const items: MobileNavEntry[] = order
    .map((key) => ALL_NAV.find((item) => item.permKey === key))
    .filter((item): item is (typeof ALL_NAV)[number] & { permKey: PermKey } => !!item)
    // Mi Panel solo aparece para quien atiende clientes (tiene su perfil profesional), sea cual sea su rol;
    // el resto de los ítems sigue sus permisos.
    .filter((item) => (item.permKey === "profesionales" ? atiendeClientes : isOwner || permissions[item.permKey] === true))
    .map((item) => {
      if (item.permKey === "profesionales" && isProfessional) {
        return { ...item, label: "Mi Panel", icon: ClipboardList };
      }
      return item;
    });

  return { loading, items, visible: items.length > 1 };
}

function MobileBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { loading, items, visible } = useMobileNavItems();
  const compact = useCompactOnScroll();

  // Mientras se resuelve la sesión/rol (F5, primera carga), profile todavía
  // es null y el rol real no se conoce. Un skeleton neutro (mismo alto, sin
  // items reales) evita mostrar cualquier navegación — el "flash" del menú
  // de administración en cuentas Profesional al recargar.
  if (loading) return <MobileBottomNavSkeleton />;

  // Con un solo ítem (o ninguno) no se muestra la barra.
  if (!visible) return null;

  // Inicio va siempre en el medio de la barra (si la cuenta lo tiene).
  const inicio = items.find((item) => item.permKey === "dashboard");
  // A los costados de Inicio, lo que más se usa (Agenda y Caja), más cerca del pulgar.
  const resto = items
    .filter((item) => item.permKey !== "dashboard")
    .sort((x, y) => MOBILE_BAR_ORDER.indexOf(x.permKey) - MOBILE_BAR_ORDER.indexOf(y.permKey));
  const mitad = Math.floor(resto.length / 2);
  const barItems = inicio ? [...resto.slice(0, mitad), inicio, ...resto.slice(mitad)] : items;

  // Barra fija abajo, en TODAS las pantallas del celular (incluida la Agenda):
  // se monta directo en <body> (portal) para que ningún contenedor de la
  // página (scroll, overflow, transform, stacking context) pueda arrastrarla
  // al hacer scroll, y se le da su propia capa de composición para que iOS no
  // la mueva junto con el contenido. Respeta el safe-area de iPhone; el
  // contenido deja su espacio abajo en <main> (pb-[calc(3.5rem+safe-area)]).
  return (
    <MobileFixedBottom>
    <nav
      className="app-barra no-invert lg:hidden fixed z-40 overflow-hidden rounded-full border border-white/10 bg-[rgba(10,10,16,0.78)] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.10)] backdrop-blur-2xl backdrop-saturate-150 transition-[left,right,bottom] duration-300 ease-out"
      style={{
        position: "fixed",
        left: compact ? "7%" : "12px",
        right: compact ? "7%" : "12px",
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)",
        transform: "translate3d(0, 0, 0)",
        WebkitTransform: "translate3d(0, 0, 0)",
        willChange: "transform",
      }}
    >
      <div
        className={cn("grid items-center px-1.5 transition-[height] duration-300 ease-out", compact ? "h-[50px]" : "h-[58px]")}
        style={{ gridTemplateColumns: `repeat(${barItems.length}, minmax(0, 1fr))` }}
      >
        {barItems.map((item) => {
          const active = pathname === item.to;
          const Icon = item.icon;
          const label = MOBILE_NAV_SHORT_LABEL[item.label] ?? item.label;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-label={item.label}
              title={item.label}
              className="flex min-w-0 items-center justify-center transition active:scale-[0.92]"
            >
              {/* El ítem activo se marca con una pastilla más clara y su nombre, como en Instagram. */}
              <span
                className={cn(
                  "flex w-full flex-col items-center justify-center gap-0.5 rounded-full transition-all duration-300",
                  compact ? "h-[40px]" : "h-[46px]",
                  active ? "bg-gradient-to-b from-sky-400/35 to-violet-500/45 shadow-[0_0_16px_rgba(139,92,246,0.55)] ring-1 ring-violet-300/40" : "bg-transparent",
                )}
              >
                <Icon className={cn("transition-all", compact ? "h-[20px] w-[20px]" : "h-[22px] w-[22px]", active ? "text-white" : "text-white/70")} />
                {active && !compact && (
                  <span className="max-w-full truncate px-0.5 text-[9px] font-semibold leading-none text-white">{label}</span>
                )}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
    </MobileFixedBottom>
  );
}

// Al bajar con el dedo (scroll hacia abajo) la barra se achica; al subir o al estar
// arriba de todo vuelve a su tamaño. Escucha el scroll de cualquier contenedor de la página.
function useCompactOnScroll() {
  const [compact, setCompact] = React.useState(false);
  React.useEffect(() => {
    const last = new WeakMap<EventTarget, number>();
    function onScroll(e: Event) {
      const t = e.target as Element | Document;
      const el = t === document ? document.scrollingElement : (t as Element);
      if (!el) return;
      if (el !== document.scrollingElement && (el as Element).clientHeight < 300) return;
      const y = (el as Element).scrollTop;
      const prev = last.get(t) ?? y;
      const delta = y - prev;
      if (y <= 16) setCompact(false);
      else if (delta > 8) setCompact(true);
      else if (delta < -8) setCompact(false);
      if (Math.abs(delta) > 8 || y <= 16) last.set(t, y);
    }
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
  }, []);
  return compact;
}

// Monta a sus hijos en document.body (solo en el cliente). Evita que un
// contenedor con scroll/overflow/transform de la página convierta a la barra
// "fixed" en algo que se mueve con el contenido.
function MobileFixedBottom({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

export function AppSidebar() {
  const { branches, profile } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { items: navItems } = useMobileNavItems();
  const hasBranchBar = branches.length > 0 && profile?.role !== "profesional";
  // Celular: la cabecera completa (logo, tema, WWW, campanita, perfil y sucursal) vive solo en Inicio. En las
  // demás secciones no hay cabecera: el nombre de la sección ya se ve en la barra de abajo. Si la persona
  // no tiene Inicio, se mantiene la completa (si no, se quedaría sin perfil ni cerrar sesión).
  const tieneInicio = navItems.some((i) => i.to === "/dashboard");
  const seccion = navItems.find((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
  // Mi Panel lleva la cabecera completa en todas las cuentas, tengan o no Inicio.
  const miPanel = seccion?.to === "/professionals" && !!profile?.employee_id;
  const compacta = tieneInicio && !!seccion && seccion.to !== "/dashboard" && !miPanel;
  return (
    <>
      <header
        className={cn(
          "app-encabezado sticky top-0 z-40 w-full border-white/10 bg-black",
          // Con selector de sucursal abajo (celular), sin línea entre los dos: forman un solo bloque.
          hasBranchBar ? "lg:border-b" : "border-b",
          compacta && "max-lg:hidden",
        )}
      >
        <div className="max-w-[1600px] mx-auto h-12 px-4 sm:px-6 lg:px-8 flex items-center gap-3">
          <Brand />

          {/* Desktop nav */}
          <div className="hidden lg:flex flex-1 justify-center">
            <NavItems />
          </div>

          {/* Right cluster */}
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            {/* Selector de sucursal — único en toda la app, siempre visible.
                Cerca del perfil/menú de usuario en desktop (ver spec: "cerca
                del nombre/logo o del perfil"). Con 1 sola sucursal muestra
                solo el nombre (sin dropdown) — mismo componente que ya usa
                la página pública. */}
            <div className="hidden lg:block">
              <BranchSelector />
            </div>
            {/* El WWW de cada profesional es su perfil en la reserva; el del sitio es de quien administra. */}
            {profile?.employee_id && (profile.role === "profesional" || miPanel) ? <PerfilWwwMenu employeeId={profile.employee_id} /> : <PublicSiteMenu />}
            <CampanitaNotificaciones />
            <UserMenu />
          </div>
        </div>
      </header>

      {/* Mobile: selector de sucursal, franja chica (h-9, altura fija — ver
          MOBILE_BRANCH_BAR_PX) y siempre visible, debajo del header —
          independiente de MobileSectionBanner (que se oculta en algunas
          rutas sin permiso/banner) para que el contexto de sucursal nunca
          desaparezca. MobileSectionBanner suma esta altura a su propio
          offset para no superponerse (dos sticky con el mismo `top` se
          pisan, no se apilan solos). */}
      {hasBranchBar && !compacta && !miPanel && (
        <div className="app-encabezado lg:hidden sticky top-12 z-30 flex h-12 items-center justify-center border-b border-white/[0.06] bg-black pb-1.5">
          <BranchSelector />
        </div>
      )}

      {/* Sin franja con el nombre de la sección en el celular: la barra de abajo ya marca dónde estás. */}
      <MobileBottomNav />
    </>
  );
}
