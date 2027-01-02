import { acentoPublico } from "@/lib/color-acento";
import { createFileRoute, Link } from "@tanstack/react-router";
import { InstagramIcon } from "@/components/icons/instagram-icon";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { ConMantenimiento } from "@/components/public-mantenimiento";
import { fusionarConfigSucursal, identidadSucursal } from "@/lib/config-sucursal";
import { guardarTokenDeInicio, tokenGuardado } from "@/lib/push";
import { PushAvisosButton } from "@/components/push-avisos-button";
import { publicButtonStyle } from "@/lib/public-button";
import { COVER_ASPECT_CLASS } from "@/lib/cover-frame";
import { NeonFrame, neonPalette } from "@/components/neon-frame";
import {
  CoverSweep,
  EntryEffectStyles,
  EntrySplash,
  avatarFxStyle,
  coverFxStyle,
  normalizeEntryEffect,
  type EntryEffectKey,
} from "@/components/entry-effects";
import { getPublicFont, publicFontsStylesheet } from "@/lib/public-fonts";
import { PublicDecor, normalizePublicDecor, type PublicDecorKey } from "@/components/public-decor";
import { ReviewsStrip, type PublicReview } from "@/components/public-reviews";
import { visibilidadResenas } from "@/lib/resenas-negocio";
import { PublicServicesList } from "@/components/public-services";
import type { EmployeeServiceOverrideMap } from "@/lib/service-pricing";
import { AnnouncementBubble, PublicHero } from "@/components/public-hero";
import { activeAnnouncement } from "@/lib/announcement";
import { normalizePublicNeon, type PublicNeonKey } from "@/lib/public-neon";
import { normalizePublicBg, pageBackground, type PublicBgKey } from "@/lib/public-theme";
import * as React from "react";
import { useCanalReserva } from "@/lib/canal-reserva";
import { supabase } from "@/integrations/supabase/client";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Crown,
  ExternalLink,
  Info,
  Instagram,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Star,
  X,
  ChevronDown,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ServiceImage } from "@/components/ui/service-image";
import { applyCatalogOrder, extractCatalogOrderMap } from "@/lib/catalog-order";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/negocio/$slug")({
  head: () => ({
    meta: [
      { title: "Perfil del negocio — Clippr" },
      { name: "description", content: "Conocé el local, sus servicios y reservá tu turno online." },
    ],
  }),
  component: PublicProfilePageConMantenimiento,
});

// En mantenimiento (botón WWW) se muestra el aviso en lugar de la página y no se puede reservar.
function PublicProfilePageConMantenimiento() {
  const { slug } = Route.useParams();
  return <PaginaNegocio slug={slug} />;
}

// `sucursal`: id de la sucursal del enlace myclippr.com/<negocio>/<sucursal> (sin él, la principal).
export function PaginaNegocio({ slug, sucursal }: { slug: string; sucursal?: string | null }) {
  useCanalReserva(slug);
  return (
    <ConMantenimiento slug={slug} sucursal={sucursal ?? null}>
      <PublicProfilePage key={sucursal ?? "principal"} slug={slug} sucursal={sucursal ?? null} />
    </ConMantenimiento>
  );
}

type Business = {
  id: string;
  name: string;
  slug?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  instagram?: string | null;
  logo_url?: string | null;
  accent_color?: string | null;
  avatar_url?: string | null;
  cover_url?: string | null;
};

type Employee = {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  is_active?: boolean | null;
  role?: string | null;
};

type Service = {
  id: string;
  name: string;
  price: number | null;
  duration_min?: number | null;
  is_active?: boolean | null;
  image_url?: string | null;
  image_position?: string | null;
  category?: string | null;
  cash_discount?: number | null;
  description?: string | null;
};

type DayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";
type DaySchedule = { enabled: boolean; start: string; end: string };
type ScheduleMap = Record<DayKey, DaySchedule>;

type PublicBranch = { id: string; name: string; address: string | null; slug?: string | null; is_principal?: boolean | null; enMantenimiento?: boolean };

const PUBLIC_BRANCH_STORAGE_PREFIX = "clippr_public_branch_";

// Candidato a sucursal activa: ?sucursal=<id> en la URL (si vino de un link
// con sucursal ya elegida, ej. desde /negocio) tiene prioridad sobre lo
// guardado de una visita anterior. Se valida contra la lista real más abajo
// — nunca se confía en el id crudo (podría ser viejo/de otro negocio).
function readStoredBranchId(slug: string): string | null {
  if (typeof window === "undefined") return null;
  const fromQuery = new URLSearchParams(window.location.search).get("sucursal");
  if (fromQuery) return fromQuery;
  try {
    return window.localStorage.getItem(`${PUBLIC_BRANCH_STORAGE_PREFIX}${slug}`);
  } catch {
    return null;
  }
}
type LandingColors = { primary?: string; secondary?: string; accent?: string; buttonText?: string };
type LandingTheme = "dark" | "light";
type FeaturedClient = {
  id?: string;
  name: string;
  category: string;
  image_url?: string;
  active?: boolean;
  order?: number;
  // Solo se usan cuando category === "Futbolista".
  club_name?: string;
  club_logo_url?: string;
};

type PublicBranding = {
  font?: string | null;
  entry_effect?: string | null;
  bg_style?: string | null;
  decor?: string | null;
  neon?: string | null;
  featured_service_id?: string | null;
  featured_service_desc?: string | null;
  promo_service_ids?: string[] | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  instagram?: string | null;
  website?: string | null;
  description?: string | null;
  profile_note?: string | null;
  profile_note_active?: boolean | null;
  additional_info?: string[] | null;
  portfolio_urls?: string[] | null;
  featured_clients?: FeaturedClient[] | null;
  avatar_position?: string | null;
  cover_position?: string | null;
  portfolio_positions?: string[] | null;
  featured_positions?: Record<string, string> | null;
  colors?: LandingColors | null;
  theme?: LandingTheme | null;
};

const DISPLAY_DAYS: { key: DayKey; label: string; short: string }[] = [
  { key: "mon", label: "Lunes", short: "lunes" },
  { key: "tue", label: "Martes", short: "martes" },
  { key: "wed", label: "Miércoles", short: "miércoles" },
  { key: "thu", label: "Jueves", short: "jueves" },
  { key: "fri", label: "Viernes", short: "viernes" },
  { key: "sat", label: "Sábado", short: "sábado" },
  { key: "sun", label: "Domingo", short: "domingo" },
];

const DAY_KEYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function extractBranding(schedule: unknown): PublicBranding {
  if (!schedule || typeof schedule !== "object") return {};
  const branding = (schedule as Record<string, any>)._branding;
  return branding && typeof branding === "object" ? branding : {};
}

function extractCatalogImages(schedule: unknown): Record<string, string> {
  if (!schedule || typeof schedule !== "object") return {};
  const imgs = (schedule as Record<string, unknown>)._catalogImages;
  if (!imgs || typeof imgs !== "object") return {};
  const map: Record<string, string> = {};
  for (const [id, url] of Object.entries(imgs as Record<string, unknown>)) {
    if (id.trim() && typeof url === "string" && url) map[id] = url;
  }
  return map;
}

function extractCatalogImagePositions(schedule: unknown): Record<string, string> {
  if (!schedule || typeof schedule !== "object") return {};
  const positions = (schedule as Record<string, unknown>)._catalogImagePositions;
  if (!positions || typeof positions !== "object") return {};
  const map: Record<string, string> = {};
  for (const [id, value] of Object.entries(positions as Record<string, unknown>)) {
    if (id.trim() && typeof value === "string" && value.trim()) map[id] = value;
  }
  return map;
}

function normalizePortfolio(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((url): url is string => typeof url === "string" && url.trim().length > 0).slice(0, 3)
    : [];
}


function normalizeAdditionalInfo(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object") {
        const row = item as Record<string, unknown>;
        if (row.active === false) return "";
        return typeof row.label === "string" ? row.label : "";
      }
      return "";
    })
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .slice(0, 12);
}


function normalizeFeaturedClients(value: unknown): FeaturedClient[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item, index) => {
      const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
      return {
        id: typeof row.id === "string" ? row.id : `featured-${index}`,
        name: typeof row.name === "string" ? row.name.trim() : "",
        category: typeof row.category === "string" ? row.category : "Otro",
        image_url: typeof row.image_url === "string" ? row.image_url : "",
        active: row.active !== false,
        order: Number.isFinite(Number(row.order)) ? Number(row.order) : index,
        // El club y su escudo ya no se muestran: todos los tipos llevan solo una imagen.
        club_name: "",
        club_logo_url: typeof row.club_logo_url === "string" ? row.club_logo_url : "",
      };
    })
    .filter((item) => item.active !== false && (item.name || item.image_url))
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
}

function normalizeBooleanMap(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key.trim().length > 0)
      .map(([key, next]) => [key, next !== false]),
  );
}

function extractPublicVisibility(schedule: unknown) {
  if (!schedule || typeof schedule !== "object") {
    return { services: {}, employees: {} } as { services: Record<string, boolean>; employees: Record<string, boolean> };
  }
  const source = schedule as Record<string, unknown>;
  const visibility = (source._publicVisibility ?? {}) as Record<string, unknown>;
  return {
    services: normalizeBooleanMap(visibility.services ?? source._serviceReservable),
    employees: normalizeBooleanMap(visibility.employees ?? source._employeeOnline),
  };
}

function normalizeSchedule(value: unknown): ScheduleMap | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, any>;
  let found = false;
  const next = {} as ScheduleMap;
  for (const key of DAY_KEYS) {
    const day = source[key];
    if (day && typeof day === "object") {
      found = true;
      next[key] = {
        enabled: day.enabled !== false,
        start: typeof day.start === "string" ? day.start : "09:00",
        end: typeof day.end === "string" ? day.end : "20:00",
      };
    } else {
      next[key] = { enabled: false, start: "09:00", end: "20:00" };
    }
  }
  return found ? next : null;
}

function getTodayKey(): DayKey {
  const jsDay = new Date().getDay();
  return DAY_KEYS[jsDay] ?? "mon";
}

function minutesFromTime(value: string) {
  const [hour = "0", minute = "0"] = value.split(":");
  return Number(hour) * 60 + Number(minute);
}

// Imagen del portafolio con efecto al hacer scroll: se agranda al llegar al centro de la pantalla y se achica al irse.
function ScrollZoomTile({ children, onClick, index }: { children: React.ReactNode; onClick: () => void; index: number }) {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const dist = Math.abs(r.top + r.height / 2 - vh / 2) / (vh * 0.65);
      const t = Math.max(0, 1 - Math.min(1, dist));
      const eased = t * t * (3 - 2 * t);
      el.style.transform = `scale(${(0.86 + 0.14 * eased).toFixed(3)})`;
      el.style.opacity = String((0.55 + 0.45 * eased).toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      data-pos-kind="portfolio"
      data-pos-index={index}
      onClick={onClick}
      className="aspect-[4/3] overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03] text-left will-change-transform"
    >
      {children}
    </button>
  );
}

function getTodayStatus(schedule: ScheduleMap | null) {
  if (!schedule) return "Consultá disponibilidad al reservar";
  const todayKey = getTodayKey();
  const today = schedule[todayKey];
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (today?.enabled) {
    const start = minutesFromTime(today.start);
    const end = minutesFromTime(today.end);
    if (currentMinutes < start) return `Cerrado · Abre hoy a las ${today.start}`;
    if (currentMinutes <= end) return `Abierto · Cierra hoy a las ${today.end}`;
  }

  for (let offset = 1; offset <= 7; offset += 1) {
    const key = DAY_KEYS[(DAY_KEYS.indexOf(todayKey) + offset) % DAY_KEYS.length];
    const next = schedule[key];
    if (next?.enabled) {
      const label = offset === 1 ? "mañana" : DISPLAY_DAYS.find((day) => day.key === key)?.short ?? "próximo día";
      return `Cerrado · Abre ${label} a las ${next.start}`;
    }
  }
  return "Cerrado";
}

function mapsUrl(address?: string | null) {
  if (!address) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function cleanInstagram(value?: string | null) {
  return value?.replace(/^@/, "").trim() ?? "";
}

function getHueFromHex(hex?: string | null) {
  const clean = String(hex || "").replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) return 42;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

function mapDarkFilter(accentColor: string) {
  const hue = getHueFromHex(accentColor);
  return `invert(92%) hue-rotate(${180 + hue}deg) saturate(220%) brightness(58%) contrast(112%)`;
}

// Tarjeta oscura con un glow de color muy sutil detrás (estilo Stripe/Linear/Raycast).
// No cambia el fondo de la tarjeta; sólo agrega luz difusa con los colores configurados.
function GlowCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="relative">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-1 rounded-[2rem] opacity-[0.10] blur-2xl"
        style={{
          background:
            "radial-gradient(60% 70% at 18% 0%, var(--c-primary), transparent 70%), radial-gradient(55% 70% at 100% 100%, var(--c-secondary), transparent 70%)",
        }}
      />
      <div className={"public-card relative rounded-3xl border shadow-xl " + className}>
        {children}
      </div>
    </div>
  );
}

// Distribución de "Confían en nosotros" según cuánta gente hay cargada —
// misma cantidad de columnas en todos los tamaños de pantalla (no depende
// del viewport, depende de cuántas tarjetas hay), para que 4 personas se
// vean siempre "2 arriba y 2 abajo", 5 siempre "3 arriba y 2 abajo", 6
// siempre "3 arriba y 3 abajo". Con más de 6 (solo puede pasar dentro de
// "Ver todos", agrupado por categoría) no hay una distribución prolija
// única para todos los casos, ahí se cae a 3 columnas siempre.
function featuredCols(count: number): number {
  if (count <= 1) return 1;
  if (count === 2 || count === 4) return 2;
  return 3;
}

// Ancho de cada tarjeta como flexbox (no CSS grid): con grid, una fila
// incompleta (el caso de 5 personas: 3 arriba y 2 abajo) queda pegada a la
// izquierda con un hueco vacío a la derecha. flex-wrap + justify-center
// centra automáticamente cualquier fila incompleta, sin casos especiales.
// El cálculo replica gap-1 (mobile) / gap-1.5 (desktop) descontado del
// ancho de cada tarjeta, para que N tarjetas + sus gaps sumen exactamente
// el 100% del contenedor — el gap más chico posible que sigue viéndose
// prolijo es lo que más ancho real le devuelve a cada tarjeta.
function featuredCardWidthClass(cols: number): string {
  if (cols <= 1) return "w-full shrink-0";
  if (cols === 2) return "w-[calc(50%-0.125rem)] sm:w-[calc(50%-0.1875rem)] shrink-0";
  return "w-[calc(33.333%-0.1667rem)] sm:w-[calc(33.333%-0.25rem)] shrink-0";
}

// Tarjeta de una persona en "Confían en nosotros" — la usan tanto la grilla
// principal como el modal "Ver todos" (mismo diseño en los dos lugares a
// propósito: nunca dos versiones distintas de la misma tarjeta). La foto es
// el elemento protagonista (aspect-square, object-cover, ocupa todo el
// ancho de la tarjeta) y es lo único tapeable — abre la foto ampliada.
// Nombre / categoría / club quedan debajo, con jerarquía clara.
function FeaturedClientCard({
  item,
  isLight,
  imagePosition,
  onZoom,
  className = "",
}: {
  item: FeaturedClient;
  isLight: boolean;
  imagePosition?: string;
  onZoom: (item: FeaturedClient) => void;
  className?: string;
}) {
  const isFootballer = item.category === "Futbolista" && Boolean(item.club_name);
  return (
    <div
      className={
        (isLight
          ? "border-zinc-200 bg-white shadow-[0_0_42px_rgba(168,85,247,0.14)]"
          : "border-white/10 bg-white/[0.055] shadow-[0_0_42px_rgba(168,85,247,0.2)]") +
        " overflow-hidden rounded-3xl border transition hover:-translate-y-0.5 " +
        className
      }
    >
      <button
        type="button"
        data-pos-kind="featured"
        data-pos-id={item.id}
        onClick={() => item.image_url && onZoom(item)}
        disabled={!item.image_url}
        className={
          (isLight ? "bg-zinc-100" : "bg-white/5") +
          // aspect-[1/1.05] (no aspect-square): mismo ancho de siempre
          // (no toca featuredCols/featuredCardWidthClass), pero ~5% más
          // alta — la foto gana un poco más de protagonismo sin romper la
          // grilla.
          " grid aspect-[1/1.05] w-full place-items-center overflow-hidden disabled:cursor-default"
        }
        aria-label={item.image_url ? `Ampliar foto de ${item.name}` : undefined}
      >
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            className="h-full w-full object-cover transition duration-300 hover:scale-105"
            style={{ objectPosition: imagePosition || "50% 50%" }}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span className={(isLight ? "text-zinc-700" : "text-white/80") + " text-4xl font-bold"}>
            {item.name.slice(0, 1)}
          </span>
        )}
      </button>
      {/* flex-col + justify-center (sin items-center: así los hijos
          heredan el stretch por default y el ancho completo que necesita
          `truncate` para poder cortar con "..." en vez de desbordar) sobre
          un min-h fijo — el nombre/categoría/club quedan centrados
          verticalmente y la altura del bloque es IDÉNTICA en todas las
          tarjetas, tengan club o no: el min-h es el piso común y
          justify-center absorbe la diferencia cuando una tarjeta tiene
          menos contenido (sin club, o con club pero sin logo) que otra. */}
      <div className="flex min-h-[58px] flex-col justify-center px-2 py-1 text-center sm:min-h-[68px] sm:px-3 sm:py-1.5">
        <p className="truncate text-[12px] font-semibold leading-tight sm:text-[14px]">{item.name}</p>
        <p className={(isLight ? "text-zinc-500" : "text-white/50") + " mt-0.5 truncate text-[10px] leading-tight sm:text-[11px]"}>
          {item.category}
        </p>
        {/* Bloque del club (logo a la izquierda, nombre a la derecha,
            centrado como un solo grupo): SIEMPRE se renderiza (con
            `invisible` cuando no aplica) para que todas las tarjetas
            reserven el mismo piso de altura — ver el comentario del min-h
            arriba. Sin logo cargado no se dibuja ningún ícono de
            reemplazo, solo el nombre del club centrado. */}
        <div
          className={
            // gap-1/sm:gap-1.5 da una separación uniforme y prolija entre
            // escudo y nombre (escudo ahora más chico, h-4 w-4 — ver más
            // abajo — así no le compite en protagonismo al nombre).
            //
            // justify-center SIEMPRE (no según un umbral de longitud): el
            // grupo escudo+nombre queda centrado con el mismo espacio libre
            // a los dos lados sin importar cuántas letras tenga el club, y
            // se recentra solo a medida que el nombre cambia de largo —
            // sin saltos ni casos especiales.
            //
            // SIN sangrado (sin -mx): esta fila se queda dentro del
            // px-2/sm:px-3 normal del contenedor padre, igual que el
            // nombre y la categoría de arriba. Lo probamos con bleed
            // (-mx-2/-mx-3, cancelando el padding) y el escudo terminaba
            // demasiado cerca de la esquina inferior izquierda de la
            // tarjeta: como el borde es rounded-3xl (radio de 24px), la
            // curva "come" varios px horizontales incluso ANTES de llegar
            // al borde recto, así que 0px de inset ahí SÍ se corta contra
            // el overflow-hidden de la tarjeta. Con el padding normal de
            // 8px/12px como piso mínimo, el escudo (shrink-0, nunca se
            // achica) queda siempre con margen de sobra respecto a esa
            // curva. El <span> truncado absorbe todo el ajuste: con
            // nombres muy largos se acorta con "..." en vez de forzar más
            // ancho para la fila.
            "mt-0 flex items-center justify-center gap-1 sm:gap-1.5" +
            (isFootballer ? "" : " invisible")
          }
        >
          {item.club_logo_url ? (
            <img
              src={item.club_logo_url}
              alt={item.club_name || ""}
              // rounded-full + object-cover: el contenedor es 1:1 (h-4 w-4)
              // así que rounded-full siempre da un círculo perfecto, y
              // cover rellena ese círculo completo recortando el sobrante
              // (centrado por default) en vez de dejar letterboxing — así
              // un escudo con foto vertical/horizontal no se ve ovalado ni
              // con espacios raros. h-4 w-4 (antes h-6 w-6) para que el
              // escudo no le robe protagonismo al nombre del club.
              className="h-4 w-4 shrink-0 rounded-full bg-white/10 object-cover ring-1 ring-white/15"
              loading="lazy"
              decoding="async"
            />
          ) : null}
          <span className={(isLight ? "text-zinc-500" : "text-white/50") + " max-w-full truncate text-[10px] font-bold leading-tight sm:text-[11px]"}>
            {item.club_name || " "}
          </span>
        </div>
      </div>
    </div>
  );
}

function PublicProfilePage({ slug, sucursal }: { slug: string; sucursal: string | null }) {

  // App instalada desde el correo: guarda el link del turno que viaja en la dirección de inicio.
  const [appInstalada, setAppInstalada] = React.useState(false);
  const [vinculada, setVinculada] = React.useState(false);
  React.useEffect(() => {
    guardarTokenDeInicio(slug);
    setVinculada(Boolean(tokenGuardado(slug)));
    setAppInstalada(
      window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true,
    );
  }, [slug]);

  const [loading, setLoading] = React.useState(true);
  const hasLoadedOnce = React.useRef(false);
  const [business, setBusiness] = React.useState<Business | null>(null);
  const [branches, setBranches] = React.useState<PublicBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string | null>(null);
  // Sucursal secundaria que se está mostrando (null = la principal).
  const [secundariaId, setSecundariaId] = React.useState<string | null>(null);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [services, setServices] = React.useState<Service[]>([]);
  const [schedule, setSchedule] = React.useState<ScheduleMap | null>(null);
  const [portfolioUrls, setPortfolioUrls] = React.useState<string[]>([]);
  const [portfolioPositions, setPortfolioPositions] = React.useState<string[]>([]);
  const [avatarPosition, setAvatarPosition] = React.useState("50% 50%");
  const [coverPosition, setCoverPosition] = React.useState("50% 50%");
  const [featuredPositions, setFeaturedPositions] = React.useState<Record<string, string>>({});
  const [featuredClients, setFeaturedClients] = React.useState<FeaturedClient[]>([]);
  const [showAllFeaturedClients, setShowAllFeaturedClients] = React.useState(false);
  // Foto de una persona de "Confían en nosotros" ampliada en modal — separado
  // del lightbox del portafolio porque no hay noción de "siguiente/anterior"
  // acá, es una sola foto por persona.
  const [zoomedFeaturedClient, setZoomedFeaturedClient] = React.useState<FeaturedClient | null>(null);
  const [description, setDescription] = React.useState<string>("");
  const [profileNote, setProfileNote] = React.useState<string>("");
  const [additionalInfo, setAdditionalInfo] = React.useState<string[]>([]);
  const [colors, setColors] = React.useState<LandingColors>({});
  const [fontKey, setFontKey] = React.useState<string | null>(null);
  // Efecto de entrada (Configuración → Efectos). En la vista previa de Configuración no corre
  // solo: se reproduce únicamente cuando se prueba un efecto.
  const [entryEffect, setEntryEffect] = React.useState<EntryEffectKey>("neon");
  const [bgStyle, setBgStyle] = React.useState<PublicBgKey>("degrade");
  const [decor, setDecor] = React.useState<PublicDecorKey>("none");
  const [neonKey, setNeonKey] = React.useState<PublicNeonKey>("ambos");
  const [promoIds, setPromoIds] = React.useState<string[]>([]);
  const [featuredService, setFeaturedService] = React.useState<{ id: string | null; description: string }>({ id: null, description: "" });
  const [employeeOverrides, setEmployeeOverrides] = React.useState<EmployeeServiceOverrideMap>({});
  // Se detecta después de montar (no al inicializar) para que el HTML del servidor y el del cliente coincidan.
  const [isPreview, setIsPreview] = React.useState(false);
  // Si ya llegó lo que se está editando, la carga de lo guardado no lo pisa.
  const draftVisualRecibido = React.useRef(false);
  React.useEffect(() => {
    const esPreview = new URLSearchParams(window.location.search).get("preview") === "1";
    setIsPreview(esPreview);
    // En la vista previa, al llegar al final del scroll no se arrastra la pantalla de atrás.
    if (esPreview) {
      document.documentElement.style.overscrollBehavior = "contain";
      document.body.style.overscrollBehavior = "contain";
    }
  }, []);
  const [effectRun, setEffectRun] = React.useState(0);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [previewSplash, setPreviewSplash] = React.useState(false);
  const lastEffectNonce = React.useRef(0);
  const [theme, setTheme] = React.useState<LandingTheme>("dark");
  // Tema real del negocio, conocido ANTES de renderizar el loader. Nunca arranca en
  // "dark" ni "light" por defecto: hasta que no se resuelve desde business_settings, el
  // loader no se muestra, para que jamás aparezca con el tema contrario al configurado.
  const [resolvedTheme, setResolvedTheme] = React.useState<"light" | "dark" | null>(null);
  const [selectedPortfolioIndex, setSelectedPortfolioIndex] = React.useState<number | null>(null);
  const [headerStats, setHeaderStats] = React.useState<{
    clientsAttended: number;
    servicesCompleted: number;
    startDate: string | null;
  } | null>(null);

  // Bloquean el scroll del fondo mientras cualquiera de estos dos modales
  // está abierto. useBodyScrollLock lleva un contador propio, así que se
  // pueden anidar sin problema (abrir la foto ampliada desde adentro de
  // "Ver todos" no desbloquea el scroll de golpe al cerrar solo una).
  useBodyScrollLock(showAllFeaturedClients);
  useBodyScrollLock(zoomedFeaturedClient !== null);

  // Cerrar los modales de "Confían en nosotros" con Escape, igual que con
  // el click afuera / la X.
  React.useEffect(() => {
    if (!showAllFeaturedClients && !zoomedFeaturedClient) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (zoomedFeaturedClient) setZoomedFeaturedClient(null);
      else setShowAllFeaturedClients(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAllFeaturedClients, zoomedFeaturedClient]);

  // Avisa a la vista previa que ya hay contenido, para que saque su indicador de carga.
  React.useEffect(() => {
    if (loading || window.parent === window) return;
    if (new URLSearchParams(window.location.search).get("preview") !== "1") return;
    window.parent.postMessage({ type: "clippr:preview-ready" }, window.location.origin);
  }, [loading]);

  // Vista previa en vivo desde Configuración (iframe con ?preview=1): recibe el borrador
  // por postMessage y lo aplica sin esperar al guardado.
  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get("preview") !== "1") return;
    // En la vista previa no se muestra la barra de scroll (se puede seguir desplazando).
    const hideScroll = document.createElement("style");
    hideScroll.textContent = "html,body,*{scrollbar-width:none !important}html::-webkit-scrollbar,body::-webkit-scrollbar,*::-webkit-scrollbar{display:none !important;width:0 !important;height:0 !important}";
    document.head.appendChild(hideScroll);
    // Ajuste de imágenes arrastrándolas en la vista previa (portada, foto de perfil y portafolio):
    // se mueve el encuadre (object-position) y el nuevo valor se le avisa al editor.
    const dragCss = document.createElement("style");
    dragCss.textContent = "[data-pos-kind]{cursor:grab;touch-action:none;user-select:none}[data-pos-kind]:active{cursor:grabbing}[data-pos-kind] img{transform:none !important;-webkit-user-drag:none}";
    document.head.appendChild(dragCss);
    type PosDrag = { host: HTMLElement; img: HTMLImageElement; kind: string; index: number | string | null; sx: number; sy: number; px: number; py: number; nx: number; ny: number; moved: boolean };
    let drag: PosDrag | null = null;
    let suppressClick = false;
    const clamp = (v: number) => Math.max(0, Math.min(100, v));
    function onDown(ev: PointerEvent) {
      const host = (ev.target as HTMLElement | null)?.closest?.("[data-pos-kind]") as HTMLElement | null;
      const img = host?.querySelector("img") as HTMLImageElement | null;
      if (!host || !img || !img.naturalWidth) return;
      const parts = (getComputedStyle(img).objectPosition || "50% 50%").split(" ");
      const px = parseFloat(parts[0]) || 50;
      const py = parseFloat(parts[1] ?? parts[0]) || 50;
      const idx = host.getAttribute("data-pos-index");
      const pid = host.getAttribute("data-pos-id");
      drag = { host, img, kind: host.getAttribute("data-pos-kind") || "", index: pid !== null ? pid : idx === null ? null : Number(idx), sx: ev.clientX, sy: ev.clientY, px, py, nx: px, ny: py, moved: false };
      host.setPointerCapture?.(ev.pointerId);
    }
    function onMove(ev: PointerEvent) {
      if (!drag) return;
      const { img } = drag;
      const cw = img.clientWidth;
      const ch = img.clientHeight;
      const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
      const ox = img.naturalWidth * scale - cw;
      const oy = img.naturalHeight * scale - ch;
      const dx = ev.clientX - drag.sx;
      const dy = ev.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      drag.nx = ox > 1 ? clamp(drag.px - (dx / ox) * 100) : drag.px;
      drag.ny = oy > 1 ? clamp(drag.py - (dy / oy) * 100) : drag.py;
      img.style.objectPosition = `${drag.nx.toFixed(1)}% ${drag.ny.toFixed(1)}%`;
    }
    function onUp() {
      if (!drag) return;
      if (drag.moved) {
        suppressClick = true;
        window.setTimeout(() => (suppressClick = false), 0);
        window.parent.postMessage(
          { type: "clippr:preview-position", kind: drag.kind, index: drag.index, position: `${drag.nx.toFixed(1)}% ${drag.ny.toFixed(1)}%` },
          window.location.origin,
        );
      }
      drag = null;
    }
    function onClickCapture(ev: MouseEvent) {
      if (suppressClick) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    document.addEventListener("click", onClickCapture, true);
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; draft?: Record<string, any> } | null;
      if (d && d.type === "clippr:preview-refresh") {
        setReloadTick((t) => t + 1);
        return;
      }
      // El editor avisa qué campo se está escribiendo: la vista previa se desplaza hasta el lugar donde se muestra.
      if (d && d.type === "clippr:preview-focus") {
        const section = (d as { section?: string }).section;
        if (section === "hero") {
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const el = section ? (document.querySelector(`[data-preview-section="${section}"]`) as HTMLElement | null) : null;
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.style.transition = "outline-color .3s";
          el.style.outline = "2px solid rgba(139,92,246,.95)";
          el.style.outlineOffset = "6px";
          el.style.borderRadius = "20px";
          window.setTimeout(() => {
            el.style.outline = "2px solid transparent";
          }, 1600);
        }
        return;
      }
      if (!d || d.type !== "clippr:preview-draft" || !d.draft) return;
      const dr = d.draft;
      draftVisualRecibido.current = true;
      if (dr.colors && typeof dr.colors === "object") setColors(dr.colors as LandingColors);
      if (dr.theme) setTheme(dr.theme === "light" ? "light" : "dark");
      if ("font" in dr) setFontKey(typeof dr.font === "string" ? dr.font : null);
      if (typeof dr.effect === "string") setEntryEffect(normalizeEntryEffect(dr.effect));
      if (typeof dr.bg === "string") setBgStyle(normalizePublicBg(dr.bg));
      if (typeof dr.decor === "string") setDecor(normalizePublicDecor(dr.decor));
      if (typeof dr.neon === "string") setNeonKey(normalizePublicNeon(dr.neon));
      if (typeof dr.effectNonce === "number" && dr.effectNonce > lastEffectNonce.current) {
        lastEffectNonce.current = dr.effectNonce;
        // Simula la carga (pantalla con el logo) y después corre la animación de entrada.
        setPreviewSplash(true);
        window.setTimeout(() => {
          setPreviewSplash(false);
          setEffectRun((r) => r + 1);
        }, 1700);
      }
      if (dr.schedule && typeof dr.schedule === "object") setSchedule(dr.schedule as ScheduleMap);
      if (typeof dr.description === "string") setDescription(dr.description.trim());
      if (Array.isArray(dr.additionalInfo)) setAdditionalInfo(normalizeAdditionalInfo(dr.additionalInfo));
      if (Array.isArray(dr.portfolioUrls)) setPortfolioUrls(normalizePortfolio(dr.portfolioUrls));
      if (Array.isArray(dr.portfolioPositions)) setPortfolioPositions(dr.portfolioPositions as string[]);
      if (Array.isArray(dr.featuredClients)) setFeaturedClients(normalizeFeaturedClients(dr.featuredClients));
      if (dr.featuredPositions && typeof dr.featuredPositions === "object") setFeaturedPositions(dr.featuredPositions as Record<string, string>);
      if ("startDate" in dr) {
        const sd = typeof dr.startDate === "string" && dr.startDate ? (dr.startDate as string) : null;
        setHeaderStats((h) => ({ clientsAttended: h?.clientsAttended ?? 0, servicesCompleted: h?.servicesCompleted ?? 0, startDate: sd }));
      }
      if (typeof dr.coverPosition === "string") setCoverPosition(dr.coverPosition);
      if (typeof dr.avatarPosition === "string") setAvatarPosition(dr.avatarPosition);
      setBusiness((b) =>
        b
          ? {
              ...b,
              name: typeof dr.name === "string" && dr.name.trim() ? dr.name : b.name,
              address: typeof dr.address === "string" ? dr.address.trim() || null : b.address,
              phone: typeof dr.phone === "string" ? dr.phone.trim() || null : b.phone,
              email: typeof dr.email === "string" ? dr.email.trim() || null : b.email,
              instagram: typeof dr.instagram === "string" ? dr.instagram.trim() || null : b.instagram,
              cover_url: "coverUrl" in dr ? (dr.coverUrl || null) : b.cover_url,
              avatar_url: "avatarUrl" in dr ? (dr.avatarUrl || null) : b.avatar_url,
            }
          : b,
      );
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      document.removeEventListener("click", onClickCapture, true);
      hideScroll.remove();
      dragCss.remove();
    };
  }, []);

  // Reseñas publicadas y promedios reales (negocio y por profesional).
  const [reviews, setReviews] = React.useState<PublicReview[]>([]);
  // Cada toque en el puntaje del encabezado abre el listado de reseñas.
  const [abrirResenas, setAbrirResenas] = React.useState(0);
  // Con el correo activado, las reseñas entran solo por ese enlace.
  const [emailOnly, setEmailOnly] = React.useState(false);
  React.useEffect(() => {
    void (supabase as any).rpc("review_email_active").then(({ data }: { data: unknown }) => setEmailOnly(data === true));
  }, []);
  // Qué reputación eligió mostrar el negocio (la base ya filtra los datos).
  const [reviewVisibility, setReviewVisibility] = React.useState({ negocio: true, profesionales: true });
  const [reviewStats, setReviewStats] = React.useState<{ avg: number | null; count: number; byPro: Record<string, { avg: number; count: number }> }>({
    avg: null,
    count: 0,
    byPro: {},
  });
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    // Una sucursal secundaria arranca sin reseñas propias (las del negocio son de la principal).
    if (secundariaId) {
      setReviews([]);
      setReviewStats({ avg: null, count: 0, byPro: {} });
      return;
    }
    let cancelled = false;
    void (async () => {
      const [rv, st] = await Promise.all([
        (supabase.from("public_reviews" as any) as any)
          .select("id,professional_id,professional_name,client_name,rating,comment,review_date,verified,service_name,business_reply,professional_reply")
          .eq("business_id", bid)
          .order("review_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1000),
        (supabase.from("public_review_stats" as any) as any).select("professional_id,avg_rating,review_count").eq("business_id", bid),
      ]);
      if (cancelled) return;
      setReviews((rv.data ?? []) as PublicReview[]);
      const rows = (st.data ?? []) as { professional_id: string | null; avg_rating: number | string; review_count: number }[];
      const total = rows.find((r) => r.professional_id == null);
      const byPro: Record<string, { avg: number; count: number }> = {};
      rows.forEach((r) => {
        if (r.professional_id) byPro[r.professional_id] = { avg: Number(r.avg_rating), count: r.review_count };
      });
      setReviewStats({ avg: total ? Number(total.avg_rating) : null, count: total?.review_count ?? 0, byPro });
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id, reloadTick, secundariaId]);

  // Logo del local para la pantalla de carga (se pide aparte y antes que el resto).
  const [splashLogo, setSplashLogo] = React.useState<string | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const q = supabase.from("public_booking_businesses").select("id,avatar_url,logo_url");
      const { data } = await (isUuid(slug) ? q.eq("id", slug) : q.eq("slug", slug)).maybeSingle();
      if (cancelled) return;
      const row = data as { id?: string; avatar_url?: string | null; logo_url?: string | null } | null;
      setSplashLogo(row?.avatar_url || row?.logo_url || null);
      // Efecto elegido: se conoce antes de que termine de cargar la página, para que la pantalla de carga ya lo use.
      if (row?.id) {
        const { data: st } = await supabase.from("public_booking_settings").select("schedule").eq("business_id", row.id).maybeSingle();
        if (cancelled) return;
        const b = (st as any)?.schedule?._branding;
        if (b && typeof b === "object" && !draftVisualRecibido.current) {
          setEntryEffect(normalizeEntryEffect(b.entry_effect));
          setBgStyle(normalizePublicBg(b.bg_style));
          setDecor(normalizePublicDecor(b.decor));
          setNeonKey(normalizePublicNeon(b.neon));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      // La pantalla de carga solo va en la primera carga: al elegirse la sucursal o recargar en silencio
      // (vista previa) el contenido sigue a la vista y se actualiza por adentro.
      if (reloadTick === 0 && !hasLoadedOnce.current) setLoading(true);
      try {
        const businessQuery = supabase
          .from("public_booking_businesses")
          .select("id,name,slug,address,phone,email,instagram,logo_url,accent_color,avatar_url,cover_url");

        const { data: businessData, error: businessError } = await (isUuid(slug)
          ? businessQuery.eq("id", slug).maybeSingle()
          : businessQuery.eq("slug", slug).maybeSingle());

        if (businessError) throw new Error(businessError.message);
        if (!businessData) {
          if (!cancelled) setBusiness(null);
          return;
        }

        const businessId = businessData.id as string;

        // Sucursales — se resuelve ANTES de pedir empleados/servicios, para
        // que la primera carga ya salga filtrada (sin flash mostrando todo
        // mezclado y después angostándose). Con 0 o 1 sucursal, el negocio
        // se comporta exactamente igual que antes de esta migración.
        // Sucursales activas que el negocio decidió NO mostrar en la página
        // pública (Configuración → Sucursales → "Mostrar en la página pública"):
        // siguen funcionando adentro de la app, solo no se ofrecen acá.
        const { data: publicSettingsRow } = await supabase
          .from("public_booking_settings")
          .select("schedule")
          .eq("business_id", businessId)
          .maybeSingle();
        // Ya no hay sucursales «ocultas»: se muestran todas; una cerrada se marca con el modo mantenimiento.
        const hiddenBranchIds: string[] = [];
        const { data: branchRows } = await supabase
          .from("public_booking_branches" as any)
          .select("id,name,address,slug,is_principal")
          .eq("business_id", businessId)
          .order("name", { ascending: true });
        const allBranches = (branchRows ?? []) as PublicBranch[];
        // Sucursal marcada «no mostrar en la página pública»: su enlace no muestra la página, va a la principal.
        const ocultaPedida = sucursal ? allBranches.find((b) => b.id === sucursal && !b.is_principal && hiddenBranchIds.includes(b.id)) : null;
        if (ocultaPedida && !esVistaPrevia() && (businessData as Business).slug) {
          window.location.replace(`/${(businessData as Business).slug}`);
          return;
        }
        const visibleBranches = allBranches.filter((b) => !hiddenBranchIds.includes(b.id));
        // Si por error se ocultaran todas, se muestran todas (nunca una página sin sucursales).
        const branchList = visibleBranches.length > 0 ? visibleBranches : allBranches;
        let effectiveBranchId: string | null = null;
        if (branchList.length > 0) {
          // La sucursal sale del enlace: myclippr.com/<negocio>/<sucursal>; sin ella, la principal.
          const principal = branchList.find((b) => b.is_principal) ?? null;
          const candidate =
            sucursal && allBranches.some((b) => b.id === sucursal)
              ? sucursal
              : principal?.id ?? readStoredBranchId(slug);
          effectiveBranchId =
            candidate && allBranches.some((b) => b.id === candidate)
              ? candidate
              : branchList[0].id;
        }
        // Sucursal secundaria: su página es propia y separada (ficha, diseño, catálogo y estado propios).
        const secundaria = allBranches.find((b) => b.id === effectiveBranchId && !b.is_principal) ?? null;
        // El selector marca las sucursales que están en mantenimiento.
        const otrasSecundarias = branchList.filter((b) => !b.is_principal && b.id !== effectiveBranchId).map((b) => b.id);
        let enMantenimiento = new Set<string>();
        if (otrasSecundarias.length > 0) {
          const { data: estados } = await supabase
            .from("public_booking_branch_settings" as any)
            .select("branch_id,schedule")
            .eq("business_id", businessId)
            .in("branch_id", otrasSecundarias);
          enMantenimiento = new Set(
            ((estados ?? []) as Array<{ branch_id: string; schedule?: Record<string, any> | null }>)
              .filter((e) => e.schedule?._publicSiteStatus?.maintenance === true)
              .map((e) => e.branch_id),
          );
        }
        const sucursalesVisibles = branchList.map((b) => ({ ...b, enMantenimiento: enMantenimiento.has(b.id) }));

        // El tema real (_branding.theme) se resuelve primero que cualquier otro dato.
        // Así el loader conoce el fondo correcto antes de que termine de cargar el resto
        // de la página, y nunca aparece con el tema contrario al configurado.
        let settingsSchedule: unknown = null;
        const publicSettingsRes = await supabase
          .from("public_booking_settings")
          .select("schedule")
          .eq("business_id", businessId)
          .maybeSingle();
        if (!publicSettingsRes.error) {
          settingsSchedule = (publicSettingsRes.data as any)?.schedule ?? null;
        } else {
          const fallbackSettingsRes = await supabase
            .from("business_settings")
            .select("schedule")
            .eq("business_id", businessId)
            .maybeSingle();
          if (!fallbackSettingsRes.error) settingsSchedule = (fallbackSettingsRes.data as any)?.schedule ?? null;
        }
        let fichaSucursal: Record<string, unknown> | null = null;
        if (secundaria) {
          const { data: propia } = await supabase
            .from("public_booking_branch_settings" as any)
            .select("schedule")
            .eq("business_id", businessId)
            .eq("branch_id", secundaria.id)
            .maybeSingle();
          settingsSchedule = fusionarConfigSucursal(settingsSchedule, (propia as { schedule?: unknown } | null)?.schedule ?? {});
          const b = (settingsSchedule as Record<string, unknown>)._branding;
          fichaSucursal = b && typeof b === "object" ? (b as Record<string, unknown>) : {};
        }
        const branding = extractBranding(settingsSchedule);
        if (!cancelled) setResolvedTheme(branding.theme === "light" ? "light" : "dark");
        if (!cancelled) setReviewVisibility(visibilidadResenas(settingsSchedule));

        // Métricas reales de cabecera (agregados sin PII vía RPC dedicada).
        // Aislado en su propio try/catch: si la RPC no existe o falla, la página igual carga.
        let statsResult: { clientsAttended: number; servicesCompleted: number; startDate: string | null } | null = null;
        if (secundaria) {
          // Las métricas del negocio no son de esta sucursal: muestra las suyas (con su propia fecha de apertura).
          const { data: propias } = await supabase.rpc("get_public_branch_stats_v1" as any, { p_business_id: businessId, p_branch_id: secundaria.id });
          const fila = (Array.isArray(propias) ? propias[0] : propias) as { clients_attended?: number | string; services_completed?: number | string } | null | undefined;
          statsResult = {
            clientsAttended: Number(fila?.clients_attended ?? 0),
            servicesCompleted: Number(fila?.services_completed ?? 0),
            startDate: (fichaSucursal?.business_start_date as string) || null,
          };
        } else try {
          const { data: statsData, error: statsError } = await supabase.rpc("get_public_business_stats", {
            p_business_id: businessId,
          });
          if (!statsError && statsData) {
            const row = (Array.isArray(statsData) ? statsData[0] : statsData) as
              | { clients_attended?: number | string; services_completed?: number | string; business_start_date?: string | null }
              | undefined;
            if (row) {
              statsResult = {
                clientsAttended: Number(row.clients_attended ?? 0),
                servicesCompleted: Number(row.services_completed ?? 0),
                startDate: (row.business_start_date as string | null) ?? null,
              };
            }
          }
        } catch {
          statsResult = null;
        }

        let employeesQuery = supabase
          .from("public_booking_employees")
          .select("id,full_name,avatar_url,is_active,role")
          .eq("business_id", businessId);
        if (effectiveBranchId) employeesQuery = employeesQuery.eq("branch_id", effectiveBranchId);

        // La vista public_booking_services (rol anon) no expone `cash_discount`
        // de price_catalog — se lee espejado desde business_settings.schedule
        // más abajo, mismo criterio que ya se usa para `category`.
        let servicesQuery = supabase
          .from("public_booking_services")
          .select("id,name,price,duration_min,is_active")
          .eq("business_id", businessId);
        if (effectiveBranchId) servicesQuery = servicesQuery.eq("branch_id", effectiveBranchId);

        const [employeesWithRoleRes, servicesRes] = await Promise.all([
          employeesQuery.order("full_name", { ascending: true }),
          servicesQuery.order("name", { ascending: true }),
        ]);

        // Algunas bases todavía tienen la vista public_booking_employees sin la columna role.
        // Si pedimos role y Supabase devuelve error, hacemos fallback sin role para no ocultar profesionales.
        let employeesRes: typeof employeesWithRoleRes | { data: unknown[] | null; error: { message: string } | null } = employeesWithRoleRes;
        if (employeesWithRoleRes.error) {
          let fallbackEmployeesQuery = supabase
            .from("public_booking_employees")
            .select("id,full_name,avatar_url,is_active")
            .eq("business_id", businessId);
          if (effectiveBranchId) fallbackEmployeesQuery = fallbackEmployeesQuery.eq("branch_id", effectiveBranchId);
          employeesRes = await fallbackEmployeesQuery.order("full_name", { ascending: true });
        }

        // Horario semanal — por sucursal (branch_settings), no el de
        // business_settings (eso sigue siendo solo _branding/visibilidad/
        // categorías, compartido entre sucursales).
        let branchScheduleRaw: unknown = null;
        if (effectiveBranchId) {
          const { data: branchSettingsRow } = await supabase
            .from("public_booking_branch_settings" as any)
            .select("schedule")
            .eq("business_id", businessId)
            .eq("branch_id", effectiveBranchId)
            .maybeSingle();
          branchScheduleRaw = (branchSettingsRow as { schedule?: unknown } | null)?.schedule ?? null;
        }

        // La página pública no debe caer completa si una vista secundaria falla.
        // Primero mostramos el negocio y degradamos servicios/equipo con elegancia.
        console.warn("Public profile secondary data", {
          employeesError: employeesRes.error?.message,
          servicesError: servicesRes.error?.message,
        });

        const texto = (k: string) => (typeof fichaSucursal?.[k] === "string" && (fichaSucursal[k] as string).trim()) || null;
        const mergedBusiness = secundaria
          ? {
              ...(businessData as Business),
              // Identidad comercial: nombre y logo del principal o propios (según sus switches); portada propia.
              name: identidadSucursal(businessData as Business, fichaSucursal, true).nombre,
              avatar_url: identidadSucursal(businessData as Business, fichaSucursal, true).logo,
              cover_url: texto("cover_url"),
              logo_url: null,
              address: secundaria.address || texto("address"),
              phone: texto("phone"),
              email: texto("email"),
              instagram: texto("instagram"),
            }
          : {
          ...(businessData as Business),
          // La dirección es la de la sucursal (una sola, en Configuración → Página pública → Información).
          address: allBranches.find((b) => b.id === effectiveBranchId)?.address || branding.address || (businessData as Business).address,
          phone: branding.phone || (businessData as Business).phone,
          email: branding.email || (businessData as Business).email,
          instagram: branding.instagram || (businessData as Business).instagram,
        };

        const visibility = extractPublicVisibility(settingsSchedule);
        const serviceImages = extractCatalogImages(settingsSchedule);
        const serviceImagePositions = extractCatalogImagePositions(settingsSchedule);
        // La vista public_booking_services no expone `category` (no tiene esa
        // columna) y price_catalog no es legible por el rol anónimo, así que
        // la categoría de cada servicio se lee espejada desde
        // business_settings.schedule._serviceCategories — mismo criterio que
        // ya se usa para las imágenes de servicios/catálogo.
        const serviceCategoriesMap =
          settingsSchedule &&
          typeof settingsSchedule === "object" &&
          (settingsSchedule as Record<string, unknown>)._serviceCategories &&
          typeof (settingsSchedule as Record<string, unknown>)._serviceCategories === "object"
            ? ((settingsSchedule as Record<string, unknown>)._serviceCategories as Record<string, string>)
            : {};
        // Mismo criterio que serviceCategoriesMap arriba, para el descuento
        // en efectivo (tampoco expuesto por la vista pública).
        const serviceCashDiscountsMap =
          settingsSchedule &&
          typeof settingsSchedule === "object" &&
          (settingsSchedule as Record<string, unknown>)._serviceCashDiscounts &&
          typeof (settingsSchedule as Record<string, unknown>)._serviceCashDiscounts === "object"
            ? ((settingsSchedule as Record<string, unknown>)._serviceCashDiscounts as Record<string, number>)
            : {};
        // Descripción de cada servicio (botón "i" de la lista pública).
        const serviceDescriptionsMap =
          settingsSchedule &&
          typeof settingsSchedule === "object" &&
          (settingsSchedule as Record<string, unknown>)._serviceDescriptions &&
          typeof (settingsSchedule as Record<string, unknown>)._serviceDescriptions === "object"
            ? ((settingsSchedule as Record<string, unknown>)._serviceDescriptions as Record<string, string>)
            : {};
        // Orden de categorías configurado en Configuración → Servicios
        // (business_settings.schedule._categories.service), para que la
        // página pública liste primero por categoría en ese mismo orden.
        const serviceCategoryOrder = (() => {
          const cats =
            settingsSchedule && typeof settingsSchedule === "object"
              ? (settingsSchedule as Record<string, unknown>)._categories
              : null;
          const list = cats && typeof cats === "object" ? (cats as Record<string, unknown>).service : null;
          return Array.isArray(list) ? (list as string[]) : undefined;
        })();

        if (!cancelled) {
          setBusiness(mergedBusiness as Business);
          setBranches(sucursalesVisibles);
          setSelectedBranchId(effectiveBranchId);
          setSecundariaId(secundaria?.id ?? null);
          setHeaderStats(statsResult);
          const employeeRoles =
            settingsSchedule && typeof settingsSchedule === "object" && (settingsSchedule as Record<string, unknown>)._employeeRoles &&
            typeof (settingsSchedule as Record<string, unknown>)._employeeRoles === "object"
              ? ((settingsSchedule as Record<string, unknown>)._employeeRoles as Record<string, string>)
              : {};
          setEmployees(
            (employeesRes.error ? [] : ((employeesRes.data ?? []) as Employee[]))
              .filter((employee) => employee.is_active !== false)
              // ONLINE/OFFLINE de Configuración → Equipo (mismo mapa que ya
              // usa reservar/$slug.tsx para no dejar reservar con un
              // profesional OFFLINE) — sin este filtro, el perfil público
              // seguía listando profesionales aunque estuvieran OFFLINE.
              .filter((employee) => visibility.employees[employee.id] !== false)
              .map((employee) => ({ ...employee, role: employee.role ?? employeeRoles[employee.id] ?? null })),
          );
          const orderedServices = applyCatalogOrder(
            (servicesRes.error ? [] : ((servicesRes.data ?? []) as Service[]))
              .filter((service) => service.is_active !== false)
              .filter((service) => visibility.services[service.id] !== false)
              .map((service) => ({
                ...service,
                image_url: serviceImages[service.id] ?? null,
                image_position: serviceImagePositions[service.id] ?? "50% 50%",
                category: serviceCategoriesMap[service.id] ?? null,
                cash_discount: serviceCashDiscountsMap[service.id] ?? null,
                description: serviceDescriptionsMap[service.id] ?? null,
              })),
            extractCatalogOrderMap(settingsSchedule as Record<string, unknown>, "service"),
            "Servicios",
            serviceCategoryOrder,
          );
          setServices(orderedServices);
          setSchedule(normalizeSchedule(branchScheduleRaw));
          setPortfolioUrls(normalizePortfolio(branding.portfolio_urls));
          setPortfolioPositions(Array.isArray(branding.portfolio_positions) ? branding.portfolio_positions : []);
          setAvatarPosition(typeof branding.avatar_position === "string" ? branding.avatar_position : "50% 50%");
          setCoverPosition(typeof branding.cover_position === "string" ? branding.cover_position : "50% 50%");
          setFeaturedPositions((branding.featured_positions && typeof branding.featured_positions === "object" ? branding.featured_positions : {}) as Record<string, string>);
          setFeaturedClients(normalizeFeaturedClients(branding.featured_clients));
          setDescription(typeof branding.description === "string" ? branding.description.trim() : "");
          // El switch "Anuncio público" (Configuración → Página de reservas)
          // manda por sobre el texto: con el switch apagado el anuncio
          // queda guardado como borrador pero no debe mostrarse acá, aunque
          // profile_note tenga contenido cargado.
          setProfileNote(activeAnnouncement(branding));
          setPromoIds(Array.isArray(branding.promo_service_ids) ? branding.promo_service_ids.filter((x: unknown): x is string => typeof x === "string") : []);
          setFeaturedService({
            id: typeof branding.featured_service_id === "string" && branding.featured_service_id ? branding.featured_service_id : null,
            description: typeof branding.featured_service_desc === "string" ? branding.featured_service_desc.slice(0, 140) : "",
          });
          setEmployeeOverrides(
            settingsSchedule &&
              typeof settingsSchedule === "object" &&
              typeof (settingsSchedule as Record<string, unknown>)._employeeServiceOverrides === "object" &&
              (settingsSchedule as Record<string, unknown>)._employeeServiceOverrides
              ? ((settingsSchedule as Record<string, unknown>)._employeeServiceOverrides as EmployeeServiceOverrideMap)
              : {},
          );
          setAdditionalInfo(normalizeAdditionalInfo(branding.additional_info));
          if (!draftVisualRecibido.current) {
            setColors((branding.colors && typeof branding.colors === "object" ? branding.colors : {}) as LandingColors);
            setFontKey(typeof branding.font === "string" ? branding.font : null);
            setEntryEffect(normalizeEntryEffect(branding.entry_effect));
            setBgStyle(normalizePublicBg(branding.bg_style));
            setDecor(normalizePublicDecor(branding.decor));
            setNeonKey(normalizePublicNeon(branding.neon));
            setTheme(branding.theme === "light" ? "light" : "dark");
          }
        }
      } catch {
        if (!cancelled) setBusiness(null);
      } finally {
        if (!cancelled) {
          hasLoadedOnce.current = true;
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [slug, selectedBranchId, reloadTick]);

  const cPrimary = colors.primary || colors.secondary || business?.accent_color || "#7c3aed";
  const cSecondary = colors.secondary || cPrimary;
  const cAccent = acentoPublico(colors, business?.accent_color);
  const accent = cAccent; // acciones principales: botones, estados e indicadores
  const isLight = theme === "light";
  const pubFont = getPublicFont(fontKey);
  const playFx = !isPreview || effectRun > 0;
  const accentButtonText = colors.buttonText || "#ffffff";
  const logoNeon = neonKey === "logo" || neonKey === "ambos" || neonKey === "marco" || neonKey === "todo";
  const bannerGlow = neonKey === "banner" || neonKey === "ambos";

  // Métrica real de cabecera. Si no hay datos cae a "—": nunca rompe el render.
  const statYearsExperience = (() => {
    const raw = headerStats?.startDate;
    if (!raw) return "—";
    const start = new Date(`${raw}T00:00:00`);
    if (Number.isNaN(start.getTime())) return "—";
    const now = new Date();
    let years = now.getFullYear() - start.getFullYear();
    const monthDiff = now.getMonth() - start.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < start.getDate())) years -= 1;
    return years >= 0 ? String(years) : "—";
  })();
  const portfolio = portfolioUrls;
  const selectedPortfolio = selectedPortfolioIndex !== null ? portfolio[selectedPortfolioIndex] : null;
  const openPortfolio = (index: number) => setSelectedPortfolioIndex(index);
  const closePortfolio = () => setSelectedPortfolioIndex(null);
  const showPrevPortfolio = () => {
    if (!portfolio.length) return;
    setSelectedPortfolioIndex((current) => {
      const index = current ?? 0;
      return (index - 1 + portfolio.length) % portfolio.length;
    });
  };
  const showNextPortfolio = () => {
    if (!portfolio.length) return;
    setSelectedPortfolioIndex((current) => {
      const index = current ?? 0;
      return (index + 1) % portfolio.length;
    });
  };

  if (loading) {
    // En la vista previa de Configuración la carga es silenciosa (el efecto se prueba aparte).
    if (isPreview) {
      return <main className="min-h-dvh" style={{ background: resolvedTheme === "light" ? "#ffffff" : "#08070c" }} />;
    }
    // Mientras carga se muestra el logo del local (no el de Clippr) con el efecto elegido.
    if (splashLogo && entryEffect !== "none") {
      return (
        <EntrySplash
          logo={splashLogo}
          effect={entryEffect}
          colors={neonPalette(null)}
          light={resolvedTheme === "light"}
        />
      );
    }
    // Sin logo del local todavía (o sin logo cargado): pantalla lisa, nunca el logo de Clippr.
    if (resolvedTheme === null) return null;
    return <main className="min-h-dvh" style={{ background: resolvedTheme === "light" ? "#ffffff" : "#08070c" }} />;
  }

  if (!business) {
    return (
      <main className="min-h-dvh bg-[#08070c] text-white grid place-items-center px-4">
        <Card className="max-w-md border-white/10 bg-white/[0.04] text-white">
          <CardContent className="p-8 text-center">
            <h1 className="text-2xl font-semibold">Página no encontrada</h1>
            <p className="mt-2 text-sm text-white/60">No encontramos este local en Clippr.</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  // sucursal se suma a cualquier otro query param — así reservar/$slug.tsx
  // arranca con la misma sucursal que se estaba mirando acá, sin que el
  // cliente tenga que elegirla de nuevo.
  const reservarTo = {
    to: "/reservar/$slug" as const,
    params: { slug },
    search: selectedBranchId ? { sucursal: selectedBranchId } : undefined,
  };
  const bookingHref = (query?: Record<string, string>) => {
    const fullQuery = selectedBranchId ? { ...query, sucursal: selectedBranchId } : query;
    const params = fullQuery ? `?${new URLSearchParams(fullQuery).toString()}` : "";
    return `/reservar/${encodeURIComponent(slug)}${params}`;
  };
  const mapLink = mapsUrl(business.address);
  const instagram = cleanInstagram(business.instagram);
  const contactLinks = [
    business.phone
      ? {
          key: "whatsapp",
          href: `https://wa.me/${business.phone.replace(/\D/g, "")}`,
          label: "WhatsApp",
          icon: (props: { className?: string }) => <WhatsAppIcon {...props} style={{ color: "#25D366" }} />,
          external: true,
        }
      : null,
    instagram
      ? {
          key: "instagram",
          href: `https://instagram.com/${instagram}`,
          label: "Instagram",
          icon: (props: { className?: string }) => <InstagramIcon {...props} />,
          external: true,
        }
      : null,
    business.email
      ? { key: "email", href: `mailto:${business.email}`, label: "Mail", icon: Mail, external: false }
      : null,
  ].filter((link): link is NonNullable<typeof link> => link !== null);
  const todayStatus = getTodayStatus(schedule);
  const todayKey = getTodayKey();
  const isOpen = todayStatus.startsWith("Abierto");
  const featuredCategoryOrder = ["Marca", "Artista", "Futbolista", "Equipo de fútbol", "Influencer", "Empresa", "Celebridad", "Otro"];
  const featuredClientsByCategory = featuredClients.reduce<Record<string, FeaturedClient[]>>((groups, item) => {
    const category = item.category || "Otro";
    groups[category] = groups[category] ? [...groups[category], item] : [item];
    return groups;
  }, {});
  const featuredCategoryEntries = Object.entries(featuredClientsByCategory).sort(([a], [b]) => {
    const ai = featuredCategoryOrder.indexOf(a);
    const bi = featuredCategoryOrder.indexOf(b);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });
  return (
    <main
      data-theme={theme}
      data-neon={neonKey}
      data-decor={decor}
      className={`public-landing min-h-dvh pb-24 sm:pb-10${pubFont ? " pub-font" : ""}`}
      style={{
        ...(pubFont ? { ["--pub-font" as any]: pubFont.family } : {}),
        ["--accent" as any]: accent,
        ["--c-primary" as any]: cPrimary,
        ["--c-secondary" as any]: cSecondary,
        ["--c-accent" as any]: cAccent,
        ["--c-button-text" as any]: accentButtonText,
        ["--page-bg" as any]: pageBackground(bgStyle, isLight, cPrimary, cSecondary),
        ["--card-bg" as any]: isLight ? "rgba(255,255,255,0.86)" : "rgba(255,255,255,0.04)",
        ["--text" as any]: isLight ? "#111827" : "#ffffff",
        ["--muted" as any]: isLight ? "rgba(17,24,39,0.62)" : "rgba(255,255,255,0.60)",
        ["--border" as any]: isLight ? "rgba(15,23,42,0.10)" : "rgba(255,255,255,0.10)",
        ["--modal-bg" as any]: isLight ? "#ffffff" : "#080512",
      }}
    >
      {pubFont ? <link rel="stylesheet" href={publicFontsStylesheet([pubFont])} /> : null}
      <EntryEffectStyles />
      {previewSplash && (splashLogo || business.avatar_url || business.logo_url) ? (
        <EntrySplash
          overlay
          logo={(splashLogo || business.avatar_url || business.logo_url) as string}
          effect={entryEffect === "none" ? "neon" : entryEffect}
          colors={neonPalette(null)}
          light={isLight}
        />
      ) : null}
      <style>{`
        .public-landing.pub-font, .public-landing.pub-font :is(button, input, select, textarea) { font-family: var(--pub-font), sans-serif; }
        .public-landing.pub-font :is(h1, h2, h3) { font-family: var(--pub-font), sans-serif; }
        .public-landing.pub-font h1 { line-height: 1.3; padding-bottom: 0.22em; }
        .public-landing.pub-font :is(h2, h3) { line-height: 1.3; }
        .public-landing { background: var(--page-bg); color: var(--text); }
        .public-landing[data-neon="todo"] .public-card { border-color: var(--c-secondary) !important; box-shadow: 0 0 0 1px var(--c-secondary), 0 0 14px color-mix(in oklch, var(--c-secondary) 75%, transparent), 0 0 34px color-mix(in oklch, var(--c-primary) 45%, transparent), inset 0 0 14px color-mix(in oklch, var(--c-secondary) 22%, transparent) !important; }
        .public-landing[data-neon="todo"] .public-card :is([class*="border-white"], [class*="rounded-2xl"][class*="border"]) { border-color: color-mix(in oklch, var(--c-primary) 80%, white) !important; box-shadow: 0 0 8px color-mix(in oklch, var(--c-primary) 65%, transparent), inset 0 0 8px color-mix(in oklch, var(--c-primary) 18%, transparent); }
        .public-landing .public-card { background: var(--card-bg) !important; border-color: var(--border) !important; color: var(--text); }
        /* Ventanas de la página (p. ej. «Ver todos»): siempre con el tema de la barbería, nunca con el modo del celular. */
        .public-landing .public-modal { background: var(--modal-bg) !important; border-color: var(--border) !important; color: var(--text) !important; }
        .public-landing[data-theme="light"] [class*="text-white"] { color: var(--text) !important; }
        .public-landing[data-theme="light"] [class*="text-white/"] { color: var(--muted) !important; }
        .public-landing[data-theme="light"] [class*="border-white"] { border-color: var(--border) !important; }
        .public-landing[data-theme="light"] [class*="bg-white/"] { background-color: rgba(255,255,255,0.72) !important; }
      `}</style>
      <PublicHero
        name={business.name}
        coverUrl={business.cover_url ?? null}
        avatarUrl={business.avatar_url || business.logo_url || null}
        avatarPosition={avatarPosition}
        coverPosition={coverPosition}
        primary={cPrimary}
        secondary={cSecondary}
        accent={cAccent}
        light={isLight}
        decor={decor}
        neon={neonKey}
        flat={bgStyle === "liso"}
        entryEffect={entryEffect}
        playFx={playFx}
        effectRun={effectRun}
        fontFamily={pubFont?.family ?? null}
        years={statYearsExperience}
        rating={{ average: reviewStats.avg, count: reviewStats.count }}
        onRatingClick={() => setAbrirResenas((n) => n + 1)}
        bubble={profileNote ? <AnnouncementBubble>{profileNote}</AnnouncementBubble> : undefined}
      >
      </PublicHero>


      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-5 lg:grid-cols-[1fr_360px] lg:items-start">
        {/* min-w-0: sin esto, este ítem del grid usa su ancho mínimo de
            contenido como piso, lo que puede empujar la página a desbordar
            horizontalmente en mobile cuando algún título truncado de acá
            adentro reporta su ancho sin truncar. */}
        <div className="min-w-0 space-y-6">

          <GlowCard>
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-semibold">Servicios disponibles</h2>
              </div>
              {services.length === 0 ? (
                <p className="mt-4 text-sm text-white/55">Todavía no hay servicios habilitados para reserva online.</p>
              ) : (
                <PublicServicesList
                  services={services}
                  featuredId={featuredService.id}
                  featuredDescription={featuredService.description}
                  promoIds={promoIds}
                  employeeIds={employees.map((e) => e.id)}
                  overrides={employeeOverrides}
                  accent={cAccent}
                  buttonText={accentButtonText}
                  light={isLight}
                  bookingHref={bookingHref}
                />
              )}
            </div>
          </GlowCard>

          {/* Sin reseñas y con reseñas solo por correo no hay nada que mostrar: la sección se oculta. */}
          {business && !(emailOnly && reviews.length === 0 && reviewStats.count === 0) ? (
            <GlowCard className="overflow-hidden">
              <ReviewsStrip
                businessId={business.id}
                reviews={reviews}
                accent={accent}
                buttonText={accentButtonText}
                light={isLight}
                average={reviewStats.avg}
                count={reviewStats.count}
                visibility={reviewVisibility}
                emailOnly={emailOnly}
                openSignal={abrirResenas}
              />
            </GlowCard>
          ) : null}

          {(description || portfolio.length > 0) ? (
            <GlowCard>
              <div className="p-5 sm:p-6" data-preview-section="acerca">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl border border-white/10 bg-white/5" style={{ color: cAccent }}>
                    <Info className="h-5 w-5" />
                  </span>
                  <h2 className="text-2xl font-semibold">Acerca de</h2>
                </div>
                {description ? (
                  <p className="mt-4 max-w-3xl text-sm leading-6 text-white/65 sm:text-base">{description}</p>
                ) : null}
                {portfolio.length > 0 ? (
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    {portfolio.slice(0, 3).map((src, i) => (
                      <ScrollZoomTile key={`${src}-${i}`} onClick={() => openPortfolio(i)} index={i}>
                        <img src={src} alt={`Imagen ${i + 1} de ${business.name}`} className="h-full w-full object-cover" style={{ objectPosition: portfolioPositions[i] || "50% 50%" }} loading={isPreview ? "eager" : "lazy"} decoding="async" />
                      </ScrollZoomTile>
                    ))}
                  </div>
                ) : null}
              </div>
            </GlowCard>
          ) : null}

          {business.address ? (
            <GlowCard className="overflow-hidden">
              <div className="p-5 sm:p-6" data-preview-section="mapa">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl border border-white/10 bg-white/5" style={{ color: cAccent }}>
                    <MapPin className="h-5 w-5" />
                  </span>
                  <h2 className="text-2xl font-semibold">Mapa</h2>
                </div>
              </div>
              <div className="h-[300px] overflow-hidden bg-white/[0.03] sm:h-[360px]">
                <iframe
                  title={`Mapa de ${business.name}`}
                  src={`https://www.google.com/maps?q=${encodeURIComponent(business.address)}&output=embed`}
                  className="h-full w-full border-0"
                  loading={isPreview ? "eager" : "lazy"}
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </GlowCard>
          ) : null}

        </div>

        <aside className="min-w-0 space-y-5 lg:sticky lg:top-6 lg:self-start">
          {/* Debajo del mapa: dirección + "Cómo llegar" en vez de otro
              "Reservar turno" (ya está el botón fijo de mobile y el de
              cada servicio/profesional) — con dirección configurada, este
              botón lleva directo a Google Maps. */}
          <GlowCard className="p-5 sm:p-6">
            {business.address && mapLink ? (
              <a
                href={mapLink}
                target="_blank"
                rel="noreferrer"
                className="flex w-full flex-col items-center gap-1 rounded-2xl bg-white px-5 py-3.5 text-center transition hover:brightness-95"
                style={{ color: "#0a0a0a", WebkitTextFillColor: "#0a0a0a", boxShadow: "0 12px 32px -10px rgba(0,0,0,0.35)" }}
              >
                <span className="text-sm font-semibold leading-snug">{business.address}</span>
                <span className="inline-flex items-center gap-1 text-base font-bold">
                  Cómo llegar <ExternalLink className="h-4 w-4" />
                </span>
              </a>
            ) : (
              <Link
                {...reservarTo}
                className="inline-flex w-full items-center justify-center rounded-2xl px-5 py-3 text-base font-bold transition hover:brightness-110"
                style={publicButtonStyle(cAccent, accentButtonText)}
              >
                Reservar turno
              </Link>
            )}
          </GlowCard>

          {/* Horarios + Dirección */}
          <GlowCard className="flex flex-col p-5 sm:p-6 lg:min-h-[448px]">
            <div className="flex items-center gap-2">
              <Clock3 className="h-5 w-5" style={{ color: cAccent }} />
              <h2 className="text-lg font-semibold">Horarios</h2>
            </div>
            {schedule ? (
              <ul className="mt-4 space-y-2 text-sm">
                {DISPLAY_DAYS.map(({ key, label }) => {
                  const day = schedule[key];
                  const hoy = key === todayKey;
                  return (
                    <li key={key} className="flex items-center justify-between gap-3">
                      <span className={hoy ? "font-bold text-white" : "text-white/55"}>{label}</span>
                      {day.enabled ? (
                        <span className={hoy ? "font-bold text-white" : "font-medium text-white/55"}>{day.start} – {day.end}</span>
                      ) : (
                        <span className={hoy ? "font-bold text-white" : "text-white/35"}>Cerrado</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-white/55">Consultá la disponibilidad al momento de reservar.</p>
            )}
          </GlowCard>
        </aside>
      </section>

      {/* "Ellos confían en nosotros": una sola hilera horizontal con scroll
          (antes era una grilla de hasta 3 filas, arriba de todo). Va acá,
          debajo de Horarios y antes de Beneficios, como sección propia de
          ancho completo — así queda en el mismo lugar tanto en desktop como
          en mobile (donde el grid de arriba ya apila todo en orden de DOM).
          Mismo componente FeaturedClientCard que usa el modal "Ver todos"
          (fotos/nombre/categoría/club intactos), solo cambia el contenedor:
          ancho fijo por tarjeta + overflow-x-auto + snap en vez de
          flex-wrap, para que sea siempre una fila y el resto se recorra
          deslizando o se vea completo en "Ver todos". */}
      {featuredClients.length > 0 ? (
        <section className="mx-auto max-w-6xl px-4 pb-6">
          <GlowCard className="overflow-hidden shadow-[0_24px_60px_-28px_rgba(0,0,0,0.45)]">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-16"
              style={{
                background: isLight
                  ? "linear-gradient(120deg, color-mix(in oklch, var(--c-primary) 6%, transparent) 0%, transparent 60%)"
                  : "linear-gradient(120deg, color-mix(in oklch, var(--c-primary) 10%, transparent) 0%, transparent 60%)",
              }}
            />
            <div className="relative px-4 py-3.5 sm:px-5 sm:py-4" data-preview-section="confian">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <Crown className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} style={{ color: cPrimary }} />
                  <h2 className="truncate text-sm font-semibold sm:text-lg">Ellos confían en nosotros</h2>
                </div>
                {featuredClients.length > 6 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllFeaturedClients(true)}
                    className="mr-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold transition hover:brightness-110 sm:mr-1 sm:gap-1.5 sm:px-3.5 sm:py-1.5"
                    style={{ borderColor: "color-mix(in oklch, var(--c-primary) 32%, transparent)", color: cPrimary }}
                  >
                    Ver todos <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Carrusel con TODAS las personas (no un slice de 6): la idea
                  es que deslizando se puedan ver todas sin pasar por "Ver
                  todos" — ese botón queda como alternativa (listado
                  completo agrupado por categoría), no como el único camino
                  para ver a los que no entran en la fila. w-[28%] deja
                  ~3.3 tarjetas visibles en un celular típico (375-430px) —
                  3 completas + un borde de la 4ta que insinúa que hay más
                  para deslizar, sin depender de JS para detectarlo.
                  snap-x/snap-mandatory + snap-start en cada tarjeta para
                  que el scroll "encastre" tarjeta por tarjeta en vez de
                  quedar a mitad de camino; scroll-smooth para que ese
                  encastre se sienta suave y no como un salto. overflow-x
                  vive únicamente en este div (no en la sección ni en la
                  página) y el overflow-hidden de la GlowCard que lo
                  envuelve recorta el sangrado del -mx-1.5/-mx-2, así que
                  nunca puede aparecer un scroll horizontal de toda la
                  página. Scrollbar oculta en los 3 motores porque el gesto
                  de swipe ya es la afordancia, no hace falta la barra
                  nativa encima. */}
              <div className="-mx-1.5 mt-3 flex snap-x snap-mandatory scroll-smooth gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:-mx-2 sm:gap-2.5 [&::-webkit-scrollbar]:hidden">
                {featuredClients.map((item, index) => (
                  <FeaturedClientCard
                    key={item.id || `${item.name}-${index}`}
                    item={item}
                    isLight={isLight}
                    imagePosition={item.id ? featuredPositions[item.id] : undefined}
                    onZoom={setZoomedFeaturedClient}
                    className="w-[28%] shrink-0 snap-start sm:w-[19%]"
                  />
                ))}
              </div>
            </div>
          </GlowCard>
        </section>
      ) : null}


      {additionalInfo.length > 0 ? (
        <section className="mx-auto max-w-6xl px-4 pb-6" data-preview-section="beneficios">
          <GlowCard className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <h2 className="text-2xl font-semibold">Beneficios del negocio</h2>
              {/* Grilla de tarjetas (2/3/4 columnas según ancho) en vez de
                  la nube de chips grises de antes — cada beneficio ya trae
                  su propio emoji cargado por el negocio ("⚡ Confirmación
                  instantánea", etc.); lo separamos del texto para mostrarlo
                  como ícono en una burbuja, con el color PRINCIPAL del
                  negocio de fondo muy suave (color-mix, nunca un hex fijo).
                  Si algún beneficio no trae emoji, cae a un check genérico. */}
              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {additionalInfo.slice(0, 12).map((item) => {
                  const match = item.match(/^(\p{Extended_Pictographic}️?)\s*(.+)$/u);
                  const icon = match ? match[1] : "✓";
                  const label = match ? match[2] : item;
                  return (
                    <div
                      key={item}
                      // min-w-0: ítem de un grid, mismo cuidado que en
                      // Servicios/Profesionales/Confían en nosotros.
                      className={(isLight ? "border-zinc-200" : "border-white/10") + " flex min-w-0 flex-col items-start gap-1.5 rounded-2xl border p-2.5 sm:flex-row sm:items-center sm:gap-2.5 sm:p-3"}
                      style={{ background: "color-mix(in oklch, var(--c-primary) 6%, transparent)" }}
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-base sm:h-9 sm:w-9"
                        style={{ background: "color-mix(in oklch, var(--c-primary) 14%, transparent)" }}
                      >
                        {icon}
                      </span>
                      <span className="min-w-0 max-w-full flex-1 break-words text-[13px] font-semibold leading-tight sm:text-sm">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </GlowCard>
        </section>
      ) : null}

      <section className="mx-auto max-w-6xl px-4 pb-6" data-preview-section="contacto">
        <GlowCard className="overflow-hidden">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-2xl border border-white/10 bg-white/5" style={{ color: cAccent }}>
                <Phone className="h-5 w-5" />
              </span>
              <h2 className="text-2xl font-semibold">Contactanos</h2>
            </div>
            {/* grid con grid-cols exacto según cuántas opciones hay (no
                flex-wrap): así 2 o 3 botones siempre quedan en una sola fila
                repartiendo el ancho parejo, en vez de acomodarse como
                entren y quedar uno solo en una segunda línea en mobile. Con
                una sola opción no se estira: se centra a tamaño natural.
                Con las 3 opciones, "WhatsApp"/"Instagram" + ícono no entran
                cómodos al tamaño de texto/padding normal en el tercio de
                ancho que le toca a cada botón en mobile — quedaban con el
                texto pegado al borde. Con 3 se usa una versión más compacta
                (padding/gap/ícono/texto más chicos) solo en mobile — a
                partir de sm: hay espacio de sobra y vuelve al tamaño normal. */}
            {contactLinks.length > 0 ? (
              <div
                className={
                  contactLinks.length === 1
                    ? "flex w-full justify-center sm:w-auto"
                    : contactLinks.length === 2
                      ? "grid w-full grid-cols-2 gap-3 sm:w-auto"
                      : "grid w-full grid-cols-3 gap-2 sm:w-auto sm:gap-3"
                }
              >
                {contactLinks.map((link) => (
                  <a
                    key={link.key}
                    href={link.href}
                    target={link.external ? "_blank" : undefined}
                    rel={link.external ? "noreferrer" : undefined}
                    aria-label={link.label}
                    className={cn(
                      "inline-flex h-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 font-semibold transition hover:bg-white/10",
                      contactLinks.length > 1 && "w-full",
                      contactLinks.length === 3
                        ? "gap-1.5 px-2.5 text-[13px] sm:gap-2 sm:px-4 sm:text-sm"
                        : "gap-2 px-3 text-sm sm:px-4",
                    )}
                  >
                    <link.icon
                      className={cn("shrink-0", contactLinks.length === 3 ? "h-[18px] w-[18px] sm:h-5 sm:w-5" : "h-5 w-5")}
                    />
                    {link.label}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </GlowCard>
      </section>

      {/* text-white/NN (no colores fijos): la regla global
          .public-landing[data-theme="light"] [class*="text-white/"] de más
          arriba ya invierte automáticamente estas clases a var(--muted)
          cuando el fondo del negocio es claro — mismo mecanismo que usa el
          resto de la página, sin necesitar lógica de color acá. El logo
          mantiene sus colores propios (no es texto, no lo toca esa regla). */}
      {!isPreview && appInstalada && business.slug ? (
        <div className="mx-auto flex max-w-6xl justify-center px-4 pb-6">
          <div className="flex flex-col items-center gap-2">
            <PushAvisosButton app="auro" businessSlug={business.slug} />
            <span className="text-[11px] text-white/40">
              {vinculada ? "Avisos de tu turno: vinculados" : "Avisos de tu turno: sin vincular"}
            </span>
          </div>
        </div>
      ) : null}

      <footer className="mx-auto max-w-6xl px-4 pb-10 pt-2">
        <div className="flex items-center justify-center gap-2">
          <span className="text-sm font-medium text-white/60">Impulsado por</span>
          <img
            src="/clippr-powered-logo.webp"
            alt="Clippr"
            loading={isPreview ? "eager" : "lazy"}
            decoding="async"
            className="h-6 w-6 rounded-md object-contain"
          />
          <span className="text-sm font-bold tracking-tight text-white/80">Clippr</span>
        </div>
      </footer>


      {showAllFeaturedClients ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-5 backdrop-blur-sm" onClick={() => setShowAllFeaturedClients(false)}>
          <div
            className={(isLight
              ? "border-zinc-200 bg-white text-zinc-950"
              : "border-white/10 bg-[#080512] text-white") + " public-modal max-h-[86vh] w-full max-w-4xl overflow-hidden rounded-[2rem] border shadow-2xl"}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={(isLight ? "border-zinc-200" : "border-white/10") + " flex items-start justify-between gap-4 border-b p-5 sm:p-6"}>
              <div className="flex min-w-0 items-center gap-2">
                <Crown className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} style={{ color: cPrimary }} />
                <h2 className="truncate text-lg font-semibold sm:text-2xl">Ellos confían en nosotros</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAllFeaturedClients(false)}
                className={(isLight ? "bg-zinc-100 text-zinc-900 hover:bg-zinc-200" : "bg-white/10 text-white hover:bg-white/15") + " grid h-10 w-10 shrink-0 place-items-center rounded-full transition"}
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[calc(86vh-96px)] overflow-y-auto p-5 sm:p-6">
              <div className="space-y-7">
                {featuredCategoryEntries.map(([category, items]) => (
                  <section key={category}>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 className="text-lg font-bold">{category}</h3>
                      <span className={(isLight ? "bg-zinc-100 text-zinc-600" : "bg-white/10 text-white/60") + " rounded-full px-3 py-1 text-xs font-semibold"}>{items.length}</span>
                    </div>
                    <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5">
                      {items.map((item, index) => (
                        <FeaturedClientCard
                          key={item.id || `featured-modal-${category}-${item.name}-${index}`}
                          item={item}
                          isLight={isLight}
                          imagePosition={item.id ? featuredPositions[item.id] : undefined}
                          onZoom={setZoomedFeaturedClient}
                          className={featuredCardWidthClass(featuredCols(items.length))}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Foto ampliada de una persona de "Confían en nosotros" — a
          diferencia del lightbox del portafolio (más abajo), este sí cierra
          tocando afuera, porque acá no hay galería con flechas: es una
          sola foto por persona. */}
      {zoomedFeaturedClient?.image_url ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setZoomedFeaturedClient(null)}
        >
          <button
            type="button"
            onClick={() => setZoomedFeaturedClient(null)}
            className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20 sm:right-6 sm:top-6"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="flex max-h-[86vh] max-w-[min(78vw,340px)] flex-col items-center gap-4" onClick={(event) => event.stopPropagation()}>
            <img
              src={zoomedFeaturedClient.image_url}
              alt={zoomedFeaturedClient.name}
              className="max-h-[72vh] w-full rounded-2xl object-contain shadow-2xl"
              decoding="async"
            />
            {/* El backdrop del modal es negro fijo (bg-black/90) sin
                importar el tema del negocio, así que el texto va con color
                inline en vez de clases text-white/*: esas clases las pisa
                el override de tema claro (color: var(--muted) en vez del
                gris casi negro que corresponde acá) y quedaban ilegibles. */}
            <div className="text-center">
              <p className="text-lg font-bold" style={{ color: "#ffffff" }}>{zoomedFeaturedClient.name}</p>
              <p className="mt-0.5 text-sm" style={{ color: "rgba(255,255,255,0.72)" }}>{zoomedFeaturedClient.category}</p>
              {zoomedFeaturedClient.category === "Futbolista" && zoomedFeaturedClient.club_name ? (
                <div className="mt-2 flex items-center justify-center gap-2">
                  {zoomedFeaturedClient.club_logo_url ? (
                    <img
                      src={zoomedFeaturedClient.club_logo_url}
                      alt={zoomedFeaturedClient.club_name}
                      className="h-10 w-10 rounded-full bg-white/10 object-cover ring-1 ring-white/20"
                    />
                  ) : null}
                  <span className="text-sm font-medium" style={{ color: "rgba(255,255,255,0.85)" }}>{zoomedFeaturedClient.club_name}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {selectedPortfolio ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4 text-white">
          <div className="absolute left-6 top-6 text-lg font-semibold">{business.name}</div>
          <div className="absolute left-1/2 top-6 -translate-x-1/2 text-sm font-semibold text-white/80">
            {(selectedPortfolioIndex ?? 0) + 1}/{portfolio.length}
          </div>
          <button
            type="button"
            onClick={closePortfolio}
            className="absolute right-6 top-6 grid h-12 w-12 place-items-center rounded-full border border-white/15 bg-white/5 transition hover:bg-white/10"
            aria-label="Cerrar portafolio"
          >
            <X className="h-6 w-6" />
          </button>
          {portfolio.length > 1 ? (
            <button
              type="button"
              onClick={showPrevPortfolio}
              className="absolute left-4 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white text-zinc-950 shadow-xl transition hover:scale-105"
              aria-label="Imagen anterior"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          ) : null}
          <img
            src={selectedPortfolio}
            alt="Imagen ampliada del portafolio"
            className="max-h-[78vh] max-w-[min(92vw,760px)] rounded-2xl object-contain shadow-2xl"
            decoding="async"
          />
          {portfolio.length > 1 ? (
            <button
              type="button"
              onClick={showNextPortfolio}
              className="absolute right-4 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white text-zinc-950 shadow-xl transition hover:scale-105"
              aria-label="Imagen siguiente"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.06] p-3 backdrop-blur sm:hidden" style={{ background: isLight ? "rgba(255,255,255,0.92)" : "rgba(8,7,12,0.95)" }}>
        <Link
          {...reservarTo}
          className="flex w-full items-center justify-center rounded-2xl px-5 py-3 text-base font-bold text-white"
          style={publicButtonStyle(cAccent, accentButtonText)}
        >
          Reservar turno
        </Link>
      </div>
    </main>
  );
}


/* clippr public glow tuning */

/** Desplegable de sucursales arriba de la portada. Elegir una abre su página (cambia el enlace). */
function SelectorSucursales({
  sucursales,
  actual,
  negocioSlug,
  light,
  acento,
  onElegir,
}: {
  sucursales: PublicBranch[];
  actual: string | null;
  negocioSlug: string;
  light: boolean;
  acento: string;
  onElegir: (id: string) => void;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);
  const nombre = (b: PublicBranch) => b.name.replace(/^\s*sucursal\s+/i, "");
  const elegida = sucursales.find((b) => b.id === actual) ?? sucursales[0];
  const enlace = (b: PublicBranch) => (b.is_principal || !b.slug ? `/${negocioSlug}` : `/${negocioSlug}/${b.slug}`);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className={cn(
          "flex h-10 min-w-[200px] items-center justify-between gap-2 rounded-full border px-4 text-sm font-semibold shadow-sm backdrop-blur",
          light ? "border-black/10 bg-white/80 text-zinc-800" : "border-white/15 bg-black/40 text-white",
        )}
      >
        <MapPin className="h-4 w-4 shrink-0" style={{ color: acento }} />
        <span className="flex-1 truncate text-left">{elegida ? nombre(elegida) : "Sucursal"}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition", abierto && "rotate-180")} />
      </button>
      {abierto ? (
        <ul
          role="listbox"
          className={cn(
            "absolute left-1/2 top-12 w-[min(280px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border p-1 shadow-xl",
            light ? "border-black/10 bg-white text-zinc-800" : "border-white/15 bg-[#121019] text-white",
          )}
        >
          {sucursales.map((b) => (
            <li key={b.id} role="option" aria-selected={b.id === elegida?.id}>
              <a
                href={enlace(b)}
                onClick={() => onElegir(b.id)}
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold",
                  b.id === elegida?.id ? (light ? "bg-black/5" : "bg-white/10") : light ? "hover:bg-black/5" : "hover:bg-white/5",
                )}
              >
                <span className="flex-1 truncate">{nombre(b)}</span>
                {b.enMantenimiento ? <span className="shrink-0 text-xs font-medium opacity-60">En mantenimiento</span> : null}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Vista previa de Configuración (?preview=1): muestra la página aunque esté oculta o en mantenimiento. */
function esVistaPrevia() {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "1";
}
