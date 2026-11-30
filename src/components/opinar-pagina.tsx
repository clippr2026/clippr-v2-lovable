import * as React from "react";
import { CheckCircle2, Loader2, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Pedido = {
  business_name: string;
  business_slug: string | null;
  professional_name: string;
  service_name: string | null;
  starts_at: string;
  state: "open" | "used" | "expired" | "unavailable";
};

const ES_ENLACE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AVISOS = {
  used: "Ya dejaste tu opinión. ¡Gracias!",
  expired: "Este enlace venció.",
  unavailable: "Ese turno ya no está disponible para opinar.",
  invalido: "El enlace no es válido.",
  error: "No pudimos abrir tu enlace. Probá de nuevo en un rato.",
} as const;

export function OpinarPagina({ token }: { token?: string }) {
  const [pedido, setPedido] = React.useState<Pedido | null>(null);
  const [aviso, setAviso] = React.useState<keyof typeof AVISOS | null>(null);
  const [estrellas, setEstrellas] = React.useState(0);
  const [comentario, setComentario] = React.useState("");
  const [enviando, setEnviando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [listo, setListo] = React.useState(false);

  React.useEffect(() => {
    if (!token || !ES_ENLACE.test(token)) return setAviso("invalido");
    let cancelado = false;
    void (supabase as any).rpc("public_review_request", { p_token: token }).then(({ data, error: e }: { data: Pedido[] | null; error: unknown }) => {
      if (cancelado) return;
      if (e) return setAviso("error");
      const fila = data?.[0];
      if (!fila) return setAviso("invalido");
      setPedido(fila);
      if (fila.state !== "open") setAviso(fila.state);
    });
    return () => {
      cancelado = true;
    };
  }, [token]);

  async function enviar() {
    if (!estrellas || enviando) return;
    setEnviando(true);
    setError(null);
    const { error: e } = await (supabase as any).rpc("public_submit_review_token", { p_token: token, p_rating: estrellas, p_comment: comentario.trim() || null });
    setEnviando(false);
    if (e) return setError(e.message || "No pudimos guardar tu opinión");
    setListo(true);
  }

  const volver = pedido?.business_slug ? (
    <a href={`/negocio/${pedido.business_slug}`} className="mt-5 inline-block text-sm font-semibold text-violet-300 underline">
      Ver la página de {pedido.business_name}
    </a>
  ) : null;

  return (
    <main className="grid min-h-dvh place-items-center bg-[#07060f] px-4 py-8 text-white">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#121019] p-5 text-center">
        {listo ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-300" />
            <h1 className="mt-3 text-xl font-bold">¡Gracias por tu opinión!</h1>
            <p className="mt-1 text-sm text-white/60">Ya quedó registrada.</p>
            {volver}
          </>
        ) : aviso ? (
          <>
            <h1 className="text-lg font-bold">{AVISOS[aviso]}</h1>
            {volver}
          </>
        ) : !pedido ? (
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-violet-300" aria-label="Cargando" />
        ) : (
          <>
            <p className="text-sm font-semibold text-white/60">{pedido.business_name}</p>
            <h1 className="mt-2 text-xl font-bold">¿Cómo te fue con {pedido.professional_name}?</h1>
            <p className="mt-1 text-sm text-white/60">
              {pedido.service_name ? `${pedido.service_name} · ` : ""}
              {new Date(pedido.starts_at).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" })}
            </p>
            <div className="mt-5 flex justify-center gap-1" role="radiogroup" aria-label="Tu calificación">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={estrellas === n} aria-label={n === 1 ? "1 estrella" : `${n} estrellas`} onClick={() => setEstrellas(n)} className="grid h-12 w-12 place-items-center transition active:scale-90">
                  <Star className={"h-10 w-10 " + (n <= estrellas ? "fill-current" : "opacity-35")} style={{ color: "#F5B301" }} />
                </button>
              ))}
            </div>
            <textarea
              value={comentario}
              maxLength={600}
              onChange={(e) => setComentario(e.target.value)}
              placeholder="Contanos cómo fue tu experiencia (opcional)"
              className="mt-4 min-h-28 w-full rounded-2xl border border-white/10 bg-[#0b0a12] px-4 py-3 text-base outline-none placeholder:text-white/40 focus:border-violet-400/60"
            />
            {error ? <p className="mt-2 text-sm text-rose-300">{error}</p> : null}
            <button type="button" disabled={!estrellas || enviando} onClick={() => void enviar()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#6d3fd1] text-base font-bold disabled:opacity-40">
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Publicar mi opinión
            </button>
            <p className="mt-3 text-xs text-white/45">Tu nombre se muestra con la inicial del apellido.</p>
          </>
        )}
      </div>
    </main>
  );
}
