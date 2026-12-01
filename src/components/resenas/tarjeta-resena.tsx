import * as React from "react";
import { useState } from "react";
import { toast } from "sonner";
import { BadgeCheck, Flag, MessageCircle, MoreHorizontal, Star, Store, User } from "lucide-react";
import { AvatarCliente } from "@/components/clientes/avatar-cliente";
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
  business_reply?: string | null;
  professional_reply?: string | null;
  /** Foto propia de quien reseñó, si la consulta la trae. */
  client_avatar?: string | null;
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

/** Comentario largo recortado a 4 líneas con «Leer más». El texto no se modifica. */
export function TextoRecortable({ texto }: { texto: string }) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [sobra, setSobra] = useState(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || abierto) return;
    const medir = () => setSobra(el.scrollHeight > el.clientHeight + 1);
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [texto, abierto]);
  return (
    <>
      <p ref={ref} className={cn("cj-texto mt-1.5 whitespace-pre-line break-words text-sm leading-snug", !abierto && "line-clamp-4")}>{texto}</p>
      {sobra || abierto ? (
        <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="cj-violeta h-8 text-sm font-semibold">
          {abierto ? "Leer menos" : "Leer más"}
        </button>
      ) : null}
    </>
  );
}

const BOTON = "pr-opcion inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-40";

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
  // Cada uno tiene su propia respuesta: la del negocio y la del profesional.
  const propia = como === "business" ? r.business_reply : r.professional_reply;
  const [menu, setMenu] = useState(false);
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

  const abrirDenuncia = () => {
    setMenu(false);
    setTexto("");
    setMotivo("");
    setPanel("denunciar");
  };
  const puedeResponder = r.status === "published";

  return (
    <article className="cj-tarjeta p-3">
      <div className="flex items-start gap-3">
        <AvatarCliente foto={r.client_avatar} className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="cj-texto text-base font-bold leading-tight">{r.client_name}</span>
            {r.verified ? (
              <span className="cj-verde inline-flex items-center gap-1 text-xs font-semibold">
                <BadgeCheck className="h-3.5 w-3.5" /> Cliente verificado
              </span>
            ) : null}
          </div>
          <p className="cj-suave text-sm leading-snug">{detalle}</p>
        </div>
        {r.status !== "removed" ? (
          <div className="relative -mr-1.5 -mt-1 shrink-0">
            <button type="button" aria-label="Más opciones" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} className="cj-suave grid h-9 w-9 place-items-center rounded-full">
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {menu ? (
              <>
                <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
                <div role="menu" className="cj-menu absolute right-0 top-10 z-20 w-max rounded-2xl p-1.5 shadow-xl">
                  <button type="button" role="menuitem" disabled={denunciada} onClick={abrirDenuncia} className="cj-texto flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-50">
                    <Flag className="h-4 w-4" /> {denunciada ? "Ya denunciada" : "Denunciar reseña"}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <Estrellas valor={r.rating} />
        <span className="cj-suave text-xs">{formatReviewDate(r.review_date)}</span>
      </div>
      {r.comment ? <TextoRecortable texto={r.comment} /> : null}
      {(
        [
          { quien: "Respuesta del negocio", texto: r.business_reply, negocio: true },
          { quien: como === "professional" ? "Tu respuesta" : "Respuesta del profesional", texto: r.professional_reply, negocio: false },
        ] as const
      ).map((x) =>
        x.texto ? (
          <div key={x.quien} className={cn("mt-2.5 border-l-2 pl-3", x.negocio ? "border-violet-400/70" : "cj-linea")}>
            <p className={cn("flex items-center gap-1.5 text-xs font-semibold", x.negocio ? "cj-violeta" : "cj-suave")}>
              {x.negocio ? <Store className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
              {x.quien}
            </p>
            <p className="cj-texto break-words text-sm">{x.texto}</p>
          </div>
        ) : null,
      )}
      {r.status === "hidden" ? <p className="cj-amarillo mt-2 text-xs font-semibold">No publicada</p> : null}
      {r.status === "removed" ? <p className="cj-rojo mt-2 text-xs font-semibold">Retirada por Clippr: no cuenta en el puntaje</p> : null}
      {denunciada ? <p className="cj-amarillo mt-2 text-xs font-semibold">Denunciada · pendiente de revisión</p> : null}

      {r.status === "pending" || puedeResponder ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {r.status === "pending" ? (
            <>
              <button type="button" disabled={ocupado} onClick={() => void aprobar(true)} className="pr-guardar h-9 rounded-full px-4 text-sm font-bold">Publicar</button>
              <button type="button" disabled={ocupado} onClick={() => void aprobar(false)} className={BOTON}>No publicar</button>
            </>
          ) : null}
          {puedeResponder ? (
            <button type="button" aria-pressed={panel === "responder"} onClick={() => { setTexto(propia ?? ""); setPanel(panel === "responder" ? null : "responder"); }} className={BOTON}>
              <MessageCircle className="h-4 w-4" /> {propia ? "Editar respuesta" : como === "business" ? "Responder como negocio" : "Responder"}
            </button>
          ) : null}
        </div>
      ) : null}

      {panel === "responder" ? (
        <div className="mt-3 space-y-2">
          <textarea value={texto} maxLength={600} onChange={(e) => setTexto(e.target.value)} placeholder="Tu respuesta es pública" className="pr-campo min-h-24 w-full rounded-xl px-3 py-2.5 text-base outline-none" />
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
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPanel(null)} className={cn(BOTON, "h-11")}>Cancelar</button>
            <button type="button" disabled={ocupado || !motivo} onClick={() => void denunciar()} className="pr-guardar h-11 rounded-full text-sm font-bold disabled:opacity-40">Enviar denuncia</button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
