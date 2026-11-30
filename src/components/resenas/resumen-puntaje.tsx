import { textoCantidad, textoPromedio } from "@/lib/texto-resenas";
import { Estrellas } from "@/components/resenas/tarjeta-resena";

/** Puntaje promedio, cantidad y cuántas reseñas hay de cada estrella. */
export function ResumenPuntaje({ promedio, cantidad, porEstrella }: { promedio: number | null; cantidad: number; porEstrella: { estrellas: number; cantidad: number }[] }) {
  return (
    <section className="cj-tarjeta p-3.5">
      <div className="flex items-center gap-4">
        <div className="shrink-0 text-center">
          <div className="cj-texto text-4xl font-bold leading-none">{promedio == null ? "—" : textoPromedio(promedio)}</div>
          <div className="mt-1.5"><Estrellas valor={Math.round(promedio ?? 0)} clase="h-3.5 w-3.5" /></div>
          <div className="cj-suave mt-1 text-xs">{textoCantidad(cantidad)}</div>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          {porEstrella.map((p) => (
            <div key={p.estrellas} className="flex items-center gap-2">
              <span className="cj-suave w-6 text-xs tabular-nums">{p.estrellas}★</span>
              <span className="pr-campo h-2 flex-1 overflow-hidden rounded-full">
                <span className="block h-full" style={{ width: `${cantidad ? (p.cantidad / cantidad) * 100 : 0}%`, background: "#F5B301" }} />
              </span>
              <span className="cj-suave w-7 text-right text-xs tabular-nums">{p.cantidad}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
