import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const VIEW = 280;
const ZOOM_MAXIMO = 4;

// Recorte de una foto: se arrastra para centrar y se agranda pellizcando o con el deslizador.
// Devuelve un cuadrado (el círculo se ve al mostrarlo con bordes redondos).
export function AvatarCropper({
  src,
  onCancel,
  onDone,
  size = 512,
  quality = 0.9,
  shape = "circle",
  titulo = "Centrá la foto",
}: {
  src: string;
  onCancel: () => void;
  onDone: (file: File) => void;
  /** Lado en píxeles de la imagen final (cuadrada). */
  size?: number;
  /** Calidad de compresión (0 a 1). */
  quality?: number;
  /** Forma de la vista previa: círculo (perfil) o cuadrado (fotos de trabajos). */
  shape?: "circle" | "square";
  titulo?: string;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  // Dedos apoyados sobre la foto y distancia entre ellos al empezar a pellizcar.
  const dedos = useRef(new Map<number, { x: number; y: number }>());
  const pellizco = useRef<{ distancia: number; zoom: number } | null>(null);
  const separacion = () => {
    const [a, b] = [...dedos.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  useEffect(() => {
    const el = new Image();
    // Una foto ya publicada viene de otro dominio: sin esto no se puede volver a recortar.
    if (src.startsWith("http")) el.crossOrigin = "anonymous";
    el.onload = () => setImg(el);
    el.src = src;
  }, [src]);

  const base = img ? Math.max(VIEW / img.width, VIEW / img.height) : 1;
  const scale = base * zoom;
  const clamp = (x: number, y: number, s = scale) => {
    if (!img) return { x: 0, y: 0 };
    const mx = Math.max(0, (img.width * s - VIEW) / 2);
    const my = Math.max(0, (img.height * s - VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  };

  const agrandar = (valor: number) => {
    const z = Math.min(ZOOM_MAXIMO, Math.max(1, valor));
    setZoom(z);
    setPos((p) => clamp(p.x, p.y, base * z));
  };
  const soltar = (id: number) => {
    dedos.current.delete(id);
    pellizco.current = null;
    drag.current = null;
  };

  function save() {
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const left = VIEW / 2 + pos.x - (img.width * scale) / 2;
    const top = VIEW / 2 + pos.y - (img.height * scale) / 2;
    // Las partes transparentes quedan blancas (en JPEG saldrían negras).
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, -left / scale, -top / scale, VIEW / scale, VIEW / scale, 0, 0, size, size);
    // Safari/iPhone no guarda WebP desde un canvas (devuelve PNG pesado): en ese caso pasa a JPEG.
    canvas.toBlob(
      (webp) => {
        if (webp && webp.type === "image/webp") return onDone(new File([webp], "foto.webp", { type: "image/webp" }));
        canvas.toBlob(
          (jpg) => {
            if (jpg) onDone(new File([jpg], "foto.jpg", { type: "image/jpeg" }));
          },
          "image/jpeg",
          quality,
        );
      },
      "image/webp",
      quality,
    );
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[10050] grid place-items-center bg-black/80 p-4">
      <div className="w-full max-w-sm rounded-[28px] border border-violet-400/45 bg-[#08070f] p-5 shadow-2xl">
        <div className="text-lg font-semibold text-white">{titulo}</div>
        <div className="text-sm text-white/55">Arrastrá para acomodarla y pellizcá o usá la barra para agrandarla.</div>
        <div
          className={`relative mx-auto mt-4 touch-none overflow-hidden bg-black ring-2 ring-violet-400/50 ${shape === "circle" ? "rounded-full" : "rounded-2xl"}`}
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (dedos.current.size === 2) {
              drag.current = null;
              pellizco.current = { distancia: separacion(), zoom };
            } else {
              drag.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
            }
          }}
          onPointerMove={(e) => {
            if (dedos.current.has(e.pointerId)) dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const inicio = pellizco.current;
            if (inicio && inicio.distancia > 0) return agrandar((inicio.zoom * separacion()) / inicio.distancia);
            const d = drag.current;
            if (!d) return;
            setPos(clamp(d.x + e.clientX - d.px, d.y + e.clientY - d.py));
          }}
          onPointerUp={(e) => soltar(e.pointerId)}
          onPointerCancel={(e) => soltar(e.pointerId)}
        >
          {img && (
            <img
              src={src}
              crossOrigin={src.startsWith("http") ? "anonymous" : undefined}
              alt=""
              draggable={false}
              className="pointer-events-none absolute max-w-none select-none"
              style={{
                width: img.width * scale,
                height: img.height * scale,
                left: VIEW / 2 + pos.x - (img.width * scale) / 2,
                top: VIEW / 2 + pos.y - (img.height * scale) / 2,
              }}
            />
          )}
        </div>
        <input
          type="range"
          min={1}
          max={ZOOM_MAXIMO}
          step={0.01}
          value={zoom}
          aria-label="Zoom"
          onChange={(e) => agrandar(Number(e.target.value))}
          className="mt-4 w-full accent-violet-400"
        />
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-12 flex-1 rounded-full bg-white/5 text-base text-white/70 ring-1 ring-white/10"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!img}
            className="h-12 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-semibold text-white shadow-[0_0_22px_-6px_rgba(139,92,246,0.8)] disabled:opacity-50"
          >
            Listo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
