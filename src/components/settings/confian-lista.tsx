import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, GripVertical, Image as ImageIcon, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ElegirImagen } from "@/components/ui/elegir-imagen";
import { Toggle } from "@/components/settings/shared";
import { destinoArrastre } from "@/lib/reordenar";

export type ItemConfian = {
  id: string;
  name: string;
  category: string;
  image_url: string;
  active: boolean;
};

/** Distancia al borde de la pantalla a partir de la cual la lista se desplaza sola mientras se arrastra. */
const BORDE = 90;

function contenedorConScroll(el: HTMLElement): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

// «Confían en nosotros»: lista compacta (arrastrar para ordenar) y detalle de cada registro.
export function ConfianLista({
  items,
  posiciones,
  categorias,
  maxNombre,
  subiendoId,
  onAgregar,
  onCambiar,
  onImagen,
  onQuitar,
  onMover,
  onEnfocar,
}: {
  items: ItemConfian[];
  posiciones: Record<string, string>;
  categorias: readonly string[];
  maxNombre: number;
  subiendoId: string | null;
  /** Crea un registro vacío y devuelve su id. */
  onAgregar: () => string;
  onCambiar: (id: string, cambios: { name?: string; category?: string; active?: boolean }) => void;
  onImagen: (id: string, file: File | null) => void;
  onQuitar: (id: string) => void;
  onMover: (desde: number, hasta: number) => void;
  onEnfocar: () => void;
}) {
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [arrastre, setArrastre] = useState<{ desde: number; hasta: number; dy: number; alto: number } | null>(null);
  const cajaRef = useRef<HTMLElement>(null);
  const gesto = useRef<{ desde: number; alto: number; y0: number; y: number; scroll0: number; caja: Element; cuadro: number } | null>(null);
  const detalle = items.find((i) => i.id === detalleId) ?? null;

  useEffect(() => () => cancelAnimationFrame(gesto.current?.cuadro ?? 0), []);

  const abrir = (id: string | null) => {
    setDetalleId(id);
    onEnfocar();
    requestAnimationFrame(() => cajaRef.current?.scrollIntoView({ block: "nearest" }));
  };

  const calcular = () => {
    const g = gesto.current;
    if (!g) return;
    const dy = g.y - g.y0 + (g.caja.scrollTop - g.scroll0);
    setArrastre({ desde: g.desde, hasta: destinoArrastre(g.desde, dy, g.alto, items.length), dy, alto: g.alto });
  };
  const empezar = (e: React.PointerEvent<HTMLButtonElement>, desde: number) => {
    const fila = e.currentTarget.closest<HTMLElement>("[data-fila]");
    if (!fila || items.length < 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const caja = contenedorConScroll(fila);
    gesto.current = { desde, alto: fila.offsetHeight, y0: e.clientY, y: e.clientY, scroll0: caja.scrollTop, caja, cuadro: 0 };
    const seguir = () => {
      const g = gesto.current;
      if (!g) return;
      const paso = g.y < BORDE ? -8 : g.y > window.innerHeight - BORDE ? 8 : 0;
      if (paso) {
        const antes = g.caja.scrollTop;
        g.caja.scrollTop = antes + paso;
        if (g.caja.scrollTop !== antes) calcular();
      }
      g.cuadro = requestAnimationFrame(seguir);
    };
    gesto.current.cuadro = requestAnimationFrame(seguir);
    calcular();
  };
  const mover = (e: React.PointerEvent) => {
    if (!gesto.current) return;
    gesto.current.y = e.clientY;
    calcular();
  };
  const soltar = (guardar: boolean) => {
    const g = gesto.current;
    if (!g) return;
    cancelAnimationFrame(g.cuadro);
    const dy = g.y - g.y0 + (g.caja.scrollTop - g.scroll0);
    gesto.current = null;
    setArrastre(null);
    const hasta = destinoArrastre(g.desde, dy, g.alto, items.length);
    if (guardar && hasta !== g.desde) onMover(g.desde, hasta);
  };

  // Cuánto se corre cada fila mientras se arrastra otra.
  const corrimiento = (i: number) => {
    if (!arrastre) return 0;
    const { desde, hasta, dy, alto } = arrastre;
    if (i === desde) return dy;
    if (desde < hasta && i > desde && i <= hasta) return -alto;
    if (desde > hasta && i >= hasta && i < desde) return alto;
    return 0;
  };

  const imagen = (item: ItemConfian) =>
    item.image_url ? (
      <img src={item.image_url} alt="" className="h-full w-full object-cover" style={{ objectPosition: posiciones[item.id] }} />
    ) : (
      <ImageIcon className="cj-violeta h-5 w-5" />
    );
  const completo = (item: ItemConfian) => Boolean(item.image_url.trim() && item.name.trim());
  // Texto corto: en la fila no entra una frase larga.
  const loQueFalta = (item: ItemConfian) =>
    item.image_url.trim() ? "Falta nombre" : item.name.trim() ? "Falta imagen" : "Faltan datos";
  const visibilidad = (item: ItemConfian) => (
    <Toggle
      on={item.active}
      onChange={() => {
        // Sin imagen o nombre no se puede publicar.
        if (!item.active && !completo(item)) return;
        onCambiar(item.id, { active: !item.active });
        onEnfocar();
      }}
    />
  );

  if (detalle) {
    const subiendo = subiendoId === detalle.id;
    return (
      <section ref={cajaRef} className="cj-tarjeta scroll-mt-4 p-3.5">
        <button type="button" onClick={() => abrir(null)} className="cj-texto -ml-1 mb-3 flex items-center gap-1 text-base font-bold">
          <ChevronLeft className="cj-violeta h-5 w-5" />
          Confían en nosotros
        </button>
        <div className="cj-linea flex items-center gap-3 border-t py-3">
          <ElegirImagen className={cn("pr-campo grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl", subiendo && "opacity-50")} disabled={subiendo} onOpen={onEnfocar} onFile={(f) => onImagen(detalle.id, f)}>
            {imagen(detalle)}
          </ElegirImagen>
          <ElegirImagen className="cj-violeta text-sm font-semibold" disabled={subiendo} onOpen={onEnfocar} onFile={(f) => onImagen(detalle.id, f)}>
            {subiendo ? "Subiendo…" : detalle.image_url ? "Cambiar imagen" : "Cargar imagen"}
          </ElegirImagen>
        </div>
        <label className="cj-linea block border-t py-3">
          <span className="cj-suave mb-1.5 block text-sm font-semibold">Nombre</span>
          <input
            value={detalle.name}
            onChange={(e) => onCambiar(detalle.id, { name: e.target.value })}
            onFocus={onEnfocar}
            placeholder="Nombre"
            maxLength={maxNombre}
            className="pr-campo h-11 w-full rounded-xl px-3 text-base outline-none"
          />
        </label>
        <div className="cj-linea border-t py-3">
          <div className="cj-suave mb-2 text-sm font-semibold">Categoría</div>
          <div className="flex flex-wrap gap-2">
            {categorias.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={detalle.category === c}
                onClick={() => {
                  onCambiar(detalle.id, { category: c });
                  onEnfocar();
                }}
                className="pr-opcion rounded-full px-3 py-1.5 text-sm font-semibold"
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="cj-linea flex items-center justify-between gap-3 border-t py-3">
          <div className="min-w-0">
            <div className="cj-texto text-sm font-semibold">Visible en la página</div>
            {!completo(detalle) ? <div className="cj-suave text-xs">Falta imagen o nombre</div> : null}
          </div>
          {visibilidad(detalle)}
        </div>
        <div className="cj-linea grid grid-cols-2 gap-2 border-t pt-3">
          <button
            type="button"
            onClick={() => {
              onQuitar(detalle.id);
              abrir(null);
            }}
            className="pr-opcion cj-rojo flex h-11 items-center justify-center gap-2 rounded-full text-sm font-bold"
          >
            <Trash2 className="h-4 w-4" /> Eliminar
          </button>
          <button type="button" onClick={() => abrir(null)} className="pr-guardar h-11 rounded-full text-sm font-bold">
            Listo
          </button>
        </div>
      </section>
    );
  }

  return (
    <section ref={cajaRef} className="cj-tarjeta scroll-mt-4 p-3.5">
      <h2 className="cj-texto text-base font-bold">Confían en nosotros</h2>
      <p className="cj-suave mb-3 mt-1 text-sm leading-snug">Personas, marcas y equipos que confían en tu negocio.</p>
      <div>
        {items.map((item, i) => {
          const arrastrada = arrastre?.desde === i;
          return (
            <div
              key={item.id}
              data-fila
              style={arrastre ? { transform: `translateY(${corrimiento(i)}px)` } : undefined}
              className={cn("cj-linea flex items-center gap-2 border-t py-2.5", arrastre && !arrastrada && "transition-transform", arrastrada && "cj-tarjeta relative z-10 shadow-xl")}
            >
              <button
                type="button"
                onPointerDown={(e) => empezar(e, i)}
                onPointerMove={mover}
                onPointerUp={() => soltar(true)}
                onPointerCancel={() => soltar(false)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  const hasta = i + (e.key === "ArrowUp" ? -1 : 1);
                  if (hasta >= 0 && hasta < items.length) onMover(i, hasta);
                }}
                className="cj-suave -ml-1 grid h-11 w-6 shrink-0 cursor-grab touch-none select-none place-items-center active:cursor-grabbing"
                aria-label={`Arrastrar para ordenar ${item.name || "registro sin nombre"}`}
              >
                <GripVertical className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => abrir(item.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <span className={cn("pr-campo grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl", subiendoId === item.id && "opacity-50")}>{imagen(item)}</span>
                <span className="min-w-0">
                  <span className="cj-texto block truncate text-base font-bold leading-tight">{item.name || "Sin nombre"}</span>
                  <span className="cj-suave block truncate text-sm">{completo(item) ? item.category : loQueFalta(item)}</span>
                </span>
              </button>
              {visibilidad(item)}
              <button type="button" onClick={() => abrir(item.id)} className="cj-violeta grid h-11 w-5 shrink-0 place-items-center" aria-label={`Editar ${item.name || "registro sin nombre"}`}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
      <div className={cn(items.length > 0 && "cj-linea border-t pt-3")}>
        <button type="button" onClick={() => abrir(onAgregar())} className="pr-agregar flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition active:scale-[0.99]">
          <Plus className="h-4 w-4" /> Agregar
        </button>
      </div>
    </section>
  );
}
