import React, { useState } from "react";
import { toast } from "sonner";
import { BadgeCheck, Flag, MessageCircle, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { formatReviewDate } from "@/components/public-reviews";
import { MOTIVOS_DENUNCIA } from "@/lib/resenas-negocio";

export type DatosResena = {
  id: string;
  client_name: string;
  rating: number;
  comment: string | null;
  review_date: string;
  status: "pending" | "published" | "hidden" | "removed";
  verified: boolean;
  business_reply: string | null;
  professional_reply?: string | null;
};

export function Estrellas({ valor, clase = "h-4 w-4" }: { valor: number; clase?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${valor} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn(clase, "fill-current", n > valor && "opacity-25")} style={{ color: "#F5B301" }} />
      ))}
    </span>
  );
}

const BOTON = "pr-opcion inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-40";

export function TarjetaResena({ r, como = "business", detalle, denunciada, onCambio, onDenunciada }: {
  r: DatosResena;
  /** Quién la mira: el negocio o el profesional que la recibió. */
  como?: "business" | "professional";
  /** Línea de contexto: quién atendió, en qué negocio, qué servicio. */
  detalle: string;
  denunciada: boolean;
  onCambio: (cambios: Partial<DatosResena>) => void;
  onDenunciada: () => void;
}) {
  const propia = como === "business" ? r.business_reply : r.professional_reply;
  const [panel, setPanel] = useState<"responder" | "denunciar" | null>(null);
  const [texto, setTexto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function llamar(funcion: string, datos: Record<string, unknown>) {
    setOcupado(true);
    const { error } = await (supabase as any).rpc(funcion, datos);
    setOcupado(false);
    if (error) toast.error(error.message || "No se pudo guardar");
    return !error;
  }
  const responder = async () => {
    const valor = texto.trim();
    if (!(await llamar("review_reply", { p_review: r.id, p_as: como, p_text: valor }))) return;
    onCambio(como === "business" ? { business_reply: valor || null } : { professional_reply: valor || null });
    setPanel(null);
    toast.success(valor ? "Respuesta publicada" : "Respuesta quitada");
  };
  const denunciar = async () => {
    if (!(await llamar("review_report", { p_review: r.id, p_reason: motivo, p_detail: texto.trim() || null }))) return;
    onDenunciada();
    setPanel(null);
    toast.success("Denuncia enviada a Clippr");
  };
  const aprobar = async (publicar: boolean) => {
    if (!(await llamar("review_approve_pending", { p_review: r.id, p_publish: publicar }))) return;
    onCambio({ status: publicar ? "published" : "hidden" });
    toast.success(publicar ? "Reseña publicada" : "Reseña no publicada");
  };

  return (
    <article className="cj-tarjeta p-3.5">
      <div className="flex items-center justify-between gap-3">
        <Estrellas valor={r.rating} />
        <span className="cj-suave text-xs">{formatReviewDate(r.review_date)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="cj-texto text-base font-bold">{r.client_name}</span>
        {r.verified ? (
          <span className="cj-verde inline-flex items-center gap-1 text-xs font-semibold">
            <BadgeCheck className="h-3.5 w-3.5" /> Cliente verificado
          </span>
        ) : null}
      </div>
      <p className="cj-suave text-sm">{detalle}</p>
      {r.comment ? <p className="cj-texto mt-2 break-words text-sm leading-snug">{r.comment}</p> : null}
      {(
        [
          ["Respuesta del negocio", r.business_reply],
          [como === "professional" ? "Tu respuesta" : "Respuesta del profesional", r.professional_reply],
        ] as const
      ).map(([titulo, respuesta], n) =>
        respuesta ? (
          <div key={n} className="cj-linea mt-2.5 border-l-2 pl-3">
            <p className="cj-violeta text-xs font-semibold">{titulo}</p>
            <p className="cj-suave break-words text-sm">{respuesta}</p>
          </div>
        ) : null,
      )}
      {r.status === "hidden" ? <p className="cj-amarillo mt-2 text-xs font-semibold">No publicada</p> : null}
      {r.status === "removed" ? <p className="cj-rojo mt-2 text-xs font-semibold">Retirada por Clippr: no cuenta en el puntaje</p> : null}

      <div className="cj-linea mt-3 flex flex-wrap gap-2 border-t pt-3">
        {r.status === "pending" ? (
          <>
            <button type="button" disabled={ocupado} onClick={() => void aprobar(true)} className="pr-guardar h-10 rounded-full px-4 text-sm font-bold">Publicar</button>
            <button type="button" disabled={ocupado} onClick={() => void aprobar(false)} className={BOTON}>No publicar</button>
          </>
        ) : null}
        {r.status === "published" ? (
          <button type="button" aria-pressed={panel === "responder"} onClick={() => { setTexto(propia ?? ""); setPanel(panel === "responder" ? null : "responder"); }} className={BOTON}>
            <MessageCircle className="h-4 w-4" /> {propia ? "Editar respuesta" : "Responder"}
          </button>
        ) : null}
        {r.status !== "removed" ? (
          <button type="button" disabled={denunciada} aria-pressed={panel === "denunciar"} onClick={() => { setTexto(""); setMotivo(""); setPanel(panel === "denunciar" ? null : "denunciar"); }} className={BOTON}>
            <Flag className="h-4 w-4" /> {denunciada ? "Denunciada" : "Denunciar reseña"}
          </button>
        ) : null}
      </div>

      {panel === "responder" ? (
        <div className="mt-3 space-y-2">
          <textarea value={texto} maxLength={600} onChange={(e) => setTexto(e.target.value)} placeholder="Tu respuesta se ve en la página pública" className="pr-campo min-h-24 w-full rounded-xl px-3 py-2.5 text-base outline-none" />
          <button type="button" disabled={ocupado || (!texto.trim() && !propia)} onClick={() => void responder()} className="pr-guardar h-11 w-full rounded-full text-sm font-bold disabled:opacity-40">
            {!texto.trim() && propia ? "Quitar respuesta" : "Publicar respuesta"}
          </button>
        </div>
      ) : null}
      {panel === "denunciar" && !denunciada ? (
        <div className="mt-3 space-y-2">
          <p className="cj-texto text-sm font-semibold">¿Por qué la denunciás?</p>
          <div className="flex flex-wrap gap-2">
            {MOTIVOS_DENUNCIA.map((m) => (
              <button key={m.id} type="button" aria-pressed={motivo === m.id} onClick={() => setMotivo(m.id)} className="pr-opcion rounded-full px-3 py-1.5 text-sm font-semibold">{m.label}</button>
            ))}
          </div>
          <textarea value={texto} maxLength={500} onChange={(e) => setTexto(e.target.value)} placeholder="Detalle (opcional)" className="pr-campo min-h-20 w-full rounded-xl px-3 py-2.5 text-base outline-none" />
          <p className="cj-suave text-xs">La reseña sigue publicada hasta que Clippr la revise.</p>
          <button type="button" disabled={ocupado || !motivo} onClick={() => void denunciar()} className="pr-guardar h-11 w-full rounded-full text-sm font-bold disabled:opacity-40">Enviar denuncia</button>
        </div>
      ) : null}
    </article>
  );
}
