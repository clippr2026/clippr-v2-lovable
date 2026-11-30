import * as React from "react";
import { BadgeCheck, ChevronDown, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { formatReviewDate } from "@/components/public-reviews";
import { textoCantidad, textoPromedio } from "@/lib/texto-resenas";

export type ComentarioProfesional = {
  id: string;
  cliente: string;
  estrellas: number;
  comentario: string | null;
  fecha: string;
  negocio: string;
  verificada: boolean;
  respuesta: string | null;
};

/** «Ver reseñas» de un profesional (bolsa de trabajo y solicitudes): todo su historial. */
export function ComentariosProfesional({ cantidad, promedio, comentarios, userId }: { cantidad: number; promedio: number | null; comentarios?: ComentarioProfesional[] | null; userId?: string | null }) {
  const [abierto, setAbierto] = React.useState(false);
  const [traidos, setTraidos] = React.useState<ComentarioProfesional[] | null>(null);
  const lista = comentarios ?? traidos;
  if (!cantidad || promedio == null) return <p className="text-base text-white/60">Sin reseñas todavía</p>;
  const valor = Number(promedio);
  // Sin sesión no se conoce a la persona: se ve el puntaje, sin listado.
  const hayListado = Boolean(comentarios || userId);

  const alternar = () => {
    setAbierto(!abierto);
    if (!lista && userId) void (supabase as any).rpc("professional_reviews", { p_user: userId }).then(({ data }: { data: ComentarioProfesional[] | null }) => setTraidos(data ?? []));
  };

  return (
    <div>
      <button type="button" disabled={!hayListado} onClick={alternar} aria-expanded={abierto} className="flex items-center gap-1.5" aria-label={`${textoPromedio(valor)} de 5 estrellas, ${textoCantidad(cantidad)}${hayListado ? ". Ver reseñas" : ""}`}>
        <span className="inline-flex gap-0.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={cn("h-4 w-4 fill-current", n > Math.round(valor) && "opacity-25")} style={{ color: "#F5B301" }} />
          ))}
        </span>
        <span className="text-base font-semibold text-white/80" aria-hidden="true">{textoPromedio(valor)} ({cantidad})</span>
        {hayListado ? <ChevronDown className={cn("h-4 w-4 text-violet-300 transition-transform", abierto && "rotate-180")} /> : null}
      </button>
      {abierto ? (
        <div className="mt-2 max-h-96 space-y-2 overflow-y-auto">
          {!lista ? <p className="text-sm text-white/50">Cargando…</p> : null}
          {lista?.map((c) => (
            <div key={c.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex gap-0.5" aria-label={`${c.estrellas} de 5 estrellas`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} className={cn("h-3.5 w-3.5 fill-current", n > c.estrellas && "opacity-25")} style={{ color: "#F5B301" }} />
                  ))}
                </span>
                <span className="text-xs text-white/50">{formatReviewDate(c.fecha)}</span>
              </div>
              {c.comentario ? <p className="mt-1.5 break-words text-sm text-white/85">{c.comentario}</p> : null}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-white/55">
                <span className="font-semibold">{c.cliente}</span> · {c.negocio}
                {c.verificada ? (
                  <span className="inline-flex items-center gap-1"><BadgeCheck className="h-3.5 w-3.5" style={{ color: "#1DA1F2" }} /> Verificado</span>
                ) : null}
              </p>
              {c.respuesta ? <p className="mt-1.5 border-l-2 border-white/10 pl-2.5 text-sm text-white/60">{c.respuesta}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
