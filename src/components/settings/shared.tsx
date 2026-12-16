import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type PriceRow = {
  id: string;
  name: string;
  price: number;
  duration_min: number | null;
  category: string | null;
  active: boolean | null;
  stock?: number | null;
  stock_min?: number | null;
  stock_critical?: number | null;
  cash_discount?: number | null;
  staff_price_mode?: "none" | "percent" | "fixed" | null;
  staff_discount_percent?: number | null;
  staff_fixed_price?: number | null;
};

// ─────────── Superficies del estilo Clippr ───────────
// Tarjeta grande y redondeada con luz azul→violeta, casi sin bordes: se separa por espacio, fondo y sombra.
// Usa bg-white/… y text-white, que el modo claro ya reasigna, así que funciona en claro y oscuro.
export const SUPERFICIE_CLIPPR_CLASE =
  "superficie-clippr rounded-2xl bg-white/[0.04] p-4";
export const SUPERFICIE_CLIPPR_FONDO =
  "radial-gradient(120% 100% at 100% 0%, rgba(79,125,255,.26), transparent 60%), radial-gradient(100% 90% at 0% 100%, rgba(139,92,246,.2), transparent 65%)";

export function SuperficieClippr({ id, className, children }: { id?: string; className?: string; children: React.ReactNode }) {
  return (
    <div id={id} className={cn(SUPERFICIE_CLIPPR_CLASE, className)} style={{ backgroundImage: SUPERFICIE_CLIPPR_FONDO }}>
      {children}
    </div>
  );
}

/** Opción seleccionable sin caja propia: la elegida se resalta con el degradé Clippr, suave. */
export function OpcionClippr({
  id,
  activa,
  disabled,
  onSelect,
  titulo,
  detalle,
}: {
  id?: string;
  activa: boolean;
  disabled?: boolean;
  onSelect: () => void;
  titulo: React.ReactNode;
  detalle?: React.ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      role="radio"
      aria-checked={activa}
      disabled={disabled}
      onClick={() => !activa && onSelect()}
      className={cn(
        "flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors",
        activa ? "opcion-clippr-activa bg-gradient-to-r from-sky-500/25 to-violet-500/25" : "active:bg-white/[0.05]",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full",
          activa ? "bg-gradient-to-br from-sky-400 to-violet-500" : "border border-white/30",
        )}
      >
        {activa && <span className="h-2 w-2 rounded-full bg-white" />}
      </span>
      <span>
        <span className="block text-sm font-semibold text-white">{titulo}</span>
        {detalle ? <span className="block text-[13px] leading-snug text-white/70">{detalle}</span> : null}
      </span>
    </button>
  );
}

/** Ícono de información en círculo suave (área táctil de 40 px). */
export function ChipInfo({ onClick, disabled, label = "Cómo funciona", children }: { onClick: () => void; disabled?: boolean; label?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className="cj-violeta -my-2 -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full disabled:opacity-40"
    >
      <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-sky-500/25 to-violet-500/25">{children}</span>
    </button>
  );
}

/** Segmentado Clippr (referencia: pestañas de Página pública): un contenedor en píldora con halo y la opción activa como píldora interna con degradé suave. */
export function SegmentadoClippr<T extends string>({
  opciones,
  valor,
  onChange,
  className,
  size = "md",
  unaLinea = false,
}: {
  opciones: ReadonlyArray<{ id: T; label: React.ReactNode; icono?: React.ComponentType<{ className?: string }>; badge?: number }>;
  valor: T;
  onChange: (id: T) => void;
  className?: string;
  /** md: el de Página pública. lg: más alto y con letra e ícono grandes (Bolsa de trabajo). */
  size?: "md" | "lg";
  /** Etiqueta siempre en una línea (texto algo más chico, ícono pegado al texto): para pantallas angostas. */
  unaLinea?: boolean;
}) {
  const lg = size === "lg";
  return (
    <div className={cn("cj-menu flex rounded-full", lg ? "gap-1 p-1.5" : "gap-0.5 p-1", className)}>
      {opciones.map((o) => {
        const Icono = o.icono;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={valor === o.id}
            onClick={() => onChange(o.id)}
            className={cn(
              "cj-chip relative inline-flex min-w-0 flex-1 basis-0 items-center justify-center",
              lg ? (unaLinea ? "h-12 gap-1 !whitespace-nowrap !px-1 !text-[0.9rem]" : "h-12 gap-1.5 !whitespace-normal !px-1.5 !text-[1.0625rem] leading-[1.1]") : "h-9 gap-1.5 !px-2 !text-[0.78rem]",
            )}
          >
            {Icono ? <Icono className={cn("shrink-0", lg ? (unaLinea ? "h-4 w-4" : "h-5 w-5") : "h-3.5 w-3.5")} /> : null}
            <span className={cn("max-w-full", lg && !unaLinea ? "line-clamp-2 text-center" : "truncate")}>{o.label}</span>
            {!!o.badge && o.badge > 0 && (
              <span className="absolute -right-0.5 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-xs font-bold text-white">{o.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SectionCard({
  label,
  headerRight,
  children,
  id,
  clippr = false,
  className,
}: {
  /** Estilo Clippr: tarjeta con luz y título en minúscula, blanco y semibold. */
  clippr?: boolean;
  // Normalmente un string, pero acepta cualquier nodo (ej. ícono + texto
  // coloreados) para secciones que quieren reforzar su identidad visual.
  label: React.ReactNode;
  // Elemento opcional alineado a la derecha del label (ej. un switch que
  // habilita/deshabilita el contenido de la sección).
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
  className?: string;
}) {
  // Todas las tarjetas de Configuración usan la misma superficie Clippr (la variante `clippr` solo cambia el título).
  return (
    <SuperficieClippr id={id} className={className}>
      {label ? (
        <div className={cn("flex items-center justify-between gap-3", headerRight ? "mb-3" : "mb-4")}>
          <div className={clippr ? "text-base font-bold text-white" : "text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70"}>
            {label}
          </div>
          {headerRight}
        </div>
      ) : null}
      {children}
    </SuperficieClippr>
  );
}

export function reportSaveStatus(status: "saving" | "saved") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("clippr:save-status", { detail: { status } }),
  );
}

// Secciones con guardado manual avisan acá si tienen cambios sin guardar; la
// página de Configuración lo consulta antes de dejar la sección (y, si el
// usuario descarta, vuelve a montar la sección para recargar lo guardado).
export type UnsavedGuard = { isDirty: () => boolean };
// Varias secciones pueden convivir en una pantalla (ej. Página de reservas + Horarios):
// hay cambios sin guardar si cualquiera de ellas los tiene.
const unsavedGuards = new Set<UnsavedGuard>();
export function registerUnsavedGuard(guard: UnsavedGuard) {
  unsavedGuards.add(guard);
  return () => {
    unsavedGuards.delete(guard);
  };
}
export function getUnsavedGuard(): UnsavedGuard | null {
  if (unsavedGuards.size === 0) return null;
  return { isDirty: () => Array.from(unsavedGuards).some((g) => g.isDirty()) };
}

export function useUnsavedGuard(dirty: boolean) {
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  React.useEffect(() => {
    const quitar = registerUnsavedGuard({ isDirty: () => dirtyRef.current });
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      quitar();
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
}

// Botón flotante "Guardar cambios": solo aparece cuando hay algo sin guardar.
export function FloatingSaveButton({
  visible,
  saving,
  onClick,
  raised,
  solido,
}: {
  visible: boolean;
  saving?: boolean;
  onClick: () => void;
  // Sube el botón para no pisar otro botón flotante (ej. "Vista previa").
  raised?: boolean;
  // Violeta liso, sin degradado (Página de reservas).
  solido?: boolean;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      disabled={saving}
      onClick={onClick}
      className={cn("fixed right-4 z-40 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition active:scale-95 disabled:opacity-60 md:bottom-6 md:right-8", solido && "pr-guardar bg-none", raised ? "bottom-[calc(10.75rem+env(safe-area-inset-bottom))]" : "bottom-[calc(6rem+env(safe-area-inset-bottom))]")}
    >
      {saving ? "Guardando…" : "Guardar cambios"}
    </button>
  );
}

export function markSettingsDirty() {
  // Configuración guarda automáticamente o mediante botones propios de cada panel.
  // No disparamos más el estado global de "cambios sin guardar" para evitar
  // el modal al cambiar de sección/cerrar editores.
}

// Optimiza una imagen del lado del cliente: redimensiona (sin agrandar) dentro de
// maxW x maxH y la convierte a WebP (cae a JPEG si el navegador no soporta WebP).
// Detecta el rectángulo real del contenido no-transparente de una imagen
// (para recortar el "aire" alrededor de logos con mucho padding
// transparente). Escanea sobre una versión achicada (barata en CPU incluso
// para archivos grandes) y mapea el resultado de vuelta a las coordenadas
// originales para no perder resolución al recortar. Devuelve null si no
// hay canvas, si el escaneo falla, o si el contenido ya ocupa casi todo el
// lienzo (no vale la pena recortar un margen insignificante).
function findOpaqueBounds(
  img: HTMLImageElement,
): { x: number; y: number; w: number; h: number } | null {
  const SCAN_MAX = 300;
  const ALPHA_THRESHOLD = 10;
  const scale = Math.min(1, SCAN_MAX / Math.max(img.width, img.height));
  const sw = Math.max(1, Math.round(img.width * scale));
  const sh = Math.max(1, Math.round(img.height * scale));
  const scanCanvas = document.createElement("canvas");
  scanCanvas.width = sw;
  scanCanvas.height = sh;
  const scanCtx = scanCanvas.getContext("2d");
  if (!scanCtx) return null;
  scanCtx.drawImage(img, 0, 0, sw, sh);
  let data: Uint8ClampedArray;
  try {
    data = scanCtx.getImageData(0, 0, sw, sh).data;
  } catch {
    return null;
  }
  let minX = sw, minY = sh, maxX = -1, maxY = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (data[(y * sw + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  if (maxX - minX + 1 >= sw * 0.98 && maxY - minY + 1 >= sh * 0.98) return null;
  const scaleBackX = img.width / sw;
  const scaleBackY = img.height / sh;
  const x = Math.max(0, Math.floor(minX * scaleBackX));
  const y = Math.max(0, Math.floor(minY * scaleBackY));
  const w = Math.min(img.width - x, Math.ceil((maxX - minX + 1) * scaleBackX));
  const h = Math.min(img.height - y, Math.ceil((maxY - minY + 1) * scaleBackY));
  return { x, y, w, h };
}

export async function processImage(
  file: File,
  maxW: number,
  maxH: number,
  quality = 0.8,
  // trimTransparent: recorta el margen transparente antes de escalar (ver
  // findOpaqueBounds) — para logos/escudos con mucho padding transparente
  // en el archivo original, así el contenido visible siempre aprovecha el
  // máximo del lienzo final en vez de quedar "flotando" chico adentro.
  // Solo tiene efecto si la imagen realmente tiene canal alfa con margen
  // transparente real; una foto opaca (JPEG) sale sin cambios.
  options?: { trimTransparent?: boolean },
): Promise<{ blob: Blob; ext: string; type: string }> {
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(new Error("No se pudo leer la imagen"));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("No se pudo cargar la imagen"));
    i.src = dataUrl;
  });
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (options?.trimTransparent) {
    const bounds = findOpaqueBounds(img);
    if (bounds) {
      sx = bounds.x;
      sy = bounds.y;
      sw = bounds.w;
      sh = bounds.h;
    }
  }
  const ratio = Math.min(maxW / sw, maxH / sh, 1);
  const w = Math.max(1, Math.round(sw * ratio));
  const h = Math.max(1, Math.round(sh * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo procesar la imagen");
  // "high" en vez del smoothing por defecto del navegador (a veces "low"):
  // se nota sobre todo achicando gráficos con bordes marcados (logos,
  // escudos) — sin esto el downscale puede verse borroso/con artefactos
  // aunque el archivo final tenga buena resolución.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const toBlob = (type: string) =>
    new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), type, quality),
    );
  let blob = await toBlob("image/webp");
  let ext = "webp";
  let type = "image/webp";
  // Safari/iPhone no guarda WebP: en vez de null devuelve un PNG SIN comprimir (fotos de 3-4 MB que se
  // descargan en cada visita). Si no salió WebP: logos con transparencia quedan en PNG (ya achicado a
  // maxW×maxH); todo lo demás pasa a JPEG, que comprime en todos los navegadores.
  if (!blob || blob.type !== "image/webp") {
    const png = options?.trimTransparent && blob && blob.type === "image/png" ? blob : null;
    blob = png ?? (await toBlob("image/jpeg"));
    ext = png ? "png" : "jpg";
    type = png ? "image/png" : "image/jpeg";
  }
  if (!blob) throw new Error("No se pudo procesar la imagen");
  return { blob, ext, type };
}

export function Toggle({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cn(
        // shrink-0: sin esto, dentro de una fila flex angosta (ej. un modal
        // en mobile con label largo al lado) el track de 44px podía
        // comprimirse por flexbox mientras el circulito seguía
        // desplazándose translate-x-[22px] fijo, pensado para el ancho
        // completo — el resultado era el circulito saliéndose del track ya
        // achicado. overflow-hidden es una segunda garantía: aunque algo
        // más algún día empuje el circulito de más, nunca se va a ver
        // sobresaliendo del pill redondeado.
        "relative h-6 w-11 shrink-0 overflow-hidden rounded-full transition-colors duration-200 ring-1",
        on
          ? "bg-gradient-to-r from-sky-400 to-violet-500 ring-violet-400/45"
          : "bg-white/5 ring-white/10",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200",
          on ? "translate-x-[20px]" : "translate-x-0",
        )}
      />
    </button>
  );
}

// ─────────── ConfirmDialog ───────────
export function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  confirmLabel = "Eliminar",
  danger = true,
}: {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  danger?: boolean;
}) {
  if (!open) return null;
  if (typeof document === "undefined") return null;
  // Portal a document.body (igual que PriceEditorModal/AddEmployeeModal):
  // este diálogo se dispara a menudo desde ADENTRO de otro modal ya
  // porteado a body con z-[9999] (p.ej. "Editar servicio"). Si ConfirmDialog
  // se quedara montado en su lugar normal del árbol, seguiría atrapado
  // dentro del stacking context de AppShell (el <div className="relative
  // z-10"> que envuelve todo el contenido) — y ningún z-index, por alto que
  // sea, puede escapar de ahí para ganarle a un portal-sibling de body con
  // z-index propio. Body no tiene stacking context, así que acá el z-index
  // sí compara de verdad contra el modal de atrás.
  return createPortal(
    // z-[10000]: por encima de los modales de edición (z-[9999], p.ej.
    // "Editar servicio"), que quedan abiertos de fondo cuando este diálogo
    // se dispara desde adentro de ellos.
    <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="rounded-[28px] border border-violet-400/45 bg-[#08070f] p-6 shadow-[0_0_0_1px_rgba(139,92,246,0.3),0_24px_60px_-12px_rgba(0,0,0,0.9)] [background-image:radial-gradient(120%_50%_at_85%_0%,rgba(79,125,255,0.16),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.18),transparent_62%)] mx-4 w-full max-w-sm space-y-5">
        <div>
          <div className="text-xl font-semibold text-white">{title}</div>
          <div className="mt-2 text-base text-white/70">{message}</div>
        </div>
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            className="h-12 flex-1 rounded-full border border-white/25 bg-white/15 text-base font-bold text-white transition active:scale-95"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirm}
            className={cn(
              "h-12 flex-1 rounded-full text-base font-bold transition active:scale-95",
              danger
                ? "border border-red-400/50 bg-red-500/25 text-red-100"
                : "bg-gradient-to-r from-sky-400 to-violet-500 text-white",
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export const inputCls =
  "w-full rounded-lg bg-white/5 ring-1 ring-white/10 px-3 py-2.5 text-sm focus:outline-none focus:ring-primary/40";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70 mb-1.5">
        {label}
      </div>
      {children}
      {hint && (
        <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>
      )}
    </div>
  );
}

export function normalizePublicBooleanMap(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key.trim().length > 0)
      .map(([key, next]) => [key, next !== false]),
  );
}

export function getPublicVisibility(schedule: Record<string, unknown>) {
  return (schedule._publicVisibility ?? {}) as Record<string, unknown>;
}

// Título de tarjeta con ícono de color (estilo Clippr).
export const TITULO_TONOS = {
  sky: "bg-sky-400/20 text-sky-300",
  emerald: "bg-emerald-400/20 text-emerald-300",
  violet: "bg-violet-400/25 text-violet-300",
  amber: "bg-amber-400/20 text-amber-300",
  rose: "bg-rose-400/20 text-rose-300",
  cyan: "bg-cyan-400/20 text-cyan-300",
  emeraldOscuro: "bg-black/30 text-violet-300 ring-1 ring-white/10",
  violetOscuro: "bg-black/30 text-violet-300 ring-1 ring-white/10",
} as const;
export function Titulo({ icon: Icon, tono, children }: { icon: React.ComponentType<{ className?: string }>; tono: keyof typeof TITULO_TONOS; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-3 text-lg">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", TITULO_TONOS[tono])}>
        <Icon className="h-5 w-5" />
      </span>
      {children}
    </span>
  );
}
