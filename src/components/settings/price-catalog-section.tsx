import React, { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from "react";
import { aplicarCambioDePrecio, cargarOverrides, turnosFuturosDelServicio, type ServicioPrecio, type TurnoAfectado } from "@/lib/precio-turnos";
import { createPortal } from "react-dom";
import { ElegirImagen } from "@/components/ui/elegir-imagen";
import { SelectClippr } from "@/components/ui/select-clippr";
import { SERVICE_COMMISSION_KEY, numeroComision } from "@/lib/service-pricing";
import { ServiceProfessionalsTab, ServiceDaysField, ServicePromoTab, prefetchServiceConfig, type TabSaveApi } from "@/components/settings/service-config-tabs";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { guardarConfigActual, leerConfig, leerConfigActual, sucursalSecundaria } from "@/lib/config-sucursal";
import { sucursalSecundariaActiva } from "@/hooks/use-auth";
import { useAuth } from "@/hooks/use-auth";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { usePointerReorder } from "@/hooks/use-pointer-reorder";
import { estadoStock, textoStock } from "@/lib/estado-stock";
import { AvatarCropper } from "@/components/settings/avatar-cropper";
import { MAX_DESCRIPCION_PRODUCTO, MAX_DESTACADOS } from "@/lib/productos-recomendados";
import {
  Upload,
  Plus,
  Trash2,
  Instagram,
  Star,
  Crown,
  X,
  Power,
  MoreVertical,
  Tag,
  Loader2,
  Pencil,
  ChevronDown,
  CheckCircle2,
  FolderPlus,
  GripVertical,
  Scissors,
  Wallet,
  Percent,
  Image as ImageIcon,
  Globe,
  AlignLeft,
  Package,
  Users,
  Boxes,
  CalendarClock,
  ArrowLeft,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { applyCatalogOrder as applyItemOrder } from "@/lib/catalog-order";
import { ServiceImage } from "@/components/ui/service-image";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import {
  Toggle,
  ConfirmDialog,
  SectionCard,
  reportSaveStatus,
  processImage,
  markSettingsDirty,
  FloatingSaveButton,
  useUnsavedGuard,
  Field,
  inputCls,
  normalizePublicBooleanMap,
  getPublicVisibility,
  type PriceRow,
  Titulo,
} from "@/components/settings/shared";

// Al salir de la sección se guarda la configuración que se haya tocado; si lo que se iba a escribir es igual a lo que
// ya está guardado, no se escribe (evita guardados innecesarios sin cambiar nada de lo que se guarda).
const ordenarClaves = (_k: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : v;
// Para comparar, un apartado vacío ({} o []) o nulo vale lo mismo que uno que no existe: así, en una sucursal o un
// negocio nuevos (sin esos apartados todavía), salir de la sección sin tocar nada no escribe estructuras vacías.
// Un cambio real (por ejemplo, borrar algo que tenía contenido) sigue siendo distinto y se guarda.
export function sinVacios(v: unknown): unknown {
  if (Array.isArray(v)) return v.length === 0 ? undefined : v.map(sinVacios);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const y = sinVacios(x);
      if (y !== undefined && y !== null) out[k] = y;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  return v;
}
export const mismaConfig = (a: unknown, b: unknown) =>
  JSON.stringify(sinVacios(a) ?? {}, ordenarClaves) === JSON.stringify(sinVacios(b) ?? {}, ordenarClaves);
async function guardarSiCambio(businessId: string, actual: Record<string, unknown>, siguiente: Record<string, unknown>) {
  if (mismaConfig(actual, siguiente)) return { error: null };
  return guardarConfigActual(businessId, siguiente);
}


// ─────────── Servicios y Catálogo ───────────
type PriceForm = {
  name: string;
  price: string;
  // Precio en efectivo: campo manual, se tipea directamente el precio final
  // (no un %). Vacío = no hay precio en efectivo distinto — se usa el
  // Precio de lista tal cual, en toda la app.
  cashPriceInput: string;
  // Precio para colaboradores (solo catálogo) — beneficio especial al
  // vender un producto a un profesional del negocio, único campo: precio
  // fijo o vacío (= sin beneficio, precio normal). La UI ya no expone
  // descuento porcentual — price_catalog.staff_price_mode/
  // staff_discount_percent siguen existiendo en la base por compatibilidad
  // (ver saveItem/rowToForm), pero acá solo se maneja staffFixedPrice.
  staffFixedPrice: string;
  duration: string;
  status: "Activo" | "Inactivo";
  category: string;
  description: string;
  reservable: boolean;
  stock: string;
  warnStock: string;
  criticalStock: string;
  // Reservas online (solo catálogo)
  bookingShow: boolean;
  bookingOffer: string;
  miniDesc: string;
  // Imagen general (catálogo y servicios)
  image: string;
  imagePosition: string;
  // Comisión de este servicio (vacío = cada profesional usa su comisión general).
  commissionMode: "percent" | "fixed";
  commissionValue: string;
  // Importe no comisionable ($ por servicio, vale para todos los profesionales). "" = apagado.
  noComisionable: string;
  // Productos: "Genera comisión" (rige para todos los profesionales).
  commissionOn: boolean;
};

const emptyPriceForm = (
  category = "Servicios",
  isService = true,
): PriceForm => ({
  name: "",
  price: "0",
  cashPriceInput: "",
  staffFixedPrice: "",
  duration: isService ? "30" : "",
  status: "Activo",
  category,
  description: "",
  reservable: true,
  stock: "0",
  warnStock: "0",
  criticalStock: "0",
  bookingShow: false,
  bookingOffer: "none",
  miniDesc: "",
  image: "",
  imagePosition: "50% 50%",
  commissionMode: "percent",
  commissionValue: "",
  noComisionable: "",
  commissionOn: false,
});

const defaultServiceCategories: string[] = [];
const serviceCategories = defaultServiceCategories;
const defaultCatalogCategories = ["Productos", "Bebidas", "Indumentaria"];

const MAX_CATEGORIES = 8;

const MAX_CATEGORY_NAME_LENGTH = 18;
const MAX_ITEM_NAME_LENGTH = 28;

function priceToCash(price: string, discount: string) {
  const p = Number(price) || 0;
  const d = Number(discount) || 0;
  return Math.max(0, Math.round(p - (p * d) / 100));
}

// El estado sigue guardando solo dígitos (lo que espera Number(form.price)
// al persistir) — esto formatea esos dígitos con separador de miles
// argentino solo para mostrarlos en el input.
function formatThousands(digits: string) {
  const n = Number(digits);
  return digits && Number.isFinite(n) ? n.toLocaleString("es-AR") : "";
}

// Tope del precio en efectivo manual: no tiene sentido que termine costando
// más que el precio de lista.
function clampAmount(digits: string, maxPrice: number) {
  if (!digits) return "";
  return String(Math.max(0, Math.min(maxPrice, Number(digits))));
}

// price_catalog.cash_discount sigue siendo, puertas adentro, un % — la DB y
// todo el resto de la app (página pública, Caja) leen ese campo así. El
// formulario ya no expone ningún %: acá se deriva el equivalente exacto que
// reproduce el precio final tipeado, (price - cashPriceInput)/price*100 sin
// redondear, para que Math.round(price - price*discount/100) en cualquier
// otro lugar reconstruya el mismo precio que se cargó en este campo.
// cashPriceInput vacío, igual al precio de lista, o mayor a él → sin
// precio en efectivo distinto (0%): se muestra el precio de lista tal cual.
function resolveCashDiscountPercent(price: string, cashPriceInput: string): number {
  const p = Number(price) || 0;
  if (p <= 0 || !cashPriceInput) return 0;
  const amount = Number(cashPriceInput);
  if (!Number.isFinite(amount) || amount >= p) return 0;
  return Math.max(0, ((p - amount) / p) * 100);
}

// La UI ya no expone modo porcentual, pero algún producto puede haber
// quedado guardado así (ej. antes de este cambio) — se convierte a su
// equivalente en precio fijo solo para mostrarlo acá, nunca se pierde el
// beneficio ya configurado. Si se guarda de nuevo, saveItem ya lo persiste
// como staff_price_mode='fixed' directamente (ver más abajo).
function resolveStaffFixedPriceForDisplay(row: PriceRow): string {
  if (row.staff_price_mode === "fixed" && row.staff_fixed_price != null) {
    return String(row.staff_fixed_price);
  }
  if (row.staff_price_mode === "percent" && row.staff_discount_percent != null) {
    const price = Number(row.price ?? 0) || 0;
    const pct = Number(row.staff_discount_percent) || 0;
    return String(Math.max(0, Math.round(price * (1 - pct / 100))));
  }
  return "";
}

function rowToForm(row: PriceRow, isService: boolean): PriceForm {
  const price = row.price ?? 0;
  const discount = row.cash_discount ?? 0;
  return {
    name: row.name ?? "",
    price: String(price),
    cashPriceInput: discount > 0 ? String(priceToCash(String(price), String(discount))) : "",
    staffFixedPrice: resolveStaffFixedPriceForDisplay(row),
    duration: row.duration_min
      ? String(row.duration_min)
      : isService
        ? "30"
        : "",
    status: row.active === false ? "Inactivo" : "Activo",
    category: row.category || (isService ? "Servicios" : "Productos"),
    description: "",
    reservable: true,
    stock: String(row.stock ?? 0),
    warnStock: String(row.stock_min ?? 0),
    criticalStock: String(row.stock_critical ?? 0),
    bookingShow: false,
    bookingOffer: "none",
    miniDesc: "",
    image: "",
    commissionMode: "percent",
    commissionValue: "",
    noComisionable: "",
    commissionOn: false,
    imagePosition: "50% 50%",
  };
}


function clampImagePositionValue(value: number) {
  return Math.max(0, Math.min(100, value));
}

function parseImagePosition(position?: string | null): { x: number; y: number } {
  const fallback = { x: 50, y: 50 };
  if (!position) return fallback;
  const [xRaw, yRaw] = position.split(/\s+/);
  const x = Number(String(xRaw ?? "").replace("%", ""));
  const y = Number(String(yRaw ?? "").replace("%", ""));
  return {
    x: Number.isFinite(x) ? clampImagePositionValue(x) : fallback.x,
    y: Number.isFinite(y) ? clampImagePositionValue(y) : fallback.y,
  };
}

/**
 * Geometría real del recorte: a partir del tamaño natural de la foto y el
 * tamaño real del marco, calcula cuánto "sobra" de imagen (overflow) en cada
 * eje una vez aplicado object-fit: cover. Ese sobrante es el único rango
 * válido de arrastre — no un porcentaje inventado.
 */
type CropGeometry = {
  scale: number;
  scaledW: number;
  scaledH: number;
  overflowX: number;
  overflowY: number;
};

function computeCropGeometry(
  container: { w: number; h: number },
  natural: { w: number; h: number },
): CropGeometry | null {
  if (!container.w || !container.h || !natural.w || !natural.h) return null;
  const scale = Math.max(container.w / natural.w, container.h / natural.h);
  const scaledW = natural.w * scale;
  const scaledH = natural.h * scale;
  return {
    scale,
    scaledW,
    scaledH,
    overflowX: Math.max(0, scaledW - container.w),
    overflowY: Math.max(0, scaledH - container.h),
  };
}

// object-position "X% Y%" <-> transform: translate(x px, y px) real, según la geometría.
function offsetToTranslate(position: string, geometry: CropGeometry) {
  const { x: px, y: py } = parseImagePosition(position);
  return {
    x: -geometry.overflowX * (px / 100),
    y: -geometry.overflowY * (py / 100),
  };
}

function translateToOffset(translate: { x: number; y: number }, geometry: CropGeometry) {
  const x = geometry.overflowX > 0 ? clampImagePositionValue((-translate.x / geometry.overflowX) * 100) : 50;
  const y = geometry.overflowY > 0 ? clampImagePositionValue((-translate.y / geometry.overflowY) * 100) : 50;
  // Redondeo a 1 decimal: precisión de sobra para el recorte, strings más cortos para persistir.
  return `${Math.round(x * 10) / 10}% ${Math.round(y * 10) / 10}%`;
}

function clampTranslate(translate: { x: number; y: number }, geometry: CropGeometry) {
  return {
    x: Math.max(-geometry.overflowX, Math.min(0, translate.x)),
    y: Math.max(-geometry.overflowY, Math.min(0, translate.y)),
  };
}

/**
 * Editor de imagen tipo Instagram / Mercado Libre: el marco nunca se mueve,
 * solo la fotografía, arrastrada con transform: translate() y con límites
 * calculados con el tamaño real de la imagen y del marco (no con porcentajes
 * fijos). Se puede llevar hasta los bordes reales de la foto, sin rebote.
 */
function DraggableImageCrop({
  src,
  alt,
  value,
  onChange,
  onPickImage,
  className,
  hideHint,
}: {
  src: string;
  alt: string;
  value: string;
  onChange: (value: string) => void;
  onPickImage?: () => void;
  className?: string;
  hideHint?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 });
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const initializedForRef = useRef<string>("");

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startTranslateX: number;
    startTranslateY: number;
  } | null>(null);

  // Mide el marco real (no un porcentaje asumido) y reacciona si cambia de tamaño.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setContainerSize({ w: rect.width, h: rect.height });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Si la imagen ya está cargada desde caché al montar, captura su tamaño natural igual.
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    }
  }, [src]);

  const geometry = useMemo(
    () => computeCropGeometry(containerSize, naturalSize),
    [containerSize, naturalSize],
  );

  // Al cambiar de foto (o apenas se conoce la geometría real por primera vez),
  // arranca desde la posición guardada — nunca recentra si ya había una guardada.
  useEffect(() => {
    if (!geometry) return;
    const key = `${src}|${Math.round(geometry.scaledW)}x${Math.round(geometry.scaledH)}`;
    if (initializedForRef.current === key) return;
    initializedForRef.current = key;
    setTranslate(clampTranslate(offsetToTranslate(value, geometry), geometry));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, src]);

  const applyTranslate = (next: { x: number; y: number }) => {
    if (!geometry) return;
    const clamped = clampTranslate(next, geometry);
    setTranslate(clamped);
    return clamped;
  };

  const commit = (next: { x: number; y: number }) => {
    if (!geometry) return;
    onChange(translateToOffset(next, geometry));
  };

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        role="button"
        tabIndex={0}
        className={cn(
          "relative aspect-square w-full cursor-grab touch-none select-none [-webkit-touch-callout:none] overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/10 active:cursor-grabbing",
          dragging && "ring-2 ring-primary/50",
          className,
        )}
        title="Arrastrá la imagen para acomodarla"
        onPointerDown={(event) => {
          if (!geometry) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          dragRef.current = {
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startTranslateX: translate.x,
            startTranslateY: translate.y,
          };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || !geometry) return;
          // 1:1 real: la foto acompaña el cursor/dedo exactamente, sin multiplicadores artificiales.
          const dx = event.clientX - drag.startClientX;
          const dy = event.clientY - drag.startClientY;
          applyTranslate({ x: drag.startTranslateX + dx, y: drag.startTranslateY + dy });
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          dragRef.current = null;
          setDragging(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          if (!drag || !geometry) return;
          const dx = event.clientX - drag.startClientX;
          const dy = event.clientY - drag.startClientY;
          const final = applyTranslate({ x: drag.startTranslateX + dx, y: drag.startTranslateY + dy });
          if (final) commit(final);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onDoubleClick={onPickImage}
        onKeyDown={(event) => {
          if (!geometry) return;
          const step = 12; // px reales por pulsación de flecha
          let next = translate;
          if (event.key === "ArrowLeft") next = { x: translate.x + step, y: translate.y };
          else if (event.key === "ArrowRight") next = { x: translate.x - step, y: translate.y };
          else if (event.key === "ArrowUp") next = { x: translate.x, y: translate.y + step };
          else if (event.key === "ArrowDown") next = { x: translate.x, y: translate.y - step };
          else if (event.key === "Enter" && onPickImage) return onPickImage();
          else return;
          event.preventDefault();
          const clamped = applyTranslate(next);
          if (clamped) commit(clamped);
        }}
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          loading="lazy"
          className="pointer-events-none select-none [-webkit-touch-callout:none]"
          onLoad={(event) => {
            const img = event.currentTarget;
            setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
          }}
          style={
            geometry
              ? {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: geometry.scaledW,
                  height: geometry.scaledH,
                  maxWidth: "none",
                  transform: `translate(${translate.x}px, ${translate.y}px)`,
                  willChange: "transform",
                }
              : {
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: value,
                }
          }
        />
      </div>
      {!hideHint && (
        <div className="text-center text-[10px] text-muted-foreground">
          Arrastrá la imagen para acomodarla.
        </div>
      )}
    </div>
  );
}

const NEW_CATEGORY_OPTION = "__new_category__";
// Acciones de cada fila del listado.
const ACCION = "flex h-10 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap text-sm font-semibold";

// Campo con título grande y claro (estilo Clippr) para la ventana de servicio.
function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="cj-suave mb-1 text-sm font-semibold">{label}</div>
      {children}
    </div>
  );
}
const campoCls = "pr-campo h-11 w-full min-w-0 rounded-xl px-3 text-base font-semibold outline-none";
/** Apartado dentro de la tarjeta de datos: título y contenido, separado del anterior por una línea. */
function Bloque({ titulo, derecha, children }: { titulo: string; derecha?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="cj-linea border-t py-3.5 first:border-t-0">
      <div className={cn("flex items-center justify-between gap-3", children ? "mb-2.5" : "")}>
        <h4 className="cj-texto text-base font-bold">{titulo}</h4>
        {derecha}
      </div>
      {children}
    </div>
  );
}


// Imagen del servicio/producto: se carga sin vista previa grande; la imagen se mueve arrastrándola directo en el marco.
function ImagenCampo({
  image,
  position,
  alt,
  uploading,
  onFile,
  onRemove,
  onPosition,
}: {
  image: string;
  position: string;
  alt: string;
  uploading: boolean;
  onFile: (file: File | null) => void;
  onRemove: () => void;
  onPosition: (pos: string) => void;
}) {
  const pill = "pr-opcion inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition disabled:opacity-50";
  // Foto abierta en el recorte (recién elegida o la que ya estaba) antes de subirla.
  const [recorte, setRecorte] = useState<string | null>(null);
  const elegir = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return void toast.error("Subí una imagen JPG, PNG o WEBP");
    setRecorte(URL.createObjectURL(file));
  };
  const cerrarRecorte = () => {
    if (recorte?.startsWith("blob:")) URL.revokeObjectURL(recorte);
    setRecorte(null);
  };
  return (
    <>
      {recorte ? (
        <AvatarCropper
          src={recorte}
          shape="square"
          size={768}
          quality={0.82}
          titulo="Ajustá la imagen"
          onCancel={cerrarRecorte}
          onDone={(file) => {
            cerrarRecorte();
            onFile(file);
          }}
        />
      ) : null}
      {image ? (
        <div className="space-y-3">
          <DraggableImageCrop src={image} alt={alt} value={position} onChange={onPosition} hideHint className="mx-auto max-w-[150px]" />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploading}
              // El parámetro evita reusar una copia en caché que no permite recortar.
              onClick={() => setRecorte(image.startsWith("http") ? `${image}${image.includes("?") ? "&" : "?"}recorte=1` : image)}
              className={pill}
            >
              Ajustar
            </button>
            <ElegirImagen disabled={uploading} onFile={elegir} className={pill}>
              {uploading ? "Subiendo…" : "Cambiar"}
            </ElegirImagen>
            <button type="button" onClick={onRemove} disabled={uploading} className={cn(pill, "cj-rojo")}>
              Quitar
            </button>
          </div>
        </div>
      ) : (
        <ElegirImagen
          disabled={uploading}
          onFile={elegir}
          className="pr-agregar flex h-14 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          {uploading ? "Subiendo…" : "Cargar imagen"}
        </ElegirImagen>
      )}
    </>
  );
}


// Selector de categoría estilo Clippr: elegir, crear, renombrar y eliminar desde el mismo lugar.
function CategoriaPicker({
  valor,
  categorias,
  onPick,
  onCreate,
  onRename,
  onDelete,
}: {
  valor: string;
  categorias: string[];
  onPick: (c: string) => void;
  onCreate: () => void;
  onRename?: (c: string) => void;
  onDelete?: (c: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="flex h-12 w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-left text-base font-semibold text-white"
      >
        <span className="truncate">{valor || "Elegir categoría"}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-white/60" />
      </button>
      {abierto && typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[10020] flex items-end justify-center bg-black/70 p-4 pb-10 backdrop-blur-sm" onClick={() => setAbierto(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[75dvh] w-full max-w-sm flex-col rounded-[28px] border border-violet-400/45 bg-[#08070f] p-2.5 shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9),0_0_40px_-14px_rgba(139,92,246,0.6)] [background-image:radial-gradient(120%_60%_at_85%_0%,rgba(79,125,255,0.18),transparent_60%),radial-gradient(110%_60%_at_0%_100%,rgba(139,92,246,0.2),transparent_62%)]"
            >
              <div className="px-3 pb-2 pt-2 text-xl font-semibold text-white">Categoría</div>
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto [overscroll-behavior:contain]">
                {categorias.map((c) => {
                  const activo = c === valor;
                  return (
                    <div key={c} className={cn("flex items-center gap-2 rounded-2xl px-2 py-1.5", activo ? "bg-violet-500/20" : "bg-white/[0.04]")}>
                      <button
                        type="button"
                        onClick={() => {
                          onPick(c);
                          setAbierto(false);
                        }}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left text-lg font-semibold text-white"
                      >
                        <CheckCircle2 className={cn("h-5 w-5 shrink-0", activo ? "text-emerald-300" : "text-transparent")} />
                        <span className="truncate">{c}</span>
                      </button>
                      {onRename ? (
                        <button type="button" onClick={() => onRename(c)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-violet-500/15 text-violet-100 ring-1 ring-violet-400/30" aria-label={`Renombrar ${c}`}>
                          <Pencil className="h-4 w-4" />
                        </button>
                      ) : null}
                      {onDelete ? (
                        <button type="button" onClick={() => onDelete(c)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-red-500/10 text-red-300 ring-1 ring-red-400/30" aria-label={`Eliminar ${c}`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setAbierto(false);
                  onCreate();
                }}
                className="mt-2 flex h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-lg font-semibold text-violet-100 transition hover:bg-violet-500/20"
              >
                <Plus className="h-5 w-5" />
                Nueva categoría
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}


function PriceEditorModal({
  open,
  mode,
  isService,
  form,
  setForm,
  onClose,
  onSave,
  onDelete,
  saving,
  catalogCategories = defaultCatalogCategories,
  onUploadImage,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  serviceId = null,
  featuredOthers = 0,
  guardados = 0,
}: {
  open: boolean;
  mode: "new" | "edit";
  isService: boolean;
  form: PriceForm;
  setForm: (form: PriceForm) => void;
  onClose: () => void;
  onSave: (nuevoId?: string) => Promise<boolean> | void;
  onDelete?: () => void;
  saving: boolean;
  catalogCategories?: string[];
  onUploadImage?: (file: File) => Promise<string | null>;
  onCreateCategory?: (name: string) => boolean;
  onRenameCategory?: (category: string) => void;
  onDeleteCategory?: (category: string) => void;
  // Id real del servicio que se edita (null = servicio nuevo, todavía sin guardar).
  serviceId?: string | null;
  featuredOthers?: number;
  /** Sube cada vez que se guarda con la ventana abierta: el formulario guardado pasa a ser el punto de partida. */
  guardados?: number;
}) {
  const [uploadingImg, setUploadingImg] = useState(false);
  const [tab, setTab] = useState<"datos" | "profesionales" | "promo">("datos");
  // Servicio nuevo: las tres pestañas se completan antes de guardar. Se les asigna de antemano el id
  // que va a tener el servicio, quedan montadas (no pierden lo escrito) y se guardan después de crearlo.
  const [idNuevo, setIdNuevo] = useState("");
  const [visitadas, setVisitadas] = useState<string[]>([]);
  const [apis, setApis] = useState<Partial<Record<"profesionales" | "dias" | "promo", TabSaveApi | null>>>({});
  const registrar = useMemo(() => {
    const para = (id: "profesionales" | "dias" | "promo") => (api: TabSaveApi | null) => setApis((a) => ({ ...a, [id]: api }));
    return { profesionales: para("profesionales"), dias: para("dias"), promo: para("promo") };
  }, []);
  const [menu, setMenu] = useState(false);
  const [guardandoDatos, setGuardandoDatos] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTab("datos");
    setVisitadas([]);
    setApis({});
    setMenu(false);
    setIdNuevo(crypto.randomUUID());
  }, [open]);
  useBodyScrollLock(open);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const promoAbierta = apis.promo?.detalle?.titulo;
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [promoAbierta]);
  useLayoutEffect(() => {
    if (open) scrollRef.current?.scrollTo(0, 0);
  }, [open]);
  // Crear categoría sin salir del modal: al elegir "+ Crear nueva
  // categoría" en el <select>, en vez de asignar ese valor literal se
  // muestra un input inline acá mismo — el resto del formulario (nombre,
  // precio, imagen...) sigue intacto, no se pierde nada.
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  // Cambios sin guardar: se compara el formulario contra cómo estaba al abrir.
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const { businessId: editorBusinessId, activeBranchId: editorBranchId } = useAuth();
  useEffect(() => {
    if (open && isService) prefetchServiceConfig(editorBusinessId, editorBranchId);
  }, [open, isService, editorBusinessId, editorBranchId]);
  useEffect(() => {
    if (open) {
      setSnapshot(JSON.stringify(form));
      setConfirmExit(false);
    } else {
      setSnapshot(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (guardados > 0) setSnapshot(JSON.stringify(form));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guardados]);
  if (!open) return null;
  const dirty = snapshot !== null && JSON.stringify(form) !== snapshot;
  const esNuevo = isService && mode === "new";
  const tabApi = isService && tab !== "datos" ? apis[tab] ?? null : null;
  const onTab = isService && !esNuevo && tab !== "datos";
  // Con una promo abierta la ventana es solo de la promo. En un servicio nuevo las pestañas siguen a la vista:
  // todo se guarda junto y volver a Datos no tiene que perder la promo.
  const detalle = tab === "promo" ? tabApi?.detalle ?? null : null;
  const soloPromo = !!detalle && !esNuevo;
  const tabsConCambios = (["profesionales", "dias", "promo"] as const).filter((id) => apis[id]?.dirty);
  // Los días están dentro de Datos pero se guardan aparte: cuentan como un cambio más de esa pestaña.
  const datosDirty = dirty || !!apis.dias?.dirty;
  const activeDirty = onTab ? !!tabApi?.dirty : datosDirty;
  const activeSaving = onTab ? !!tabApi?.saving : saving || guardandoDatos || !!apis.dias?.saving;
  const handleClose = () => {
    if ((dirty || tabsConCambios.length > 0) && !saving && !activeSaving) setConfirmExit(true);
    else onClose();
  };
  const guardar = () => {
    if (onTab) return void tabApi?.save();
    if (!esNuevo) {
      const guardarDias = apis.dias?.dirty ? apis.dias.save : null;
      if (!guardarDias) return void onSave();
      if (!dirty) return void guardarDias();
      // Uno después del otro: los dos escriben la misma configuración y a la vez se pisarían.
      setGuardandoDatos(true);
      void Promise.resolve(onSave())
        .then((ok) => (ok ? guardarDias() : undefined))
        .finally(() => setGuardandoDatos(false));
      return;
    }
    // Se toman los guardados de las pestañas antes de que la ventana se cierre.
    const pendientes = tabsConCambios.map((id) => apis[id]!.save);
    const creado = onSave(idNuevo);
    if (pendientes.length && creado) {
      void creado.then(async (ok) => {
        if (!ok) return toast.error("No se pudo crear el servicio: no se guardaron equipo, días ni promos");
        for (const guardarPestana of pendientes) await guardarPestana();
      });
    }
  };
  // Opciones del menú: eliminar la promo abierta, o el servicio / producto (siempre con confirmación).
  const opciones = [
    ...(tab === "promo" && tabApi?.onDelete ? [{ texto: "Eliminar promo", accion: tabApi.onDelete }] : []),
    ...(mode === "edit" && onDelete && !soloPromo ? [{ texto: isService ? "Eliminar servicio" : "Eliminar producto", accion: onDelete }] : []),
  ];
  const title = soloPromo ? detalle!.titulo : `${mode === "edit" ? "Editar" : "Nuevo"} ${isService ? "servicio" : "producto"}`;
  // Precio en efectivo: campo manual, sin %. Vacío = sin precio en efectivo
  // distinto (se usa el precio de lista tal cual en toda la app) — por eso
  // el placeholder muestra el precio de lista en vez de "0", como pista de
  // qué se está usando mientras el campo esté sin cargar.
  const cashPriceField = (
    <Campo label="Precio en efectivo">
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-white/60">
          $
        </span>
        <input
          type="text"
          inputMode="numeric"
          value={formatThousands(form.cashPriceInput)}
          onChange={(e) =>
            setForm({
              ...form,
              cashPriceInput: clampAmount(e.target.value.replace(/\D/g, ""), Number(form.price) || 0),
            })
          }
          className={cn(campoCls, "pl-7")}
          placeholder={formatThousands(form.price) || "0"}
        />
      </div>
    </Campo>
  );
  const availableCatalogCategories = Array.from(
    new Set([...(form.category ? [form.category] : []), ...catalogCategories]),
  );
  function handleCreateCategory() {
    const clean = newCategoryName.trim();
    if (!clean) return;
    const exists = availableCatalogCategories.some(
      (c) => c.toLowerCase() === clean.toLowerCase(),
    );
    if (exists) return toast.error("Ya existe una categoría con ese nombre");
    const created = onCreateCategory?.(clean) ?? true;
    if (!created) return;
    setForm({ ...form, category: clean });
    setCreatingCategory(false);
    setNewCategoryName("");
  }
  const categoryField = creatingCategory ? (
    <div className="space-y-2">
      <input
        autoFocus
        value={newCategoryName}
        onChange={(e) => setNewCategoryName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleCreateCategory();
          }
          if (e.key === "Escape") {
            setCreatingCategory(false);
            setNewCategoryName("");
          }
        }}
        placeholder="Nombre de la categoría"
        maxLength={MAX_CATEGORY_NAME_LENGTH}
        className={campoCls}
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setCreatingCategory(false);
            setNewCategoryName("");
          }}
          className="pr-opcion rounded-full px-4 py-2 text-sm font-semibold"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleCreateCategory}
          className="pr-guardar flex-1 rounded-full px-3 py-2 text-sm font-bold"
        >
          Guardar categoría
        </button>
      </div>
    </div>
  ) : (
    <CategoriaPicker
      valor={form.category}
      categorias={catalogCategories}
      onPick={(c) => setForm({ ...form, category: c })}
      onCreate={() => {
        setNewCategoryName("");
        setCreatingCategory(true);
      }}
      onRename={onRenameCategory}
      onDelete={onDeleteCategory}
    />
  );

  if (typeof document === "undefined") return null;

  return createPortal(
    // Portal a document.body: esta pantalla vive dentro del <div
    // className="relative z-10"> de AppShell, que crea su propio contexto
    // de apilamiento — pierde contra el header/bottom-nav de AppSidebar
    // (z-40, sticky/fixed, hermanos de <main> a nivel raíz). Mismo fix que
    // "Agregar profesional" (commit a084001). padding-bottom reserva el
    // alto real del nav inferior (3.5rem + safe-area en mobile).
    <div className="fixed inset-0 z-[9999] flex items-start justify-center overflow-hidden bg-black/85 p-3 pt-[calc(16px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4 [overscroll-behavior:contain]">
      <div
        className={cn(
          "cj-hoja pr-editor relative flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl shadow-2xl",
          soloPromo && "promo-editor",
          // Servicio: alto fijo, así el botón de abajo no sube al cambiar de pestaña.
          isService && !soloPromo
            ? "h-[calc(100dvh-16px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] lg:h-[calc(100dvh-16px-env(safe-area-inset-top,0px)-1rem)]"
            : "max-h-[calc(100dvh-16px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] lg:max-h-[calc(100dvh-16px-env(safe-area-inset-top,0px)-1rem)]",
        )}
      >
        <div className="flex shrink-0 items-center gap-1 px-4 pb-2 pt-3">
          {detalle ? (
            <button type="button" onClick={detalle.volver} aria-label="Volver a las promociones" className="cj-violeta -ml-2.5 grid h-11 w-10 shrink-0 touch-manipulation place-items-center rounded-full">
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : null}
          <h3 className="cj-texto min-w-0 flex-1 truncate text-lg font-bold">{title}</h3>
          {opciones.length > 0 ? (
            <div className="relative">
              <button type="button" aria-label="Más opciones" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} className="cj-suave grid h-11 w-10 place-items-center rounded-full">
                <MoreVertical className="h-5 w-5" />
              </button>
              {menu ? (
                <>
                  <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
                  <div role="menu" className="cj-menu absolute right-0 top-11 z-20 w-max min-w-48 rounded-2xl p-1.5 shadow-xl">
                    {opciones.map((o) => (
                      <button key={o.texto} type="button" role="menuitem" disabled={saving} onClick={() => { setMenu(false); o.accion(); }} className="cj-rojo flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold">
                        <Trash2 className="h-4 w-4" /> {o.texto}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
          <button type="button" onClick={handleClose} aria-label="Cerrar" className="cj-suave relative -mr-2 grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full">
            <X className="h-6 w-6" />
          </button>
        </div>

        {isService && !soloPromo ? (
          <div className="cj-menu mx-3 mb-1 grid shrink-0 grid-cols-3 gap-1 rounded-2xl p-1">
            {(
              [
                ["datos", "Datos", Scissors],
                ["profesionales", "Equipo", Users],
                ["promo", "Promos", Tag],
              ] as const
            ).map(([id, label, TabIcon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => {
                  if (!esNuevo && id !== tab && (tab === "datos" ? datosDirty : tabApi?.dirty)) return toast.error("Guardá los cambios de esta pestaña antes de cambiar");
                  setTab(id);
                  if (id !== "datos") setVisitadas((v) => (v.includes(id) ? v : [...v, id]));
                  scrollRef.current?.scrollTo(0, 0);
                }}
                className="cj-chip flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 !rounded-xl !p-0 !text-xs"
              >
                <TabIcon className="h-4 w-4 shrink-0" />
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div
          ref={scrollRef}
          // Truco para iPhone: si el dedo arranca con la lista pegada arriba o abajo, se corre 1 px para que el
          // gesto no pase a la pantalla de atrás (bloqueada) y la lista se quede sin responder.
          onTouchStart={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop <= 0) el.scrollTop = 1;
            else if (el.scrollTop + el.clientHeight >= el.scrollHeight) el.scrollTop = el.scrollHeight - el.clientHeight - 1;
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-2 space-y-3 [-webkit-overflow-scrolling:touch]"
        >
          {isService
            ? (["profesionales", "promo"] as const)
                .filter((id) => (esNuevo ? visitadas.includes(id) : tab === id))
                .map((id) => {
                  const servicio = serviceId ?? idNuevo;
                  if (!servicio) return null;
                  return (
                    <div key={id} className={tab === id ? "" : "hidden"}>
                      {id === "profesionales" ? (
                        <ServiceProfessionalsTab
                          serviceId={servicio}
                          listPrice={Number(form.price) || 0}
                          cashPrice={Number(form.cashPriceInput) || 0}
                          comisionNueva={{ mode: form.commissionMode, value: form.commissionValue }}
                          onRegister={registrar.profesionales}
                        />
                      ) : (
                        <ServicePromoTab serviceId={servicio} serviceName={form.name} listPrice={Number(form.price) || 0} onRegister={registrar.promo} />
                      )}
                    </div>
                  );
                })
            : null}
          {isService && tab !== "datos" && !esNuevo ? null : isService ? (
            <div className={cn("cj-tarjeta px-3.5", tab !== "datos" && "hidden")}>
              <Bloque titulo="Información principal">
                <div className="space-y-3">
                  <Campo label="Nombre del servicio">
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className={campoCls}
                      placeholder="Corte + Barba"
                      maxLength={MAX_ITEM_NAME_LENGTH}
                    />
                  </Campo>
                  <Campo label="Categoría">{categoryField}</Campo>
                  <Campo label="Duración">
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        value={form.duration}
                        onChange={(e) => setForm({ ...form, duration: e.target.value })}
                        className={cn(campoCls, "pr-14")}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-base cj-suave">
                        min
                      </span>
                    </div>
                  </Campo>
                </div>
              </Bloque>

              <Bloque titulo="Días disponibles">
                {serviceId ?? idNuevo ? <ServiceDaysField serviceId={(serviceId ?? idNuevo)!} onRegister={registrar.dias} /> : null}
              </Bloque>

              <Bloque titulo="Precios">
                <div className="space-y-3">
                  <Campo label="Precio de lista">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base cj-suave">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatThousands(form.price)}
                        onChange={(e) =>
                          setForm({ ...form, price: e.target.value.replace(/\D/g, "") })
                        }
                        className={cn(campoCls, "pl-7")}
                        placeholder="0"
                      />
                    </div>
                  </Campo>
                  {cashPriceField}
                </div>
              </Bloque>

              <Bloque titulo="Comisión">
                <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                  <SelectClippr
                    opciones={[
                      { id: "percent", label: "%" },
                      { id: "fixed", label: "$ fijo" },
                    ]}
                    valor={form.commissionMode}
                    onChange={(v) => setForm({ ...form, commissionMode: v === "fixed" ? "fixed" : "percent" })}
                  />
                  <input
                    inputMode="decimal"
                    value={form.commissionMode === "fixed" && /^\d+$/.test(form.commissionValue) ? formatThousands(form.commissionValue) : form.commissionValue}
                    onChange={(e) => setForm({ ...form, commissionValue: e.target.value.replace(form.commissionMode === "fixed" ? /\D/g : /[^\d.,]/g, "") })}
                    placeholder="Ej: 50"
                    className={campoCls}
                  />
                </div>
                {(() => {
                  const lista = Number(form.price) || 0;
                  const efectivo = Number(form.cashPriceInput) > 0 ? Number(form.cashPriceInput) : lista;
                  const nc = Number(form.noComisionable) || 0;
                  const activo = form.noComisionable !== "";
                  const pct = form.commissionMode === "percent" ? numeroComision(form.commissionValue) : 0;
                  const base = Math.max(0, efectivo - nc);
                  const comision = Math.round((base * pct) / 100);
                  const $ = (n: number) => "$" + Math.round(n).toLocaleString("es-AR");
                  return (
                    <div className="mt-3 border-t border-white/[0.06] pt-3">
                      <label className="flex cursor-pointer items-center justify-between gap-4">
                        <div className="cj-texto text-base font-semibold">Importe no comisionable</div>
                        <Toggle on={activo} onChange={(v) => setForm({ ...form, noComisionable: v ? "0" : "" })} />
                      </label>
                      {activo && (
                        <div className="mt-3 space-y-2.5">
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base cj-suave">$</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={nc > 0 ? formatThousands(form.noComisionable) : ""}
                              onChange={(e) => setForm({ ...form, noComisionable: e.target.value.replace(/\D/g, "") || "0" })}
                              className={cn(campoCls, "pl-7")}
                              placeholder="0"
                            />
                          </div>
                          <p className="text-[13px] leading-snug cj-suave">
                            Importe que se excluye del cálculo de la comisión de todos los profesionales. Ej.: para cubrir una bebida de cortesía.
                          </p>
                          <div className="space-y-1 rounded-xl bg-white/[0.04] px-3 py-2.5 text-[13px]">
                            {[
                              ["Precio de lista", $(lista)],
                              ["Precio en efectivo", $(efectivo)],
                              ["Importe no comisionable", "− " + $(nc)],
                              ["Base de comisión", $(base)],
                            ].map(([k, v]) => (
                              <div key={k} className="flex justify-between cj-suave"><span>{k}</span><span className="tabular-nums">{v}</span></div>
                            ))}
                            <div className="flex justify-between border-t border-white/[0.06] pt-1.5 font-semibold cj-texto">
                              <span>{pct > 0 ? `Comisión (${pct}%)` : "Comisión"}</span>
                              <span className="tabular-nums">{pct > 0 ? $(comision) : "—"}</span>
                            </div>
                          </div>
                          {form.commissionMode === "fixed" && form.commissionValue.trim() && (
                            <p className="text-[12px] cj-suave">Las comisiones de monto fijo no se ven afectadas.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </Bloque>

              <Bloque titulo="Imagen del servicio">
                <ImagenCampo
                  image={form.image}
                  position={form.imagePosition}
                  alt={form.name || "Servicio"}
                  uploading={uploadingImg}
                  onFile={async (file) => {
                    if (!file || !onUploadImage) return;
                    setUploadingImg(true);
                    const url = await onUploadImage(file);
                    setUploadingImg(false);
                    if (url) setForm({ ...form, image: url, imagePosition: "50% 50%" });
                  }}
                  onRemove={() => setForm({ ...form, image: "", imagePosition: "50% 50%" })}
                  onPosition={(imagePosition) => setForm({ ...form, imagePosition })}
                />
              </Bloque>

              <Bloque titulo="Reserva online">
                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div className="cj-texto text-base font-semibold">Se puede reservar online</div>
                  <Toggle
                    on={form.reservable}
                    onChange={(v) => setForm({ ...form, reservable: v })}
                  />
                </label>
              </Bloque>

              <Bloque titulo="Descripción">
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={cn(campoCls, "h-auto min-h-[96px] resize-y py-3")}
                  placeholder="Detalles del servicio (opcional)"
                />
              </Bloque>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Información principal">
                <div className="space-y-3">
                  <Campo label="Nombre del producto">
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className={campoCls}
                      placeholder="Nombre del producto"
                      maxLength={MAX_ITEM_NAME_LENGTH}
                    />
                  </Campo>
                  <Campo label="Categoría">{categoryField}</Campo>
                </div>
              </Bloque>
              </div>
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Precios">
                <div className="space-y-3">
                  <Campo label="Precio de lista">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base cj-suave">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatThousands(form.price)}
                        onChange={(e) =>
                          setForm({ ...form, price: e.target.value.replace(/\D/g, "") })
                        }
                        className={cn(campoCls, "pl-7")}
                        placeholder="0"
                      />
                    </div>
                  </Campo>
                  {cashPriceField}
                  <Campo label="Precio para colaboradores">
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base cj-suave">
                    $
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatThousands(form.staffFixedPrice)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        staffFixedPrice: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    className={cn(campoCls, "pl-7")}
                    placeholder="Sin precio especial"
                  />
                </div>
                  </Campo>
                </div>
              </Bloque>
              </div>
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Comisiones">
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <div className="cj-texto text-base font-semibold">Genera comisión</div>
                  <Toggle
                    on={form.commissionOn}
                    onChange={(v) => setForm({ ...form, commissionOn: v, commissionValue: v ? form.commissionValue : "" })}
                  />
                </label>
                {form.commissionOn && (
                  <div className="mt-3 grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                    <SelectClippr
                      opciones={[
                        { id: "percent", label: "%" },
                        { id: "fixed", label: "$ fijo" },
                      ]}
                      valor={form.commissionMode}
                      onChange={(v) => setForm({ ...form, commissionMode: v === "fixed" ? "fixed" : "percent" })}
                    />
                    <input
                      inputMode="decimal"
                      value={form.commissionMode === "fixed" && /^\d+$/.test(form.commissionValue) ? formatThousands(form.commissionValue) : form.commissionValue}
                      onChange={(e) => setForm({ ...form, commissionValue: e.target.value.replace(form.commissionMode === "fixed" ? /\D/g : /[^\d.,]/g, "") })}
                      placeholder="Ej: 10"
                      className={campoCls}
                    />
                  </div>
                )}
              </Bloque>
              </div>
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Imagen del producto">
                <ImagenCampo
                  image={form.image}
                  position={form.imagePosition}
                  alt={form.name || "Producto"}
                  uploading={uploadingImg}
                  onFile={async (file) => {
                    if (!file || !onUploadImage) return;
                    setUploadingImg(true);
                    const url = await onUploadImage(file);
                    setUploadingImg(false);
                    if (url) setForm({ ...form, image: url, imagePosition: "50% 50%" });
                  }}
                  onRemove={() => setForm({ ...form, image: "", imagePosition: "50% 50%" })}
                  onPosition={(imagePosition) => setForm({ ...form, imagePosition })}
                />
              </Bloque>
              </div>
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Stock">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="cj-suave mb-1 text-sm font-semibold">Actual</div>
                    <input
                      type="number"
                      value={form.stock}
                      onChange={(e) => setForm({ ...form, stock: e.target.value })}
                      className={campoCls}
                    />
                  </div>
                  <div>
                    <div className="cj-amarillo mb-1 text-sm font-semibold">Aviso</div>
                    <input
                      type="number"
                      value={form.warnStock}
                      onChange={(e) => setForm({ ...form, warnStock: e.target.value })}
                      className={cn(campoCls, "ring-1 ring-amber-400/20 focus:ring-amber-400/40")}
                    />
                  </div>
                  <div>
                    <div className="cj-rojo mb-1 text-sm font-semibold">Crítico</div>
                    <input
                      type="number"
                      value={form.criticalStock}
                      onChange={(e) => setForm({ ...form, criticalStock: e.target.value })}
                      className={cn(campoCls, "ring-1 ring-red-500/20 focus:ring-red-500/40")}
                    />
                  </div>
                </div>
              </Bloque>
              </div>
              <div className="cj-tarjeta px-3.5">
              <Bloque titulo="Productos destacados en reservas">
                <div className="space-y-4">
                  {(() => {
                    const featuredTotal = featuredOthers + (form.bookingShow ? 1 : 0);
                    const limitReached = !form.bookingShow && featuredOthers >= 3;
                    return (
                      <>
                        <label className="flex cursor-pointer items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="cj-texto text-base font-semibold">Destacar en reservas</div>
                            <div className="cj-suave text-sm">Recomendá este producto a tus clientes antes de que confirmen su turno</div>
                          </div>
                          <Toggle
                            on={form.bookingShow}
                            onChange={(v) => {
                              if (v && limitReached) return;
                              setForm({ ...form, bookingShow: v });
                            }}
                          />
                        </label>
                        {limitReached ? (
                          <p className="cj-amarillo text-sm font-semibold">Tenés 3 de 3 productos destacados. Desactivá uno para destacar otro</p>
                        ) : (
                          <p className="cj-suave text-sm">Destacados: {featuredTotal} de 3</p>
                        )}
                      </>
                    );
                  })()}
                  <div className={cn("space-y-3 cj-linea border-t pt-3.5 transition-opacity", !form.bookingShow && "pointer-events-none opacity-40")}>
                    <Campo label="Oferta %">
                      <input
                        type="number"
                        min={0}
                        max={90}
                        disabled={!form.bookingShow}
                        value={form.bookingOffer === "none" || form.bookingOffer === "special" ? "" : form.bookingOffer}
                        onChange={(e) => setForm({ ...form, bookingOffer: e.target.value.trim() ? e.target.value : "none" })}
                        className={campoCls}
                        placeholder="Ej: 20"
                      />
                    </Campo>
                    <Campo label={`Descripción corta (${form.miniDesc.length}/${MAX_DESCRIPCION_PRODUCTO})`}>
                      <input
                        value={form.miniDesc}
                        disabled={!form.bookingShow}
                        onChange={(e) => setForm({ ...form, miniDesc: e.target.value })}
                        className={campoCls}
                        maxLength={MAX_DESCRIPCION_PRODUCTO}
                        placeholder="Ej: Fijación fuerte, acabado mate"
                      />
                    </Campo>
                  </div>
                </div>
              </Bloque>
              </div>
            </div>
          )}
        </div>

        <div className="cj-linea shrink-0 border-t px-3 pb-2 pt-2.5">
          <button
            type="button"
            onClick={guardar}
            disabled={activeSaving || !(esNuevo ? form.name.trim() : activeDirty) || (!onTab && !form.name.trim())}
            className="pr-guardar h-12 w-full rounded-full text-base font-bold transition active:scale-[0.99] disabled:opacity-40"
          >
            {activeSaving ? "Guardando…" : !isService && mode === "new" ? "Crear producto" : "Guardar cambios"}
          </button>
        </div>
      </div>
      {confirmExit && (
        <div className="fixed inset-0 z-[10050] grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-[28px] border border-white/10 bg-[#0d0b14] p-6 shadow-2xl">
            <div className="text-lg font-semibold text-white">¿Salir sin guardar?</div>
            <p className="mt-2 text-base text-white/70">Los cambios que hiciste se van a perder.</p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                onClick={() => setConfirmExit(false)}
                className="pr-guardar h-12 rounded-full text-base font-semibold"
              >
                Seguir editando
              </button>
              <button
                onClick={() => {
                  setConfirmExit(false);
                  onClose();
                }}
                className="h-12 rounded-full bg-white/[0.06] text-base font-semibold text-red-300 ring-1 ring-white/10"
              >
                Salir sin guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

function PriceCatalogSection({ kind }: { kind: "servicios" | "catalogo" }) {
  const isService = kind === "servicios";
  const { businessId, activeBranchId, branches } = useAuth();
  // Una sucursal secundaria arranca sin categorías de catálogo (no hereda Productos / Bebidas / Indumentaria).
  const esSecundaria = !!sucursalSecundaria(branches, activeBranchId);
  // Sucursal de la que se cargaron los ítems y su configuración (undefined = todavía cargando). Al guardar se exige que
  // sea la misma que la que se ve ahora: si se cambió de sucursal en el medio, no se escribe nada (antes podía
  // guardarse en una sucursal la configuración cargada de otra y borrar comisiones, fotos y visibilidad).
  const sucursalCargadaRef = useRef<string | null | undefined>(undefined);
  const sucursalVistaRef = useRef<string | null>(null);
  sucursalVistaRef.current = sucursalSecundaria(branches, activeBranchId);
  // true solo si lo que está en pantalla se cargó de la sucursal elegida ahora (si no, no se guarda nada).
  const cargaVigente = () => {
    const c = sucursalCargadaRef.current;
    return c !== undefined && c === sucursalVistaRef.current && c === sucursalSecundariaActiva();
  };
  // Lectura para guardar: siempre de la sucursal de la que se cargó la pantalla (así, aunque se cambie de sucursal
  // en medio del guardado, se escribe solo en esa).
  const leerCargada = (id: string) =>
    leerConfig(id, sucursalCargadaRef.current ?? null).then((r) => ({ data: { schedule: r.schedule }, error: r.error }));
  const catalogoBase = React.useMemo(() => (esSecundaria ? [] : defaultCatalogCategories), [esSecundaria]);
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [serviceReservableMap, setServiceReservableMap] = useState<
    Record<string, boolean>
  >({});
  // Reservas online del catálogo: { [productId]: { show, offer, miniDesc } }
  const [bookingConfig, setBookingConfig] = useState<
    Record<string, { show: boolean; offer: string; miniDesc?: string }>
  >({});
  // Imagen general por item (servicios y productos): { [id]: url }
  const [imageMap, setImageMap] = useState<Record<string, string>>({});
  // Posición del recorte de cada imagen: { [id]: "50% 50%" }
  const [imagePositionMap, setImagePositionMap] = useState<Record<string, string>>({});
  // Descripción de cada servicio (se guarda en business_settings.schedule._serviceDescriptions).
  const [descriptionMap, setDescriptionMap] = useState<Record<string, string>>({});
  // Comisión de cada servicio (se guarda en _employeeCommissions["*"], ver SERVICE_COMMISSION_KEY).
  const [serviceCommissionMap, setServiceCommissionMap] = useState<Record<string, { mode: "percent" | "fixed"; value: string; noComisionable?: number }>>({});
  // `ready` se setea UNA sola vez, con el primer (y único) fetch combinado de
  // items + categorías. A diferencia del esquema anterior (loading +
  // categoriesLoading + initialCategoryReady derivados en cada render), acá
  // nunca vuelve a false: un refresh en segundo plano (realtime, evento de
  // guardado, etc.) actualiza los datos in-place sin volver a tapar el panel
  // con el loader, que es lo que producía el "doble render" visible.
  // Servicio destacado de la página pública (uno solo): se marca desde la lista.
  const [featuredId, setFeaturedId] = useState<string | null>(null);
  const [promoIds, setPromoIds] = useState<string[]>([]);
  // Fila con el menú de opciones abierto.
  const [menuFila, setMenuFila] = useState<string | null>(null);
  const [huecoTitulo, setHuecoTitulo] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHuecoTitulo(document.getElementById("ajuste-accion"));
  }, []);
  // Momento en que se apoyó el dedo sobre una tarjeta: distingue un toque de "mantener apretado".
  const inicioToque = useRef(0);
  useEffect(() => {
    if (!isService || !businessId) return;
    let cancelled = false;
    void leerCargada(businessId!)
      .then(({ data }) => {
        if (cancelled) return;
        const sch = (data?.schedule ?? {}) as Record<string, any>;
        const id = sch._branding?.featured_service_id;
        setFeaturedId(typeof id === "string" ? id : null);
        const promos = sch._branding?.promo_service_ids;
        setPromoIds(Array.isArray(promos) ? promos.filter((x: unknown): x is string => typeof x === "string") : []);
      });
    return () => {
      cancelled = true;
    };
  }, [isService, businessId]);
  async function toggleFeatured(row: PriceRow) {
    if (!businessId || !cargaVigente()) return;
    const next = featuredId === row.id ? null : row.id;
    const before = featuredId;
    setFeaturedId(next);
    // Se relee antes de guardar para no pisar colores, anuncio ni el resto del branding.
    const { data } = await leerCargada(businessId!);
    const schedule = ((data?.schedule ?? {}) as Record<string, any>) || {};
    const branding = (schedule._branding && typeof schedule._branding === "object" ? schedule._branding : {}) as Record<string, unknown>;
    const { error } = await guardarConfigActual(businessId!, { ...schedule, _branding: { ...branding, featured_service_id: next, featured_service_desc: next ? (branding.featured_service_desc ?? "") : "" } });
    if (error) {
      setFeaturedId(before);
      return toast.error("No se pudo marcar el servicio destacado");
    }
    toast.success(next ? `"${row.name}" es ahora el servicio destacado` : "Servicio destacado quitado");
  }
  // Distintivo "Promo" en la página pública: se puede marcar en varios servicios.
  async function togglePromo(row: PriceRow) {
    if (!businessId || !cargaVigente()) return;
    // Se marca al instante en pantalla; si el guardado falla, se vuelve al estado anterior.
    const before = promoIds;
    const on = before.includes(row.id);
    setPromoIds(on ? before.filter((x) => x !== row.id) : [...before, row.id]);
    const { data } = await leerCargada(businessId!);
    const schedule = ((data?.schedule ?? {}) as Record<string, any>) || {};
    const branding = (schedule._branding && typeof schedule._branding === "object" ? schedule._branding : {}) as Record<string, any>;
    const current: string[] = Array.isArray(branding.promo_service_ids) ? branding.promo_service_ids.filter((x: unknown): x is string => typeof x === "string") : [];
    const next = on ? current.filter((x) => x !== row.id) : current.includes(row.id) ? current : [...current, row.id];
    const { error } = await guardarConfigActual(businessId!, { ...schedule, _branding: { ...branding, promo_service_ids: next } });
    if (error) {
      setPromoIds(before);
      return toast.error("No se pudo marcar la promo");
    }
    setPromoIds(next);
    toast.success(on ? "Promo quitada" : `"${row.name}" ahora tiene el distintivo Promo`);
  }
  const [ready, setReady] = useState(false);
  const activeCatStorageKey = React.useMemo(
    () => `clippr:${businessId ?? "local"}:${isService ? "servicios" : "catalogo"}:active-category`,
    [businessId, isService],
  );
  const [cat, setCat] = useState<string>(() => {
    if (typeof window === "undefined") return isService ? "" : "Productos";
    return window.localStorage.getItem(activeCatStorageKey) || (isService ? "" : "Productos");
  });
  const [editing, setEditing] = useState<PriceRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<PriceForm>(
    emptyPriceForm(isService ? "Servicios" : "Productos", isService),
  );
  const [confirmDelItem, setConfirmDelItem] = useState<PriceRow | null>(null);
  // Pending changes — written to Supabase only when global Save is pressed
  type PendingItem = {
    tempId: string;
    payload: Record<string, unknown>;
    isNew: boolean;
  };
  const [pendingItems, setPendingItems] = useState<PendingItem[]>([]);
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(new Set());
  useUnsavedGuard(pendingItems.length > 0 || pendingDeletes.size > 0);
  // Todo se guarda solo un instante después de cambiarlo. El botón "Guardar cambios"
  // solo aparece si algo sigue sin guardarse pasados unos segundos (por ejemplo, sin conexión).
  const hasPending = pendingItems.length > 0 || pendingDeletes.size > 0;
  const [saveStalled, setSaveStalled] = useState(false);
  useEffect(() => {
    if (!hasPending) {
      setSaveStalled(false);
      return;
    }
    const t = window.setTimeout(() => setSaveStalled(true), 5000);
    return () => window.clearTimeout(t);
  }, [hasPending, pendingItems, pendingDeletes]);
  const [confirmDelCat, setConfirmDelCat] = useState<string | null>(null);
  const [customCatalogCategories, setCustomCatalogCategories] = useState<
    string[]
  >(defaultCatalogCategories);
  const [customServiceCategories, setCustomServiceCategories] = useState<
    string[]
  >(defaultServiceCategories);
  // Orden manual (drag&drop) de ítems dentro de cada categoría: { [categoria]: [ids] }.
  const [itemOrderMap, setItemOrderMap] = useState<Record<string, string[]>>({});

  // Carga inicial: items (price_catalog) + categorías/config (business_settings)
  // en paralelo con Promise.all, y UN SOLO commit de estado al final con todo
  // ya resuelto (incluida la categoría activa). Antes esto eran dos efectos
  // independientes que terminaban en momentos distintos, cada uno con su
  // propio setState — eso es lo que producía el segundo render/"recarga"
  // visible del panel inferior.
  useEffect(() => {
    let cancelled = false;

    if (!businessId) {
      setReady(true);
      return;
    }

    (async () => {
      let initialCatalogQuery = supabase
        .from("price_catalog")
        .select(
          "id,name,price,duration_min,category,active,stock,stock_min,stock_critical,cash_discount,staff_price_mode,staff_discount_percent,staff_fixed_price",
        )
        .eq("business_id", businessId)
        .is("deleted_at", null);
      if (activeBranchId) initialCatalogQuery = initialCatalogQuery.eq("branch_id", activeBranchId);

      // La configuración se lee de la MISMA sucursal que los ítems (no de la que esté elegida en otro momento).
      const sucursalDeCarga = sucursalSecundaria(branches, activeBranchId);
      sucursalCargadaRef.current = undefined;
      const [catalogRes, settingsRes] = await Promise.all([
        initialCatalogQuery.order("category").order("name"),
        leerConfig(businessId!, sucursalDeCarga).then((r) => ({ data: { schedule: r.schedule }, error: r.error })),
      ]);

      if (cancelled) return;
      if (settingsRes.error) {
        toast.error("No se pudo leer la configuración: " + settingsRes.error.message);
        return;
      }

      if (catalogRes.error) toast.error("Error: " + catalogRes.error.message);
      const rawFetchedRows = (catalogRes.data ?? []) as PriceRow[];

      const schedule = (settingsRes.data?.schedule ?? {}) as Record<string, unknown>;
      const cats = (schedule._categories ?? {}) as Record<string, unknown>;
      const visibility = getPublicVisibility(schedule);
      const itemOrder = (schedule._itemOrder ?? {}) as Record<string, unknown>;
      const nextItemOrderMap = ((itemOrder[isService ? "service" : "catalog"] ?? {}) as Record<
        string,
        string[]
      >);
      const fetchedRows = applyItemOrder(
        rawFetchedRows,
        nextItemOrderMap,
        isService ? "Servicios" : "Productos",
      );

      let nextServiceReservable = serviceReservableMap;
      let nextServiceCats = customServiceCategories;
      if (isService) {
        nextServiceReservable = normalizePublicBooleanMap(
          visibility.services ?? schedule._serviceReservable,
        );
        if (Array.isArray(cats.service))
          nextServiceCats = cats.service as string[];
      }

      // Lo guardado en esta sucursal; si no hay nada, lo de base (nunca lo de la sucursal anterior).
      let nextCatalogCats = catalogoBase;
      if (!isService && Array.isArray(cats.catalog))
        nextCatalogCats = cats.catalog as string[];

      const imgs = (schedule._catalogImages ?? {}) as Record<string, unknown>;
      const imgMap: Record<string, string> = {};
      for (const [pid, url] of Object.entries(imgs)) {
        if (pid.trim() && typeof url === "string" && url) imgMap[pid] = url;
      }
      const positions = (schedule._catalogImagePositions ?? {}) as Record<string, unknown>;
      const posMap: Record<string, string> = {};
      for (const [pid, value] of Object.entries(positions)) {
        if (pid.trim() && typeof value === "string" && value.trim()) posMap[pid] = value;
      }

      const descs = (schedule._serviceDescriptions ?? {}) as Record<string, unknown>;
      const descMapLoaded: Record<string, string> = {};
      for (const [pid, value] of Object.entries(descs)) {
        if (pid.trim() && typeof value === "string" && value.trim()) descMapLoaded[pid] = value;
      }

      const commStar = ((schedule._employeeCommissions ?? {}) as Record<string, any>)[SERVICE_COMMISSION_KEY] ?? {};
      const commLoaded: Record<string, { mode: "percent" | "fixed"; value: string; noComisionable?: number }> = {};
      for (const [pid, c] of Object.entries(commStar as Record<string, any>)) {
        const nc = Number(c?.noComisionable ?? 0);
        if (pid.trim() && c && c.enabled !== false && (String(c.value ?? "").trim() !== "" || nc > 0))
          commLoaded[pid] = { mode: c.mode === "fixed" ? "fixed" : "percent", value: String(c.value ?? ""), ...(nc > 0 ? { noComisionable: nc } : {}) };
      }

      let nextBookingConfig = bookingConfig;
      if (!isService) {
        const bp = (schedule._bookingProducts ?? {}) as Record<string, unknown>;
        const cfg = (bp.config ?? {}) as Record<string, unknown>;
        const normalized: Record<
          string,
          { show: boolean; offer: string; miniDesc?: string }
        > = {};
        for (const [pid, value] of Object.entries(cfg)) {
          if (!pid.trim()) continue;
          const v = (value ?? {}) as Record<string, unknown>;
          normalized[pid] = {
            show: v.show === true,
            offer: typeof v.offer === "string" ? v.offer : "none",
            miniDesc: typeof v.miniDesc === "string" ? v.miniDesc : "",
          };
        }
        nextBookingConfig = normalized;
      }

      // Resolver la categoría activa con los datos YA frescos (no con el
      // estado — todavía viejo — del render anterior).
      const visibleForCats = fetchedRows.filter((row) => {
        const category = (row.category || "Productos").toLowerCase();
        if (isService) return row.duration_min != null;
        return row.duration_min == null && !category.includes("servicio");
      });
      const resolvedCategories = isService
        ? Array.from(
            new Set([
              ...nextServiceCats,
              ...visibleForCats.map((r) => r.category || "Servicios"),
            ]),
          )
        : Array.from(
            new Set([
              ...nextCatalogCats,
              ...visibleForCats.map((r) => r.category || "Productos"),
            ]),
          );
      const savedCat =
        typeof window !== "undefined"
          ? window.localStorage.getItem(activeCatStorageKey) || ""
          : "";
      const resolvedCat = savedCat === TODOS || resolvedCategories.includes(savedCat)
        ? savedCat
        : TODOS;

      // Un solo commit de estado (React los agrupa en un único render).
      sucursalCargadaRef.current = sucursalDeCarga;
      setRows(fetchedRows);
      if (isService) {
        setServiceReservableMap(nextServiceReservable);
        setCustomServiceCategories(nextServiceCats);
      } else {
        setCustomCatalogCategories(nextCatalogCats);
        setBookingConfig(nextBookingConfig);
      }
      setImageMap(imgMap);
      setImagePositionMap(posMap);
      setDescriptionMap(descMapLoaded);
      setServiceCommissionMap(commLoaded);
      setItemOrderMap(nextItemOrderMap);
      setCat(resolvedCat);
      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [businessId, isService, activeBranchId, esSecundaria]);

  // Save categories to Supabase (called by global save)
  const persistCategories = useCallback(async () => {
    if (!businessId || !cargaVigente()) return;
    const { data: existingRow } = await leerCargada(businessId!);
    const existingSchedule = (existingRow?.schedule ?? {}) as Record<
      string,
      unknown
    >;
    const existingCats = (existingSchedule._categories ?? {}) as Record<
      string,
      unknown
    >;
    // Sin categorías propias guardadas, las de fábrica son las que ya se muestran: no hace falta escribirlas.
    const deFabrica =
      !isService &&
      existingCats.catalog === undefined &&
      JSON.stringify(customCatalogCategories) === JSON.stringify(defaultCatalogCategories);
    if (deFabrica) return;
    const updatedCats = isService
      ? { ...existingCats, service: customServiceCategories }
      : { ...existingCats, catalog: customCatalogCategories };
    await guardarSiCambio(businessId!, existingSchedule, { ...existingSchedule, _categories: updatedCats });
  }, [businessId, isService, customServiceCategories, customCatalogCategories]);

  // Guarda el orden de categorías en el momento en que el usuario lo cambia.
  // Esto evita que, al salir y volver a Configuración, las pestañas se reordenen
  // por el orden alfabético de Supabase o por la primera categoría con ítems.
  const persistCategoryList = useCallback(
    async (next: string[], type: "catalog" | "service") => {
      if (!businessId || !cargaVigente()) return;
      const { data: existingRow } = await leerCargada(businessId!);
      const existingSchedule = (existingRow?.schedule ?? {}) as Record<string, unknown>;
      const existingCats = (existingSchedule._categories ?? {}) as Record<string, unknown>;
      const updatedCats =
        type === "service"
          ? { ...existingCats, service: next }
          : { ...existingCats, catalog: next };
      await guardarConfigActual(businessId!, { ...existingSchedule, _categories: updatedCats });
    },
    [businessId],
  );

  // Persistencia silenciosa e inmediata del orden de ítems dentro de una
  // categoría (drag&drop). Mismo criterio que persistCategoryList: se guarda
  // apenas el usuario suelta el ítem, sin esperar al Guardar global.
  const persistItemOrder = useCallback(
    async (category: string, orderedIds: string[]) => {
      if (!businessId || !cargaVigente()) return;
      const { data: existingRow } = await leerCargada(businessId!);
      const existingSchedule = (existingRow?.schedule ?? {}) as Record<string, unknown>;
      const existingOrder = (existingSchedule._itemOrder ?? {}) as Record<string, unknown>;
      const kind = isService ? "service" : "catalog";
      const existingKindOrder = (existingOrder[kind] ?? {}) as Record<string, unknown>;
      const updatedOrder = {
        ...existingOrder,
        [kind]: { ...existingKindOrder, [category]: orderedIds },
      };
      await guardarConfigActual(businessId!, { ...existingSchedule, _itemOrder: updatedOrder });
    },
    [businessId, isService],
  );

  const saveCategories = useCallback(
    (next: string[], type: "catalog" | "service") => {
      const clean = Array.from(
        new Set(next.map((c) => c.trim()).filter(Boolean)),
      );
      const normalized =
        clean.length > 0
          ? clean
          : type === "service"
            ? []
            : catalogoBase;

      if (type === "service") {
        setCustomServiceCategories(normalized);
      } else {
        setCustomCatalogCategories(normalized);
      }

      // Persistencia silenciosa e inmediata del orden de pestañas.
      void persistCategoryList(normalized, type);
    },
    [persistCategoryList, catalogoBase],
  );

  // Refresh silencioso de items (realtime, eventos de guardado, etc.).
  // A propósito NO toca `ready`: una vez que el panel se mostró la primera
  // vez, un refresh en segundo plano actualiza `rows` in-place sin volver a
  // tapar el panel con el loader.
  const load = useCallback(async () => {
    if (!businessId) return;
    let loadQuery = supabase
      .from("price_catalog")
      .select(
        "id,name,price,duration_min,category,active,stock,stock_min,stock_critical,cash_discount,staff_price_mode,staff_discount_percent,staff_fixed_price",
      )
      .eq("business_id", businessId)
      .is("deleted_at", null);
    if (activeBranchId) loadQuery = loadQuery.eq("branch_id", activeBranchId);
    const { data, error } = await loadQuery.order("category").order("name");
    if (error) return toast.error("Error: " + error.message);
    if (new URLSearchParams(window.location.search).get("debug") === "1") {
      console.warn(
        `[debug catalogo] load() trajo de Supabase @ ${new Date().toISOString()} (isService=${isService})`,
        (data ?? []).map((r: any) => ({
          id: r.id,
          name: r.name,
          stock: r.stock,
          stock_min: r.stock_min,
          stock_critical: r.stock_critical,
        })),
      );
    }
    setRows(
      applyItemOrder(
        (data ?? []) as PriceRow[],
        itemOrderRef.current,
        isService ? "Servicios" : "Productos",
      ),
    );
  }, [businessId, activeBranchId]);

  useEffect(() => {
    if (!businessId) return;

    const onCatalogStockSaved = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        { productId?: string; stock?: number } | undefined;

      if (detail?.productId && typeof detail.stock === "number") {
        setRows((prev) =>
          prev.map((row) =>
            row.id === detail.productId ? { ...row, stock: detail.stock } : row,
          ),
        );
        return;
      }

      load();
    };

    window.addEventListener("clippr:catalog-stock-saved", onCatalogStockSaved);

    const channel = supabase
      .channel(`settings_price_catalog_${businessId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "price_catalog",
          filter: `business_id=eq.${businessId}`,
        },
        () => load(),
      )
      .subscribe();

    return () => {
      window.removeEventListener(
        "clippr:catalog-stock-saved",
        onCatalogStockSaved,
      );
      supabase.removeChannel(channel);
    };
  }, [businessId, load]);

  // Global Save: persist pending + categories + show toast
  const persistCategoriesRef = useRef(persistCategories);
  useEffect(() => {
    persistCategoriesRef.current = persistCategories;
  }, [persistCategories]);
  const pendingItemsRef = useRef(pendingItems);
  const pendingDeletesRef = useRef(pendingDeletes);
  const serviceReservableMapRef = useRef(serviceReservableMap);
  const bookingConfigRef = useRef(bookingConfig);
  const rowsRef = useRef(rows);
  const imageMapRef = useRef(imageMap);
  const imagePositionMapRef = useRef(imagePositionMap);
  const descriptionMapRef = useRef(descriptionMap);
  const serviceCommissionMapRef = useRef(serviceCommissionMap);
  const itemOrderRef = useRef(itemOrderMap);
  useEffect(() => {
    bookingConfigRef.current = bookingConfig;
  }, [bookingConfig]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  useEffect(() => {
    imageMapRef.current = imageMap;
  }, [imageMap]);
  useEffect(() => {
    itemOrderRef.current = itemOrderMap;
  }, [itemOrderMap]);
  useEffect(() => {
    imagePositionMapRef.current = imagePositionMap;
  }, [imagePositionMap]);
  useEffect(() => {
    descriptionMapRef.current = descriptionMap;
  }, [descriptionMap]);
  useEffect(() => {
    serviceCommissionMapRef.current = serviceCommissionMap;
  }, [serviceCommissionMap]);
  useEffect(() => {
    pendingItemsRef.current = pendingItems;
  }, [pendingItems]);
  useEffect(() => {
    pendingDeletesRef.current = pendingDeletes;
  }, [pendingDeletes]);
  useEffect(() => {
    serviceReservableMapRef.current = serviceReservableMap;
  }, [serviceReservableMap]);

  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail ?? {};
      const section = detail?.section;
      const silent = detail?.silent === true;
      const mySection = isService ? "servicios" : "catalogo";
      if (!section || section === mySection) {
        // Solo se guarda sobre la sucursal de la que se cargó lo que está en pantalla.
        if (!cargaVigente()) {
          if (!silent) toast.error("Cambiaste de sucursal: volvé a abrir la sección para guardar.");
          return;
        }
        if (silent) reportSaveStatus("saving");
        const items = pendingItemsRef.current;
        const deletes = pendingDeletesRef.current;
        const errors: string[] = [];

        let nextServiceReservableMap = { ...serviceReservableMapRef.current };
        const nextBookingConfig = { ...bookingConfigRef.current };
        const nextImageMap = { ...imageMapRef.current };
        const nextImagePositionMap = { ...imagePositionMapRef.current };
        const nextDescriptionMap = { ...descriptionMapRef.current };
        const nextCommissionMap = { ...serviceCommissionMapRef.current };
        const tempIdToReal: Record<string, string> = {};

        // Flush deletes — baja lógica (deleted_at), nunca DELETE físico: ver
        // comentario en requestDeleteItem. active:false además hace que se
        // excluya automáticamente de toda consulta que ya filtraba por
        // "active" (Nueva venta, Dashboard, Advisor, Agenda, página pública),
        // sin tener que tocar cada una.
        for (const id of deletes) {
          const { error } = await supabase
            .from("price_catalog")
            .update({ deleted_at: new Date().toISOString(), active: false })
            .eq("id", id);
          if (error) errors.push(error.message);
          if (isService) delete nextServiceReservableMap[id];
          else delete nextBookingConfig[id];
          delete nextImageMap[id];
          delete nextImagePositionMap[id];
          delete nextDescriptionMap[id];
          delete nextCommissionMap[id];
        }

        // Flush upserts
        for (const { tempId, payload, isNew } of items) {
          if (isNew) {
            const { data: inserted, error } = await supabase
              .from("price_catalog")
              .insert(payload)
              .select("id")
              .single();
            if (error || !inserted) {
              errors.push(error?.message ?? "No se pudo crear el servicio");
            } else if (isService) {
              const realId = String(inserted.id);
              const reservable = nextServiceReservableMap[tempId] !== false;
              delete nextServiceReservableMap[tempId];
              nextServiceReservableMap[realId] = reservable;
              tempIdToReal[tempId] = realId;
              if (nextImageMap[tempId]) {
                nextImageMap[realId] = nextImageMap[tempId];
                delete nextImageMap[tempId];
              }
              if (nextImagePositionMap[tempId]) {
                nextImagePositionMap[realId] = nextImagePositionMap[tempId];
                delete nextImagePositionMap[tempId];
              }
              if (nextDescriptionMap[tempId]) {
                nextDescriptionMap[realId] = nextDescriptionMap[tempId];
                delete nextDescriptionMap[tempId];
              }
              if (nextCommissionMap[tempId]) {
                nextCommissionMap[realId] = nextCommissionMap[tempId];
                delete nextCommissionMap[tempId];
              }
            } else {
              const realId = String(inserted.id);
              tempIdToReal[tempId] = realId;
              if (nextBookingConfig[tempId]) {
                nextBookingConfig[realId] = nextBookingConfig[tempId];
                delete nextBookingConfig[tempId];
              }
              if (nextImageMap[tempId]) {
                nextImageMap[realId] = nextImageMap[tempId];
                delete nextImageMap[tempId];
              }
              if (nextImagePositionMap[tempId]) {
                nextImagePositionMap[realId] = nextImagePositionMap[tempId];
                delete nextImagePositionMap[tempId];
              }
            }
          } else {
            const debugOn = new URLSearchParams(window.location.search).get("debug") === "1";
            if (debugOn) {
              console.warn(
                `[debug catalogo] UPDATE a punto de enviarse @ ${new Date().toISOString()} — id=${tempId} payload=`,
                JSON.parse(JSON.stringify(payload)),
              );
            }
            // .select(...) para poder distinguir un guardado real de un
            // UPDATE que no matcheó ninguna fila (id vencido/incorrecto) —
            // sin esto, ese caso no devuelve error y el toast de éxito
            // aparece igual aunque nada se haya guardado de verdad. También
            // sirve de evidencia directa de lo que Supabase dice haber
            // guardado, sin depender de un fetch posterior.
            const { data: updated, error } = await supabase
              .from("price_catalog")
              .update(payload)
              .eq("id", tempId)
              .select("id,stock,stock_min,stock_critical");
            if (debugOn) {
              console.warn(
                `[debug catalogo] respuesta del UPDATE @ ${new Date().toISOString()} — id=${tempId}`,
                { data: updated, error },
              );
            }
            if (error) errors.push(error.message);
            else if (!updated || updated.length === 0) {
              errors.push(`No se encontró el ítem a actualizar (id ${tempId}).`);
            }
          }
        }

        // Imagen general por item: se guarda en schedule._catalogImages.
        // Cada instancia (servicios/productos) solo toca sus propios ids y
        // preserva los de la otra para evitar pisarse al guardar.
        const ownImageIds = () => {
          const ids = new Set<string>();
          for (const r of rowsRef.current) {
            const category = (
              r.category || (isService ? "Servicios" : "Productos")
            ).toLowerCase();
            const mine = isService
              ? r.duration_min != null
              : r.duration_min == null && !category.includes("servicio");
            if (mine) ids.add(tempIdToReal[r.id] ?? r.id);
          }
          for (const id of deletes) ids.add(id);
          return ids;
        };
        const mergeCatalogImages = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, string> => {
          const existing = (existingSchedule._catalogImages ?? {}) as Record<
            string,
            unknown
          >;
          const ids = ownImageIds();
          const merged: Record<string, string> = {};
          for (const [k, v] of Object.entries(existing)) {
            if (!ids.has(k) && typeof v === "string" && v) merged[k] = v;
          }
          for (const id of ids) {
            const url = nextImageMap[id];
            if (url) merged[id] = url;
          }
          return merged;
        };

        const mergeCatalogImagePositions = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, string> => {
          const existing = (existingSchedule._catalogImagePositions ?? {}) as Record<string, unknown>;
          const ids = ownImageIds();
          const merged: Record<string, string> = {};
          for (const [k, v] of Object.entries(existing)) {
            if (!ids.has(k) && typeof v === "string" && v.trim()) merged[k] = v;
          }
          for (const id of ids) {
            const position = nextImagePositionMap[id];
            const hasImage = Boolean(nextImageMap[id]);
            if (hasImage && position) merged[id] = position;
          }
          return merged;
        };

        const mergeServiceCommissions = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, unknown> => {
          const all = { ...((existingSchedule._employeeCommissions ?? {}) as Record<string, Record<string, unknown>>) };
          const star = { ...(all[SERVICE_COMMISSION_KEY] ?? {}) };
          for (const id of ownImageIds()) {
            const c = nextCommissionMap[id];
            const nc = Number(c?.noComisionable ?? 0);
            if (c && (c.value.trim() || nc > 0)) star[id] = { enabled: true, mode: c.mode, value: c.value.trim(), ...(nc > 0 ? { noComisionable: nc } : {}) };
            else delete star[id];
          }
          all[SERVICE_COMMISSION_KEY] = star;
          // Productos: la comisión del Catálogo rige para todos, así que se borran las propias de cada
          // profesional para ese producto (si no, una vieja taparía el valor nuevo).
          if (!isService) {
            const ids = ownImageIds();
            for (const emp of Object.keys(all)) {
              if (emp === SERVICE_COMMISSION_KEY) continue;
              const mine = { ...(all[emp] ?? {}) };
              let changed = false;
              for (const id of ids) {
                if (id in mine) {
                  delete mine[id];
                  changed = true;
                }
              }
              if (changed) all[emp] = mine;
            }
          }
          return all;
        };

        const mergeServiceDescriptions = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, string> => {
          const existing = (existingSchedule._serviceDescriptions ?? {}) as Record<string, unknown>;
          const ids = ownImageIds();
          const merged: Record<string, string> = {};
          for (const [k, v] of Object.entries(existing)) {
            if (!ids.has(k) && typeof v === "string" && v.trim()) merged[k] = v;
          }
          for (const id of ids) {
            const text = nextDescriptionMap[id];
            if (text && text.trim()) merged[id] = text;
          }
          return merged;
        };

        // Coordenadas de recorte explícitas (no solo el string CSS de object-position),
        // para que el recorte se pueda reconstruir con la geometría real de cada pantalla.
        const mergeCatalogImageOffsets = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, { image_offset_x: number; image_offset_y: number }> => {
          const existing = (existingSchedule._catalogImageOffsets ?? {}) as Record<string, unknown>;
          const ids = ownImageIds();
          const merged: Record<string, { image_offset_x: number; image_offset_y: number }> = {};
          for (const [k, v] of Object.entries(existing)) {
            if (ids.has(k)) continue;
            const entry = v as Record<string, unknown>;
            const ox = Number(entry?.image_offset_x);
            const oy = Number(entry?.image_offset_y);
            if (Number.isFinite(ox) && Number.isFinite(oy)) merged[k] = { image_offset_x: ox, image_offset_y: oy };
          }
          for (const id of ids) {
            const position = nextImagePositionMap[id];
            const hasImage = Boolean(nextImageMap[id]);
            if (!hasImage || !position) continue;
            const { x, y } = parseImagePosition(position);
            merged[id] = { image_offset_x: x / 100, image_offset_y: y / 100 };
          }
          return merged;
        };

        // Categoría por servicio, espejada en business_settings.schedule para
        // que la Página Pública (rol anon) pueda armar las pestañas de
        // categoría sin acceso a price_catalog (sin RLS pública) ni depender
        // de que la vista public_booking_services exponga esa columna —
        // mismo criterio que ya se usa acá arriba para "recomendados" del
        // Catálogo.
        const mergeServiceCategories = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, string> => {
          const merged = {
            ...((existingSchedule._serviceCategories ?? {}) as Record<
              string,
              string
            >),
          };
          for (const r of rowsRef.current) {
            if (r.duration_min == null) continue;
            const realId = tempIdToReal[r.id] ?? r.id;
            merged[realId] = r.category?.trim() || "Otro";
          }
          for (const id of deletes) delete merged[id];
          return merged;
        };

        // Descuento en efectivo por servicio, espejado en
        // business_settings.schedule por el mismo motivo que la categoría
        // arriba: la vista public_booking_services (rol anon) no expone
        // `cash_discount` de price_catalog.
        const mergeServiceCashDiscounts = (
          existingSchedule: Record<string, unknown>,
        ): Record<string, number> => {
          const merged = {
            ...((existingSchedule._serviceCashDiscounts ?? {}) as Record<
              string,
              number
            >),
          };
          for (const r of rowsRef.current) {
            if (r.duration_min == null) continue;
            const realId = tempIdToReal[r.id] ?? r.id;
            const discount = Number(r.cash_discount ?? 0);
            if (discount > 0) merged[realId] = discount;
            else delete merged[realId];
          }
          for (const id of deletes) delete merged[id];
          return merged;
        };

        imageMapRef.current = nextImageMap;
        setImageMap(nextImageMap);
        imagePositionMapRef.current = nextImagePositionMap;
        setImagePositionMap(nextImagePositionMap);
        descriptionMapRef.current = nextDescriptionMap;
        setDescriptionMap(nextDescriptionMap);
        serviceCommissionMapRef.current = nextCommissionMap;
        setServiceCommissionMap(nextCommissionMap);

        if (isService && businessId) {
          serviceReservableMapRef.current = nextServiceReservableMap;
          setServiceReservableMap(nextServiceReservableMap);
          const { data: existingRow } = await leerCargada(businessId!);
          const existingSchedule = (existingRow?.schedule ?? {}) as Record<
            string,
            unknown
          >;
          const visibility = getPublicVisibility(existingSchedule);
          await guardarSiCambio(businessId!, existingSchedule, {
                ...existingSchedule,
                _catalogImages: mergeCatalogImages(existingSchedule),
                _catalogImagePositions: mergeCatalogImagePositions(existingSchedule),
                _catalogImageOffsets: mergeCatalogImageOffsets(existingSchedule),
                _serviceDescriptions: mergeServiceDescriptions(existingSchedule),
                _employeeCommissions: mergeServiceCommissions(existingSchedule),
                _serviceCategories: mergeServiceCategories(existingSchedule),
                _serviceCashDiscounts: mergeServiceCashDiscounts(existingSchedule),
                _publicVisibility: {
                  ...visibility,
                  services: nextServiceReservableMap,
                },
              });
        }

        if (!isService && businessId) {
          bookingConfigRef.current = nextBookingConfig;
          setBookingConfig(nextBookingConfig);

          // Snapshot de recomendados: respeta el orden actual del Catálogo,
          // toma los primeros 3 productos activos con "Mostrar en reservas
          // online". Se guarda nombre/precio/oferta para que la reserva pública
          // (anon) los lea desde business_settings sin acceder a price_catalog.
          const orderedProducts = rowsRef.current.filter((r) => {
            const category = (r.category || "Productos").toLowerCase();
            return r.duration_min == null && !category.includes("servicio");
          });
          const recommended = orderedProducts
            .map((r) => ({ row: r, id: tempIdToReal[r.id] ?? r.id }))
            .filter(
              ({ id, row }) =>
                row.active !== false && nextBookingConfig[id]?.show === true,
            )
            .slice(0, 3)
            .map(({ id, row }) => ({
              id,
              name: row.name,
              price: Number(row.price) || 0,
              offer: nextBookingConfig[id]?.offer ?? "none",
              image: nextImageMap[id] ?? "",
              description: nextBookingConfig[id]?.miniDesc ?? "",
            }));

          const { data: existingRow } = await leerCargada(businessId!);
          const existingSchedule = (existingRow?.schedule ?? {}) as Record<
            string,
            unknown
          >;
          await guardarSiCambio(businessId!, existingSchedule, {
                ...existingSchedule,
                _catalogImages: mergeCatalogImages(existingSchedule),
                _catalogImagePositions: mergeCatalogImagePositions(existingSchedule),
                _catalogImageOffsets: mergeCatalogImageOffsets(existingSchedule),
                // Comisión de cada producto (rige para todos los profesionales de la sucursal).
                _employeeCommissions: mergeServiceCommissions(existingSchedule),
                _bookingProducts: {
                  config: nextBookingConfig,
                  recommended,
                },
              });
        }

        await persistCategoriesRef.current();

        if (errors.length > 0) {
          toast.error("Error guardando: " + errors[0]);
        } else {
          setPendingItems([]);
          setPendingDeletes(new Set());
          window.dispatchEvent(new CustomEvent("clippr:catalog-stock-saved"));
          if (!silent) {
            toast.success(
              isService
                ? "Servicios guardados correctamente"
                : "Productos guardados correctamente",
            );
          } else {
            reportSaveStatus("saved");
          }
          load();
        }
        window.dispatchEvent(new CustomEvent("clippr:catalog-persisted", { detail: { section: mySection, ok: errors.length === 0 } }));
      }
    };
    window.addEventListener("clippr:save-settings", handler);
    return () => window.removeEventListener("clippr:save-settings", handler);
  }, [isService]);

  const visibleRows = rows.filter((row) => {
    const category = (row.category || "Productos").toLowerCase();
    if (isService) return row.duration_min != null;
    return row.duration_min == null && !category.includes("servicio");
  });
  const categories = isService
    ? Array.from(
        new Set([
          ...customServiceCategories,
          ...visibleRows.map((r) => r.category || "Servicios").filter((c) => c !== "Servicios"),
        ]),
      )
    : Array.from(
        new Set([
          ...customCatalogCategories,
          ...visibleRows.map((r) => r.category || "Productos").filter((c) => c !== "Productos"),
        ]),
      );

  // La categoría activa inicial ya se resuelve dentro del fetch combinado de
  // arriba (junto con rows/categorías, en un solo commit). Acá solo
  // persistimos a localStorage cuando el usuario cambia de categoría.
  useEffect(() => {
    if (!ready || !cat) return;
    if (typeof window === "undefined") return;
    window.localStorage.setItem(activeCatStorageKey, cat);
  }, [ready, cat, activeCatStorageKey]);

  const selectCategory = React.useCallback((category: string) => {
    setCat(category);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(activeCatStorageKey, category);
    }
  }, [activeCatStorageKey]);

  const activeCat = ready && (cat === TODOS || categories.includes(cat)) ? cat : TODOS;
  // Ref siempre al día con la categoría activa — necesaria dentro de los
  // callbacks del drag de ítems (handleItemsReorderChange/End), que pueden
  // seguir corriendo con closures viejas si la categoría cambió a mitad de
  // gesto (arrastrar un servicio hacia otra pestaña, ver handleItemDragMove).
  const activeCatRef = useRef(activeCat);
  useEffect(() => {
    activeCatRef.current = activeCat;
  }, [activeCat]);

  const filtered =
    activeCat === TODOS
      ? visibleRows
      : visibleRows.filter(
          (r) => (r.category || (isService ? "Servicios" : "Productos")) === activeCat,
        );

  async function uploadBookingImage(file: File): Promise<string | null> {
    if (!businessId) {
      toast.error("No se encontró el negocio");
      return null;
    }

    if (!file.type.startsWith("image/")) {
      toast.error("Subí una imagen JPG, PNG o WEBP");
      return null;
    }

    try {
      // Las imágenes de servicios/productos se muestran como miniaturas cuadradas.
      // Las comprimimos antes de subirlas para que carguen rápido en Configuración,
      // Caja, Agenda y página pública. 512px es más que suficiente para estos usos.
      // Foto de servicio: se muestra chica (círculo) y no se abre en grande; 240 px alcanza aun en pantallas de alta densidad (~15 KB).
      const { blob, ext, type } = await processImage(file, 240, 240, 0.8);
      const path = `${businessId}/catalog/booking/${Date.now()}.${ext}`;

      const { error } = await supabase.storage
        .from("business-assets")
        .upload(path, blob, { upsert: true, contentType: type });
      if (error) {
        toast.error("No se pudo subir la imagen: " + error.message);
        return null;
      }
      const { data: urlData } = supabase.storage
        .from("business-assets")
        .getPublicUrl(path);
      return urlData.publicUrl ? `${urlData.publicUrl}?v=${Date.now()}` : null;
    } catch (error) {
      toast.error((error as Error).message || "No se pudo procesar la imagen");
      return null;
    }
  }

  function openNew() {
    setEditing(null);
    setForm(emptyPriceForm(cat === TODOS ? (categories[0] ?? (isService ? "Servicios" : "Productos")) : cat, isService));
    setModalOpen(true);
  }

  function openEdit(row: PriceRow) {
    if (new URLSearchParams(window.location.search).get("debug") === "1") {
      console.warn(
        `[debug catalogo] openEdit() @ ${new Date().toISOString()} — row cruda (de rows/state):`,
        { id: row.id, name: row.name, stock: row.stock, stock_min: row.stock_min, stock_critical: row.stock_critical },
      );
    }
    setEditing(row);
    const cfg = bookingConfig[row.id];
    setForm({
      ...rowToForm(row, isService),
      reservable: isService ? serviceReservableMap[row.id] !== false : true,
      bookingShow: !isService && cfg?.show === true,
      bookingOffer: !isService ? cfg?.offer ?? "none" : "none",
      miniDesc: !isService ? (cfg?.miniDesc ?? "").slice(0, MAX_DESCRIPCION_PRODUCTO) : "",
      image: imageMap[row.id] ?? "",
      imagePosition: imagePositionMap[row.id] ?? "50% 50%",
      description: isService ? descriptionMap[row.id] ?? "" : "",
      commissionMode: serviceCommissionMap[row.id]?.mode ?? "percent",
      commissionValue: serviceCommissionMap[row.id]?.value ?? "",
      noComisionable: serviceCommissionMap[row.id]?.noComisionable ? String(serviceCommissionMap[row.id]?.noComisionable) : "",
      commissionOn: Boolean(serviceCommissionMap[row.id]),
    });
    setModalOpen(true);
  }

  // Cambio de precio de un servicio con turnos futuros: se pregunta a qué turnos aplicarlo antes de guardar.
  const [cambioPrecio, setCambioPrecio] = useState<{
    turnos: TurnoAfectado[];
    anterior: ServicioPrecio;
    nuevo: ServicioPrecio;
    continuar: (ok: boolean) => void;
  } | null>(null);
  const [modoPrecio, setModoPrecio] = useState<"nuevos" | "todos">("nuevos");
  const [aplicandoPrecio, setAplicandoPrecio] = useState(false);
  const [guardados, setGuardados] = useState(0);

  async function saveItem(nuevoId?: string): Promise<boolean> {
    if (!(editing && isService && businessId)) return saveItemDirecto(nuevoId);
    const anterior: ServicioPrecio = {
      id: editing.id,
      name: editing.name,
      price: Number(editing.price) || 0,
      cash_discount: (editing as { cash_discount?: number | null }).cash_discount ?? null,
    };
    const nuevo: ServicioPrecio = {
      id: editing.id,
      name: form.name.trim() || editing.name,
      price: Number(form.price) || 0,
      cash_discount: resolveCashDiscountPercent(form.price, form.cashPriceInput),
    };
    const cambio = anterior.price !== nuevo.price || Number(anterior.cash_discount ?? 0) !== Number(nuevo.cash_discount ?? 0);
    if (!cambio) return saveItemDirecto(nuevoId);
    let turnos: TurnoAfectado[] = [];
    try {
      turnos = await turnosFuturosDelServicio(businessId, { id: editing.id, name: editing.name, branch_id: (editing as { branch_id?: string | null }).branch_id ?? activeBranchId ?? null });
    } catch {
      turnos = [];
    }
    // Sin turnos futuros afectados se guarda directo, sin preguntar.
    if (turnos.length === 0) return saveItemDirecto(nuevoId);
    const ok = await new Promise<boolean>((continuar) => {
      setModoPrecio("nuevos");
      setCambioPrecio({ turnos, anterior, nuevo, continuar });
    });
    if (!ok) return false;
    return saveItemDirecto(nuevoId);
  }

  async function confirmarCambioPrecio() {
    if (!cambioPrecio || !businessId) return;
    setAplicandoPrecio(true);
    try {
      const overrides = await cargarOverrides(businessId);
      const { data: sesion } = await supabase.auth.getSession();
      const res = await aplicarCambioDePrecio({
        modo: modoPrecio,
        turnos: cambioPrecio.turnos,
        anterior: cambioPrecio.anterior,
        nuevo: cambioPrecio.nuevo,
        overrides,
        usuario: sesion.session?.user?.email ?? "",
      });
      if (modoPrecio === "todos") {
        toast.success(
          `Se actualizaron ${res.actualizados} ${res.actualizados === 1 ? "turno" : "turnos"}` +
            (res.sinCambio ? `. ${res.sinCambio} con promoción o precio acordado quedaron igual.` : "."),
        );
      }
      cambioPrecio.continuar(true);
      setCambioPrecio(null);
    } catch {
      toast.error("No se pudieron actualizar los turnos. No se guardó el cambio de precio.");
      cambioPrecio.continuar(false);
      setCambioPrecio(null);
    } finally {
      setAplicandoPrecio(false);
    }
  }

  function saveItemDirecto(nuevoId?: string): Promise<boolean> {
    const seccion = isService ? "servicios" : "catalogo";
    if (!businessId) {
      toast.error("No se encontró el negocio");
      return Promise.resolve(false);
    }
    if (!form.name.trim()) {
      toast.error("Ingresá un nombre");
      return Promise.resolve(false);
    }
    // Precio para colaboradores: único campo, precio fijo o vacío.
    if (!isService && form.staffFixedPrice) {
      const fixed = Number(form.staffFixedPrice);
      if (!Number.isFinite(fixed) || fixed < 0) {
        toast.error("El precio para colaboradores debe ser mayor o igual a $0");
        return Promise.resolve(false);
      }
    }
    const payload: Record<string, unknown> = {
      business_id: businessId,
      name: form.name.trim(),
      price: Number(form.price) || 0,
      cash_discount: resolveCashDiscountPercent(form.price, form.cashPriceInput),
      category: form.category,
      active: form.status === "Activo",
      duration_min: isService ? Number(form.duration) || 30 : null,
    };
    if (!isService) {
      payload.stock = Number(form.stock) || 0;
      // Antes no se guardaban: rowToForm los leía hardcodeados en "0", así
      // que Aviso/Crítico siempre volvían a 0 al reabrir el producto por más
      // que se hubieran tipeado — ver el fix en rowToForm más arriba.
      payload.stock_min = Number(form.warnStock) || 0;
      payload.stock_critical = Number(form.criticalStock) || 0;
      // Precio para colaboradores — único campo en la UI (precio fijo).
      // > 0 → staff_price_mode='fixed' con ese valor; vacío/0 → 'none' y
      // ambos valores en null, así un campo borrado vuelve limpio a "sin
      // beneficio" en vez de dejar basura de una config anterior.
      // staff_discount_percent nunca se escribe desde acá — la UI ya no lo
      // expone — pero la columna se mantiene en la base por compatibilidad
      // con lo que ya hubiera quedado guardado antes de este cambio.
      const staffFixed = Number(form.staffFixedPrice) || 0;
      payload.staff_price_mode = staffFixed > 0 ? "fixed" : "none";
      payload.staff_fixed_price = staffFixed > 0 ? staffFixed : null;
      payload.staff_discount_percent = null;
    }

    if (new URLSearchParams(window.location.search).get("debug") === "1") {
      console.warn(
        `[debug catalogo] saveItem() @ ${new Date().toISOString()} — editing.id=${editing?.id} form.stock/warnStock/criticalStock=`,
        form.stock,
        form.warnStock,
        form.criticalStock,
        "payload construido:",
        JSON.parse(JSON.stringify(payload)),
      );
    }

    if (editing) {
      if (isService)
        setServiceReservableMap((current) => ({
          ...current,
          [editing.id]: form.reservable,
        }));
      else
        setBookingConfig((current) => ({
          ...current,
          [editing.id]: {
            show: form.bookingShow,
            offer: Number(form.bookingOffer) > 0 ? String(Number(form.bookingOffer)) : "none",
            miniDesc: form.miniDesc,
          },
        }));
      setImageMap((current) => {
        const next = { ...current };
        if (form.image) next[editing.id] = form.image;
        else delete next[editing.id];
        return next;
      });
      setImagePositionMap((current) => {
        const next = { ...current };
        if (form.image) next[editing.id] = form.imagePosition || "50% 50%";
        else delete next[editing.id];
        return next;
      });
      if (isService) {
        setDescriptionMap((current) => {
          const next = { ...current };
          if (form.description.trim()) next[editing.id] = form.description.trim();
          else delete next[editing.id];
          return next;
        });
        setServiceCommissionMap((current) => {
          const next = { ...current };
          const nc = Number(form.noComisionable) || 0;
          if (form.commissionValue.trim() || nc > 0) next[editing.id] = { mode: form.commissionMode, value: form.commissionValue.trim(), ...(nc > 0 ? { noComisionable: nc } : {}) };
          else delete next[editing.id];
          return next;
        });
      } else {
        setServiceCommissionMap((current) => {
          const next = { ...current };
          if (form.commissionOn && form.commissionValue.trim()) next[editing.id] = { mode: form.commissionMode, value: form.commissionValue.trim() };
          else delete next[editing.id];
          return next;
        });
      }
      // Update existing row locally
      setRows((prev) =>
        prev.map((r) =>
          r.id === editing.id ? ({ ...r, ...payload } as PriceRow) : r,
        ),
      );
      setPendingItems((prev) => {
        const next = prev.filter((p) => p.tempId !== editing.id);
        return [
          ...next,
          { tempId: editing.id, payload: { ...payload }, isNew: false },
        ];
      });
    } else {
      // New row — temp negative id until saved
      const tempId = `new_${Date.now()}`;
      if (isService)
        setServiceReservableMap((current) => ({
          ...current,
          [tempId]: form.reservable,
        }));
      else
        setBookingConfig((current) => ({
          ...current,
          [tempId]: {
            show: form.bookingShow,
            offer: Number(form.bookingOffer) > 0 ? String(Number(form.bookingOffer)) : "none",
            miniDesc: form.miniDesc,
          },
        }));
      if (isService && form.description.trim()) {
        setDescriptionMap((current) => ({ ...current, [tempId]: form.description.trim() }));
      }
      if (((isService || form.commissionOn) && form.commissionValue.trim()) || (isService && Number(form.noComisionable) > 0)) {
        const nc = isService ? Number(form.noComisionable) || 0 : 0;
        setServiceCommissionMap((current) => ({ ...current, [tempId]: { mode: form.commissionMode, value: form.commissionValue.trim(), ...(nc > 0 ? { noComisionable: nc } : {}) } }));
      }
      if (form.image) {
        setImageMap((current) => ({ ...current, [tempId]: form.image }));
        setImagePositionMap((current) => ({ ...current, [tempId]: form.imagePosition || "50% 50%" }));
      }
      setRows((prev) => [...prev, { id: tempId, ...payload } as PriceRow]);
      setPendingItems((prev) => [
        ...prev,
        {
          tempId,
          // branch_id solo en la creación — un ítem nuevo queda en la
          // sucursal activa al crearlo. Editar uno existente nunca lo
          // reasigna de sucursal por sí solo (eso requeriría una acción
          // explícita, no cambiar la sucursal activa y tocar "Guardar").
          payload: { ...payload, ...(nuevoId ? { id: nuevoId } : {}), ...(activeBranchId ? { branch_id: activeBranchId } : {}) },
          isNew: true,
        },
      ]);
    }
    // Un servicio que se edita queda abierto en su pestaña (se vuelve a tomar el estado guardado); lo demás se cierra.
    if (editing && isService) {
      setEditing((e) => (e ? ({ ...e, ...payload } as PriceRow) : e));
      setGuardados((n) => n + 1);
    } else setModalOpen(false);
    markSettingsDirty();

    // Persistencia inmediata: "Guardar producto" debe quedar guardado aunque el usuario recargue la página.
    return new Promise<boolean>((resolve) => {
      const terminar = (ok: boolean) => {
        window.clearTimeout(limite);
        window.removeEventListener("clippr:catalog-persisted", alGuardar);
        resolve(ok);
      };
      const alGuardar = (e: Event) => {
        const d = (e as CustomEvent<{ section: string; ok: boolean }>).detail;
        if (d.section === seccion) terminar(d.ok);
      };
      const limite = window.setTimeout(() => terminar(false), 30000);
      window.addEventListener("clippr:catalog-persisted", alGuardar);
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent("clippr:save-settings", { detail: { section: seccion } }));
      }, 150);
    });
  }

  function toggle(row: PriceRow) {
    const newActive = !row.active;
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, active: newActive } : r)),
    );
    setPendingItems((prev) => {
      const existing = prev.find((p) => p.tempId === row.id);
      if (existing)
        return prev.map((p) =>
          p.tempId === row.id
            ? { ...p, payload: { ...p.payload, active: newActive } }
            : p,
        );
      return [
        ...prev,
        { tempId: row.id, payload: { active: newActive }, isNew: false },
      ];
    });
    markSettingsDirty();

    // Persistencia inmediata — mismo motivo que en saveItem(): activar o
    // desactivar un servicio/producto (el switch que determina si aparece en
    // la Página Pública) no puede quedar solo en la cola local a la espera
    // del "Guardar" global de Configuración. Sin este dispatch, un servicio
    // marcado como "Activo" acá podía seguir figurando como inactivo en
    // Supabase — y por lo tanto invisible en la reserva online — hasta que
    // alguien tocara ese otro botón.
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("clippr:save-settings", {
          detail: { section: isService ? "servicios" : "catalogo", silent: true },
        }),
      );
    }, 150);
  }

  // Destacar en la reserva desde el menú de la tarjeta (mismo dato que el interruptor del editor).
  function destacarProducto(row: PriceRow) {
    const actual = bookingConfig[row.id];
    const mostrar = !actual?.show;
    const otros = visibleRows.filter((r) => r.id !== row.id && bookingConfig[r.id]?.show).length;
    if (mostrar && otros >= MAX_DESTACADOS) {
      toast.error("Tenés 3 de 3 productos destacados. Desactivá uno para destacar otro");
      return;
    }
    setBookingConfig((current) => ({
      ...current,
      [row.id]: { ...(current[row.id] ?? { offer: "none", miniDesc: "" }), show: mostrar },
    }));
    markSettingsDirty();
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("clippr:save-settings", { detail: { section: "catalogo", silent: true } }));
    }, 150);
  }

  // Eliminar siempre hace baja lógica (price_catalog.deleted_at), nunca un
  // DELETE físico — así se puede eliminar cualquier ítem, tenga o no
  // historial (turnos, ventas, comisiones, liquidaciones), sin romper esas
  // referencias: quedan con su nombre/precio/etc. congelados tal como
  // estaban al momento de cada operación pasada (ver
  // appointments.service_name/service_price, payments, commission_records),
  // ninguna de las cuales vuelve a leer price_catalog para mostrarse. El
  // ítem deja de aparecer acá y en cualquier lugar que ofrezca elegirlo para
  // una operación nueva.
  function requestDeleteItem(row: PriceRow) {
    setConfirmDelItem(row);
  }

  function remove(row: PriceRow) {
    requestDeleteItem(row);
  }

  async function doRemoveItem() {
    if (!confirmDelItem) return;
    const row = confirmDelItem;
    setConfirmDelItem(null);
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    if (isService)
      setServiceReservableMap((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
    else
      setBookingConfig((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
    setImageMap((current) => {
      const next = { ...current };
      delete next[row.id];
      return next;
    });
    // If it was a new (unsaved) item, just remove from pending
    if (row.id.startsWith("new_")) {
      setPendingItems((prev) => prev.filter((p) => p.tempId !== row.id));
    } else {
      setPendingItems((prev) => prev.filter((p) => p.tempId !== row.id));
      setPendingDeletes((prev) => new Set([...prev, row.id]));
    }
    setEditing(null);
    setModalOpen(false);
    toast.success(isService ? "Servicio eliminado" : "Producto eliminado");
    markSettingsDirty();
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("clippr:save-settings", {
          detail: { section: isService ? "servicios" : "catalogo", silent: true },
        }),
      );
    }, 150);
  }

  // Reordenar ítems dentro de la categoría activa (drag&drop con Pointer
  // Events — funciona igual en mobile y desktop). El cambio visual es
  // inmediato en cada movimiento; el guardado en business_settings recién
  // se dispara una vez, al soltar. Lee activeCatRef (no activeCat directo):
  // si el usuario cambia de categoría a mitad del gesto (ver
  // checkCategoryHover más abajo) este callback sigue vivo con la closure
  // original, y necesita la categoría ACTUAL, no la de cuando arrancó el drag.
  const handleItemsReorderChange = useCallback((next: PriceRow[]) => {
    setRows((prev) => {
      const others = prev.filter((r) => r.category !== activeCatRef.current);
      return [...others, ...next];
    });
  }, []);
  const handleItemsReorderEnd = useCallback(
    (final: PriceRow[]) => {
      clearCategoryHover();
      const cat = activeCatRef.current;
      const ids = final.map((r) => r.id);
      setItemOrderMap((prev) => ({ ...prev, [cat]: ids }));
      void persistItemOrder(cat, ids);
    },
    [persistItemOrder],
  );

  // Mover un servicio a otra categoría arrastrándolo (opción 1): mientras
  // se arrastra un ítem, si el dedo se mantiene ~500ms sobre una pestaña de
  // categoría distinta, esa pestaña se activa sola (sin soltar) y el drag
  // continúa dentro de la nueva lista — el ítem queda reasignado a esa
  // categoría recién al terminar el gesto (ver handleItemsReorderEnd).
  const CATEGORY_HOVER_MS = 500;
  const categoryTabRefsMap = useRef(new Map<string, HTMLElement>());
  const categoryHoverRef = useRef<{ category: string; timer: number } | null>(null);
  const [hoverTargetCategory, setHoverTargetCategory] = useState<string | null>(null);

  const clearCategoryHover = useCallback(() => {
    if (categoryHoverRef.current) {
      window.clearTimeout(categoryHoverRef.current.timer);
      categoryHoverRef.current = null;
    }
    setHoverTargetCategory(null);
  }, []);

  const switchDraggedItemCategory = useCallback(
    (id: string, newCategory: string) => {
      setRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, category: newCategory } : r)),
      );
      setPendingItems((prev) => {
        const existing = prev.find((p) => p.tempId === id);
        if (existing)
          return prev.map((p) =>
            p.tempId === id
              ? { ...p, payload: { ...p.payload, category: newCategory } }
              : p,
          );
        return [
          ...prev,
          { tempId: id, payload: { category: newCategory }, isNew: false },
        ];
      });
      selectCategory(newCategory);
      markSettingsDirty();
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(12);
        } catch {
          /* no-op */
        }
      }
      // Persistencia inmediata — mismo criterio que toggle()/saveItem(): la
      // categoría nueva no puede quedar solo en la cola local a la espera
      // del "Guardar" global.
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("clippr:save-settings", {
            detail: { section: isService ? "servicios" : "catalogo", silent: true },
          }),
        );
      }, 150);
    },
    [selectCategory, isService],
  );

  const handleItemDragMove = useCallback(
    (x: number, y: number, id: string) => {
      let hovered: string | null = null;
      for (const [category, el] of categoryTabRefsMap.current) {
        if (category === activeCatRef.current) continue;
        const rect = el.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          hovered = category;
          break;
        }
      }
      if (!hovered) {
        clearCategoryHover();
        return;
      }
      if (categoryHoverRef.current?.category === hovered) return;
      if (categoryHoverRef.current) window.clearTimeout(categoryHoverRef.current.timer);
      const targetCategory = hovered;
      const timer = window.setTimeout(() => {
        switchDraggedItemCategory(id, targetCategory);
        categoryHoverRef.current = null;
        setHoverTargetCategory(null);
      }, CATEGORY_HOVER_MS);
      categoryHoverRef.current = { category: targetCategory, timer };
      setHoverTargetCategory(targetCategory);
    },
    [clearCategoryHover, switchDraggedItemCategory],
  );

  const itemReorder = usePointerReorder<PriceRow>(
    filtered,
    (r) => r.id,
    handleItemsReorderChange,
    handleItemsReorderEnd,
    "y",
    1.02,
    handleItemDragMove,
  );

  // Inline input modal para renombrar categoría (evita el prompt() del navegador).
  // Se abre desde el modal "Agregar categoría" (ver categoryManagerOpen).
  const [catModal, setCatModal] = useState<{ current: string } | null>(null);
  const [catInputVal, setCatInputVal] = useState("");
  // El botón + de la fila de categorías abre primero este selector de dos
  // opciones (Agregar servicio / Agregar categoría) — ver addMenuOpen más
  // abajo. Toda la administración de categorías (crear, editar, eliminar,
  // reordenar) queda centralizada dentro de "Agregar categoría".
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [newCategoryManagerInput, setNewCategoryManagerInput] = useState("");
  // Bloquea el scroll de fondo mientras "Agregar categoría" está abierto —
  // mismo hook que usa PriceEditorModal, necesario para que el scroll táctil
  // en iPhone quede contenido dentro del modal en vez de mover la página de
  // atrás (rubber-band scroll de iOS Safari).
  useBodyScrollLock(categoryManagerOpen);
  // Si la categoría a eliminar todavía tiene ítems, en vez de borrarlos se
  // pide elegir a dónde moverlos primero.
  const [moveItemsModal, setMoveItemsModal] = useState<{
    category: string;
    itemCount: number;
  } | null>(null);
  const [moveTargetCategory, setMoveTargetCategory] = useState("");
  // Edición rápida de nombre por doble click (servicio/ítem), sin abrir el modal completo.
  const [itemRenameTarget, setItemRenameTarget] = useState<PriceRow | null>(null);
  const [itemRenameVal, setItemRenameVal] = useState("");

  function openItemRename(row: PriceRow) {
    setItemRenameVal(row.name);
    setItemRenameTarget(row);
  }

  function submitItemRename() {
    const clean = itemRenameVal.trim();
    const row = itemRenameTarget;
    setItemRenameTarget(null);
    if (!row || !clean || clean === row.name) return;
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: clean } : r)));
    setPendingItems((prev) => {
      const existing = prev.find((p) => p.tempId === row.id);
      if (existing)
        return prev.map((p) =>
          p.tempId === row.id ? { ...p, payload: { ...p.payload, name: clean } } : p,
        );
      return [...prev, { tempId: row.id, payload: { name: clean }, isNew: false }];
    });
    markSettingsDirty();
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("clippr:save-settings", {
          detail: { section: isService ? "servicios" : "catalogo" },
        }),
      );
    }, 150);
  }

  async function renameCategory(category: string) {
    setCatInputVal(category);
    setCatModal({ current: category });
  }

  // Alta de categorías con la misma validación (nombre no vacío, sin
  // duplicados case-insensitive, tope MAX_CATEGORIES) que antes vivía inline
  // en el modal de servicio/producto — ahora también la usa el modal
  // "Agregar categoría".
  function createCategory(name: string): boolean {
    const clean = name.trim();
    if (!clean) return false;
    if (categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      toast.error("Ya existe una categoría con ese nombre");
      return false;
    }
    if (categories.length >= MAX_CATEGORIES) {
      toast.error(`Máximo ${MAX_CATEGORIES} categorías alcanzado`);
      return false;
    }
    saveCategories([...categories, clean], isService ? "service" : "catalog");
    return true;
  }

  // Reordenar categorías (drag&drop con Pointer Events, mismo mecanismo que
  // los ítems). Cambia visualmente en cada movimiento; se persiste una sola
  // vez al soltar.
  const handleCategoriesReorderChange = useCallback(
    (next: string[]) => {
      if (isService) setCustomServiceCategories(next);
      else setCustomCatalogCategories(next);
    },
    [isService],
  );
  const handleCategoriesReorderEnd = useCallback(
    (final: string[]) => {
      void persistCategoryList(final, isService ? "service" : "catalog");
    },
    [isService, persistCategoryList],
  );
  const categoryReorder = usePointerReorder<string>(
    categories,
    (c) => c,
    handleCategoriesReorderChange,
    handleCategoriesReorderEnd,
    "x",
    1.04,
  );
  // Mismo mecanismo de arrastre que categoryReorder de arriba, pero para la
  // lista vertical del modal "Agregar categoría" (eje "y" en vez de "x").
  // Ambas instancias comparten `categories` y los mismos handlers de
  // cambio/persistencia — solo compiten por el drag si el usuario toca la
  // pestaña y la fila del modal al mismo tiempo, algo imposible en la práctica.
  const categoryManagerReorder = usePointerReorder<string>(
    categories,
    (c) => c,
    handleCategoriesReorderChange,
    handleCategoriesReorderEnd,
    "y",
    1.02,
  );

  // Pista visual de que la fila de categorías sigue hacia los costados.
  // IntersectionObserver sobre dos "centinelas" invisibles (uno antes de
  // la primera categoría, otro después de la última) en vez de matemática
  // manual con scrollLeft/scrollWidth/clientWidth: se recalcula solo con
  // cada scroll/resize, sin listeners propios que mantener a mano ni
  // cálculos que puedan quedar desincronizados.
  const catScrollRef = useRef<HTMLDivElement | null>(null);
  const catRightSentinelRef = useRef<HTMLDivElement | null>(null);
  // Ref (no state): la animación de pista solo debe reproducirse una vez
  // por visita a la pantalla.
  const catHintPlayedRef = useRef(false);

  useEffect(() => {
    const root = catScrollRef.current;
    const rightEl = catRightSentinelRef.current;
    if (!root || !rightEl) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === rightEl) {
            // La primera vez que se detecta que hay categorías tapadas a
            // la derecha, un movimiento leve de ida y vuelta (una sola vez,
            // sin flechas ni botones visibles) muestra que la fila se
            // puede deslizar.
            if (!entry.isIntersecting && !catHintPlayedRef.current) {
              catHintPlayedRef.current = true;
              root.scrollBy({ left: 28, behavior: "smooth" });
              window.setTimeout(() => {
                root.scrollBy({ left: -28, behavior: "smooth" });
              }, 420);
            }
          }
        }
      },
      { root, threshold: 1 },
    );
    observer.observe(rightEl);
    return () => observer.disconnect();
  }, [categories]);

  async function submitCatModal() {
    const clean = catInputVal.trim();
    const category = catModal?.current;
    setCatModal(null);
    if (!clean || !category || clean === category) return;
    if (isService) {
      const next = customServiceCategories.includes(category)
        ? customServiceCategories.map((c) => (c === category ? clean : c))
        : [...customServiceCategories, clean];
      saveCategories(next, "service");
    } else {
      const next = customCatalogCategories.includes(category)
        ? customCatalogCategories.map((c) => (c === category ? clean : c))
        : [...customCatalogCategories, clean];
      saveCategories(next, "catalog");
    }
    if (businessId) {
      let renameCatQuery = supabase
        .from("price_catalog")
        .update({ category: clean })
        .eq("business_id", businessId)
        .eq("category", category);
      if (activeBranchId) renameCatQuery = renameCatQuery.eq("branch_id", activeBranchId);
      await renameCatQuery;
    }
    selectCategory(clean);
    toast.success("Categoría actualizada");
    load();
  }

  const [catsPendientes, setCatsPendientes] = useState<Array<{ categoria: string; destino: string }>>([]);
  const [guardandoCats, setGuardandoCats] = useState(false);
  useUnsavedGuard(catsPendientes.length > 0);

  // Eliminar una categoría nunca borra sus ítems en silencio: si está
  // vacía se confirma y se borra directo; si tiene ítems, primero hay que
  // elegir a dónde moverlos (moveItemsModal).
  function deleteCategory(category: string) {
    setConfirmDelCat(category);
  }

  // Eliminar una categoría queda pendiente hasta «Guardar cambios»: solo se saca de la vista. Si se sale sin
  // guardar, Configuración avisa y al descartar se recarga lo guardado (la categoría y sus ítems siguen igual).
  function removeCategoryFromList(category: string) {
    if (isService) setCustomServiceCategories((prev) => prev.filter((c) => c !== category));
    else setCustomCatalogCategories((prev) => prev.filter((c) => c !== category));
    if (category === activeCat) {
      selectCategory(TODOS);
    }
  }

  // Solo se llama para categorías ya vacías (ver deleteCategory) — acá no
  // hace falta tocar ítems para nada.
  async function doDeleteCategory() {
    if (!confirmDelCat) return;
    const category = confirmDelCat;
    setConfirmDelCat(null);
    // Los ítems de la categoría no se borran: pasan a la categoría por defecto, que solo se ve en "Todos".
    const sinCategoria = isService ? "Servicios" : "Productos";
    setCatsPendientes((prev) => [...prev, { categoria: category, destino: sinCategoria }]);
    setRows((prev) => prev.map((r) => (r.category === category ? { ...r, category: sinCategoria } : r)));
    setForm((f) => (f.category === category ? { ...f, category: categories.find((c) => c !== category) ?? sinCategoria } : f));
    removeCategoryFromList(category);
    toast("Tocá «Guardar cambios» para confirmar.");
  }

  // Aplica las categorías eliminadas: mueve sus ítems y guarda la lista de categorías.
  async function guardarCategoriasPendientes() {
    if (!businessId || catsPendientes.length === 0) return;
    setGuardandoCats(true);
    for (const { categoria, destino } of catsPendientes) {
      let q = supabase.from("price_catalog").update({ category: destino }).eq("business_id", businessId).eq("category", categoria);
      if (activeBranchId) q = q.eq("branch_id", activeBranchId);
      const { error } = await q;
      if (error) {
        setGuardandoCats(false);
        return toast.error("No se pudo guardar: " + error.message);
      }
    }
    await persistCategoryList(isService ? customServiceCategories : customCatalogCategories, isService ? "service" : "catalog");
    setCatsPendientes([]);
    setGuardandoCats(false);
    toast.success("Cambios guardados");
    load();
  }

  async function moveItemsAndDeleteCategory() {
    if (!moveItemsModal || !businessId) return;
    const { category } = moveItemsModal;
    const target = moveTargetCategory;
    if (!target || target === category) return;
    setMoveItemsModal(null);
    // También queda pendiente hasta «Guardar cambios».
    setCatsPendientes((prev) => [...prev, { categoria: category, destino: target }]);
    setRows((prev) =>
      prev.map((r) => (r.category === category ? { ...r, category: target } : r)),
    );
    removeCategoryFromList(category);
    toast("Tocá «Guardar cambios» para confirmar.");
  }

  const botonAgregar = (
    <button type="button" onClick={() => openNew()} className="pr-guardar grid h-9 w-9 shrink-0 place-items-center rounded-full transition active:scale-95" aria-label="Agregar">
      <Plus className="h-4.5 w-4.5" strokeWidth={2.5} />
    </button>
  );

  return (
    <>
      {cambioPrecio &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
            onClick={() => {
              if (aplicandoPrecio) return;
              cambioPrecio.continuar(false);
              setCambioPrecio(null);
            }}
          >
            <div className="w-full max-w-md space-y-4 rounded-[28px] border border-white/10 bg-[#141418] p-5 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2.5">
                <CalendarClock className="h-6 w-6 text-violet-300" />
                <h3 className="font-display text-xl font-semibold">Actualizar precios</h3>
              </div>
              <p className="text-base text-white/80">
                Este servicio tiene {cambioPrecio.turnos.length} {cambioPrecio.turnos.length === 1 ? "turno agendado" : "turnos agendados"}.
              </p>
              <div className="flex items-center justify-around gap-3 rounded-2xl bg-white/[0.05] px-4 py-3">
                <div>
                  <div className="text-sm text-white/60">Precio anterior</div>
                  <div className="font-display text-2xl font-bold">${Math.round(cambioPrecio.anterior.price).toLocaleString("es-AR")}</div>
                </div>
                <span className="text-white/45">→</span>
                <div>
                  <div className="text-sm text-white/60">Nuevo precio</div>
                  <div className="font-display text-2xl font-bold text-emerald-300">${Math.round(cambioPrecio.nuevo.price).toLocaleString("es-AR")}</div>
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-base font-semibold">¿A qué turnos querés aplicar el nuevo precio?</div>
                {([
                  ["nuevos", "Solo a los nuevos turnos", "Los turnos ya agendados conservan su precio anterior."],
                  ["todos", "A todos los turnos", "Se actualizan los turnos futuros ya agendados y las nuevas reservas."],
                ] as const).map(([id, titulo, hint]) => (
                  <label key={id} className="flex cursor-pointer items-start gap-3 py-1">
                    <input
                      type="radio"
                      name="modo-precio"
                      checked={modoPrecio === id}
                      onChange={() => setModoPrecio(id)}
                      className="mt-1 h-5 w-5 shrink-0 accent-violet-500"
                    />
                    <span>
                      <span className="block text-base font-semibold">{titulo}</span>
                      <span className="block text-sm text-white/60">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={aplicandoPrecio}
                onClick={() => void confirmarCambioPrecio()}
                className="h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50"
              >
                {aplicandoPrecio ? "Aplicando…" : "Confirmar cambio de precio"}
              </button>
              <button
                type="button"
                disabled={aplicandoPrecio}
                onClick={() => {
                  cambioPrecio.continuar(false);
                  setCambioPrecio(null);
                }}
                className="h-10 w-full text-base font-semibold text-white/60"
              >
                Cancelar
              </button>
            </div>
          </div>,
          document.body,
        )}
      {/* Oculto en mobile: el drill-down de Configuración ya muestra "←
          Servicios"/"← Catálogo" arriba — repetirlo acá era redundante.
          Desktop no tiene ese header, sigue siendo la única referencia. */}
      <div className="hidden lg:flex lg:items-center lg:justify-between lg:gap-3">
        <div>
          <h2 className="text-xl font-display font-semibold">
            {isService ? "Servicios" : "Productos"}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            {isService ? "Servicios que ofrecés." : "Productos para la venta."}
          </p>
        </div>
        {!isService && ready ? botonAgregar : null}
      </div>
      {/* Celular: el + va arriba a la derecha, al lado del título "Catálogo". */}
      {!isService && ready && huecoTitulo ? createPortal(botonAgregar, huecoTitulo) : null}

      <div className="pr-editor overflow-visible">
        {!ready ? (
          <div className="grid place-items-center py-16">
            <ClipprLoader size="screen" delayMs={130} />
          </div>
        ) : (
          <>
        <div className="cj-menu relative flex items-center gap-1 overflow-visible rounded-2xl pl-1.5 pr-1.5">
          {/* Fila horizontal deslizable en vez de grid multi-fila: cada
              categoría se dimensiona a su propio contenido (shrink-0 +
              whitespace-nowrap, sin truncate) y la fila entera scrollea
              horizontal si no entran todas — nunca se corta un nombre. Sin
              flechas ni degradados superpuestos: solo scroll táctil, con un
              pequeño empujón de una sola vez (ver catHintPlayedRef) para
              avisar que se puede deslizar. */}
          <div className="relative min-w-0 flex-1">
            <div
              ref={catScrollRef}
              // Catálogo: el borde derecho se desvanece para que no se vea un nombre cortado en seco.
              className={cn("overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", !isService && "[-webkit-mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)] [mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]")}
            >
              <div className={cn("flex w-max items-center gap-0.5", !isService && "py-1 pr-7")}>
                <button
                  type="button"
                  onClick={() => selectCategory(TODOS)}
                  className={cn(
                    "flex shrink-0 items-center whitespace-nowrap rounded-t-lg px-3 py-2.5 text-base font-medium select-none",
                    activeCat === TODOS ? "bg-white/5 text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {TODOS}
                </button>
                {categories.map((category) => {
                  const active = category === activeCat;
                  const hoverTarget = hoverTargetCategory === category;
                  return (
                    <div
                      key={category}
                      ref={(el) => {
                        categoryReorder.setNodeRef(category)(el);
                        if (el) categoryTabRefsMap.current.set(category, el);
                        else categoryTabRefsMap.current.delete(category);
                      }}
                      onPointerDown={(event) => categoryReorder.startPress(category, event)}
                      className={cn(
                        "flex shrink-0 items-center whitespace-nowrap rounded-t-lg transition-colors duration-150 select-none [-webkit-touch-callout:none]",
                        active
                          ? "bg-white/5 text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                        categoryReorder.draggingId === category &&
                          "z-50 rounded-lg bg-white/10 text-foreground shadow-[0_8px_22px_-6px_rgba(139,92,246,0.6)] ring-2 ring-violet-400/60",
                        hoverTarget &&
                          "z-40 rounded-lg bg-violet-500/20 text-foreground ring-2 ring-violet-400/70",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => selectCategory(category)}
                        title={category}
                        className="flex items-center whitespace-nowrap px-3 py-2.5 text-base font-medium select-none"
                      >
                        {category}
                      </button>
                    </div>
                  );
                })}
                <div ref={catRightSentinelRef} className="h-px w-px shrink-0" />
              </div>
            </div>
          </div>

          {isService ? (
          <div className="flex shrink-0 items-center justify-end gap-1.5 pl-2 pr-0">
            {/* Abre el selector "Agregar servicio" / "Agregar categoría" —
                antes este botón abría directo el modal de alta de ítem. */}
            <button
              type="button"
              onClick={() => openNew()}
              className="pr-guardar grid h-9 w-9 place-items-center rounded-full transition active:scale-95"
              aria-label="Agregar"
            >
              <Plus className="h-4.5 w-4.5" strokeWidth={2.5} />
            </button>
          </div>
          ) : null}
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            No hay ítems en esta sección.
          </div>
        ) : (
          <div className="space-y-2 pt-2.5">
            {filtered.map((row) => (
              <div
                key={row.id}
                ref={itemReorder.setNodeRef(row.id)}
                className={cn(
                  // touch-none (touch-action:none) desde el render, no solo
                  // al activar el drag: en la lista de ítems el eje de
                  // reorden (vertical) es el MISMO eje que el scroll de la
                  // página — si el touch-action se pusiera recién al activar
                  // (como en las categorías, que compiten con el scroll
                  // horizontal de su propia tira, un gesto mucho menos
                  // agresivo para iOS), el scroll vertical del documento
                  // puede quedarse con el gesto antes de que nuestro timer
                  // de long-press llegue a tomar el control. Como
                  // contrapartida, un swipe que arranque justo sobre una
                  // fila ya no scrollea la página — hay que arrancarlo desde
                  // otra zona (esto es aceptable: son pocos ítems por
                  // categoría).
                  "cj-tarjeta relative px-3 pt-3 transition-colors duration-150 select-none [-webkit-touch-callout:none]",
                  isService ? "pb-1.5" : "cursor-pointer pb-3",
                  itemReorder.draggingId === row.id && "z-50 shadow-xl ring-2 ring-violet-400/50",
                )}
                // Productos: tocar la tarjeta abre la edición (no cuando se mantuvo apretado para reordenar).
                onPointerDown={() => {
                  inicioToque.current = Date.now();
                }}
                onClick={(event) => {
                  if (isService || (event.target as HTMLElement).closest("[data-sin-editar]")) return;
                  if (activeCat !== TODOS && Date.now() - inicioToque.current > 300 && (event.target as HTMLElement).closest("[data-agarre]")) return;
                  openEdit(row);
                }}
              >
                <div className="flex items-start gap-3">
                {/* La imagen es el agarre para reordenar (mantené apretado y arrastrá); el resto de la fila deja scrollear. */}
                <div
                  data-agarre
                  className={cn("shrink-0 self-start", activeCat !== TODOS && "touch-none")}
                  onPointerDown={(event) => {
                    if (activeCat !== TODOS) itemReorder.startPress(row.id, event);
                  }}
                >
                  <ServiceImage
                    src={imageMap[row.id]}
                    alt={row.name}
                    position={imagePositionMap[row.id]}
                    className="pr-campo h-14 w-14 rounded-xl"
                    fallback={isService ? <Scissors className="cj-violeta h-5 w-5" /> : <Package className="cj-violeta h-5 w-5" />}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className="cj-texto overflow-hidden text-base font-bold leading-snug [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [display:-webkit-box]"
                    title={row.name}
                    onDoubleClick={isService ? () => openItemRename(row) : undefined}
                    role={isService ? undefined : "button"}
                    tabIndex={isService ? undefined : 0}
                    onKeyDown={isService ? undefined : (e) => { if (e.key === "Enter") openEdit(row); }}
                  >
                    {row.name}
                  </div>
                  {isService ? (
                    <div className="cj-suave mt-0.5 text-sm">
                      {`${row.duration_min ? `${row.duration_min} min` : "—"} · $${Number(row.price ?? 0).toLocaleString("es-AR")}`}
                    </div>
                  ) : (
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
                      <span className="cj-texto text-base font-extrabold">${Number(row.price ?? 0).toLocaleString("es-AR")}</span>
                      {(() => {
                        const estado = estadoStock(row.stock, row.stock_min, row.stock_critical);
                        return (
                          <span className={cn("text-sm font-semibold", estado === "agotado" ? "cj-rojo" : estado === "ok" ? "cj-verde" : "cj-amarillo")}>
                            {textoStock(row.stock)}
                          </span>
                        );
                      })()}
                    </div>
                  )}
                  <div className={cn("text-sm font-semibold", row.active !== false ? "cj-verde" : "cj-suave")}>
                    {row.active !== false ? "Activo" : "Inactivo"}
                    {!isService && bookingConfig[row.id]?.show ? (
                      <span className="cj-amarillo">
                        {" · "}
                        <Star className="inline h-3.5 w-3.5 -translate-y-px fill-current" /> Destacado
                      </span>
                    ) : null}
                  </div>
                </div>
                <div data-sin-editar className="relative -mr-1.5 shrink-0">
                  <button type="button" aria-label={`Opciones de ${row.name}`} aria-haspopup="menu" aria-expanded={menuFila === row.id} onClick={() => setMenuFila(menuFila === row.id ? null : row.id)} className="cj-suave grid h-9 w-9 place-items-center rounded-full">
                    <MoreVertical className="h-5 w-5" />
                  </button>
                  {menuFila === row.id ? (
                    <>
                      <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuFila(null)} />
                      <div role="menu" className="cj-menu absolute right-0 top-10 z-20 w-max min-w-44 rounded-2xl p-1.5 shadow-xl">
                        {!isService ? (
                          <button type="button" role="menuitem" onClick={() => { setMenuFila(null); openEdit(row); }} className="cj-texto flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold">
                            <Pencil className="h-4 w-4" /> Editar
                          </button>
                        ) : null}
                        {!isService ? (
                          <button type="button" role="menuitem" onClick={() => { setMenuFila(null); destacarProducto(row); }} className="cj-texto flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold">
                            <Star className={cn("h-4 w-4", bookingConfig[row.id]?.show && "cj-amarillo fill-current")} /> {bookingConfig[row.id]?.show ? "Quitar destacado" : "Destacar"}
                          </button>
                        ) : null}
                        <button type="button" role="menuitem" onClick={() => { setMenuFila(null); toggle(row); }} className="cj-texto flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold">
                          <Power className="h-4 w-4" /> {row.active !== false ? "Desactivar" : "Activar"}
                        </button>
                        <button type="button" role="menuitem" onClick={() => { setMenuFila(null); requestDeleteItem(row); }} className="cj-rojo flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold">
                          <Trash2 className="h-4 w-4" /> Eliminar
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
                </div>
                {isService ? (
                <div className="cj-linea mt-2.5 grid grid-cols-3 border-t pt-1.5">
                      <button
                        type="button"
                        aria-pressed={featuredId === row.id}
                        onClick={() => void toggleFeatured(row)}
                        className={cn(ACCION, featuredId === row.id ? "cj-amarillo" : "cj-suave")}
                        title={featuredId === row.id ? "Quitar de destacado" : "Marcar como destacado en la página pública"}
                      >
                        <Crown className="h-4 w-4" />
                        {featuredId === row.id ? "Destacado" : "Destacar"}
                      </button>
                      <button
                        type="button"
                        aria-pressed={promoIds.includes(row.id)}
                        onClick={() => void togglePromo(row)}
                        className={cn(ACCION, promoIds.includes(row.id) ? "cj-naranja" : "cj-suave")}
                        title={promoIds.includes(row.id) ? "Quitar el distintivo Promo" : "Mostrar el distintivo Promo en la página pública"}
                      >
                        <Tag className="h-4 w-4" />
                        {promoIds.includes(row.id) ? "En promo" : "Promo"}
                      </button>
                  <button type="button" onClick={() => openEdit(row)} className={cn(ACCION, "cj-violeta")}>
                    <Pencil className="h-4 w-4" />
                    Editar
                  </button>
                </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
          </>
        )}
      </div>

      <PriceEditorModal
        open={modalOpen}
        mode={editing ? "edit" : "new"}
        isService={isService}
        form={form}
        setForm={setForm}
        guardados={guardados}
        onClose={() => setModalOpen(false)}
        onSave={saveItem}
        onDelete={() => editing && requestDeleteItem(editing)}
        saving={saving}
        catalogCategories={categories}
        onUploadImage={uploadBookingImage}
        onCreateCategory={createCategory}
        onRenameCategory={(c) => void renameCategory(c)}
        onDeleteCategory={deleteCategory}
        serviceId={editing && !String(editing.id).startsWith("new_") ? editing.id : null}
        featuredOthers={
          visibleRows.filter((r) => r.id !== editing?.id && bookingConfig[r.id]?.show).length
        }
      />
      <ConfirmDialog
        open={!!confirmDelItem}
        title={isService ? "Eliminar servicio" : "Eliminar producto"}
        message={`¿Deseás eliminar "${confirmDelItem?.name}"?`}
        onConfirm={doRemoveItem}
        onCancel={() => setConfirmDelItem(null)}
      />
      {/* Selector del botón +: Agregar servicio / Categorías. */}
      {addMenuOpen && typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10040] flex items-end justify-center bg-black/70 p-4 pb-10 backdrop-blur-sm"
            onClick={() => setAddMenuOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm space-y-1.5 rounded-[28px] border border-violet-400/45 bg-[#08070f] p-2.5 shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9),0_0_40px_-14px_rgba(139,92,246,0.6)] [background-image:radial-gradient(120%_60%_at_85%_0%,rgba(79,125,255,0.18),transparent_60%),radial-gradient(110%_60%_at_0%_100%,rgba(139,92,246,0.2),transparent_62%)]"
            >
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  openNew();
                }}
                className="flex h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-lg font-semibold text-white transition hover:bg-violet-500/20"
              >
                <Plus className="h-6 w-6 text-violet-200" />
                Agregar {isService ? "servicio" : "producto"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  setCategoryManagerOpen(true);
                }}
                className="flex h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-lg font-semibold text-white transition hover:bg-violet-500/20"
              >
                <FolderPlus className="h-6 w-6 text-violet-200" />
                Categorías
              </button>
              <button
                type="button"
                onClick={() => setAddMenuOpen(false)}
                className="h-12 w-full rounded-2xl text-base font-semibold text-white/60 transition hover:text-white"
              >
                Cancelar
              </button>
            </div>
          </div>,
          document.body,
        )}
      {/* "Agregar categoría": administración centralizada de categorías
          (crear, editar, eliminar, reordenar por arrastre).
          Porteado a document.body + mismo patrón de altura que
          PriceEditorModal (items-start, max-h que reserva la barra de
          navegación inferior + safe-area, cabecera fija y solo la lista con
          scroll interno) — sin el portal, este modal vive dentro del <div
          className="relative z-10"> de AppShell y pierde contra la barra de
          navegación inferior (fixed, z-40, fuera de ese wrapper): por eso en
          mobile el final de la lista quedaba tapado y sin poder tocarse.
          useBodyScrollLock(categoryManagerOpen) arriba evita que el scroll
          del dedo se filtre a la página de atrás en iOS.
          El orden que se arma acá (customServiceCategories/
          customCatalogCategories, persistido en
          business_settings.schedule._categories) es la misma fuente que
          usan las pestañas de esta pantalla y la página pública — no hace
          falta sincronizar nada aparte. */}
      {categoryManagerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/70 backdrop-blur-sm p-4 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4 [overscroll-behavior:contain]"
            onClick={() => {
              setCategoryManagerOpen(false);
              setNewCategoryManagerInput("");
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex w-full max-w-sm flex-col overflow-hidden rounded-[28px] border border-violet-400/45 bg-[#08070f] shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9)] [background-image:radial-gradient(120%_50%_at_85%_0%,rgba(79,125,255,0.16),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.18),transparent_62%)] max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] lg:max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-1rem)]"
            >
              <div className="shrink-0 space-y-4 border-b border-white/5 p-4">
                <div className="flex items-center justify-between">
                  <div className="text-xl font-semibold text-white">Categorías</div>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryManagerOpen(false);
                      setNewCategoryManagerInput("");
                    }}
                    className="grid h-10 w-10 place-items-center rounded-full bg-white/[0.06] text-lg text-white/70"
                    aria-label="Cerrar"
                  >
                    ✕
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    autoFocus
                    value={newCategoryManagerInput}
                    onChange={(e) => setNewCategoryManagerInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        if (createCategory(newCategoryManagerInput)) setNewCategoryManagerInput("");
                      }
                    }}
                    placeholder="Nueva categoría"
                    maxLength={MAX_CATEGORY_NAME_LENGTH}
                    className="h-12 min-w-0 flex-1 rounded-full border border-white/10 bg-black/30 px-4 text-base text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (createCategory(newCategoryManagerInput)) setNewCategoryManagerInput("");
                    }}
                    className="h-12 shrink-0 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-base font-semibold text-white transition hover:opacity-95"
                  >
                    Crear
                  </button>
                </div>
              </div>

              {categories.length > 0 && (
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-4 [overscroll-behavior:contain]">
                  <div className="px-1 pb-1.5 text-base text-white/60">
                    Mantené apretado y arrastrá para ordenar.
                  </div>
                  {categories.map((category) => (
                    <div
                      key={category}
                      ref={categoryManagerReorder.setNodeRef(category)}
                      onPointerDown={(event) => categoryManagerReorder.startPress(category, event)}
                      className={cn(
                        "flex touch-none items-center gap-2 rounded-2xl bg-white/[0.05] px-3 py-2.5 ring-1 ring-white/10 transition-colors duration-150 select-none [-webkit-touch-callout:none]",
                        categoryManagerReorder.draggingId === category &&
                          "z-50 shadow-[0_8px_20px_-6px_rgba(139,92,246,0.5)] ring-2 ring-violet-400/50",
                      )}
                    >
                      <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                      <span className="min-w-0 flex-1 truncate text-lg font-semibold text-white">{category}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => renameCategory(category)}
                          className="grid h-11 w-11 place-items-center rounded-full bg-violet-500/15 text-violet-100 ring-1 ring-violet-400/30"
                          aria-label={`Renombrar ${category}`}
                        >
                          <Pencil className="h-4.5 w-4.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCategory(category)}
                          className="grid h-11 w-11 place-items-center rounded-full bg-red-500/10 text-red-300 ring-1 ring-red-400/30 transition"
                          aria-label={`Eliminar ${category}`}
                        >
                          <Trash2 className="h-4.5 w-4.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
      {/* Category rename modal — porteado a document.body, z-[10000]: se
          abre desde adentro de "Agregar categoría" (categoryManagerOpen,
          z-[9999] portaled), así que tiene que quedar por encima de ese
          modal en vez de tapado detrás. */}
      {catModal &&
        typeof document !== "undefined" &&
        createPortal(
        <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="rounded-[28px] border border-violet-400/45 bg-[#08070f] p-6 shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9)] [background-image:radial-gradient(120%_50%_at_85%_0%,rgba(79,125,255,0.16),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.18),transparent_62%)] w-full max-w-sm space-y-5">
            <div className="text-xl font-semibold text-white">Renombrar categoría</div>
            <input
              autoFocus
              value={catInputVal}
              onChange={(e) => setCatInputVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitCatModal();
                if (e.key === "Escape") setCatModal(null);
              }}
              placeholder="Nombre de la categoría"
              maxLength={MAX_CATEGORY_NAME_LENGTH}
              className={campoCls}
            />
            <div className="flex gap-3">
              <button
                onClick={() => setCatModal(null)}
                className="h-12 flex-1 rounded-full border border-white/25 bg-white/15 text-base font-bold text-white transition active:scale-95"
              >
                Cancelar
              </button>
              <button
                onClick={submitCatModal}
                className="h-12 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white shadow-[0_6px_22px_-4px_rgba(124,92,255,0.9)] transition active:scale-95"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {/* Item/service quick rename modal (double click) */}
      {itemRenameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="glass rounded-2xl p-6 max-w-sm w-full mx-4 ring-1 ring-white/10 space-y-4">
            <div className="font-display font-semibold text-base">
              Renombrar {isService ? "servicio" : "ítem"}
            </div>
            <input
              autoFocus
              value={itemRenameVal}
              onChange={(e) => setItemRenameVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitItemRename();
                if (e.key === "Escape") setItemRenameTarget(null);
              }}
              placeholder={isService ? "Nombre del servicio" : "Nombre del ítem"}
              maxLength={MAX_ITEM_NAME_LENGTH}
              className="w-full rounded-xl bg-white/5 ring-1 ring-white/10 px-4 py-2.5 text-sm focus:outline-none focus:ring-primary/40"
            />
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setItemRenameTarget(null)}
                className="px-4 py-2 rounded-xl text-sm bg-white/5 hover:bg-white/10 ring-1 ring-white/10 transition"
              >
                Cancelar
              </button>
              <button
                onClick={submitItemRename}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-sky-400 to-violet-500 text-white transition"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={!!confirmDelCat}
        title="Eliminar categoría"
        message={`¿Eliminar la categoría "${confirmDelCat}"? ${isService ? "Sus servicios" : "Sus productos"} no se borran: quedan en Todos.`}
        onConfirm={doDeleteCategory}
        onCancel={() => setConfirmDelCat(null)}
      />
      {/* La categoría tiene ítems: hay que decidir a dónde van antes de
          poder borrarla — nunca se eliminan ni desactivan automáticamente.
          Porteado a document.body, z-[10000]: se dispara desde adentro de
          "Agregar categoría" (categoryManagerOpen, z-[9999] portaled). */}
      {moveItemsModal &&
        typeof document !== "undefined" &&
        createPortal(
        <div className="fixed inset-0 z-[10060] grid place-items-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass rounded-2xl p-6 max-w-sm w-full ring-1 ring-white/10 space-y-4">
            <div>
              <div className="font-display font-semibold text-base">
                Mover {isService ? "servicios" : "productos"} antes de eliminar
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                "{moveItemsModal.category}" tiene {moveItemsModal.itemCount}{" "}
                {isService ? "servicio" : "producto"}
                {moveItemsModal.itemCount === 1 ? "" : "s"}. Elegí a dónde
                moverlos para poder eliminar la categoría.
              </p>
            </div>
            <select
              value={moveTargetCategory}
              onChange={(e) => setMoveTargetCategory(e.target.value)}
              className="w-full rounded-xl bg-white/5 ring-1 ring-white/10 px-4 py-2.5 text-sm focus:outline-none focus:ring-primary/40"
            >
              {categories
                .filter((c) => c !== moveItemsModal.category)
                .map((c) => (
                  <option key={c}>{c}</option>
                ))}
            </select>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setMoveItemsModal(null)}
                className="px-4 py-2 rounded-xl text-sm bg-white/5 hover:bg-white/10 ring-1 ring-white/10 transition"
              >
                Cancelar
              </button>
              <button
                onClick={moveItemsAndDeleteCategory}
                disabled={!moveTargetCategory}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-sky-400 to-violet-500 text-white transition disabled:opacity-50"
              >
                Mover y eliminar
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      <FloatingSaveButton visible={catsPendientes.length > 0} saving={guardandoCats} raised={hasPending && saveStalled} onClick={() => void guardarCategoriasPendientes()} />
      <FloatingSaveButton
        visible={hasPending && saveStalled}
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("clippr:save-settings", { detail: { section: isService ? "servicios" : "catalogo", silent: false } }),
          )
        }
      />
    </>
  );
}

// Pestaña fija con todo junto: es la de siempre al entrar y no se puede eliminar.
const TODOS = "Todos";

export function ServiciosSection() {
  return <PriceCatalogSection kind="servicios" />;
}

export function CatalogoSection() {
  return <PriceCatalogSection kind="catalogo" />;
}
