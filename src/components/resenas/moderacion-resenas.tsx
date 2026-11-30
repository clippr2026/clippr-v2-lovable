// Panel de Clippr → Denuncias: solo la administración general revisa y retira reseñas.
import * as React from "react";
import { Loader2, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { MOTIVOS_DENUNCIA } from "@/lib/resenas-negocio";
import { formatReviewDate } from "@/components/public-reviews";
import { cn } from "@/lib/utils";

export type FichaModeracion = {
  id: string;
  negocio: string;
  profesional: string | null;
  cliente: string;
  estrellas: number;
  comentario: string | null;
  fecha: string;
  verificada: boolean;
  retirada: string | null;
  motivo_retiro: string | null;
  denuncias: { motivo: string; detalle: string | null; quien: "business" | "professional"; fecha: string }[];
};
export type ColaModeracion = { pendientes: FichaModeracion[]; retiradas: FichaModeracion[] };

const motivo = (id: string) => MOTIVOS_DENUNCIA.find((m) => m.id === id)?.label ?? id;
const BOTON = "h-11 rounded-full px-4 text-sm font-bold disabled:opacity-40";

function Ficha({ f, onHecho }: { f: FichaModeracion; onHecho: () => void }) {
  const [accion, setAccion] = React.useState<"removed" | "dismissed" | "restored" | null>(null);
  const [texto, setTexto] = React.useState("");
  const [ocupado, setOcupado] = React.useState(false);
  const [fallo, setFallo] = React.useState("");
  const TITULOS = { removed: "Retirar reseña", dismissed: "Descartar denuncia", restored: "Restaurar reseña" } as const;

  async function confirmar() {
    if (!accion || !texto.trim()) return;
    setOcupado(true);
    setFallo("");
    const { error } = await (supabase as any).rpc("review_moderate", { p_review: f.id, p_action: accion, p_reason: texto.trim() });
    setOcupado(false);
    if (error) return setFallo(error.message || "No se pudo completar");
    onHecho();
  }

  return (
    <article className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex gap-0.5" aria-label={`${f.estrellas} de 5 estrellas`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={cn("h-4 w-4 fill-current", n > f.estrellas && "opacity-25")} style={{ color: "#F5B301" }} />
          ))}
        </span>
        <span className="text-xs text-white/50">{formatReviewDate(f.fecha)}</span>
      </div>
      <p className="mt-2 text-base font-semibold text-white">{f.cliente}{f.verificada ? " · Verificado" : ""}</p>
      <p className="text-sm text-white/60">{[f.negocio, f.profesional].filter(Boolean).join(" · ")}</p>
      {f.comentario ? <p className="mt-2 break-words text-sm text-white/85">{f.comentario}</p> : null}
      {f.denuncias.map((d, i) => (
        <p key={i} className="mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
          <b>{motivo(d.motivo)}</b> · {d.quien === "business" ? "el negocio" : "el profesional"}
          {d.detalle ? <span className="block text-amber-100/80">{d.detalle}</span> : null}
        </p>
      ))}
      {f.motivo_retiro ? <p className="mt-2 text-sm text-rose-300">Retirada: {f.motivo_retiro}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {(f.retirada ? (["restored"] as const) : (["removed", "dismissed"] as const)).map((a) => (
          <button key={a} type="button" aria-pressed={accion === a} onClick={() => { setAccion(accion === a ? null : a); setTexto(""); }} className={cn(BOTON, "ring-1", accion === a ? "bg-violet-600 text-white ring-violet-400" : "bg-white/5 text-white/85 ring-white/10")}>
            {TITULOS[a]}
          </button>
        ))}
      </div>
      {accion ? (
        <div className="mt-3 space-y-2">
          <textarea value={texto} maxLength={500} onChange={(e) => setTexto(e.target.value)} placeholder="Motivo de la decisión (queda registrado)" className="min-h-20 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-base text-white outline-none" />
          {fallo ? <p className="text-sm text-rose-300">{fallo}</p> : null}
          <button type="button" disabled={ocupado || !texto.trim()} onClick={() => void confirmar()} className={cn(BOTON, "w-full bg-violet-600 text-white")}>
            Confirmar: {TITULOS[accion].toLowerCase()}
          </button>
        </div>
      ) : null}
    </article>
  );
}

export function ModeracionResenas({ cola, error, recargar }: { cola: ColaModeracion | null; error: boolean; recargar: () => void }) {
  return (
    <section>
      <h1 className="font-display text-2xl font-semibold text-white">Denuncias de reseñas</h1>
      <p className="mt-1 text-sm text-white/60">Denunciar no oculta la reseña: se retira solo desde acá.</p>
      {error ? <p className="mt-3 text-sm text-rose-300">No se pudieron cargar las denuncias.</p> : null}
      {!cola && !error ? <Loader2 className="mt-4 h-6 w-6 animate-spin text-violet-300" /> : null}
      <div className="mt-4 space-y-2">
        {cola?.pendientes.map((f) => <Ficha key={f.id} f={f} onHecho={recargar} />)}
        {cola && cola.pendientes.length === 0 ? <p className="py-6 text-center text-sm text-white/60">No hay denuncias para revisar.</p> : null}
      </div>
      {cola?.retiradas.length ? (
        <>
          <h2 className="mt-6 text-base font-semibold text-white">Retiradas</h2>
          <div className="mt-2 space-y-2">{cola.retiradas.map((f) => <Ficha key={f.id} f={f} onHecho={recargar} />)}</div>
        </>
      ) : null}
    </section>
  );
}
