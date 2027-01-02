import { acentoPublico } from "@/lib/color-acento";
import { buildServiceRestriction, EMPTY_SERVICE_SCHEDULE_CONFIG, normalizeServiceScheduleConfig, type ServiceScheduleConfig } from "@/lib/service-schedule";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { canalDeLaVisita, useCanalReserva } from "@/lib/canal-reserva";
import { esAndroid } from "@/lib/es-android";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ConMantenimiento } from "@/components/public-mantenimiento";
import { fusionarConfigSucursal, identidadSucursal } from "@/lib/config-sucursal";
import { normalizePublicNeon, type PublicNeonKey } from "@/lib/public-neon";
import { EntrySplash, normalizeEntryEffect, type EntryEffectKey } from "@/components/entry-effects";
import { neonPalette } from "@/components/neon-frame";
import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { emailValido, limpiarTelefono, nombreValido, errorTelefono, telefonoValido } from "@/lib/contacto-valido";
import { toast } from "sonner";
import {
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Gift,
  Info,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Scissors,
  ShoppingBag,
  UserRound,
  UsersRound,
  X,
  CalendarX2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AcquisitionSourceField } from "@/components/acquisition-source-field";
import { acquisitionChannelRequiresText } from "@/lib/acquisition-channels";
import { recibeReservas } from "@/lib/atiende-clientes";
import { cn } from "@/lib/utils";
import {
  type Appointment,
  type DayKey,
  type DaySchedule,
  type ScheduleMap,
  type SpecialDateMap,
  type EmployeeSpecialDateMap,
  DAY_KEYS,
  DEFAULT_SCHEDULE,
  DEFAULT_TIMEZONE,
  parseTime,
  addMinutes,
  startOfDay,
  overlaps,
  normalizeSchedule,
  normalizeEmployeeSchedule,
  normalizeDaySchedule,
  buildSlots,
  toDateKey,
} from "@/lib/availability";
import { ServiceImage } from "@/components/ui/service-image";
import { accentFill, publicButtonStyle } from "@/lib/public-button";
import { PublicProfessionalPicker, type ProfessionalRating, type ProfessionalReview } from "@/components/public-professional-picker";
import type { PerfilTrabajo } from "@/components/perfil-trabajo-publico";
import {
  resolveServicePricing,
  isServiceOfferedByEmployee,
  isPromotionCurrentlyValid,
  isPromotionApplicable,
  isGroupPromotion,
  applyPromotionDiscount,
  normalizeClientKeys,
  hasClientReachedPerClientLimit,
  getPromotionUsesRemaining,
  backfillPromotionVigencia,
  type EmployeeServiceOverrideMap,
  type Promotion,
} from "@/lib/service-pricing";
import { recomendadosDeSucursal, type FilaProductoPublico, type ProductoRecomendado } from "@/lib/productos-recomendados";

export const Route = createFileRoute("/reservar/$slug")({
  head: () => ({
    meta: [
      { title: "Reservar turno — Clippr" },
      { name: "description", content: "Reservá tu turno online en Clippr." },
    ],
  }),
  component: PublicBookingPageConMantenimiento,
});

// En mantenimiento (botón WWW) se muestra el aviso en lugar de la página y no se puede reservar.
function PublicBookingPageConMantenimiento() {
  const { slug } = Route.useParams();
  return <PaginaReserva slug={slug} />;
}

/** Profesional y sucursal que fija un enlace corto (sin mostrarlos en la dirección). */
type InicioReserva = { perfil: string; sucursal: string | null };

export function PaginaReserva({ slug, inicio }: { slug: string; inicio?: InicioReserva }) {
  useCanalReserva(slug);
  return (
    <ConMantenimiento slug={slug} sucursal={inicio?.sucursal ?? (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("sucursal") : null)}>
      <PublicBookingPage slug={slug} inicio={inicio} />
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
  avatar_url?: string | null;
  cover_url?: string | null;
  accent_color?: string | null;
  timezone?: string | null;
};

type Employee = {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  is_active?: boolean | null;
  accepts_online_booking?: boolean | null;
  role?: string | null;
};

type CatalogImageOffset = { image_offset_x: number; image_offset_y: number };

type Service = {
  id: string;
  name: string;
  price: number | null;
  duration_min?: number | null;
  duration?: number | null;
  is_active?: boolean | null;
  image_url?: string | null;
  image_position?: string | null;
  image_offset?: CatalogImageOffset | null;
  category?: string | null;
  // % "Precio en efectivo" (Configuración → Servicios) — misma fuente que
  // "Precio efectivo estándar" en Equipo. Ver computeStandardEffectivePrice
  // en service-pricing.ts.
  cash_discount?: number | null;
};

type BookingStep = "services" | "promo" | "professional" | "datetime" | "products" | "details" | "done";
type PublicBranch = { id: string; name: string; address: string | null; is_principal?: boolean | null };

const PUBLIC_BRANCH_STORAGE_PREFIX = "clippr_public_branch_";

// Mismo criterio que negocio/$slug.tsx: ?sucursal= en la URL (típicamente
// llega acá desde el link de "Reservar" del perfil, que ya la incluye) tiene
// prioridad sobre lo guardado de una visita anterior.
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
type RecommendedProduct = ProductoRecomendado;
type ClientFields = Record<"nombre" | "telefono" | "email" | "fecha_nacimiento" | "notas", boolean>;
type LandingColors = { primary?: string; secondary?: string; accent?: string; buttonText?: string };
type LandingTheme = "dark" | "light";

function extractCatalogImageOffsets(schedule: unknown): Record<string, CatalogImageOffset> {
  if (!schedule || typeof schedule !== "object") return {};
  const offsets = (schedule as Record<string, unknown>)._catalogImageOffsets;
  if (!offsets || typeof offsets !== "object") return {};
  const map: Record<string, CatalogImageOffset> = {};
  for (const [id, value] of Object.entries(offsets as Record<string, unknown>)) {
    if (!id.trim() || !value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const x = Number(row.image_offset_x);
    const y = Number(row.image_offset_y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      map[id] = { image_offset_x: x, image_offset_y: y };
    }
  }
  return map;
}

const DEFAULT_CLIENT_FIELDS: ClientFields = {
  nombre: true,
  telefono: true,
  email: true,
  fecha_nacimiento: false,
  notas: true,
};

function formatMoney(value: number | null | undefined) {
  const amount = Number(value ?? 0);
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(amount);
}

// Oferta de productos recomendados. Los valores se guardan en
// business_settings.schedule._bookingProducts (Configuración → Catálogo).
function offerPct(offer: string | null | undefined): number {
  const n = Number(offer);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function productFinalPrice(product: RecommendedProduct): number {
  const pct = offerPct(product.offer);
  const base = Number(product.price) || 0;
  return pct > 0 ? Math.round(base - (base * pct) / 100) : base;
}

function offerBadge(offer: string | null | undefined): string {
  const pct = offerPct(offer);
  if (pct > 0) return `🔥 ${pct}% OFF`;
  if (offer === "special") return "🔥 Oferta exclusiva";
  return "⭐ Recomendado";
}

function normalizeRecommendedProducts(schedule: unknown): RecommendedProduct[] {
  if (!schedule || typeof schedule !== "object") return [];
  const bp = (schedule as Record<string, any>)._bookingProducts;
  const list = bp && typeof bp === "object" ? bp.recommended : null;
  if (!Array.isArray(list)) return [];
  // Misma fuente de verdad que Configuración → Catálogo: el recorte de la
  // imagen se lee de business_settings.schedule._catalogImagePositions, no
  // se recalcula ni se recentra acá.
  const positions = ((schedule as Record<string, any>)._catalogImagePositions ?? {}) as Record<string, unknown>;
  return list
    .map((item) => {
      const v = (item ?? {}) as Record<string, unknown>;
      const id = typeof v.id === "string" ? v.id : "";
      const name = typeof v.name === "string" ? v.name : "";
      if (!id || !name) return null;
      return {
        id,
        name,
        price: Number(v.price) || 0,
        offer: typeof v.offer === "string" ? v.offer : "none",
        image: typeof v.image === "string" ? v.image : "",
        image_position: typeof positions[id] === "string" ? (positions[id] as string) : "50% 50%",
        description: typeof v.description === "string" ? v.description : "",
      } as RecommendedProduct;
    })
    .filter(Boolean)
    .slice(0, 3) as RecommendedProduct[];
}

// El horario a mostrar es siempre la hora local DEL NEGOCIO (`timeZone`), no
// la del dispositivo de quien está mirando la página — si no, un visitante
// en otro huso vería un horario convertido a su propia zona en vez de la
// hora real a la que tiene que presentarse en el local.
function formatDay(date: Date, timeZone: string = DEFAULT_TIMEZONE) {
  return date.toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "long", timeZone });
}

function formatShortDay(date: Date, timeZone: string = DEFAULT_TIMEZONE) {
  return date.toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone });
}

function formatTime(date: Date, timeZone: string = DEFAULT_TIMEZONE) {
  return date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone });
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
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

function extractClientFields(schedule: unknown): ClientFields {
  if (!schedule || typeof schedule !== "object") return DEFAULT_CLIENT_FIELDS;
  const clientes = (schedule as Record<string, any>)._clientes;
  const fields = clientes && typeof clientes === "object" ? clientes.fields : null;
  if (!fields || typeof fields !== "object") return DEFAULT_CLIENT_FIELDS;
  return {
    nombre: true,
    telefono: true,
    email: fields.email !== false,
    fecha_nacimiento: fields.fecha_nacimiento === true,
    notas: fields.notas === true,
  };
}

function PublicBookingPage({ slug, inicio }: { slug: string; inicio?: InicioReserva }) {
  const [loading, setLoading] = React.useState(true);
  const hasLoadedOnce = React.useRef(false);
  const [splashLogo, setSplashLogo] = React.useState<string | null>(null);
  const [splashEffect, setSplashEffect] = React.useState<EntryEffectKey>("neon");
  const [submitting, setSubmitting] = React.useState(false);
  const [business, setBusiness] = React.useState<Business | null>(null);
  const businessTimeZone = business?.timezone || DEFAULT_TIMEZONE;
  const [branches, setBranches] = React.useState<PublicBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string | null>(null);
  // Nombre de la sucursal cuando el cliente ya la traía elegida: se muestra fija, sin volver a preguntar.
  const [sucursalYaElegida, setSucursalYaElegida] = React.useState<string | null>(null);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  // Se ve su perfil pero no acepta reservas online: nunca entran en los horarios ni en «Sin preferencia».
  const [soloPerfil, setSoloPerfil] = React.useState<Employee[]>([]);
  // Promedio de estrellas por profesional (vista pública public_review_stats).
  const [proRatings, setProRatings] = React.useState<Record<string, ProfessionalRating>>({});
  // Profesional abierto en el paso "Profesional" ("Volver" lo cierra antes de volver al paso anterior).
  const [proOpenId, setProOpenId] = React.useState<string | null>(null);
  // Reseñas publicadas, agrupadas por profesional (se ven al abrir un profesional).
  const [proReviews, setProReviews] = React.useState<Record<string, ProfessionalReview[]>>({});
  // Edad / nacionalidad / experiencia de cada profesional (vista pública; la fecha de nacimiento
  // nunca sale, solo la edad). Consulta aparte y opcional: si falla, se muestra sin esos datos.
  // Descripción, especialidades y portafolio que cada profesional carga en «Mi perfil».
  const [perfiles, setPerfiles] = React.useState<Record<string, PerfilTrabajo>>({});
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase as any).rpc("perfiles_de_reserva", { p_business: bid });
      if (cancelled || error || !Array.isArray(data)) return;
      setPerfiles(Object.fromEntries((data as ({ professional_id: string } & PerfilTrabajo)[]).map((f) => [f.professional_id, f])));
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id]);

  const [proProfiles, setProProfiles] = React.useState<Record<string, { age: number | null; nationality: string | null; experience: number | null }>>({});
  // Profesionales a los que el negocio les ocultó las reseñas en la página de reservas.
  const [sinResenas, setSinResenas] = React.useState<Set<string>>(new Set());
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (async () => {
      const { data } = await (supabase.from("public_review_stats" as any) as any)
        .select("professional_id,avg_rating,review_count")
        .eq("business_id", bid);
      if (cancelled || !Array.isArray(data)) return;
      const next: Record<string, ProfessionalRating> = {};
      for (const row of data as { professional_id: string | null; avg_rating: number | string | null; review_count: number | string | null }[]) {
        if (!row.professional_id) continue;
        const count = Number(row.review_count ?? 0);
        const avg = Number(row.avg_rating ?? 0);
        if (count > 0 && avg > 0) next[row.professional_id] = { avg, count };
      }
      setProRatings(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id]);

  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (async () => {
      const tabla = () => supabase.from("public_booking_employees" as any) as any;
      let { data, error } = await tabla().select("id,age_years,nationality,experience_years,mostrar_resenas").eq("business_id", bid);
      // Base todavía sin «mostrar_resenas»: se leen los demás datos igual.
      if (error) ({ data, error } = await tabla().select("id,age_years,nationality,experience_years").eq("business_id", bid));
      if (cancelled || error || !Array.isArray(data)) return;
      setSinResenas(new Set((data as { id: string; mostrar_resenas?: boolean | null }[]).filter((x) => x.mostrar_resenas === false).map((x) => x.id)));
      const next: Record<string, { age: number | null; nationality: string | null; experience: number | null }> = {};
      for (const row of data as { id: string; age_years: number | null; nationality: string | null; experience_years: number | null }[]) {
        next[row.id] = { age: row.age_years ?? null, nationality: row.nationality?.trim() || null, experience: row.experience_years ?? null };
      }
      setProProfiles(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id]);
  const [services, setServices] = React.useState<Service[]>([]);
  const [appointments, setAppointments] = React.useState<Appointment[]>([]);
  const [schedule, setSchedule] = React.useState<ScheduleMap>(DEFAULT_SCHEDULE);
  const [employeeSchedules, setEmployeeSchedules] = React.useState<Record<string, ScheduleMap>>({});
  // Días y horarios en que cada servicio se puede reservar (configurado en el servicio).
  const [serviceScheduleCfg, setServiceScheduleCfg] = React.useState<ServiceScheduleConfig>(EMPTY_SERVICE_SCHEDULE_CONFIG);
  const [businessSpecial, setBusinessSpecial] = React.useState<SpecialDateMap>({});
  const [employeeSpecial, setEmployeeSpecial] = React.useState<EmployeeSpecialDateMap>({});
  // Precio/duración personalizados por profesional-servicio, resueltos con
  // el mismo `resolveServicePricing` que usan Agenda/Mi Agenda/Caja — ver
  // src/lib/service-pricing.ts. Único lugar donde la reserva pública calcula
  // precio: nada más en este archivo debe leer service.price directo una vez
  // que hay un profesional elegido.
  const [employeeServiceOverrides, setEmployeeServiceOverrides] =
    React.useState<EmployeeServiceOverrideMap>({});
  // Promociones vigentes (Configuración → Promociones), administradas por
  // completo desde ese único lugar — acá solo se leen y se aplican, nunca
  // se recalcula el descuento con otra lógica.
  const [promotions, setPromotions] = React.useState<Promotion[]>([]);
  const [clientFields, setClientFields] = React.useState<ClientFields>(DEFAULT_CLIENT_FIELDS);
  // Anticipación máxima configurada en Configuración → Horarios
  // (business_settings.schedule._settings.maxAdvance). El default acá abajo
  // es solo el fallback antes de que responda la primera consulta.
  const [reservationSettings, setReservationSettings] = React.useState<{
    maxAdvance: number;
    minAdvance: number;
  }>({ maxAdvance: 10, minAdvance: 60 });
  const [recommendedProducts, setRecommendedProducts] = React.useState<RecommendedProduct[]>([]);
  const [selectedProductIds, setSelectedProductIds] = React.useState<string[]>([]);

  // Negocio sin servicio activo (bloqueado): la página sigue visible pero no se puede reservar. No se informa el motivo.
  const [reservasBloqueadas, setReservasBloqueadas] = React.useState(false);
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (supabase as any).rpc("reservas_publicas_disponibles_v1", { p_business: bid }).then(({ data, error }: { data: boolean | null; error: unknown }) => {
      if (!cancelled && !error) setReservasBloqueadas(data === false);
    });
    return () => {
      cancelled = true;
    };
  }, [business?.id]);
  const [step, setStep] = React.useState<BookingStep>("services");
  const [calMenuOpen, setCalMenuOpen] = React.useState(false);
  const [selectedServiceIds, setSelectedServiceIds] = React.useState<string[]>([]);
  // Pestaña activa del paso "Servicios": null = "Todos", siempre primera y
  // seleccionada por defecto.
  const [activeServiceCategory, setActiveServiceCategory] = React.useState<string | null>(null);
  // Paso "¿Tenés algún beneficio?": "none" = sin beneficio, "code" = ingresó
  // un código, o el id de una promoción listada por nombre.
  const [promoChoice, setPromoChoice] = React.useState<"none" | "code" | string>("none");
  const [enteredPromoCode, setEnteredPromoCode] = React.useState("");
  const [promoCodeError, setPromoCodeError] = React.useState("");
  const [appliedPromotion, setAppliedPromotion] = React.useState<Promotion | null>(null);
  const [infoModalPromo, setInfoModalPromo] = React.useState<Promotion | null>(null);
  // Promo para grupos de amigos: cuántos son, si se atienden con el mismo
  // profesional (uno atrás del otro) o con distintos (a la misma hora), y los
  // datos de los amigos (el cliente 1 es quien reserva).
  const [groupMode, setGroupMode] = React.useState<"same" | "different">("same");
  const [friends, setFriends] = React.useState<{ firstName: string; lastName: string; phone: string }[]>([]);
  const [groupEmployeeIds, setGroupEmployeeIds] = React.useState<string[]>([]);
  const groupSize = appliedPromotion && isGroupPromotion(appliedPromotion) ? (appliedPromotion.groupSize ?? 0) : 0;
  React.useEffect(() => {
    setFriends((cur) =>
      Array.from({ length: Math.max(0, groupSize - 1) }, (_, i) => cur[i] ?? { firstName: "", lastName: "", phone: "" }),
    );
  }, [groupSize]);
  // "" = todavía no eligió nada en el paso "Elegí profesional" (distinto de
  // "any", que es la elección explícita de "Sin preferencia") — así el
  // resumen "Tu reserva" no asume un profesional (ni sus valores
  // personalizados) antes de que el cliente elija de verdad.
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState<string | "any">("");
  const [professionalLocked, setProfessionalLocked] = React.useState(false);
  // Profesional ya resuelto por query param (?professional=) al entrar —
  // el paso "Elegí profesional" debe seguir salteándose después de Promo,
  // no solo en el salto inicial.
  const professionalPreselectedRef = React.useRef(false);
  const deepLinkAppliedRef = React.useRef(false);
  const [selectedSlot, setSelectedSlot] = React.useState<{ time: Date; employeeId: string } | null>(null);
  const [clientFirstName, setClientFirstName] = React.useState("");
  const [clientLastName, setClientLastName] = React.useState("");
  const clientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim();
  const [clientPhone, setClientPhone] = React.useState("");
  const [clientEmail, setClientEmail] = React.useState("");
  const [clientBirthDate, setClientBirthDate] = React.useState("");
  const [acquisitionSource, setAcquisitionSource] = React.useState("");
  const [acquisitionCustom, setAcquisitionCustom] = React.useState("");
  // Si el email ya tiene un canal guardado, no se vuelve a preguntar. Por
  // default se pregunta (fail-open): cubre el caso de negocios sin campo de
  // email habilitado, donde no hay forma de deduplicar por email.
  const [sourceAlreadyKnown, setSourceAlreadyKnown] = React.useState(false);
  const [landingColors, setLandingColors] = React.useState<LandingColors>({});
  const [landingTheme, setLandingTheme] = React.useState<LandingTheme>("dark");
  const [neonKey, setNeonKey] = React.useState<PublicNeonKey>("ambos");
  // Tema real del negocio, resuelto únicamente desde business_settings.schedule._branding.theme.
  // Se usa solo para el fondo del loader inicial y evita un flash de color incorrecto.
  const [resolvedTheme, setResolvedTheme] = React.useState<"light" | "dark" | null>(null);
  const [confirmedBooking, setConfirmedBooking] = React.useState<{
    services: string;
    professional: string;
    date: string;
    time: string;
    duration: number;
    total: number;
    originalTotal: number;
    promotionName?: string;
    clientName: string;
    clientPhone: string;
    clientEmail?: string;
    products?: { name: string; price: number }[];
    friends?: { name: string; time: string; professional: string; ok: boolean }[];
  } | null>(null);

  // Si el cliente ya reservó antes y su email ya tiene un canal de origen
  // guardado, no volvemos a mostrarle la pregunta "¿Cómo nos conociste?".
  React.useEffect(() => {
    const email = clientEmail.trim();
    if (!business?.id || !email || !email.includes("@")) {
      setSourceAlreadyKnown(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc("clippr_client_has_acquisition_source", {
        p_business_id: business.id,
        p_email: email,
      });
      if (!cancelled && !error) setSourceAlreadyKnown(Boolean(data));
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [business?.id, clientEmail]);

  const selectedServices = React.useMemo(
    () => selectedServiceIds.map((id) => services.find((service) => service.id === id)).filter(Boolean) as Service[],
    [selectedServiceIds, services],
  );
  // Solo profesionales que ofrecen TODOS los servicios elegidos (switch
  // "Ofrece este servicio" en Configuración → Equipo → cada profesional) —
  // si no ofrece alguno de los servicios del turno combinado, no puede
  // tomarlo. Se usa tanto para el paso "Elegí profesional" como para el pool
  // de "Sin preferencia" en el cálculo de turnos disponibles.
  const employeesOfferingSelectedServices = React.useMemo(
    () =>
      selectedServiceIds.length === 0
        ? employees
        : employees.filter((employee) =>
            selectedServiceIds.every((serviceId) =>
              isServiceOfferedByEmployee(serviceId, employee.id, employeeServiceOverrides),
            ),
          ),
    [employees, selectedServiceIds, employeeServiceOverrides],
  );
  // Perfiles que se pueden ver sin reservar: los que ofrecen lo elegido y el que esté abierto (por su enlace).
  const perfilesParaMostrar = soloPerfil.filter(
    (employee) => employee.id === proOpenId || selectedServiceIds.every((id) => isServiceOfferedByEmployee(id, employee.id, employeeServiceOverrides)),
  );
  const perfilSinReservasAbierto = soloPerfil.some((employee) => employee.id === proOpenId);
  // Si hay una promo elegida en el Paso 2, el profesional también tiene que
  // tenerla habilitada — antes se lo dejaba elegir igual y recién en el
  // resumen se avisaba "la promo no aplica a tu selección". Ahora directamente
  // no aparece como opción, mismo criterio (isPromotionApplicable) que decide
  // el descuento real, así que nunca se puede armar una combinación promo +
  // profesional inválida. Genérico para cualquier promoción.
  const employeesForSelectedServices = React.useMemo(() => {
    if (!appliedPromotion || selectedServices.length === 0) return employeesOfferingSelectedServices;
    return employeesOfferingSelectedServices.filter((employee) =>
      selectedServices.every((service) =>
        isPromotionApplicable(appliedPromotion, {
          serviceId: service.id,
          employeeId: employee.id,
          category: service.category ?? null,
          allowGroup: true,
        }),
      ),
    );
  }, [employeesOfferingSelectedServices, appliedPromotion, selectedServices]);
  // Si el profesional ya viene fijo por deep link (?professional=), el Paso
  // 1 debe mostrar únicamente lo que ESE profesional tiene habilitado — no
  // lo que ofrece "algún" profesional del negocio (que es el criterio
  // correcto cuando todavía no hay nadie elegido, ver el else de abajo).
  const lockedEmployeeId =
    professionalLocked && selectedEmployeeId && selectedEmployeeId !== "any" ? selectedEmployeeId : null;
  const offeredServices = React.useMemo(() => {
    if (lockedEmployeeId) {
      return services.filter((service) =>
        isServiceOfferedByEmployee(service.id, lockedEmployeeId, employeeServiceOverrides),
      );
    }
    return services.filter((service) =>
      employees.some((employee) =>
        isServiceOfferedByEmployee(service.id, employee.id, employeeServiceOverrides),
      ),
    );
  }, [services, employees, employeeServiceOverrides, lockedEmployeeId]);
  const serviceCategories = React.useMemo(
    () =>
      Array.from(new Set(offeredServices.map((service) => service.category?.trim() || "Otro"))).sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [offeredServices],
  );
  // Si la categoría activa quedó sin servicios (por el filtro de arriba, o
  // por cualquier otro motivo), volver a "Todos" en vez de mostrar una
  // pestaña seleccionada con la lista vacía.
  React.useEffect(() => {
    if (activeServiceCategory && !serviceCategories.includes(activeServiceCategory)) {
      setActiveServiceCategory(null);
    }
  }, [serviceCategories, activeServiceCategory]);
  const visibleStepServices = activeServiceCategory
    ? offeredServices.filter((service) => (service.category?.trim() || "Otro") === activeServiceCategory)
    : offeredServices;
  const selectedEmployee = employees.find((employee) => employee.id === selectedSlot?.employeeId || employee.id === selectedEmployeeId) ?? null;
  // Profesional ya decidido para el cálculo de precio/duración: el del turno
  // elegido si ya se seleccionó horario, si no el elegido en el paso
  // "profesional" (salvo que sea "any" — "sin preferencia" usa el estándar,
  // ya que todavía no se sabe qué profesional va a tomar el turno).
  const pricingEmployeeId =
    selectedSlot?.employeeId ?? (selectedEmployeeId !== "any" ? selectedEmployeeId : null);
  // Todavía no eligió ni un profesional puntual ni "Sin preferencia" — el
  // resumen "Tu reserva" no debe mostrar precio/duración (ni asumir el
  // estándar) hasta que elija de verdad en el paso "Elegí profesional".
  const professionalChosen = selectedEmployeeId !== "";
  // Promociones vigentes ahora mismo (activa, dentro de vigencia, día/hora
  // habilitado, cupo total no agotado) — se recalcula en cada render, es
  // barato y evita depender de un reloj propio.
  const validPromotions = React.useMemo(
    () => promotions.filter((p) => isPromotionCurrentlyValid(p, new Date())),
    [promotions],
  );
  // Beneficios que aplican al servicio elegido (antes de elegir profesional no se mira el profesional).
  // El paso "¿Tenés algún beneficio?" solo aparece si el servicio tiene alguno.
  const servicePromotions = React.useMemo(
    () =>
      selectedServices.length === 0
        ? []
        : validPromotions.filter((p) =>
            selectedServices.every((service) =>
              isPromotionApplicable(p, { serviceId: service.id, category: service.category ?? null, allowGroup: true }),
            ),
          ),
    [validPromotions, selectedServices],
  );
  const namedPromotions = servicePromotions.filter((p) => !p.requiresCode);
  const hasCodePromotions = servicePromotions.some((p) => p.requiresCode);
  const totalDuration =
    selectedServices.reduce((sum, service) => {
      const resolved = resolveServicePricing(
        { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
        pricingEmployeeId,
        employeeServiceOverrides,
      );
      return sum + resolved.duration_min;
    }, 0) || 30;
  // Duración del servicio elegido con un profesional puntual (cada uno puede tener la suya).
  const durationFor = (employeeId: string) =>
    selectedServices.reduce((sum, service) => {
      const resolved = resolveServicePricing(
        { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
        employeeId,
        employeeServiceOverrides,
      );
      return sum + resolved.duration_min;
    }, 0) || 30;
  // Precio con el override de Fase 1 ya resuelto pero SIN el descuento de
  // la promoción — se usa para mostrar el "tachado" cuando corresponde.
  const originalTotalPrice = selectedServices.reduce((sum, service) => {
    const resolved = resolveServicePricing(
      { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
      pricingEmployeeId,
      employeeServiceOverrides,
    );
    return sum + resolved.price;
  }, 0);
  const totalPrice = selectedServices.reduce((sum, service) => {
    const resolved = resolveServicePricing(
      { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
      pricingEmployeeId,
      employeeServiceOverrides,
    );
    const applies =
      appliedPromotion &&
      isPromotionApplicable(appliedPromotion, {
        serviceId: service.id,
        employeeId: pricingEmployeeId,
        category: service.category ?? null,
        allowGroup: true,
      });
    return sum + applyPromotionDiscount(resolved.price, applies ? appliedPromotion : null);
  }, 0);
  const promoSavings = originalTotalPrice - totalPrice;
  const selectedProducts = React.useMemo(
    () => selectedProductIds.map((id) => recommendedProducts.find((p) => p.id === id)).filter(Boolean) as RecommendedProduct[],
    [selectedProductIds, recommendedProducts],
  );
  const productsTotal = selectedProducts.reduce((sum, p) => sum + productFinalPrice(p), 0);
  const grandTotal = totalPrice + productsTotal;
  // Diferencia (precio / duración) por profesional respecto del precio y
  // duración estándar del servicio — única fuente de verdad, usada tanto
  // para agrupar/etiquetar las tarjetas del paso "Elegí profesional" como
  // para restringir el pool de "Sin preferencia" a solo estándar. Solo el
  // precio distinto lleva etiqueta violeta ("Opciones diferentes"); un
  // profesional que únicamente tiene duración distinta se muestra como uno
  // más en "Profesionales", al final del grupo.
  const employeeDiffs = React.useMemo(() => {
    const map = new Map<string, { priceChanged: boolean; durationChanged: boolean }>();
    for (const employee of employeesForSelectedServices) {
      let priceChanged = false;
      let durationChanged = false;
      for (const service of selectedServices) {
        const resolved = resolveServicePricing(
          {
            id: service.id,
            price: service.price,
            duration_min: service.duration_min ?? service.duration,
            cash_discount: service.cash_discount,
          },
          employee.id,
          employeeServiceOverrides,
        );
        if (resolved.priceOverridden || resolved.effectivePriceOverridden) priceChanged = true;
        if (resolved.durationOverridden) durationChanged = true;
      }
      map.set(employee.id, { priceChanged, durationChanged });
    }
    return map;
  }, [employeesForSelectedServices, selectedServices, employeeServiceOverrides]);
  // Pool elegible para "Sin preferencia": solo profesionales que mantienen
  // precio y duración estándar — los de "Opciones diferentes" (o con
  // duración distinta) no deben poder tocarle en suerte a quien elige
  // "Sin preferencia".
  const standardEmployeesForSelectedServices = React.useMemo(
    () =>
      employeesForSelectedServices.filter((employee) => {
        const diff = employeeDiffs.get(employee.id);
        return !diff || (!diff.priceChanged && !diff.durationChanged);
      }),
    [employeesForSelectedServices, employeeDiffs],
  );
  // Grupo con el mismo profesional: se busca un hueco para todos seguidos.
  const slotDuration = groupSize > 0 && groupMode === "same" ? totalDuration * groupSize : totalDuration;
  const baseSlots = React.useMemo(
    () =>
      buildSlots(
        schedule,
        appointments,
        selectedEmployeeId === "any" ? standardEmployeesForSelectedServices : employeesForSelectedServices,
        selectedEmployeeId,
        slotDuration,
        Math.max(1, reservationSettings.maxAdvance || 10),
        employeeSchedules,
        businessSpecial,
        employeeSpecial,
        businessTimeZone,
        reservationSettings.minAdvance,
        buildServiceRestriction(serviceScheduleCfg, selectedServiceIds),
      ),
    [
      serviceScheduleCfg,
      selectedServiceIds,
      schedule,
      appointments,
      employeesForSelectedServices,
      standardEmployeesForSelectedServices,
      selectedEmployeeId,
      slotDuration,
      employeeSchedules,
      businessSpecial,
      employeeSpecial,
      reservationSettings.maxAdvance,
      reservationSettings.minAdvance,
      businessTimeZone,
    ],
  );
  // Grupo con profesionales distintos: solo los horarios en que hay al menos
  // tantos profesionales libres como personas; guarda quiénes son.
  const groupDifferent = React.useMemo(() => {
    const empty = { days: null as typeof baseSlots | null, at: new Map<number, string[]>() };
    if (groupSize < 2 || groupMode !== "different") return empty;
    const at = new Map<number, string[]>();
    // Cada profesional con su propia duración y su propia grilla de horarios: solo
    // quedan los horarios en que todos los elegidos tienen turno disponible.
    const chosen = employeesForSelectedServices.filter((e) => groupEmployeeIds.includes(e.id));
    const perEmployee = chosen.map((employee) =>
      buildSlots(
        schedule,
        appointments,
        [employee],
        employee.id,
        durationFor(employee.id),
        Math.max(1, reservationSettings.maxAdvance || 10),
        employeeSchedules,
        businessSpecial,
        employeeSpecial,
        businessTimeZone,
        reservationSettings.minAdvance,
        buildServiceRestriction(serviceScheduleCfg, selectedServiceIds),
      ),
    );
    for (const days of perEmployee) {
      for (const day of days) {
        for (const slot of day.slots) {
          const key = slot.time.getTime();
          at.set(key, [...(at.get(key) ?? []), slot.employeeId]);
        }
      }
    }
    const base = perEmployee[0] ?? [];
    const days = base.map((day, i) => {
      const merged = new Map<number, { time: Date; employeeId: string }>();
      for (const emp of perEmployee) {
        for (const slot of emp[i]?.slots ?? []) {
          const key = slot.time.getTime();
          if ((at.get(key)?.length ?? 0) >= groupSize && !merged.has(key)) merged.set(key, slot);
        }
      }
      return { ...day, slots: [...merged.values()].sort((a, b) => a.time.getTime() - b.time.getTime()) };
    });
    return { days, at };
  }, [
    groupSize,
    groupMode,
    groupEmployeeIds,
    employeesForSelectedServices,
    schedule,
    appointments,
    totalDuration,
    selectedServices,
    employeeServiceOverrides,
    employeeSchedules,
    businessSpecial,
    employeeSpecial,
    businessTimeZone,
    reservationSettings.maxAdvance,
    reservationSettings.minAdvance,
    serviceScheduleCfg,
    selectedServiceIds,
  ]);
  const slots = groupDifferent.days ?? baseSlots;
  // Días cerrados del negocio (Agenda → Día cerrado): no se ofrecen horarios esos días.
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase.from("public_reviews" as any) as any)
        .select("id,professional_id,client_name,rating,comment,review_date,featured")
        .eq("business_id", bid)
        .order("review_date", { ascending: false });
      if (cancelled || error || !Array.isArray(data)) return;
      const next: Record<string, ProfessionalReview[]> = {};
      for (const row of data as (ProfessionalReview & { professional_id: string | null })[]) {
        if (!row.professional_id) continue;
        (next[row.professional_id] ??= []).push(row);
      }
      setProReviews(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id]);
  const [closures, setClosures] = React.useState<{ branch_id: string | null; start_date: string; end_date: string }[]>([]);
  React.useEffect(() => {
    const bid = business?.id;
    if (!bid) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase.from("public_booking_closures" as any) as any)
        .select("branch_id,start_date,end_date")
        .eq("business_id", bid);
      if (cancelled || error || !Array.isArray(data)) return;
      setClosures(data as { branch_id: string | null; start_date: string; end_date: string }[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [business?.id]);
  const availableDays = React.useMemo(
    () =>
      slots.filter((day) => {
        if (day.slots.length === 0) return false;
        const key = toDateKey(day.date);
        return !closures.some(
          (c) => (c.branch_id == null || c.branch_id === selectedBranchId) && c.start_date <= key && key <= c.end_date,
        );
      }),
    [slots, closures, selectedBranchId],
  );
  const [selectedDayIndex, setSelectedDayIndex] = React.useState(0);
  const selectedDay = availableDays[selectedDayIndex] ?? availableDays[0] ?? null;
  // Mes que muestra el calendario del paso "día y horario" (se sincroniza con el día elegido).
  const [calMonth, setCalMonth] = React.useState<Date | null>(null);
  const selectedDayTime = selectedDay?.date.getTime() ?? null;
  React.useEffect(() => {
    if (selectedDayTime == null) return;
    const d = new Date(selectedDayTime);
    setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [selectedDayTime]);

  const selectedSlotRef = React.useRef<typeof selectedSlot>(null);
  React.useEffect(() => {
    selectedSlotRef.current = selectedSlot;
  }, [selectedSlot]);


  React.useEffect(() => {
    setSelectedDayIndex(0);
  }, [selectedEmployeeId, selectedServiceIds.join(","), totalDuration]);

  React.useEffect(() => {
    if (selectedDayIndex > 0 && selectedDayIndex >= availableDays.length) setSelectedDayIndex(0);
  }, [availableDays.length, selectedDayIndex]);

  // Logo del local y efecto elegido para la pantalla de carga (se piden aparte y antes que el resto).
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const q = supabase.from("public_booking_businesses").select("id,avatar_url,logo_url");
      const { data } = await (isUuid(slug) ? q.eq("id", slug) : q.eq("slug", slug)).maybeSingle();
      if (cancelled) return;
      const row = data as { id?: string; avatar_url?: string | null; logo_url?: string | null } | null;
      setSplashLogo(row?.avatar_url || row?.logo_url || null);
      if (row?.id) {
        const { data: st } = await supabase.from("public_booking_settings").select("schedule").eq("business_id", row.id).maybeSingle();
        if (cancelled) return;
        const b = (st as any)?.schedule?._branding;
        if (b && typeof b === "object") setSplashEffect(normalizeEntryEffect(b.entry_effect));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      // La pantalla de carga va solo la primera vez: al elegirse la sucursal el contenido sigue a la vista.
      if (!hasLoadedOnce.current) setLoading(true);
      try {
        const fetchBusiness = () => {
          const businessQuery = supabase
            .from("public_booking_businesses")
            .select("id,name,slug,address,phone,email,instagram,logo_url,avatar_url,cover_url,accent_color,timezone");
          return isUuid(slug)
            ? businessQuery.eq("id", slug).maybeSingle()
            : businessQuery.eq("slug", slug).maybeSingle();
        };

        let { data: businessData, error: businessError } = await fetchBusiness();

        // La reserva pública es 100% anónima, pero el cliente de Supabase es
        // compartido con el resto del sitio (persistSession: true) — si este
        // navegador tiene guardada una sesión vieja/rota (reloj desincronizado,
        // token corrupto: "JWT issued at future"), la manda igual en cada
        // pedido y el servidor la rechaza, tirando abajo la página aunque el
        // negocio exista. Se limpia esa sesión local (no afecta a otros
        // dispositivos/usuarios) y se reintenta una vez como anónimo, en vez
        // de mostrar "Página no encontrada" por un error que no tiene nada
        // que ver con el negocio.
        if (businessError && /jwt/i.test(businessError.message ?? "")) {
          await supabase.auth.signOut({ scope: "local" }).catch(() => {});
          ({ data: businessData, error: businessError } = await fetchBusiness());
        }

        if (businessError) throw new Error(businessError.message);
        if (!businessData) {
          if (!cancelled) setBusiness(null);
          return;
        }

        const businessId = businessData.id as string;

        // Sucursales — misma resolución que negocio/$slug.tsx (?sucursal= en
        // la URL, típicamente ya viene del link "Reservar" del perfil >
        // última elegida en este navegador > primera de la lista). Con 0 o 1
        // sucursal, el negocio se comporta exactamente igual que antes.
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
          .select("id,name,address,is_principal")
          .eq("business_id", businessId)
          .order("name", { ascending: true });
        const allBranches = (branchRows ?? []) as PublicBranch[];
        const visibleBranches = allBranches.filter((b) => !hiddenBranchIds.includes(b.id));
        // Si por error se ocultaran todas, se muestran todas (nunca una página sin sucursales).
        let branchList = visibleBranches.length > 0 ? visibleBranches : allBranches;
        // Enlace de un profesional (?professional=): va directo a la sucursal donde atiende y no ofrece las
        // demás (ahí no tiene horarios). Vale para todo profesional y sucursal; si no se encuentra, sigue igual.
        const profesionalDelEnlace = new URLSearchParams(window.location.search).get("professional");
        if (profesionalDelEnlace && branchList.length > 1) {
          const { data: filaPro } = await supabase
            .from("public_booking_employees" as any)
            .select("branch_id")
            .eq("business_id", businessId)
            .eq("id", profesionalDelEnlace)
            .maybeSingle();
          const suya = (filaPro as { branch_id?: string | null } | null)?.branch_id ?? null;
          if (suya && branchList.some((b) => b.id === suya)) branchList = branchList.filter((b) => b.id === suya);
        }
        // Ya eligió la sucursal antes de entrar (página de la sucursal, ?sucursal= o enlace corto): no se vuelve a
        // preguntar. Si esa sucursal no existe o no está activa, se ofrecen todas.
        const sucursalDelEnlace = inicio?.sucursal ?? new URLSearchParams(window.location.search).get("sucursal");
        const yaElegida = branchList.length > 1 ? branchList.find((b) => b.id === sucursalDelEnlace) : undefined;
        if (yaElegida) branchList = [yaElegida];
        let effectiveBranchId: string | null = null;
        if (branchList.length > 0) {
          const candidate =
            selectedBranchId && branchList.some((b) => b.id === selectedBranchId)
              ? selectedBranchId
              : inicio?.sucursal ?? readStoredBranchId(slug);
          effectiveBranchId =
            candidate && branchList.some((b) => b.id === candidate)
              ? candidate
              : branchList[0].id;
        }

        // Destacados activos y con stock. Si la consulta falla, se usa la lista guardada en la configuración.
        const productsPromise = supabase
          .from("public_booking_products" as any)
          .select("id,branch_id,name,price,offer,description,sort_order")
          .eq("business_id", businessId);

        // Sucursal secundaria: su propia configuración (diseño, catálogo, formulario…), más lo de cada profesional.
        const esSecundaria = allBranches.some((b) => b.id === effectiveBranchId && b.is_principal === false);
        const settingsPromise = (async () => {
          const r = await supabase.from("public_booking_settings").select("schedule").eq("business_id", businessId).maybeSingle();
          if (!esSecundaria || r.error) return r;
          const propia = await supabase
            .from("public_booking_branch_settings" as any)
            .select("schedule")
            .eq("business_id", businessId)
            .eq("branch_id", effectiveBranchId!)
            .maybeSingle();
          return { ...r, data: { schedule: fusionarConfigSucursal((r.data as any)?.schedule, (propia.data as any)?.schedule) } as any };
        })();

        // Horario semanal, anticipación máxima (_settings) y promociones
        // (_promotions) son por sucursal (branch_settings) — ver
        // horarios-section.tsx / promotions-section.tsx. El resto
        // (branding, horarios de cada profesional, fechas especiales,
        // campos del formulario, productos recomendados) sigue siendo del
        // negocio completo, viene de settingsPromise de arriba, sin cambios.
        const branchSettingsPromise = effectiveBranchId
          ? supabase
              .from("public_booking_branch_settings" as any)
              .select("schedule")
              .eq("business_id", businessId)
              .eq("branch_id", effectiveBranchId)
              .maybeSingle()
          : Promise.resolve({ data: null as { schedule?: unknown } | null, error: null });

        // El tema real (_branding.theme) se resuelve apenas responde esta consulta,
        // sin esperar a empleados/servicios/turnos. Así el loader nunca queda mostrando
        // un tema adivinado mientras el resto de los datos sigue en camino.
        settingsPromise
          .then((settingsRes) => {
            if (cancelled) return;
            const earlySchedule = settingsRes.error ? null : ((settingsRes.data as any)?.schedule ?? null);
            const earlyBranding =
              earlySchedule && typeof earlySchedule === "object" ? ((earlySchedule as Record<string, any>)._branding ?? {}) : {};
            setResolvedTheme(earlyBranding.theme === "light" ? "light" : "dark");
          }, () => {});

        // La ventana de turnos ocupados debe cubrir TODA la anticipación máxima
        // configurada (Configuración → Horarios → _settings.maxAdvance), no un
        // valor fijo — si no, los días más allá de ese valor fijo se muestran
        // como libres aunque tengan turnos reales.
        const branchSettingsResForRange = await branchSettingsPromise;
        const branchScheduleForRange = branchSettingsResForRange.error ? null : ((branchSettingsResForRange.data as any)?.schedule ?? null);
        const rawSettingsForRange =
          branchScheduleForRange && typeof branchScheduleForRange === "object"
            ? ((branchScheduleForRange as Record<string, any>)._settings ?? {})
            : {};
        const maxAdvanceDays = Math.max(1, Number(rawSettingsForRange.maxAdvance) || 10);

        const start = startOfDay(new Date()).toISOString();
        const end = addMinutes(startOfDay(new Date()), maxAdvanceDays * 24 * 60).toISOString();

        let employeesQuery = supabase
          .from("public_booking_employees")
          .select("id,full_name,avatar_url,is_active,accepts_online_booking")
          .eq("business_id", businessId);
        if (effectiveBranchId) employeesQuery = employeesQuery.eq("branch_id", effectiveBranchId);

        let servicesQuery = supabase
          .from("public_booking_services")
          .select("id,name,price,duration_min,is_active,cash_discount")
          .eq("business_id", businessId);
        if (effectiveBranchId) servicesQuery = servicesQuery.eq("branch_id", effectiveBranchId);

        const [employeesWithRoleRes, servicesWithEffectiveRes, appointmentsRes, settingsRes] = await Promise.all([
          employeesQuery.order("full_name", { ascending: true }),
          servicesQuery.order("name", { ascending: true }),
          supabase
            .from("public_booking_appointments")
            .select("id,employee_id,starts_at,ends_at,duration_min,status")
            .eq("business_id", businessId)
            .gte("starts_at", start)
            .lte("starts_at", end),
          settingsPromise,
        ]);

        // Base todavía sin accepts_online_booking en la vista: se lee sin esa columna (ahí solo figura quien recibe reservas).
        let employeesRes: typeof employeesWithRoleRes | { data: unknown[] | null; error: { message: string } | null } = employeesWithRoleRes;
        if (employeesWithRoleRes.error) {
          let fallbackEmployeesQuery = supabase
            .from("public_booking_employees")
            .select("id,full_name,avatar_url,is_active")
            .eq("business_id", businessId);
          if (effectiveBranchId) fallbackEmployeesQuery = fallbackEmployeesQuery.eq("branch_id", effectiveBranchId);
          employeesRes = await fallbackEmployeesQuery.order("full_name", { ascending: true });
        }

        // Algunas bases todavía tienen la vista public_booking_services sin la
        // columna cash_discount ("Precio en efectivo" / "Precio efectivo
        // estándar"). Mismo criterio que arriba: si falla, reintenta sin esa
        // columna para que la reserva no caiga — sencillamente no se muestra
        // "Efectivo" hasta que se actualice esa vista.
        let servicesRes: typeof servicesWithEffectiveRes | { data: unknown[] | null; error: { message: string } | null } = servicesWithEffectiveRes;
        if (servicesWithEffectiveRes.error) {
          let fallbackServicesQuery = supabase
            .from("public_booking_services")
            .select("id,name,price,duration_min,is_active")
            .eq("business_id", businessId);
          if (effectiveBranchId) fallbackServicesQuery = fallbackServicesQuery.eq("branch_id", effectiveBranchId);
          servicesRes = await fallbackServicesQuery.order("name", { ascending: true });
        }

        // La reserva pública no debe mostrar "Página no encontrada" si falla una vista secundaria.
        console.warn("Public booking secondary data", {
          employeesError: employeesRes.error?.message,
          servicesError: servicesRes.error?.message,
          appointmentsError: appointmentsRes.error?.message,
          settingsError: settingsRes.error?.message,
        });

        const settingsSchedule = settingsRes.error ? null : ((settingsRes.data as any)?.schedule ?? null);
        const branding = settingsSchedule && typeof settingsSchedule === "object" ? ((settingsSchedule as Record<string, any>)._branding ?? {}) : {};
        const visibility = extractPublicVisibility(settingsSchedule);
        const employeeRoles =
          settingsSchedule &&
          typeof settingsSchedule === "object" &&
          (settingsSchedule as Record<string, unknown>)._employeeRoles &&
          typeof (settingsSchedule as Record<string, unknown>)._employeeRoles === "object"
            ? ((settingsSchedule as Record<string, unknown>)._employeeRoles as Record<string, string>)
            : {};
        const rawEmployeeRows = (employeesRes.error ? [] : (employeesRes.data ?? [])) as Employee[];
        // «Reservas online» = employees.accepts_online_booking. La vista también trae a quien las tiene apagadas pero
        // conserva su perfil a la vista: se muestra aparte y no se puede reservar con esa persona.
        const todosLosPerfiles = rawEmployeeRows
          .filter((employee) => employee.is_active !== false)
          .map((employee) => ({
            ...employee,
            role: employee.role?.trim() || employeeRoles[employee.id]?.trim() || null,
          }));
        const visibleEmployees = todosLosPerfiles.filter(recibeReservas);
        const perfilesSinReservas = todosLosPerfiles.filter((employee) => !recibeReservas(employee));

        const serviceImageMap =
          settingsSchedule && typeof settingsSchedule === "object"
            ? (((settingsSchedule as Record<string, unknown>)._catalogImages ?? {}) as Record<string, string>)
            : {};
        const serviceImagePositionMap =
          settingsSchedule && typeof settingsSchedule === "object"
            ? (((settingsSchedule as Record<string, unknown>)._catalogImagePositions ?? {}) as Record<string, string>)
            : {};
        const serviceImageOffsetMap = extractCatalogImageOffsets(settingsSchedule);
        const productsRes = await productsPromise;
        const recommendedNow = productsRes.error
          ? normalizeRecommendedProducts(settingsSchedule)
          : recomendadosDeSucursal((productsRes.data ?? []) as unknown as FilaProductoPublico[], settingsSchedule, effectiveBranchId);
        // La vista public_booking_services no tiene columna `category` y
        // price_catalog no es legible por el rol anónimo — la categoría se
        // lee espejada desde business_settings.schedule._serviceCategories,
        // igual que las imágenes.
        const serviceCategoriesMap =
          settingsSchedule &&
          typeof settingsSchedule === "object" &&
          (settingsSchedule as Record<string, unknown>)._serviceCategories &&
          typeof (settingsSchedule as Record<string, unknown>)._serviceCategories === "object"
            ? ((settingsSchedule as Record<string, unknown>)._serviceCategories as Record<string, string>)
            : {};
        const visibleServices = ((servicesRes.error ? [] : (servicesRes.data ?? [])) as Service[])
          .filter((service) => service.is_active !== false)
          .filter((service) => visibility.services[service.id] !== false)
          .map((service) => ({
            ...service,
            image_url: serviceImageMap[service.id] ?? null,
            image_position: serviceImagePositionMap[service.id] ?? "50% 50%",
            image_offset: serviceImageOffsetMap[service.id] ?? null,
            category: serviceCategoriesMap[service.id] ?? null,
          }));

        if (!cancelled) {
          // Sucursal secundaria: nombre, fotos y contacto propios (lo que no configuró queda vacío).
          if (esSecundaria) {
            const fb = ((settingsSchedule as Record<string, any> | null)?._branding ?? {}) as Record<string, any>;
            const t = (k: string) => (typeof fb[k] === "string" && fb[k].trim()) || null;
            const rama = allBranches.find((b) => b.id === effectiveBranchId);
            setBusiness({
              ...(businessData as Business),
              name: identidadSucursal(businessData as never, fb, true).nombre,
              avatar_url: identidadSucursal(businessData as never, fb, true).logo,
              cover_url: t("cover_url"),
              logo_url: null,
              address: rama?.address || t("address") || null,
              phone: t("phone"),
              email: t("email"),
              instagram: t("instagram"),
            } as Business);
          } else setBusiness(businessData as Business);
          setBranches(branchList);
          setSucursalYaElegida(yaElegida?.name ?? null);
          setSelectedBranchId(effectiveBranchId);
          setEmployees(visibleEmployees);
          setSoloPerfil(perfilesSinReservas);
          setServices(visibleServices);
          setAppointments((appointmentsRes.error ? [] : (appointmentsRes.data ?? [])) as Appointment[]);
          // Horario semanal y anticipación máxima: por sucursal
          // (branchScheduleForRange, branch_settings), no el business_settings
          // de siempre — ver horarios-section.tsx.
          setSchedule(normalizeSchedule(branchScheduleForRange));
          setReservationSettings({
            maxAdvance: Math.max(1, Number(rawSettingsForRange.maxAdvance) || 10),
            // Minutos de anticipación mínima; sin configurar = 60 (como siempre).
            minAdvance:
              rawSettingsForRange.minAdvance === undefined || rawSettingsForRange.minAdvance === null
                ? 60
                : Math.max(0, Number(rawSettingsForRange.minAdvance) || 0),
          });

          // Horarios individuales de profesionales y horarios especiales (negocio
          // y profesional). Misma estructura que usa la Agenda; así la reserva
          // online resuelve disponibilidad con idéntica prioridad.
          const rawSchedule =
            settingsSchedule && typeof settingsSchedule === "object"
              ? (settingsSchedule as Record<string, any>)
              : null;

          const rawEmpScheds =
            rawSchedule && typeof rawSchedule._employeeSchedules === "object" && rawSchedule._employeeSchedules
              ? (rawSchedule._employeeSchedules as Record<string, unknown>)
              : {};
          const empScheds: Record<string, ScheduleMap> = {};
          for (const [empId, value] of Object.entries(rawEmpScheds)) {
            const normalized = normalizeEmployeeSchedule(value);
            if (normalized) empScheds[empId] = normalized;
          }
          setEmployeeSchedules(empScheds);
          setServiceScheduleCfg(normalizeServiceScheduleConfig(rawSchedule));

          const rawBizSpecial =
            rawSchedule && typeof rawSchedule._specialDates === "object" && rawSchedule._specialDates
              ? (rawSchedule._specialDates as Record<string, unknown>)
              : {};
          const bizSpecial: SpecialDateMap = {};
          for (const [dateKey, value] of Object.entries(rawBizSpecial)) {
            const nd = normalizeDaySchedule(value);
            if (nd) bizSpecial[dateKey] = nd;
          }
          setBusinessSpecial(bizSpecial);

          const rawEmpSpecial =
            rawSchedule && typeof rawSchedule._employeeSpecialDates === "object" && rawSchedule._employeeSpecialDates
              ? (rawSchedule._employeeSpecialDates as Record<string, Record<string, unknown>>)
              : {};
          const empSpecial: EmployeeSpecialDateMap = {};
          for (const [empId, byDate] of Object.entries(rawEmpSpecial)) {
            if (!byDate || typeof byDate !== "object") continue;
            const map: SpecialDateMap = {};
            for (const [dateKey, value] of Object.entries(byDate)) {
              const nd = normalizeDaySchedule(value);
              if (nd) map[dateKey] = nd;
            }
            if (Object.keys(map).length) empSpecial[empId] = map;
          }
          setEmployeeSpecial(empSpecial);

          const rawServiceOverrides =
            rawSchedule &&
            typeof rawSchedule._employeeServiceOverrides === "object" &&
            rawSchedule._employeeServiceOverrides
              ? (rawSchedule._employeeServiceOverrides as EmployeeServiceOverrideMap)
              : {};
          setEmployeeServiceOverrides(rawServiceOverrides);

          // Promociones por sucursal también (branchScheduleForRange), no el
          // business_settings de siempre.
          const rawPromotions =
            branchScheduleForRange && typeof branchScheduleForRange === "object" && Array.isArray((branchScheduleForRange as Record<string, unknown>)._promotions)
              ? ((branchScheduleForRange as Record<string, unknown>)._promotions as Promotion[])
              : [];
          setPromotions(rawPromotions.map(backfillPromotionVigencia));

          setClientFields(extractClientFields(settingsSchedule));
          setRecommendedProducts(recommendedNow);
          setLandingColors((branding.colors && typeof branding.colors === "object" ? branding.colors : {}) as LandingColors);
          const resolvedLandingTheme: LandingTheme = branding.theme === "light" ? "light" : "dark";
          setLandingTheme(resolvedLandingTheme);
          setNeonKey(normalizePublicNeon(branding.neon));
          setResolvedTheme(resolvedLandingTheme);

          // El salto de paso por link directo (?service= / ?professional=) se aplica UNA sola vez.
          // La carga se repite cuando se resuelve la sucursal; si el salto se repitiera, al terminar
          // esa segunda carga mandaría de nuevo al cliente al paso de beneficios aunque ya hubiera avanzado.
          if (!deepLinkAppliedRef.current) {
            deepLinkAppliedRef.current = true;
            const params = new URLSearchParams(window.location.search);
            const serviceId = params.get("service");
            const professionalId = params.get("professional");
            const serviceValid = Boolean(serviceId) && visibleServices.some((service) => service.id === serviceId);
            const professionalValid = Boolean(professionalId) && visibleEmployees.some((employee) => employee.id === professionalId);
            if (serviceValid) setSelectedServiceIds([serviceId as string]);
            if (professionalValid) {
              setSelectedEmployeeId(professionalId as string);
              setProfessionalLocked(true);
              professionalPreselectedRef.current = true;
            }
            // ?perfil= (botón WWW de cada profesional): abre su perfil y desde ahí se eligen los servicios.
            const perfilId = inicio?.perfil ?? params.get("perfil");
            if (perfilId && !serviceId && todosLosPerfiles.some((employee) => employee.id === perfilId)) {
              setProOpenId(perfilId);
              setStep("professional");
            }
            // "Reservar" de un servicio puntual o "Elegir" un profesional
            // puntual (Servicios/Profesionales disponibles del perfil
            // público) no debe saltear el paso Promo si está habilitado — acá
            // todavía no existe el estado `promotions` (el setPromotions de
            // arriba no se refleja hasta el próximo render), así que se
            // recalcula localmente con el mismo criterio que validPromotions.
            const deepService = visibleServices.find((service) => service.id === serviceId);
            const hasPromoStepNow =
              !!deepService &&
              rawPromotions
                .map(backfillPromotionVigencia)
                .some(
                  (p) =>
                    isPromotionCurrentlyValid(p, new Date()) &&
                    isPromotionApplicable(p, { serviceId: deepService.id, category: deepService.category ?? null, allowGroup: true }),
                );
            if (serviceValid && professionalValid) {
              setStep(hasPromoStepNow ? "promo" : "datetime");
            } else if (serviceValid) {
              setStep(hasPromoStepNow ? "promo" : "professional");
            }
            // Enlace directo a alguien que hoy no recibe reservas online: se abre su perfil.
            if (professionalId && perfilesSinReservas.some((employee) => employee.id === professionalId)) {
              setProOpenId(professionalId);
              setStep("professional");
            }
          }
        }
      } catch (error) {
        toast.error((error as Error).message);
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
  }, [slug, selectedBranchId]);

  // Un solo servicio por turno: elegir otro reemplaza al anterior en vez de
  // sumarlo, así el paso "Elegí profesional" siempre filtra por un único
  // servicio (antes, con varios servicios combinados, un profesional podía
  // desaparecer de la lista solo por no ofrecer alguno de los otros
  // servicios elegidos, aunque sí ofreciera el que realmente interesaba).
  function toggleService(serviceId: string) {
    setSelectedSlot(null);
    setSelectedServiceIds([serviceId]);
  }

  // "Volver": en el paso Profesional, si hay uno abierto lo cierra (vuelve a la grilla); si no, al paso anterior.
  function goBack() {
    if (step === "professional" && proOpenId) {
      setProOpenId(null);
      return;
    }
    if (step === "promo") setStep("services");
    if (step === "professional") setStep(hasPromoStep ? "promo" : "services");
    // Si el profesional vino fijo por deep link, ese paso
    // nunca se mostró — volver ahí sería confuso.
    if (step === "datetime") {
      setStep(
        professionalPreselectedRef.current
          ? (hasPromoStep ? "promo" : "services")
          : "professional",
      );
    }
    if (step === "products") setStep("datetime");
    if (step === "details") setStep(recommendedProducts.length > 0 ? "products" : "datetime");
  }

  // Arma un evento de calendario (.ics) con el turno confirmado y lo descarga; en el celular se abre
  // "Agregar al calendario". Lleva un recordatorio 1 hora antes.
  function icsUrl(): string | null {
    if (!selectedSlot || !confirmedBooking) return null;
    const start = selectedSlot.time;
    const end = new Date(start.getTime() + Math.max(15, confirmedBooking.duration || 30) * 60000);
    const place = branches.find((b) => b.id === selectedBranchId)?.address || business?.address || "";
    const q = new URLSearchParams({
      title: `${confirmedBooking.services} · ${business?.name ?? ""}`.trim(),
      start: start.toISOString(),
      end: end.toISOString(),
      location: place,
      description: `Profesional: ${confirmedBooking.professional}\nTotal: ${formatMoney(confirmedBooking.total)}`,
      alarm: "60",
    });
    // URL real (text/calendar): en iPhone aparece directo "Agregar al calendario".
    return `/api/ics?${q.toString()}`;
  }

  function nextFromServices() {
    if (selectedServiceIds.length === 0) return toast.error("Elegí al menos un servicio.");
    // Profesional ya fijo por deep link (?professional=): no volver a
    // preguntar quién atiende, con o sin paso de Promo en el medio.
    // Sin beneficios para este servicio: se saltea el paso y se limpia cualquier beneficio de un servicio anterior.
    if (servicePromotions.length === 0) {
      setAppliedPromotion(null);
      setPromoChoice("none");
    }
    if (professionalPreselectedRef.current) {
      setStep(servicePromotions.length > 0 ? "promo" : "datetime");
      return;
    }
    setStep(servicePromotions.length > 0 ? "promo" : "professional");
  }

  // Confirma la elección del paso "¿Tenés algún beneficio?": valida el
  // código si corresponde y determina appliedPromotion para el resto del
  // flujo. No filtra profesionales/servicios — si la promo no aplica a lo
  // elegido más adelante, simplemente no se descuenta ahí.
  function confirmPromoChoice() {
    setPromoCodeError("");
    // Si el profesional ya vino resuelto por ?professional= (deep link),
    // ese paso sigue salteado después de Promo — solo se pregunta lo que
    // todavía no se sabe.
    const stepAfterPromo = professionalPreselectedRef.current ? "datetime" : "professional";
    if (promoChoice === "none") {
      setAppliedPromotion(null);
      setStep(stepAfterPromo);
      return;
    }
    if (promoChoice === "code") {
      const entered = enteredPromoCode.trim().toUpperCase();
      if (!entered) {
        setPromoCodeError("Ingresá un código.");
        return;
      }
      const match = servicePromotions.find(
        (p) => p.requiresCode && p.code === entered,
      );
      if (!match) {
        setPromoCodeError("Ese código no es válido o ya no está vigente.");
        return;
      }
      setAppliedPromotion(match);
      setStep(stepAfterPromo);
      return;
    }
    const promo = servicePromotions.find((p) => p.id === promoChoice) ?? null;
    setAppliedPromotion(promo);
    setSelectedSlot(null);
    setGroupEmployeeIds([]);
    setStep(stepAfterPromo);
  }

  // Tras elegir el horario: si hay productos recomendados, mostramos el paso
  // opcional "Completá tu visita"; si no, vamos directo a los datos.
  function selectSlot(slot: { time: Date; employeeId: string }) {
    setSelectedSlot(slot);
    setStep(recommendedProducts.length > 0 ? "products" : "details");
  }

  function toggleProduct(productId: string) {
    setSelectedProductIds((current) =>
      current.includes(productId) ? current.filter((id) => id !== productId) : [...current, productId],
    );
  }

  // Re-lee la disponibilidad real desde la base (misma ventana que la carga
  // inicial). Se usa tras crear un turno y, sobre todo, cuando otro cliente
  // tomó el horario primero: así el slot ocupado desaparece de inmediato.
  const refreshAppointments = React.useCallback(async () => {
    if (!business?.id) return;
    const start = startOfDay(new Date()).toISOString();
    const end = addMinutes(startOfDay(new Date()), 14 * 24 * 60).toISOString();
    const res = await supabase
      .from("public_booking_appointments")
      .select("id,employee_id,starts_at,ends_at,duration_min,status")
      .eq("business_id", business.id)
      .gte("starts_at", start)
      .lte("starts_at", end);
    if (!res.error) setAppointments((res.data ?? []) as Appointment[]);
  }, [business?.id]);


  // Realtime público: si otro cliente reserva/cancela desde otra pestaña o dispositivo,
  // actualiza los horarios visibles sin recargar la página.
  React.useEffect(() => {
    if (!business?.id) return;

    const channel = supabase
      .channel(`public-booking-appointments-${business.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "appointments",
          filter: `business_id=eq.${business.id}`,
        },
        (payload) => {
          const row = ((payload.new && Object.keys(payload.new).length > 0 ? payload.new : payload.old) ?? {}) as {
            employee_id?: string | null;
            starts_at?: string | null;
            status?: string | null;
          };

          // Si el cliente ya eligió un horario y ese profesional cambió, lo libero para evitar
          // que intente confirmar un turno que otro acaba de tomar.
          const selected = selectedSlotRef.current;
          if (selected && row.employee_id === selected.employeeId) {
            setSelectedSlot(null);
          }

          void refreshAppointments();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [business?.id, refreshAppointments]);

  async function submitBooking() {
    if (!business || selectedServices.length === 0 || !selectedSlot) return;
    if (!clientFirstName.trim()) return toast.error("Ingresá tu nombre.");
    if (!nombreValido(clientFirstName)) return toast.error("Ingresá tu nombre real, solo con letras (hasta 40 caracteres).");
    if (!clientLastName.trim()) return toast.error("Ingresá tu apellido.");
    if (!nombreValido(clientLastName)) return toast.error("Ingresá tu apellido real, solo con letras (hasta 40 caracteres).");
    if (!clientPhone.trim()) return toast.error("Ingresá tu teléfono.");
    if (errorTelefono(clientPhone)) return toast.error(errorTelefono(clientPhone));
    if (!clientEmail.trim()) return toast.error("Ingresá tu email.");
    if (!emailValido(clientEmail)) return toast.error("Ingresá un email válido (por ejemplo tu@email.com).");
    if (clientFields.fecha_nacimiento && !clientBirthDate) return toast.error("Ingresá tu fecha de nacimiento.");
    if (!sourceAlreadyKnown && !acquisitionSource) return toast.error("Contanos cómo nos conociste.");
    if (!sourceAlreadyKnown && acquisitionChannelRequiresText(acquisitionSource) && !acquisitionCustom.trim())
      return toast.error("Contanos dónde nos conociste.");

    if (groupSize > 1) {
      for (let i = 0; i < friends.length; i++) {
        const f = friends[i];
        const label = friends.length === 1 ? "de tu amigo" : `de tu amigo ${i + 1}`;
        if (!f.firstName.trim() || !nombreValido(f.firstName)) return toast.error(`Ingresá el nombre ${label}.`);
        if (!f.lastName.trim() || !nombreValido(f.lastName)) return toast.error(`Ingresá el apellido ${label}.`);
        if (!f.phone.trim() || errorTelefono(f.phone)) return toast.error(`Teléfono ${label}: ${errorTelefono(f.phone) || "ingresalo."}`);
      }
      const phones = [clientPhone, ...friends.map((f) => f.phone)].map((x) => x.replace(/\D/g, ""));
      if (new Set(phones).size !== phones.length) return toast.error("Cada persona tiene que tener un teléfono distinto.");
    }
    const groupPlan =
      groupSize > 1
        ? (() => {
            const others =
              groupMode === "different"
                ? (groupDifferent.at.get(selectedSlot.time.getTime()) ?? []).filter((id) => id !== selectedSlot.employeeId)
                : [];
            return friends.map((friend, i) => ({
              friend,
              employeeId: groupMode === "same" ? selectedSlot.employeeId : others[i],
              start: groupMode === "same" ? addMinutes(selectedSlot.time, (i + 1) * totalDuration) : selectedSlot.time,
            }));
          })()
        : [];
    if (groupPlan.some((g) => !g.employeeId)) {
      toast.error("Ese horario ya no está disponible para todos. Elegí otro.");
      setSelectedSlot(null);
      setStep("datetime");
      return;
    }

    // Límite por cliente: recién acá se conocen teléfono/email. Si esta
    // promo es "una vez por cliente" y este cliente ya la usó, se descarta
    // solo para esta reserva (la reserva sigue, sin el descuento) — no
    // bloquea el turno en sí.
    const clientKeys = normalizeClientKeys(clientPhone, clientEmail);
    let effectivePromotion = appliedPromotion;
    if (effectivePromotion && hasClientReachedPerClientLimit(effectivePromotion, clientKeys)) {
      toast.error("Esa promoción ya la usaste antes. Vamos a confirmar la reserva sin el descuento.");
      effectivePromotion = null;
      setAppliedPromotion(null);
    }

    // Recalculado local (no el memo reactivo `totalPrice`) porque
    // `effectivePromotion` puede diferir de `appliedPromotion` recién acá,
    // por el chequeo de límite por cliente de arriba.
    function resolveServicesTotal(promo: Promotion | null): number {
      return selectedServices.reduce((sum, service) => {
        const resolved = resolveServicePricing(
          { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
          selectedSlot!.employeeId,
          employeeServiceOverrides,
        );
        const applies =
          promo &&
          isPromotionApplicable(promo, {
            serviceId: service.id,
            employeeId: selectedSlot!.employeeId,
            category: service.category ?? null,
            allowGroup: true,
          });
        return sum + applyPromotionDiscount(resolved.price, applies ? promo : null);
      }, 0);
    }
    const finalServicesPrice = resolveServicesTotal(effectivePromotion);
    const originalServicesPrice = resolveServicesTotal(null);

    const serviceName = selectedServices.map((service) => service.name).join(" + ");
    const serviceList = selectedServices
      .map((service) => {
        const resolved = resolveServicePricing(
          { id: service.id, price: service.price, duration_min: service.duration_min ?? service.duration },
          selectedSlot.employeeId,
          employeeServiceOverrides,
        );
        return `${service.name} (${formatMoney(resolved.price)})`;
      })
      .join("\n- ");
    const addedProducts = selectedProducts.map((p) => ({ name: p.name, price: productFinalPrice(p), image: p.image || "" }));
    const productList = addedProducts.map((p) => `${p.name} (${formatMoney(p.price)})${p.image ? ` [img:${p.image}]` : ""}`).join("\n- ");
    const promoNote =
      effectivePromotion && finalServicesPrice < originalServicesPrice
        ? `Promoción aplicada: ${effectivePromotion.name} (-${formatMoney(originalServicesPrice - finalServicesPrice)})`
        : null;
    const publicNotes = [
      clientEmail.trim() ? `Email: ${clientEmail.trim()}` : null,
      clientBirthDate ? `Fecha de nacimiento: ${clientBirthDate}` : null,
      selectedServices.length > 1 ? `Servicios seleccionados:\n- ${serviceList}` : null,
      addedProducts.length ? `Productos agregados:\n- ${productList}` : null,
      promoNote,
      "Origen: reserva online",
    ].filter(Boolean).join("\n\n");

    const confirmationSnapshot = {
      services: selectedServices.map((service) => service.name).join(" + "),
      professional: selectedEmployee?.full_name ?? "Sin preferencia",
      date: formatDay(selectedSlot.time, businessTimeZone),
      time: formatTime(selectedSlot.time, businessTimeZone),
      duration: totalDuration,
      total: finalServicesPrice + productsTotal,
      originalTotal: originalServicesPrice + productsTotal,
      promotionName: promoNote ? effectivePromotion!.name : undefined,
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      clientEmail: clientEmail.trim() || undefined,
      products: addedProducts,
      friends: undefined as { name: string; time: string; professional: string; ok: boolean }[] | undefined,
      startIso: selectedSlot.time.toISOString(),
      appointmentId: undefined as string | undefined,
      manageToken: undefined as string | undefined,
    };

    setSubmitting(true);
    try {
      const start = selectedSlot.time;
      const end = addMinutes(start, totalDuration);

      const alreadyTaken = appointments.some((appt) => {
        if (appt.status === "cancelled") return false;
        if (appt.employee_id !== selectedSlot.employeeId) return false;
        const apptStart = new Date(appt.starts_at);
        const apptEnd = appt.ends_at ? new Date(appt.ends_at) : addMinutes(apptStart, Number(appt.duration_min ?? totalDuration));
        return overlaps(start, end, apptStart, apptEnd);
      });
      const friendTaken = groupPlan.some((g) =>
        appointments.some((appt) => {
          if (appt.status === "cancelled" || appt.employee_id !== g.employeeId) return false;
          const apptStart = new Date(appt.starts_at);
          const apptEnd = appt.ends_at ? new Date(appt.ends_at) : addMinutes(apptStart, Number(appt.duration_min ?? totalDuration));
          return overlaps(g.start, addMinutes(g.start, durationFor(g.employeeId!)), apptStart, apptEnd);
        }),
      );
      if (alreadyTaken || friendTaken) {
        toast.error("Ese horario ya fue reservado. Elegí otro turno disponible.");
        setSelectedSlot(null);
        setStep("datetime");
        return;
      }

      // Zona aproximada de la conexión (pista para el negocio). Si falla, la reserva sigue igual.
      const zonaPromise: Promise<string | null> = fetch("/api/zona", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((j) => (typeof j?.zona === "string" ? j.zona : null))
        .catch(() => null);
      // El pedido a Supabase solo se envía si se espera (await): sin eso la zona no se guarda.
      const guardarZona = async (id: string, token: unknown) => {
        try {
          const zona = await zonaPromise;
          if (!zona || !token) return;
          const { error } = await (supabase.rpc as any)("reserva_zona_guardar_v1", { p_appointment_id: id, p_manage_token: token, p_zona: zona });
          if (error) console.error("Zona de la reserva", error);
        } catch (e) {
          console.error("Zona de la reserva", e);
        }
      };
      // Desde dónde llegó (Instagram, WhatsApp, anuncio…). Si no se puede guardar, la reserva queda igual.
      const guardarCanal = async (id: string, token: unknown) => {
        if (!token) return;
        try {
          const { error } = await (supabase.rpc as any)("reserva_canal_guardar_v1", { p_appointment_id: id, p_manage_token: token, p_canal: canalDeLaVisita(slug) });
          if (error) console.error("Canal de la reserva", error);
        } catch (e) {
          console.error("Canal de la reserva", e);
        }
      };
      const guardarDatosVisita = async (id: string, token: unknown) => void (await Promise.all([guardarZona(id, token), guardarCanal(id, token)]));
      const datosAmigos: Promise<void>[] = [];
      const bookingResult = await supabase.rpc("create_public_booking_public_v6", {
        p_business_id: business.id,
        // Se envía como texto para evitar el 400 que PostgREST daba con arrays uuid[].
        p_service_ids: selectedServiceIds.join(","),
        p_employee_id: selectedSlot.employeeId,
        p_starts_at: start.toISOString(),
        p_client_name: clientName.trim(),
        p_client_phone: clientPhone.trim(),
        p_client_email: clientEmail.trim() || null,
        p_client_birth_date: clientBirthDate || null,
        p_notes: publicNotes || null,
        p_acquisition_source: !sourceAlreadyKnown && acquisitionSource ? acquisitionSource : null,
        p_acquisition_source_custom: !sourceAlreadyKnown && acquisitionChannelRequiresText(acquisitionSource) ? acquisitionCustom.trim() : null,
        p_branch_id: selectedBranchId,
        // El RPC resuelve y valida la promo del lado del servidor (misma
        // fuente que el editor: branch_settings) y persiste precio final +
        // promotion_id/snapshot + incremento de uso en el mismo insert —
        // ya no depende de un update posterior desde el cliente, que RLS
        // bloqueaba siempre para un visitante anónimo.
        p_promotion_id: effectivePromotion?.id ?? null,
      } as any);

      if (bookingResult.error) {
        console.error("Public booking RPC error", bookingResult.error);
        const err = bookingResult.error as any;
        // Conflicto de horario: la exclusion constraint (o el chequeo del RPC)
        // rechazó el turno porque el profesional ya tiene algo en ese rango.
        const isConflict =
          err?.code === "23P01" ||
          /appointments_no_overlap|exclusion|overlap|solap|ocupad|ya no est|no disponible|disponible/i.test(
            String(err?.message ?? ""),
          );
        if (isConflict) {
          await refreshAppointments();
          toast.error("Ese horario ya no está disponible. Elegí otro turno.");
          setSelectedSlot(null);
          setStep("datetime");
          return;
        }
        const rpcMessage = err?.message;
        throw new Error(rpcMessage || "No se pudo guardar la reserva. Aplicá la migración create_public_booking_public_v6 en Supabase.");
      }

      const returnedBooking = Array.isArray(bookingResult.data) ? bookingResult.data[0] : bookingResult.data;
      confirmationSnapshot.appointmentId = returnedBooking?.id ?? returnedBooking?.appointment_id ?? undefined;
      confirmationSnapshot.manageToken = returnedBooking?.manage_token ?? returnedBooking?.manageToken ?? undefined;

      // El RPC create_public_booking_public_v6 ya resuelve del lado del
      // servidor el precio Y la duración efectivos por profesional
      // (_employeeServiceOverrides, misma prioridad personalizada→estándar
      // que resolveServicePricing acá), la promoción (si corresponde,
      // validada contra branch_settings) y el incremento de su contador de
      // uso — todo en el mismo INSERT atómico. Ya no hace falta ningún
      // update posterior desde el cliente (RLS lo bloqueaba siempre para un
      // visitante anónimo — ver causa raíz #2 del audit de promociones).

      setAppointments((current) => [
        ...current,
        {
          id: `local-${Date.now()}`,
          employee_id: selectedSlot.employeeId,
          starts_at: start.toISOString(),
          ends_at: end.toISOString(),
          duration_min: totalDuration,
          status: "pending",
        },
      ]);
      // Amigos del grupo: cada uno con su turno y el mismo beneficio. Si alguno falla, el turno
      // del cliente que reserva ya quedó confirmado y se le avisa cuál no se pudo.
      if (groupPlan.length > 0) {
        const friendResults: NonNullable<typeof confirmationSnapshot.friends> = [];
        for (const g of groupPlan) {
          const fname = `${g.friend.firstName.trim()} ${g.friend.lastName.trim()}`;
          const r = await supabase.rpc("create_public_booking_public_v6", {
            p_business_id: business.id,
            p_service_ids: selectedServiceIds.join(","),
            p_employee_id: g.employeeId,
            p_starts_at: g.start.toISOString(),
            p_client_name: fname,
            p_client_phone: g.friend.phone.trim(),
            p_client_email: null,
            p_client_birth_date: null,
            p_notes: `Reserva grupal con ${clientName.trim()}\n\nOrigen: reserva online`,
            p_acquisition_source: null,
            p_acquisition_source_custom: null,
            p_branch_id: selectedBranchId,
            p_promotion_id: effectivePromotion?.id ?? null,
          } as any);
          if (r.error) console.error("Group booking friend RPC error", r.error);
          else {
            // La reserva no devuelve el token de gestión: se pide con el teléfono, igual que el del titular.
            const b = (Array.isArray(r.data) ? r.data[0] : r.data) as { id?: string; appointment_id?: string } | null;
            const amigoId = b?.id ?? b?.appointment_id;
            if (amigoId) {
              datosAmigos.push(
                (async () => {
                  try {
                    const t = await (supabase.rpc as any)("public_booking_manage_token_v2", { p_appointment_id: amigoId, p_phone: g.friend.phone.trim(), p_email: null });
                    await guardarDatosVisita(amigoId, t.data);
                  } catch (e) {
                    console.error("Zona de la reserva", e);
                  }
                })(),
              );
            }
          }
          friendResults.push({
            name: fname,
            time: formatTime(g.start, businessTimeZone),
            professional: employees.find((e) => e.id === g.employeeId)?.full_name ?? "",
            ok: !r.error,
          });
        }
        confirmationSnapshot.friends = friendResults;
        if (friendResults.some((f) => !f.ok)) {
          toast.error("Tu turno quedó reservado, pero no se pudo reservar el de algún amigo. Avisale al local.");
        }
      }
      // Seña: si las reglas del negocio la piden para este turno, se lleva al cliente a la
      // página del turno (misma identidad visual) para pagar y subir el comprobante.
      if (confirmationSnapshot.appointmentId) {
        try {
          // v2 reconoce el turno por teléfono O correo (un cliente que ya existía puede tener guardado el teléfono
          // en otro formato); si todavía no está en la base, se usa v1.
          let manageTok: unknown = null;
          const v2 = await (supabase.rpc as any)("public_booking_manage_token_v2", {
            p_appointment_id: confirmationSnapshot.appointmentId,
            p_phone: confirmationSnapshot.clientPhone,
            p_email: confirmationSnapshot.clientEmail ?? null,
          });
          if (v2.error) {
            const v1 = await (supabase.rpc as any)("public_booking_manage_token_v1", {
              p_appointment_id: confirmationSnapshot.appointmentId,
              p_phone: confirmationSnapshot.clientPhone,
            });
            manageTok = v1.data;
          } else {
            manageTok = v2.data;
          }
          if (manageTok) {
            confirmationSnapshot.manageToken = manageTok as string;
            const visitaGuardada = Promise.all([guardarDatosVisita(confirmationSnapshot.appointmentId, manageTok), ...datosAmigos]);
            const { data: dep } = await (supabase.rpc as any)("ensure_public_deposit_v1", { p_token: manageTok });
            if (dep?.ok && dep?.required) {
              toast.success("Turno reservado. Falta pagar la seña.");
              // Al cambiar de página se cortan los pedidos en curso: se esperan los datos de la visita, como mucho 1,5 s.
              await Promise.race([visitaGuardada, new Promise((ok) => setTimeout(ok, 1500))]);
              window.location.assign(`/gestion?k=${manageTok}&a=pagar`);
              return;
            }
          }
        } catch (depError) {
          console.error("senia", depError);
        }
      }
      setConfirmedBooking(confirmationSnapshot);
      setStep("done");
      toast.success("Turno reservado correctamente");
      // Reconciliar disponibilidad con la base (además del append optimista).
      void refreshAppointments();

      // Correo de confirmación (no bloquea la reserva: si el envío falla,
      // el turno igual queda confirmado).
      if (confirmationSnapshot.clientEmail) {
        void supabase.functions
          .invoke("send-booking-email", {
            body: {
              type: "confirmation",
              businessId: business.id,
              to: confirmationSnapshot.clientEmail,
              booking: {
                services: confirmationSnapshot.services,
                professional: confirmationSnapshot.professional,
                clientName: confirmationSnapshot.clientName,
                clientPhone: confirmationSnapshot.clientPhone,
                clientEmail: confirmationSnapshot.clientEmail,
                appointmentId: confirmationSnapshot.appointmentId,
                manageToken: confirmationSnapshot.manageToken,
                date: confirmationSnapshot.date,
                time: confirmationSnapshot.time,
                total: confirmationSnapshot.total,
                startIso: confirmationSnapshot.startIso,
                durationMin: confirmationSnapshot.duration,
              },
            },
          })
          .catch((emailError) => console.error("send-booking-email", emailError));
      }
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const cPrimary = landingColors.primary || landingColors.secondary || business?.accent_color || "#7c3aed";
  const cSecondary = cPrimary;
  const accent = acentoPublico(landingColors, business?.accent_color);
  const isLight = landingTheme === "light";
  const accentButtonText = landingColors.buttonText || "#ffffff";

  if (loading) {
    if (resolvedTheme === null) return null;
    // Mientras carga se muestra el logo del local con el efecto elegido (nunca el de Clippr).
    if (splashLogo && splashEffect !== "none") {
      return <EntrySplash logo={splashLogo} effect={splashEffect} colors={neonPalette(null)} light={resolvedTheme === "light"} />;
    }
    return <main className="min-h-dvh" style={{ background: resolvedTheme === "light" ? "#ffffff" : "#08070c" }} />;
  }

  if (!business) {
    return (
      <main className="min-h-dvh bg-[#09090f] text-white grid place-items-center px-4">
        <Card className="max-w-md border-white/10 bg-white/[0.04] text-white">
          <CardContent className="p-8 text-center">
            <h1 className="text-2xl font-semibold">Página no encontrada</h1>
            <p className="mt-2 text-sm text-white/60">No encontramos este local en Clippr.</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  const hasProducts = recommendedProducts.length > 0;
  const hasPromoStep = servicePromotions.length > 0;
  const promoOffset = hasPromoStep ? 1 : 0;
  const totalSteps = 4 + (hasProducts ? 1 : 0) + promoOffset;
  const stepIndex =
    step === "services" ? 1 :
    step === "promo" ? 2 :
    step === "professional" ? 1 + promoOffset + 1 :
    step === "datetime" ? 1 + promoOffset + 2 :
    step === "products" ? 1 + promoOffset + 3 :
    step === "details" ? 1 + promoOffset + (hasProducts ? 4 : 3) :
    totalSteps;
  const professionalOptionCount = employeesForSelectedServices.length + 1;

  return (
    <main
      data-theme={landingTheme}
      data-neon={neonKey}
      className="public-booking min-h-dvh"
      style={{
        ["--accent" as any]: accent,
        ["--c-primary" as any]: cPrimary,
        ["--c-secondary" as any]: cSecondary,
        ["--page-bg" as any]: isLight ? "#f6f7fb" : "#08070c",
        ["--card-bg" as any]: isLight ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.06)",
        ["--text" as any]: isLight ? "#111827" : "#ffffff",
        ["--muted" as any]: isLight ? "rgba(17,24,39,0.62)" : "rgba(255,255,255,0.62)",
        ["--border" as any]: isLight ? "rgba(15,23,42,0.10)" : "rgba(255,255,255,0.10)",
      }}
    >
      <style>{`
        .public-booking { background: var(--page-bg); color: var(--text); }
        .public-booking .booking-card { background: var(--card-bg) !important; border-color: var(--border) !important; color: var(--text) !important; }
        .public-booking[data-neon="todo"] :is(.booking-card, .booking-shell) { border-color: var(--c-secondary) !important; box-shadow: 0 0 0 1px var(--c-secondary), 0 0 14px color-mix(in oklch, var(--c-secondary) 75%, transparent), 0 0 34px color-mix(in oklch, var(--c-primary) 45%, transparent), inset 0 0 14px color-mix(in oklch, var(--c-secondary) 22%, transparent) !important; }
        .public-booking[data-neon="todo"] :is(.booking-card, .booking-shell) :is([class*="border-white"], [class*="rounded-2xl"][class*="border"], [class*="rounded-[1.5rem]"][class*="border"], input, select, textarea):not([data-sin-neon] *) { border-color: color-mix(in oklch, var(--c-primary) 80%, white) !important; box-shadow: 0 0 8px color-mix(in oklch, var(--c-primary) 65%, transparent), inset 0 0 8px color-mix(in oklch, var(--c-primary) 18%, transparent); }
        .public-booking .booking-shell { border-radius: 2rem; box-shadow: 0 24px 80px rgba(0,0,0,.22); }
        .public-booking .slot-button { position: relative; overflow: hidden; }
        .public-booking .slot-button:before { content: ""; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--accent); opacity: .85; }
        .public-booking[data-theme="light"] [class*="text-white"] { color: var(--text) !important; }
        .public-booking[data-theme="light"] [class*="text-white/"] { color: var(--muted) !important; }
        .public-booking[data-theme="light"] [class*="border-white"] { border-color: var(--border) !important; }
        .public-booking[data-theme="light"] [class*="bg-white/"] { background-color: rgba(255,255,255,0.72) !important; }
      `}</style>
      {submitting ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 px-4 backdrop-blur-md">
          <div className="rounded-3xl border border-white/10 bg-[#09090f] p-8 text-center text-white shadow-2xl">
            {/* Logo del local (nunca el de Clippr); sin logo, la inicial del nombre. */}
            {splashLogo || business?.avatar_url || business?.logo_url ? (
              <img
                src={(splashLogo || business?.avatar_url || business?.logo_url) as string}
                alt={business?.name ?? ""}
                className="mx-auto h-20 w-20 rounded-2xl object-cover"
                style={{ boxShadow: `0 0 28px -4px ${accent}` }}
              />
            ) : (
              <div
                className="mx-auto grid h-20 w-20 place-items-center rounded-2xl text-3xl font-black"
                style={{ ...publicButtonStyle(accent, accentButtonText) }}
              >
                {(business?.name ?? "").trim().slice(0, 1).toUpperCase()}
              </div>
            )}
            <Loader2 className="mx-auto mt-5 h-7 w-7 animate-spin" style={{ color: accent }} />
            <p className="mt-4 text-sm text-white/65">Confirmando tu turno...</p>
          </div>
        </div>
      ) : null}
      <section
        className={cn(
          "relative w-full overflow-hidden border-b",
          isLight ? "border-black/10 bg-transparent" : "border-white/10 bg-transparent",
        )}
      >
        <div className="relative flex w-full items-center justify-center px-4 py-0.5 sm:py-1">
          {/* Clickeable: vuelve al perfil público del negocio, saliendo del
              paso actual de la reserva — mismo destino que "Volver al
              perfil" en el paso "done" de más abajo. */}
          <Link
            to="/negocio/$slug"
            params={{ slug }}
            className="inline-flex items-center justify-center gap-3 transition hover:opacity-80"
            aria-label="Volver al inicio"
          >
            <span
              className="text-[10px] font-medium sm:text-[11px]"
              style={
                isLight
                  ? { color: "#6B7280", WebkitTextFillColor: "#6B7280" }
                  : { color: "rgba(255,255,255,0.6)", WebkitTextFillColor: "rgba(255,255,255,0.6)" }
              }
            >
              Impulsado por
            </span>
            <img
              src="/clippr-powered-logo.webp"
              alt="Clippr"
              loading="eager"
              decoding="async"
              className="h-7 w-7 rounded-lg object-contain sm:h-8 sm:w-8"
            />
            <span
              className="text-base font-bold tracking-tight sm:text-lg"
              style={
                isLight
                  ? { color: "#111827", WebkitTextFillColor: "#111827" }
                  : { color: "#ffffff", WebkitTextFillColor: "#ffffff" }
              }
            >
              Clippr
            </span>
          </Link>
        </div>
      </section>

      <section className={cn("mx-auto max-w-2xl px-4 py-6", step === "products" && "pb-36")}>
        {reservasBloqueadas ? (
          <div className="booking-card flex flex-col items-center gap-3 rounded-3xl border border-white/10 bg-white/[0.04] px-6 py-8 text-center text-white">
            <CalendarX2 className="h-10 w-10" style={{ color: accent }} />
            <h2 className="text-2xl font-semibold">Reservas temporalmente no disponibles</h2>
            <p className="text-base text-white/60">Por el momento, este negocio no está recibiendo reservas en línea.</p>
            {(() => {
              const tel = (business?.phone ?? "").replace(/\D/g, "");
              const href = tel ? `https://wa.me/${tel}` : business?.email ? `mailto:${business.email}` : null;
              return href ? (
                <a href={href} target="_blank" rel="noreferrer" className="mt-2 inline-flex h-12 w-full items-center justify-center rounded-full text-base font-semibold text-white" style={{ background: accent }}>
                  Contactar al negocio
                </a>
              ) : null;
            })()}
          </div>
        ) : null}
        <div className={reservasBloqueadas ? "hidden" : undefined}>
        {/* Resumen "Tu reserva": barra compacta arriba de todo el flujo (no
            más sidebar aparte al costado ni al final) — el cliente ve
            servicio/profesional/horario/total/duración mientras avanza,
            sin que ocupe una tarjeta alta. Se actualiza solo, mismos
            valores que ya se calculan para el resto de la página. */}
        {step === "details" ? (
          <div className="booking-card mb-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3 text-white">
            <CalendarDays className="h-4 w-4 shrink-0" style={{ color: accent }} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-xs font-medium sm:text-sm">
                {selectedServices.length ? selectedServices.map((s) => s.name).join(" + ") : "Sin servicio"}
                <span className="text-white/40">
                  {" "}
                  · {groupSize > 1 && groupMode === "different"
                    ? groupEmployeeIds.map((id) => employees.find((e) => e.id === id)?.full_name ?? "").filter(Boolean).join(" y ")
                    : selectedEmployee?.full_name || (selectedEmployeeId === "any" ? "Sin preferencia" : "Sin profesional")}
                </span>
              </p>
              {/* Fecha/horario en su propia línea, sin truncate: a
                  diferencia de servicio/profesional (que sí puede recortarse
                  con "…" si el nombre es larguísimo), esta info no debe
                  ocultarse nunca — por eso se separa en vez de compartir la
                  primera línea, que en pantallas chicas no siempre alcanza
                  para las tres cosas juntas. */}
              <p className="mt-0.5 text-xs text-white/40">
                {selectedSlot ? `${formatShortDay(selectedSlot.time, businessTimeZone)} · ${formatTime(selectedSlot.time, businessTimeZone)}` : "Sin horario"}
              </p>
              <p className="mt-0.5 truncate text-xs text-white/40">
                <span className="font-semibold text-white">Total: {professionalChosen ? formatMoney(grandTotal) : "$—"}{groupSize > 1 ? " c/u" : ""}</span>
                {professionalChosen && promoSavings > 0 && (
                  <span className="text-emerald-400"> (ahorrás {formatMoney(promoSavings)}{groupSize > 1 ? " c/u" : ""})</span>
                )}
                {/* Antes, si la promo elegida no terminaba aplicando (no
                    incluye el servicio/profesional elegido, por ejemplo),
                    el resumen quedaba en silencio — igual que "sin
                    beneficio", sin forma de distinguir un caso del otro.
                    Genérico para cualquier promoción, no depende de cuál
                    sea. */}
                {professionalChosen && promoSavings <= 0 && appliedPromotion && (
                  <span className="text-white/40"> (la promo no aplica a tu selección)</span>
                )}
                {groupSize > 1 ? null : (
                  <>
                    {" · "}
                    <span className="font-semibold text-white">Duración: {professionalChosen ? `${totalDuration} min` : "— min"}</span>
                  </>
                )}
              </p>
            </div>
          </div>
        ) : null}
        {/* min-w-0: sin esto, la fila de fechas/categorías sin wrappear
            reporta su ancho mínimo como piso, empujando la sección más
            ancha que el viewport y evitando que su propio overflow-x-auto
            llegue a activarse — mismo bug/fix que en negocio/$slug.tsx. */}
        <div className="min-w-0 space-y-6">
          <Card className="booking-card booking-shell border-white/10 bg-white/[0.04] text-white shadow-xl">
            <CardContent className={cn("p-5 sm:p-6", step === "professional" && "px-4 pb-4 pt-4", step === "products" && "px-3.5 pb-3.5")}>
              {step !== "done" ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {step === "professional" ? (
                      <button
                        type="button"
                        onClick={goBack}
                        aria-label="Volver"
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/70 hover:text-white"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                    ) : null}
                    <h2 className={cn("text-2xl font-semibold", step === "products" && "text-[21px] leading-tight sm:text-2xl")}>
                      {step === "services" && "Elegí tus servicios"}
                      {step === "promo" && "¿Tenés algún beneficio?"}
                      {step === "professional" && (selectedServiceIds.length === 0 ? "Perfil profesional" : "Elegí profesional")}
                      {step === "datetime" && "Elegí día y horario"}
                      {step === "products" && "Completá tu experiencia"}
                      {step === "details" && "Tus datos"}
                    </h2>
                  </div>
                  {step === "professional" && selectedServiceIds.length === 0 ? null : (
                    <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-sm text-white/60">{stepIndex}/{totalSteps}</div>
                  )}
                </div>
              ) : null}

              {step !== "services" && step !== "done" && step !== "professional" ? (
                <button
                  type="button"
                  onClick={goBack}
                  className="mt-5 inline-flex items-center gap-1 text-sm text-white/55 hover:text-white"
                >
                  <ChevronLeft className="h-4 w-4" /> Volver
                </button>
              ) : null}

              {step === "services" ? (
                <div className="mt-5 space-y-4">
                  {branches.length > 1 && (
                    <div className="space-y-2">
                      <p className="text-sm text-white/60">Elegí la sucursal.</p>
                      <div className="flex flex-wrap gap-2">
                        {branches.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setSelectedBranchId(b.id);
                              try {
                                window.localStorage.setItem(`${PUBLIC_BRANCH_STORAGE_PREFIX}${slug}`, b.id);
                              } catch {
                                /* ignore */
                              }
                            }}
                            className="rounded-full px-4 py-1.5 text-sm font-semibold transition"
                            style={
                              b.id === selectedBranchId
                                ? accentFill(accent, accentButtonText)
                                : { background: "rgba(255,255,255,0.06)", color: "inherit" }
                            }
                          >
                            {b.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {sucursalYaElegida && <p className="text-base font-semibold">{sucursalYaElegida}</p>}
                  <p className="text-sm text-white/60">
                    {offeredServices.length === 0
                      ? lockedEmployeeId
                        ? "Este profesional no tiene servicios disponibles para reservar en línea por ahora. Probá con otro profesional o contactá al local."
                        : "Por ahora no hay servicios disponibles para reservar en línea. Contactá al local."
                      : "Elegí el servicio que querés reservar."}
                  </p>
                  {serviceCategories.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <button
                        type="button"
                        onClick={() => setActiveServiceCategory(null)}
                        className="shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold transition"
                        style={
                          activeServiceCategory === null
                            ? accentFill(accent, accentButtonText)
                            : { background: "rgba(255,255,255,0.06)", color: "inherit" }
                        }
                      >
                        Todos
                      </button>
                      {serviceCategories.map((category) => (
                        <button
                          key={category}
                          type="button"
                          onClick={() => setActiveServiceCategory(category)}
                          className="shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold transition"
                          style={
                            activeServiceCategory === category
                              ? accentFill(accent, accentButtonText)
                              : { background: "rgba(255,255,255,0.06)", color: "inherit" }
                          }
                        >
                          {category}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="divide-y divide-white/10 overflow-hidden rounded-3xl border border-white/10 bg-white/[0.02]">
                    {visibleStepServices.map((service) => {
                      const checked = selectedServiceIds.includes(service.id);
                      return (
                        <button key={service.id} type="button" onClick={() => toggleService(service.id)} className="flex w-full items-center gap-3 p-2.5 text-left transition hover:bg-white/[0.04]">
                          <ServiceImage
                            src={service.image_url}
                            alt={service.name}
                            position={service.image_position}
                            className="h-11 w-11 shrink-0 rounded-xl bg-white/[0.06] ring-1 ring-white/10"
                            fallback={<Scissors className="h-4 w-4 text-white/30" />}
                          />
                          <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border", checked ? "border-transparent" : "border-white/20")} style={checked ? accentFill(accent, accentButtonText) : undefined}>
                            {checked ? <CheckCircle2 className="h-4 w-4" /> : null}
                          </span>
                          <span className="min-w-0 truncate font-medium">{service.name}</span>
                        </button>
                      );
                    })}
                  </div>
                  {offeredServices.length > 0 && (
                    <Button onClick={nextFromServices} className="w-full rounded-2xl py-6 font-bold hover:brightness-110" style={publicButtonStyle(accent, accentButtonText)}>
                      Continuar
                    </Button>
                  )}
                </div>
              ) : null}

              {step === "promo" ? (
                <div className="mt-5 space-y-3">
                  <button
                    type="button"
                    onClick={() => setPromoChoice("none")}
                    className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-left transition hover:bg-white/[0.04]"
                  >
                    <span
                      className={cn(
                        "grid h-5 w-5 shrink-0 place-items-center rounded-full border",
                        promoChoice === "none" ? "border-transparent" : "border-white/25",
                      )}
                      style={promoChoice === "none" ? accentFill(accent, accentButtonText) : undefined}
                    >
                      {promoChoice === "none" && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </span>
                    <span className="font-medium">Sin beneficio</span>
                  </button>

                  {namedPromotions.map((promo) => {
                    const remaining = getPromotionUsesRemaining(promo);
                    return (
                      <div
                        key={promo.id}
                        className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                      >
                        <button
                          type="button"
                          onClick={() => setPromoChoice(promo.id)}
                          className="flex flex-1 items-center gap-3 text-left"
                        >
                          <span
                            className={cn(
                              "grid h-5 w-5 shrink-0 place-items-center rounded-full border",
                              promoChoice === promo.id ? "border-transparent" : "border-white/25",
                            )}
                            style={promoChoice === promo.id ? accentFill(accent, accentButtonText) : undefined}
                          >
                            {promoChoice === promo.id && (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{promo.name}</span>
                            {isGroupPromotion(promo) && (
                              <span className="block text-xs text-white/50">Para grupos de {promo.groupSize}</span>
                            )}
                            {remaining != null && (
                              <span className="block text-xs text-white/50">
                                {remaining} disponibles
                              </span>
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setInfoModalPromo(promo)}
                          className="shrink-0 rounded-full p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
                        >
                          <Info className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}

                  {(() => {
                    const chosen = namedPromotions.find((p) => p.id === promoChoice);
                    if (!chosen || !isGroupPromotion(chosen)) return null;
                    const n = chosen.groupSize ?? 2;
                    const canDifferent = employeesOfferingSelectedServices.length >= n;
                    const opt = (value: "same" | "different", title: string, hint: string, Icon: React.ComponentType<{ className?: string }>) => {
                      const on = groupMode === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setGroupMode(value)}
                          className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99]"
                          style={{
                            borderColor: on ? accent : "rgba(255,255,255,0.14)",
                            background: on ? `color-mix(in oklch, ${accent} 22%, #17141f)` : "rgba(255,255,255,0.06)",
                            boxShadow: on ? `0 0 18px -6px ${accent}` : undefined,
                          }}
                        >
                          <span
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                            style={on ? accentFill(accent, accentButtonText) : { background: "rgba(255,255,255,0.1)" }}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">{title}</span>
                            <span className="block text-xs text-white/60">{hint}</span>
                          </span>
                          {on ? <CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: accent }} /> : null}
                        </button>
                      );
                    };
                    return (
                      <div
                        className="space-y-2.5 rounded-3xl border p-4"
                        style={{
                          borderColor: `color-mix(in oklch, ${accent} 45%, transparent)`,
                          background: `linear-gradient(160deg, color-mix(in oklch, ${accent} 18%, #1a1624), #17141f 70%)`,
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={accentFill(accent, accentButtonText)}>
                            <UsersRound className="h-5 w-5" />
                          </span>
                          <p className="text-base font-bold">Vienen {n} personas. ¿Cómo se atienden?</p>
                        </div>
                        {opt("same", "Con el mismo profesional", "Uno después del otro", UserRound)}
                        {canDifferent ? opt("different", "Con profesionales distintos", "Todos a la misma hora", UsersRound) : null}
                      </div>
                    );
                  })()}

                  {hasCodePromotions && (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                      <button
                        type="button"
                        onClick={() => setPromoChoice("code")}
                        className="flex w-full items-center gap-3 text-left"
                      >
                        <span
                          className={cn(
                            "grid h-5 w-5 shrink-0 place-items-center rounded-full border",
                            promoChoice === "code" ? "border-transparent" : "border-white/25",
                          )}
                          style={promoChoice === "code" ? accentFill(accent, accentButtonText) : undefined}
                        >
                          {promoChoice === "code" && (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <span className="font-medium">Tengo un código de descuento</span>
                      </button>
                      {promoChoice === "code" && (
                        <div className="mt-3">
                          <Label className="text-xs text-white/60">Código de descuento</Label>
                          <Input
                            value={enteredPromoCode}
                            onChange={(e) => {
                              setEnteredPromoCode(e.target.value.toUpperCase());
                              setPromoCodeError("");
                            }}
                            placeholder="UADE20"
                            className="mt-1.5 uppercase"
                          />
                          {promoCodeError && (
                            <p className="mt-1.5 text-xs text-rose-400">{promoCodeError}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <Button
                    onClick={confirmPromoChoice}
                    className="w-full rounded-2xl py-6 font-bold hover:brightness-110"
                    style={publicButtonStyle(accent, accentButtonText)}
                  >
                    Continuar
                  </Button>
                </div>
              ) : null}

              {infoModalPromo ? (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                  onClick={() => setInfoModalPromo(null)}
                >
                  {/* Esta tarjeta es siempre oscura (bg-zinc-950) sin
                      importar el tema del negocio, así que el texto va con
                      color inline en vez de clases text-white/*: esas
                      clases las pisa el override de tema claro (heredan
                      var(--text)/var(--muted), que en tema claro son casi
                      negros) y quedaban ilegibles sobre este fondo. */}
                  <div
                    className="flex max-h-[85vh] w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-white/10"
                    style={{ background: "#09090b" }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-start justify-between gap-3 p-5">
                      <h3 className="text-lg font-semibold" style={{ color: "#ffffff" }}>{infoModalPromo.name}</h3>
                      <button
                        type="button"
                        onClick={() => setInfoModalPromo(null)}
                        className="shrink-0 rounded-full p-1 hover:bg-white/10"
                        style={{ color: "rgba(255,255,255,0.6)" }}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {infoModalPromo.description && (
                      <div className="overflow-y-auto px-5 pb-5">
                        <p className="text-sm" style={{ color: "rgba(255,255,255,0.78)" }}>{infoModalPromo.description}</p>
                      </div>
                    )}
                  </div>
                </div>
              ) : null}

              {step === "professional" && employeesForSelectedServices.length === 0 && !perfilSinReservasAbierto ? (
                <div className="mt-5 rounded-3xl border border-white/10 bg-white/[0.03] p-6 text-center">
                  {appliedPromotion && employeesOfferingSelectedServices.length > 0 ? (
                    // El servicio sí tiene profesionales, pero ninguno tiene
                    // habilitada la promo elegida — se lo manda de nuevo al
                    // Paso 2 en vez de dejarlo varado acá.
                    <>
                      <p className="text-sm text-white/70">
                        Ningún profesional tiene habilitada la promo "{appliedPromotion.name}" para este servicio.
                      </p>
                      <p className="mt-1 text-xs text-white/45">
                        Volvé a elegir un beneficio distinto o continuá sin promoción.
                      </p>
                      <button
                        type="button"
                        onClick={() => setStep("promo")}
                        className="mt-4 inline-flex items-center gap-1 rounded-full px-4 py-2 text-sm font-semibold"
                        style={publicButtonStyle(accent, accentButtonText)}
                      >
                        Cambiar beneficio
                      </button>
                    </>
                  ) : (
                    // Ningún profesional visible ofrece la combinación de
                    // servicios elegida (switch "Ofrece este servicio"
                    // apagado para todos) — sin este mensaje, el paso
                    // quedaría vacío o solo con "Sin preferencia" sin nadie
                    // real detrás.
                    <>
                      <p className="text-sm text-white/70">
                        No hay profesionales disponibles para el servicio elegido en este momento.
                      </p>
                      <p className="mt-1 text-xs text-white/45">
                        Probá con otra combinación de servicios o contactá al negocio directamente.
                      </p>
                    </>
                  )}
                </div>
              ) : null}

              {step === "professional" && (employeesForSelectedServices.length > 0 || perfilSinReservasAbierto) ? (
                (() => {
                  // Precio y duración reales para CADA profesional (mismo
                  // resolver que el resto de la app) — la diferencia ("qué
                  // cambió" respecto del estándar) sale de employeeDiffs,
                  // la misma fuente que restringe el pool de "Sin
                  // preferencia", para que ambos coincidan siempre.
                  const cards = employeesForSelectedServices.map((employee) => {
                    const totals = selectedServices.reduce(
                      (acc, service) => {
                        const resolved = resolveServicePricing(
                          {
                            id: service.id,
                            price: service.price,
                            duration_min: service.duration_min ?? service.duration,
                            cash_discount: service.cash_discount,
                          },
                          employee.id,
                          employeeServiceOverrides,
                        );
                        return {
                          // "Precio efectivo" (Comisiones → Servicios /
                          // override por profesional) — ya no se calcula a
                          // partir de promociones activas.
                          effectivePrice:
                            resolved.effectivePrice == null
                              ? acc.effectivePrice
                              : (acc.effectivePrice ?? 0) + resolved.effectivePrice,
                          listPrice: acc.listPrice + resolved.price,
                          duration: acc.duration + resolved.duration_min,
                        };
                      },
                      { effectivePrice: null as number | null, listPrice: 0, duration: 0 },
                    );
                    // Misma promo (y mismo criterio de aplicabilidad) que
                    // determina el Total real del turno más abajo — se
                    // recalcula acá, por profesional, para mostrar el precio
                    // promocional en la tarjeta de elección en vez de solo
                    // en el resumen de arriba.
                    const promo = appliedPromotion;
                    const promoApplies =
                      promo != null &&
                      selectedServices.length > 0 &&
                      selectedServices.every((service) =>
                        isPromotionApplicable(promo, {
                          serviceId: service.id,
                          employeeId: employee.id,
                          category: service.category ?? null,
                          allowGroup: true,
                        }),
                      );
                    const promoPrice = promo && promoApplies ? applyPromotionDiscount(totals.listPrice, promo) : null;
                    const promoPercent =
                      promo && promoApplies && promo.discountType === "percent" ? Number(promo.discountValue) || 0 : null;
                    const diff = employeeDiffs.get(employee.id) ?? { priceChanged: false, durationChanged: false };
                    return {
                      employee,
                      totals,
                      priceChanged: diff.priceChanged,
                      durationChanged: diff.durationChanged,
                      promoPrice,
                      promoPercent,
                    };
                  });
                  // Orden estable (no por precio): dentro de cada grupo se
                  // mantiene el orden original (alfabético). Los que solo
                  // tienen duración distinta van en "Profesionales", pero al
                  // final del grupo estándar (sin etiqueta violeta); "Opciones
                  // diferentes" queda reservado únicamente para precio distinto.
                  const standardCards = cards.filter((c) => !c.priceChanged && !c.durationChanged);
                  const durationOnlyCards = cards.filter((c) => !c.priceChanged && c.durationChanged);
                  const customCards = cards.filter((c) => c.priceChanged);
                  // Ondulaciones: Alan va primero en la lista (el resto conserva su orden).
                  const wantsOndulaciones = selectedServices.some((s) => /ondulaci/i.test(s.name ?? ""));
                  const alanFirst = <T extends { employee: { full_name?: string | null } }>(list: T[]): T[] =>
                    wantsOndulaciones
                      ? [...list].sort(
                          (a, b) =>
                            Number(/^alan\b/i.test(b.employee.full_name?.trim() ?? "")) -
                            Number(/^alan\b/i.test(a.employee.full_name?.trim() ?? "")),
                        )
                      : list;

                  // Un solo listado: primero los de precio estándar, después los de precio
                  // distinto (la tarjeta lleva la etiqueta "Precio diferente").
                  const ordered = [...alanFirst([...standardCards, ...durationOnlyCards]), ...alanFirst(customCards)];
                  const groupPick = groupSize > 1 && groupMode === "different";
                  return (
                    <>
                    {groupPick ? <p className="mb-3 text-sm text-white/70">Elegí {groupSize} profesionales distintos, uno por persona.</p> : null}
                    <PublicProfessionalPicker
                      multi={
                        groupPick
                          ? {
                              selectedIds: groupEmployeeIds,
                              labelFor: (id) => {
                                const idx = groupEmployeeIds.includes(id) ? groupEmployeeIds.indexOf(id) : groupEmployeeIds.length;
                                return idx >= groupSize ? null : idx === 0 ? "Para vos" : groupSize > 2 ? `Para tu amigo ${idx}` : "Para tu amigo";
                              },
                              onToggle: (id) =>
                                setGroupEmployeeIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= groupSize ? cur : [...cur, id])),
                            }
                          : undefined
                      }
                      items={[...ordered.map(({ employee, totals, priceChanged, promoPrice, promoPercent }) => ({
                        id: employee.id,
                        name: employee.full_name,
                        avatarUrl: employee.avatar_url ?? null,
                        listPrice: totals.listPrice,
                        effectivePrice: totals.effectivePrice,
                        promoPrice,
                        promoPercent,
                        priceChanged,
                        duration: totals.duration,
                        ageYears: proProfiles[employee.id]?.age ?? null,
                        nationality: proProfiles[employee.id]?.nationality ?? null,
                        experienceYears: proProfiles[employee.id]?.experience ?? null,
                        perfil: perfiles[employee.id] ?? null,
                      })),
                      // Al final, quienes se pueden conocer pero hoy no reciben reservas online (en grupo no suman).
                      ...(groupPick ? [] : perfilesParaMostrar).map((employee) => ({
                        id: employee.id,
                        name: employee.full_name,
                        avatarUrl: employee.avatar_url ?? null,
                        listPrice: 0,
                        effectivePrice: null,
                        promoPrice: null,
                        promoPercent: null,
                        priceChanged: false,
                        duration: 0,
                        ageYears: proProfiles[employee.id]?.age ?? null,
                        nationality: proProfiles[employee.id]?.nationality ?? null,
                        experienceYears: proProfiles[employee.id]?.experience ?? null,
                        perfil: perfiles[employee.id] ?? null,
                        sinReservas: true,
                      }))]}
                      ratings={sinResenas.size ? Object.fromEntries(Object.entries(proRatings).filter(([id]) => !sinResenas.has(id))) : proRatings}
                      reviews={sinResenas.size ? Object.fromEntries(Object.entries(proReviews).filter(([id]) => !sinResenas.has(id))) : proReviews}
                      openId={proOpenId}
                      light={isLight}
                      onOpenChange={setProOpenId}
                      accent={accent}
                      buttonText={accentButtonText}
                      hasServices={selectedServices.length > 0}
                      formatMoney={formatMoney}
                      onChoose={(id) => {
                        setProOpenId(null);
                        setSelectedEmployeeId(id);
                        setSelectedSlot(null);
                        // Sin servicios todavía (se entró por su perfil): queda fijo y se eligen ahora.
                        if (selectedServiceIds.length === 0) {
                          setProfessionalLocked(true);
                          professionalPreselectedRef.current = true;
                          setStep("services");
                        } else setStep("datetime");
                      }}
                      onAny={() => {
                        setSelectedSlot(null);
                        if (selectedServiceIds.length === 0) {
                          setSelectedEmployeeId("");
                          setStep("services");
                        } else {
                          setSelectedEmployeeId("any");
                          setStep("datetime");
                        }
                      }}
                    />
                    {groupPick ? (
                      <Button
                        disabled={groupEmployeeIds.length !== groupSize}
                        onClick={() => {
                          setSelectedEmployeeId(groupEmployeeIds[0]);
                          setSelectedSlot(null);
                          setStep("datetime");
                        }}
                        className="mt-3 w-full rounded-2xl py-6 font-bold hover:brightness-110"
                        style={publicButtonStyle(accent, accentButtonText)}
                      >
                        Continuar ({groupEmployeeIds.length}/{groupSize})
                      </Button>
                    ) : null}
                    </>
                  );
                })()
              ) : null}

              {step === "datetime" ? (
                <div className="mt-5 space-y-6">
                  {/* Se sacaron la tarjeta de profesional ("Tocá para
                      cambiar") y el botón de calendario que quedaba solo
                      arriba de "Seleccioná una fecha": el profesional ya se
                      ve en la barra "Tu reserva" de arriba (duplicado acá),
                      y elegir fecha por calendario era redundante con la
                      lista de días de abajo — "Volver" (header compartido
                      del paso) sigue permitiendo cambiar de profesional. */}
                  {availableDays.length === 0 ? (
                    <p className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/60">No hay horarios disponibles en los próximos días.</p>
                  ) : (
                    (() => {
                      const month = calMonth ?? new Date(availableDays[0].date.getFullYear(), availableDays[0].date.getMonth(), 1);
                      const year = month.getFullYear();
                      const monthIdx = month.getMonth();
                      const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
                      const offset = new Date(year, monthIdx, 1).getDay();
                      const indexByKey = new Map(availableDays.map((d, i) => [toDateKey(d.date), i] as const));
                      const todayKey = toDateKey(new Date());
                      const firstWin = slots[0]?.date ?? availableDays[0].date;
                      const lastWin = slots[slots.length - 1]?.date ?? availableDays[availableDays.length - 1].date;
                      const canPrev = year * 12 + monthIdx > firstWin.getFullYear() * 12 + firstWin.getMonth();
                      const canNext = year * 12 + monthIdx < lastWin.getFullYear() * 12 + lastWin.getMonth();
                      const monthLabel = month.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
                      const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
                      return (
                        <div className="rounded-[1.6rem] border border-white/15 bg-white/[0.05] p-3 sm:p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={!canPrev}
                              onClick={() => setCalMonth(new Date(year, monthIdx - 1, 1))}
                              className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30"
                              aria-label="Mes anterior"
                            >
                              <ChevronLeft className="h-5 w-5" />
                            </button>
                            <h3 className="text-center text-base font-extrabold uppercase tracking-wider sm:text-lg" style={{ color: accent }}>{monthLabel}</h3>
                            <button
                              type="button"
                              disabled={!canNext}
                              onClick={() => setCalMonth(new Date(year, monthIdx + 1, 1))}
                              className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30"
                              aria-label="Mes siguiente"
                            >
                              <ChevronRight className="h-5 w-5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-7 gap-y-1.5 text-center">
                            {["DOM", "LUN", "MAR", "MIE", "JUE", "VIE", "SAB"].map((d) => (
                              <span key={d} className="pb-1 text-[11px] font-bold tracking-wider text-white/70">{d}</span>
                            ))}
                            {cells.map((day, i) => {
                              if (day == null) return <span key={`e${i}`} />;
                              const key = toDateKey(new Date(year, monthIdx, day));
                              const idx = indexByKey.get(key);
                              const available = idx != null;
                              const active = available && idx === selectedDayIndex;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  disabled={!available}
                                  onClick={() => idx != null && setSelectedDayIndex(idx)}
                                  className={cn(
                                    "mx-auto grid h-10 w-10 place-items-center rounded-full text-base transition",
                                    available ? (active ? "font-extrabold" : "border border-white/25 bg-white/[0.12] font-bold text-white hover:bg-white/[0.2]") : "text-white/45",
                                    !available && key === todayKey && "ring-1 ring-white/40",
                                  )}
                                  style={active ? publicButtonStyle(accent, accentButtonText) : undefined}
                                  aria-label={`${day} de ${monthLabel}`}
                                >
                                  {day}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()
                  )}

                  {selectedDay ? (
                    <div>
                      <h3 className="mb-3 text-sm font-extrabold uppercase tracking-[0.18em]" style={{ color: accent }}>Horarios disponibles</h3>
                      <div className="grid grid-cols-3 gap-2.5">
                        {selectedDay.slots.map((slot) => (
                          <button
                            key={`${slot.employeeId}-${slot.time.toISOString()}`}
                            type="button"
                            onClick={() => { selectSlot(slot); }}
                            className="whitespace-nowrap rounded-2xl border border-white/10 bg-white/[0.04] px-2 py-3.5 text-center text-base font-bold transition hover:border-white/25 hover:bg-white/[0.08]"
                          >
                            {slot.time.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: businessTimeZone })}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {step === "products" ? (
                // data-sin-neon: en este paso el neón queda solo en la tarjeta exterior, no en cada borde interno.
                <div className="mt-3" data-sin-neon>
                  <p className="text-sm text-white/60">Sumá productos a tu turno y retiralos en el local.</p>
                  {recommendedProducts.some((p) => offerPct(p.offer) > 0) ? (
                    <p className="mt-2 flex items-center gap-2 text-sm font-semibold" style={{ color: accent }}>
                      <Gift className="h-4 w-4 shrink-0" /> Descuentos exclusivos por reservar online
                    </p>
                  ) : null}

                  {/* Una fila baja por producto (nunca más de 3). */}
                  <div className="mt-3 space-y-2">
                    {recommendedProducts.slice(0, 3).map((product) => {
                      const added = selectedProductIds.includes(product.id);
                      const pct = offerPct(product.offer);
                      return (
                        <div
                          key={product.id}
                          className={cn(
                            "flex items-center gap-2.5 rounded-2xl border p-2 transition",
                            added ? "border-transparent bg-white/[0.06]" : "border-white/10 bg-white/[0.03]",
                          )}
                          style={added ? { boxShadow: `0 0 0 1.5px ${accent}` } : undefined}
                        >
                          {/* Imagen — misma posición guardada en Configuración → Catálogo, sin recentrar */}
                          <ServiceImage
                            src={product.image}
                            alt={product.name}
                            position={product.image_position}
                            className="h-16 w-16 shrink-0 rounded-xl bg-white/[0.04]"
                            fallback={<ShoppingBag className="h-6 w-6 text-white/30" />}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-[15px] font-semibold leading-tight">{product.name}</p>
                            {product.description ? (
                              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-white/55">{product.description}</p>
                            ) : null}
                            <div className="mt-0.5 flex items-end justify-between gap-2">
                              <div className="min-w-0 leading-tight">
                                <p className="text-base font-bold text-white">{formatMoney(productFinalPrice(product))}</p>
                                {pct > 0 ? (
                                  <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
                                    <span className="text-white/40 line-through">{formatMoney(product.price)}</span>
                                    <span className="font-bold text-emerald-500">−{pct}%</span>
                                  </p>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                aria-pressed={added}
                                onClick={() => toggleProduct(product.id)}
                                className={cn(
                                  "shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition hover:brightness-110",
                                  added && "bg-emerald-600",
                                )}
                                style={
                                  added
                                    ? { color: "#ffffff" }
                                    : { background: `color-mix(in oklch, ${accent} 24%, transparent)`, color: isLight ? "#111827" : "#ffffff" }
                                }
                              >
                                {added ? "✓ Agregado" : "+ Agregar"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Botón fijo abajo de la pantalla (fixed: acá "sticky" no funciona porque html y body recortan). */}
                  <div
                    className="fixed inset-x-0 bottom-0 z-30 border-t px-4 pt-2.5"
                    style={{
                      background: isLight ? "#ffffff" : "#0f0d14",
                      borderColor: isLight ? "rgba(15,23,42,0.10)" : "rgba(255,255,255,0.10)",
                      paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))",
                    }}
                  >
                    <div className="mx-auto max-w-2xl">
                    <p className="mb-2 text-center text-xs text-white/55">Agregar productos es opcional.</p>
                    <Button
                      onClick={() => setStep("details")}
                      className="w-full rounded-2xl py-6 font-bold hover:brightness-110"
                      style={publicButtonStyle(accent, accentButtonText)}
                    >
                      {selectedProducts.length === 0
                        ? "Continuar sin productos"
                        : `Continuar con ${selectedProducts.length} ${selectedProducts.length === 1 ? "producto" : "productos"}`}
                      <ChevronRight className="ml-1.5 h-4 w-4" />
                    </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {step === "details" ? (
                <div className="mt-5 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2"><Label htmlFor="clientFirstName">Nombre *</Label><Input id="clientFirstName" maxLength={40} value={clientFirstName} onChange={(event) => setClientFirstName(event.target.value)} className="border-white/10 bg-white/[0.04] text-white" placeholder="Tu nombre" /></div>
                    <div className="space-y-2"><Label htmlFor="clientLastName">Apellido *</Label><Input id="clientLastName" maxLength={40} value={clientLastName} onChange={(event) => setClientLastName(event.target.value)} className="border-white/10 bg-white/[0.04] text-white" placeholder="Tu apellido" /></div>
                    <div className="space-y-2"><Label htmlFor="clientPhone">Teléfono *</Label><Input id="clientPhone" type="tel" inputMode="tel" autoComplete="tel" value={clientPhone} onChange={(event) => setClientPhone(limpiarTelefono(event.target.value))} className="border-white/10 bg-white/[0.04] text-white" placeholder="11 1234-5678" /></div>
                    <div className="space-y-2"><Label htmlFor="clientEmail">Email *</Label><Input id="clientEmail" maxLength={254} type="email" inputMode="email" autoComplete="email" value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} className="border-white/10 bg-white/[0.04] text-white" placeholder="tu@email.com" /></div>
                    {clientFields.fecha_nacimiento ? <div className="space-y-2"><Label htmlFor="clientBirthDate">Fecha de nacimiento *</Label><Input id="clientBirthDate" type="date" value={clientBirthDate} onChange={(event) => setClientBirthDate(event.target.value)} className="border-white/10 bg-white/[0.04] text-white" /></div> : null}
                  </div>
                  {friends.length > 0 ? (
                    <div
                      className="space-y-3 rounded-3xl border p-4"
                      style={{
                        borderColor: `color-mix(in oklch, ${accent} 45%, transparent)`,
                        background: `linear-gradient(160deg, color-mix(in oklch, ${accent} 16%, #1a1624), #17141f 70%)`,
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={accentFill(accent, accentButtonText)}>
                          <UsersRound className="h-5 w-5" />
                        </span>
                        <div className="leading-tight">
                          <p className="text-base font-bold">{friends.length === 1 ? "Datos de tu amigo" : "Datos de tus amigos"}</p>
                          <p className="text-xs text-white/60">Nombre, apellido y teléfono</p>
                        </div>
                      </div>
                      {friends.map((f, i) => {
                        const upd = (patch: Partial<typeof f>) => setFriends((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                        return (
                          <div key={i} className="space-y-2.5 rounded-2xl border border-white/15 bg-white/[0.07] p-3.5">
                            {friends.length > 1 ? (
                              <p className="flex items-center gap-2 text-sm font-semibold">
                                <span className="grid h-6 w-6 place-items-center rounded-full text-xs font-bold" style={accentFill(accent, accentButtonText)}>{i + 1}</span>
                                Amigo {i + 1}
                              </p>
                            ) : null}
                            <div className="grid gap-2.5 sm:grid-cols-3">
                              <Input maxLength={40} value={f.firstName} onChange={(e) => upd({ firstName: e.target.value })} className="border-white/15 bg-black/30 text-white" placeholder="Nombre" />
                              <Input maxLength={40} value={f.lastName} onChange={(e) => upd({ lastName: e.target.value })} className="border-white/15 bg-black/30 text-white" placeholder="Apellido" />
                              <Input type="tel" inputMode="tel" value={f.phone} onChange={(e) => upd({ phone: limpiarTelefono(e.target.value) })} className="border-white/15 bg-black/30 text-white" placeholder="Teléfono" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                  {!sourceAlreadyKnown ? (
                    <AcquisitionSourceField
                      value={acquisitionSource}
                      onChange={setAcquisitionSource}
                      customValue={acquisitionCustom}
                      onCustomChange={setAcquisitionCustom}
                      showLabel
                      otroBelow
                      usePortalDropdown
                      accent={accent}
                      triggerClassName="border-white/10 bg-white/[0.04] text-white"
                      inputClassName="border-white/10 bg-white/[0.04] text-white"
                    />
                  ) : null}
                  {/* Antes de confirmar no se habla de la seña: el importe y sus condiciones se muestran después, si corresponde. */}
                  <Button disabled={submitting} onClick={submitBooking} className="w-full rounded-2xl py-6 font-bold hover:brightness-110" style={publicButtonStyle(accent, accentButtonText)}>
                    {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Confirmar reserva
                  </Button>
                </div>
              ) : null}

              {step === "done"
                ? (() => {
                    const cb = confirmedBooking;
                    const when = selectedSlot?.time ?? null;
                    const dayLabel = when
                      ? when
                          .toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: businessTimeZone })
                          .replace(/^./, (c) => c.toUpperCase())
                      : (cb?.date ?? "-");
                    const timeLabel = cb?.time || (when ? formatTime(when, businessTimeZone) : "-");
                    const firstName = (cb?.clientName || clientName).trim().split(/\s+/)[0] || "";
                    const address = branches.find((b) => b.id === selectedBranchId)?.address || business?.address || null;
                    const phoneDigits = (business?.phone ?? "").replace(/\D/g, "");
                    const email = cb?.clientEmail || clientEmail;
                    const total = cb?.total ?? grandTotal;
                    const gcalHref = (() => {
                      if (!when || !cb) return null;
                      const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
                      const end = new Date(when.getTime() + Math.max(15, cb.duration || 30) * 60000);
                      const q = new URLSearchParams({
                        action: "TEMPLATE",
                        text: `${cb.services} · ${business?.name ?? ""}`.trim(),
                        dates: `${f(when)}/${f(end)}`,
                        details: `Profesional: ${cb.professional}\nTotal: ${formatMoney(cb.total)}`,
                        location: address ?? "",
                      });
                      return `https://calendar.google.com/calendar/render?${q.toString()}`;
                    })();
                    const secondary =
                      "flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-3 text-sm font-semibold transition hover:bg-white/[0.08]";
                    return (
                      <div className="mt-2 space-y-5">
                        <div className="text-center">
                          <div
                            className="mx-auto grid h-16 w-16 place-items-center rounded-full"
                            style={publicButtonStyle(accent, accentButtonText)}
                          >
                            <CheckCircle2 className="h-8 w-8" />
                          </div>
                          <h3 className="mt-4 text-3xl font-extrabold tracking-tight">¡Turno confirmado!</h3>
                          <p className="mt-1.5 text-sm text-white/60">{firstName ? `Te esperamos, ${firstName}.` : "Te esperamos."}</p>
                        </div>

                        <div
                          className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04]"
                          style={{ boxShadow: `0 0 24px -10px ${accent}` }}
                        >
                          <div className="px-5 pb-4 pt-5 text-center">
                            <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>{business?.name}</p>
                            <p className="mt-2 text-lg font-bold leading-tight">{dayLabel}</p>
                            <p className="mt-0.5 text-4xl font-black tracking-tight">{timeLabel}</p>
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-dashed border-white/15 px-5 py-4">
                            <div className="col-span-2">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Servicio</p>
                              <p className="mt-0.5 text-sm font-semibold">{cb?.services || selectedServices.map((service) => service.name).join(" + ")}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Profesional</p>
                              <p className="mt-0.5 text-sm font-semibold">{cb?.professional || selectedEmployee?.full_name || "Sin preferencia"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Duración</p>
                              <p className="mt-0.5 text-sm font-semibold">{cb?.duration ?? totalDuration} min</p>
                            </div>
                            {cb?.friends && cb.friends.length > 0 ? (
                              <div className="col-span-2">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Tus amigos</p>
                                <div className="mt-1 space-y-1">
                                  {cb.friends.map((f, index) => (
                                    <div key={`${f.name}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                                      <span className="min-w-0 truncate font-medium">{f.name}{f.professional ? ` · ${f.professional}` : ""}</span>
                                      <span className="shrink-0 font-semibold">{f.ok ? f.time : "No se pudo reservar"}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                            {cb?.products && cb.products.length > 0 ? (
                              <div className="col-span-2">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Productos</p>
                                <div className="mt-1 space-y-1">
                                  {cb.products.map((product, index) => (
                                    <div key={`${product.name}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                                      <span className="min-w-0 truncate font-medium">{product.name}</span>
                                      <span className="shrink-0 font-semibold">{formatMoney(product.price)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                          </div>
                          <div
                            className="flex items-center justify-between px-5 py-4"
                            style={{ background: `color-mix(in oklch, ${accent} 16%, transparent)` }}
                          >
                            <span className="text-sm font-semibold text-white/70">Total</span>
                            <div className="text-right">
                              {cb && cb.originalTotal > cb.total ? (
                                <>
                                  <span className="mr-2 text-sm text-white/40 line-through">{formatMoney(cb.originalTotal)}</span>
                                  <span className="text-2xl font-black tracking-tight">{formatMoney(cb.total)}</span>
                                  <p className="mt-0.5 text-xs font-semibold text-emerald-400">Ahorrás {formatMoney(cb.originalTotal - cb.total)}</p>
                                </>
                              ) : (
                                <span className="text-2xl font-black tracking-tight">{formatMoney(total)}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          {address || phoneDigits ? (
                            <div className="grid grid-cols-1 gap-2.5">
                              {address ? (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={secondary}
                                >
                                  <MapPin className="h-4 w-4" style={{ color: accent }} /> Cómo llegar
                                </a>
                              ) : null}
                          {when && cb ? (
                            <div>
                              <button
                                type="button"
                                onClick={() => setCalMenuOpen((v) => !v)}
                                aria-expanded={calMenuOpen}
                                className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold uppercase tracking-wide transition hover:brightness-110"
                                style={publicButtonStyle(accent, accentButtonText)}
                              >
                                <CalendarPlus className="h-4 w-4" /> Agregar al calendario
                              </button>
                              {calMenuOpen ? (
                                <div className="mt-2.5 space-y-2 rounded-3xl border border-white/10 bg-white/[0.04] p-2.5">
                                  {(() => {
                                    const ics = icsUrl();
                                    const f = (d: Date) => d.toISOString();
                                    const end = new Date(when.getTime() + Math.max(15, cb.duration || 30) * 60000);
                                    const outlookQ = new URLSearchParams({
                                      path: "/calendar/action/compose",
                                      rru: "addevent",
                                      subject: `${cb.services} · ${business?.name ?? ""}`.trim(),
                                      startdt: f(when),
                                      enddt: f(end),
                                      body: `Profesional: ${cb.professional}\nTotal: ${formatMoney(cb.total)}`,
                                      location: address ?? "",
                                    });
                                    const opcion = "flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold transition hover:brightness-125";
                                    const calColor = (_unused?: string): React.CSSProperties => ({ background: `color-mix(in oklch, ${accent} 16%, transparent)`, border: `1.5px solid color-mix(in oklch, ${accent} 60%, transparent)` });
                                    return (
                                      <>
                                        {gcalHref ? (
                                          <a href={gcalHref} target="_blank" rel="noreferrer" className={opcion} style={calColor("#4285F4")}>
                                            <CalendarPlus className="h-4 w-4" /> Google Calendar
                                          </a>
                                        ) : null}
                                        {ics && !esAndroid() ? (
                                          <a href={ics} className={opcion} style={calColor("#FF453A")}>
                                            <CalendarPlus className="h-4 w-4" /> iPhone / Apple Calendar
                                          </a>
                                        ) : null}
                                        <a href={`https://outlook.live.com/calendar/0/deeplink/compose?${outlookQ.toString()}`} target="_blank" rel="noreferrer" className={opcion} style={calColor("#0EA5E9")}>
                                          <CalendarPlus className="h-4 w-4" /> Outlook
                                        </a>
                                      </>
                                    );
                                  })()}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                              {phoneDigits ? (
                                <a href={`https://wa.me/${phoneDigits}`} target="_blank" rel="noreferrer" className={secondary}>
                                  <WhatsAppIcon className="h-4 w-4" style={{ color: "#25D366" }} /> WhatsApp
                                </a>
                              ) : null}
                            </div>
                          ) : null}
                        </div>

                        {email ? (
                          <p className="text-center text-xs leading-relaxed text-white/50">
                            Te enviamos la confirmación a <span className="font-semibold text-white/75">{email}</span>.
                          </p>
                        ) : null}

                        <div className="flex justify-center">
                          <Link to="/negocio/$slug" params={{ slug }} className="text-sm font-bold text-white/80 underline-offset-4 hover:underline">
                            Volver al perfil
                          </Link>
                        </div>
                      </div>
                    );
                  })()
                : null}
            </CardContent>
          </Card>
        </div>
              </div>
      </section>
    </main>
  );
}
