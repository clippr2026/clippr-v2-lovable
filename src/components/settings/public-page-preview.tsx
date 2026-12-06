import { enlaceNegocio } from "@/lib/enlaces-publicos";
import * as React from "react";
import { createPortal } from "react-dom";
import { Loader2, Maximize2, Monitor, Pencil, Smartphone, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type PreviewDraft = {
  colors: { primary: string; secondary: string; accent: string; buttonText: string };
  theme: "dark" | "light";
  font: string | null;
  coverPosition: string;
  avatarPosition: string;
  coverUrl: string;
  avatarUrl: string;
  name: string;
  effect: string;
  bg: string;
  decor: string;
  // Cada vez que sube, la vista previa reproduce el efecto (carga con el logo + animación de entrada).
  effectNonce: number;
  // Todo lo que se escribe en el editor viaja en vivo, sin guardar: la vista previa muestra el borrador.
  neon?: string;
  // Horarios del local tal como se editan (días, apertura, cierre y descanso).
  schedule?: Record<string, unknown>;
  address?: string;
  phone?: string;
  email?: string;
  instagram?: string;
  description?: string;
  startDate?: string;
  additionalInfo?: string[];
  portfolioUrls?: string[];
  portfolioPositions?: string[];
  featuredClients?: unknown[];
  featuredPositions?: Record<string, string>;
};

// Vista previa de la página pública, en vivo: el iframe carga la página real
// (?preview=1) y recibe por postMessage lo que se está editando (colores, letra,
// imágenes y nombre) sin esperar al guardado. El resto de los datos se ve al
// recargarse la vista, que ocurre sola después de guardar (refreshKey).
export function PublicPagePreview({
  slug,
  draft,
  refreshKey,
  onClose,
  onEditor,
  large = false,
  reserve = 170,
  focusSection,
  onPosition,
  completa = false,
  modoInicial = "mobile",
}: {
  /** Pantalla completa (celular): solo la página, sin marco, ocupando toda la pantalla. */
  completa?: boolean;
  modoInicial?: "mobile" | "web";
  /** Se llama cuando se arrastra una imagen en la vista previa (portada, perfil o portafolio). */
  onPosition?: (kind: string, index: number | string | null, position: string) => void;
  /** Sección de la página donde se muestra el campo que se está escribiendo (n cambia en cada foco). */
  focusSection?: { id: string; n: number } | null;
  slug: string;
  draft: PreviewDraft;
  refreshKey: number;
  onClose?: () => void;
  onEditor?: () => void;
  large?: boolean;
  reserve?: number;
}) {
  const [mode, setMode] = React.useState<"mobile" | "web">(modoInicial);
  const [expanded, setExpanded] = React.useState(false);
  const [boxHpx, setBoxHpx] = React.useState(0);
  const boxRef = React.useRef<HTMLDivElement | null>(null);
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = React.useState(false);
  const onPositionRef = React.useRef(onPosition);
  onPositionRef.current = onPosition;
  React.useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      if (e.source !== iframeRef.current?.contentWindow) return;
      const d = e.data as { type?: string; kind?: string; index?: number | string | null; position?: string } | null;
      if (d?.type === "clippr:preview-ready") setReady(true);
      if (d?.type === "clippr:preview-position" && typeof d.kind === "string" && typeof d.position === "string") {
        onPositionRef.current?.(d.kind, d.index ?? null, d.position);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  // Cada vez que el iframe se monta de nuevo (cambio Móvil/Web, abrir el editor) vuelve a cargar:
  // se muestra el indicador, y si el aviso no llega se saca igual a los 40 s.
  const readyTimer = React.useRef<number | undefined>(undefined);
  const setIframe = React.useCallback((node: HTMLIFrameElement | null) => {
    iframeRef.current = node;
    window.clearTimeout(readyTimer.current);
    if (node) {
      setReady(false);
      readyTimer.current = window.setTimeout(() => setReady(true), 40000);
    }
  }, []);
  const [boxW, setBoxW] = React.useState(360);
  const [vh, setVh] = React.useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));
  React.useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  React.useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setBoxW(el.clientWidth);
      setBoxHpx(el.clientHeight);
    });
    ro.observe(el);
    setBoxW(el.clientWidth);
    setBoxHpx(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const post = React.useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage({ type: "clippr:preview-draft", draft }, window.location.origin);
  }, [draft]);
  // Al cargar, la página puede no estar lista para escuchar: se reenvía lo que se está editando cuando avisa que ya cargó.
  React.useEffect(() => {
    if (ready) post();
  }, [ready, post]);

  // Móvil: celular (390 px de ancho real) dentro de un marco con notch, centrado.
  // Web: ventana de navegador (1100 px de ancho real) achicada para entrar.
  const frameW = Math.max(200, boxW - 8);
  // Alto disponible: casi todo el alto de la pantalla (menos el encabezado del panel).
  const maxH = Math.max(360, vh - reserve);
  // Web en una pantalla angosta (celular): se ve como un celular girado, de costado y a lo alto de la pantalla.
  const girado = mode === "web" && boxW < 700;
  const deviceW = mode === "mobile" ? 390 : girado ? 844 : 1100;
  const mobileInnerW = Math.min(frameW - 20, Math.floor(maxH / 2.05), large ? 560 : 520);
  const girIW = Math.max(240, Math.min(maxH - 24, 640));
  const innerW = mode === "mobile" ? mobileInnerW : girado ? girIW : frameW - 2;
  const scale = innerW / deviceW;
  const innerH = mode === "mobile" ? Math.round(innerW * 2.05) : girado ? Math.round((innerW * 390) / 844) : Math.min(Math.round(innerW * 0.66), maxH);
  const deviceH = Math.round(innerH / scale);
  void boxHpx;
  // «negocio/sucursal»: la página de una sucursal secundaria (enlace myclippr.com/<negocio>/<sucursal>).
  const previewUrl = `${typeof window !== "undefined" ? window.location.origin : ""}${slug.includes("/") ? `/${slug}` : `/negocio/${slug}`}?preview=1`;
  const frame = (
    <div className="relative" style={{ width: innerW, height: innerH }}>
    <iframe
      key={mode}
      ref={setIframe}
      title="Vista previa de la página pública"
      src={previewUrl}
      onLoad={post}
      style={{
        width: deviceW,
        height: deviceH,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        border: 0,
        background: "#fff",
        display: "block",
      }}
    />
      {!ready && (
        <div className="absolute inset-0 grid place-items-center bg-[#0a0a0f]">
          <div className="flex flex-col items-center gap-3 text-white/70">
            <Loader2 className="h-7 w-7 animate-spin" />
            <span className="text-xs">Cargando vista previa…</span>
          </div>
        </div>
      )}
    </div>
  );

  React.useEffect(() => {
    post();
  }, [post]);

  const focusRef = React.useRef<{ section: { id: string; n: number } | null; at: number }>({ section: null, at: 0 });
  React.useEffect(() => {
    if (!focusSection || !ready) return;
    focusRef.current = { section: focusSection, at: Date.now() };
    iframeRef.current?.contentWindow?.postMessage({ type: "clippr:preview-focus", section: focusSection.id }, window.location.origin);
  }, [focusSection, ready]);

  // Cuando se guardan datos que no viajan en vivo (textos, beneficios...), la página
  // se actualiza sola por adentro, sin recargar ni mostrar la pantalla de carga.
  const firstRefresh = React.useRef(true);
  React.useEffect(() => {
    if (firstRefresh.current) {
      firstRefresh.current = false;
      return;
    }
    iframeRef.current?.contentWindow?.postMessage({ type: "clippr:preview-refresh" }, window.location.origin);
    // Lo que se acaba de cambiar (por ejemplo un beneficio activado) recién aparece con la actualización:
    // se vuelve a señalar el lugar para que la vista previa quede ahí.
    const f = focusRef.current;
    if (f.section && Date.now() - f.at < 10000) {
      const t = window.setTimeout(() => {
        iframeRef.current?.contentWindow?.postMessage({ type: "clippr:preview-focus", section: f.section!.id }, window.location.origin);
      }, 1200);
      return () => window.clearTimeout(t);
    }
  }, [refreshKey]);

  if (completa) {
    // Web: la página en ancho de celular girado, ocupando la pantalla de costado.
    const deCostado = mode === "web" && boxW > 0 && boxHpx > 0;
    const escala = deCostado ? boxHpx / 844 : 1;
    return createPortal(
      <div className="fixed inset-0 z-[10070] flex flex-col bg-[#08070f] pt-[env(safe-area-inset-top)]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 px-4">
          <div className="text-sm font-semibold text-white">Vista previa</div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-white" aria-label="Salir de pantalla completa">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden">
          <iframe
            key={mode}
            ref={setIframe}
            title="Página pública a pantalla completa"
            src={previewUrl}
            onLoad={post}
            style={
              deCostado
                ? { position: "absolute", left: 0, top: 0, width: 844, height: Math.round(boxW / escala), transformOrigin: "0 0", transform: `translateX(${boxW}px) rotate(90deg) scale(${escala})`, border: 0, background: "#fff" }
                : { position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, background: "#fff" }
            }
          />
          {!ready && (
            <div className="absolute inset-0 grid place-items-center bg-[#0a0a0f]">
              <div className="flex flex-col items-center gap-3 text-white/70">
                <Loader2 className="h-7 w-7 animate-spin" />
                <span className="text-xs">Cargando vista previa…</span>
              </div>
            </div>
          )}
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <div className="rounded-2xl bg-white/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,.08),0_10px_30px_-18px_rgba(79,125,255,.5)] p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">Vista previa</div>
        <div className="flex items-center gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
            {(
              [
                { key: "mobile", label: "Móvil", Icon: Smartphone },
                { key: "web", label: "Web", Icon: Monitor },
              ] as const
            ).map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                  mode === key ? "bg-white text-slate-950" : "text-white/65 hover:bg-white/10 hover:text-white",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          {onEditor ? (
            <button
              type="button"
              onClick={onEditor}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-400 to-violet-500 px-3 text-xs font-semibold text-white"
              title="Editar la página pública"
            >
              <Pencil className="h-3.5 w-3.5" />
              Editar
            </button>
          ) : null}
          {!large ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-white/70 ring-1 ring-white/10 hover:bg-white/10"
              aria-label="Ampliar vista previa"
              title="Ampliar"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-white/70 ring-1 ring-white/10 hover:bg-white/10"
              aria-label="Cerrar vista previa"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>
      <div ref={boxRef} className="flex w-full justify-center py-2">
        {mode === "mobile" ? (
          <div
            className="relative rounded-[2.6rem] bg-zinc-900 p-[9px] shadow-[0_20px_60px_rgba(0,0,0,0.6)] ring-1 ring-white/20"
            style={{ width: innerW + 18 }}
          >
            <div className="pointer-events-none absolute left-1/2 top-[14px] z-10 h-[18px] w-[72px] -translate-x-1/2 rounded-full bg-black/90" />
            <div className="overflow-hidden rounded-[2.1rem] bg-white" style={{ width: innerW, height: innerH }}>
              {frame}
            </div>
          </div>
        ) : girado ? (
          <div className="relative" style={{ width: innerH + 18, height: innerW + 18 }}>
            <div
              className="absolute left-0 top-0 rounded-[2.2rem] bg-zinc-900 p-[9px] shadow-[0_20px_60px_rgba(0,0,0,0.6)] ring-1 ring-white/20"
              style={{ width: innerW + 18, transformOrigin: "0 0", transform: `translateX(${innerH + 18}px) rotate(90deg)` }}
            >
              <div className="pointer-events-none absolute left-[14px] top-1/2 z-10 h-[72px] w-[18px] -translate-y-1/2 rounded-full bg-black/90" />
              <div className="overflow-hidden rounded-[1.7rem] bg-white" style={{ width: innerW, height: innerH }}>
                {frame}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-xl bg-zinc-900 shadow-[0_20px_60px_rgba(0,0,0,0.5)] ring-1 ring-white/20"
            style={{ width: innerW + 2 }}
          >
            <div className="flex items-center gap-2 bg-zinc-800 px-3 py-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-300/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
              <span className="ml-2 min-w-0 flex-1 truncate rounded-md bg-black/40 px-2 py-0.5 text-[10px] text-white/55">
                {enlaceNegocio("myclippr.com", slug)}
              </span>
            </div>
            <div className="overflow-hidden bg-white" style={{ width: innerW, height: innerH, margin: "0 auto" }}>
              {frame}
            </div>
          </div>
        )}
      </div>
      {expanded && typeof window !== "undefined" && window.innerWidth < 700 ? (
        // Celular: el panel ya ocupa casi todo, así que ampliar muestra la página sola a pantalla completa.
        <PublicPagePreview
          completa
          modoInicial={mode}
          slug={slug}
          draft={draft}
          refreshKey={refreshKey}
          onPosition={onPosition}
          focusSection={focusSection}
          onClose={() => setExpanded(false)}
        />
      ) : expanded ? (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
          <div className="mx-auto max-w-6xl">
            <PublicPagePreview
              slug={slug}
              draft={draft}
              refreshKey={refreshKey}
              large
              reserve={150}
              onClose={() => setExpanded(false)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
