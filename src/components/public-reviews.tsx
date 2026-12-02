import { ComentarioPublico } from "@/components/comentario-publico";
import * as React from "react";
import { accentFill, publicButtonStyle } from "@/lib/public-button";
import { textoCantidad, textoPromedio } from "@/lib/texto-resenas";
import { AlertCircle, BadgeCheck, Check, ChevronLeft, ChevronRight, Loader2, MessageSquarePlus, Star, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export type PublicReview = {
  id: string;
  professional_id: string | null;
  professional_name: string | null;
  client_name: string;
  rating: number;
  comment: string | null;
  review_date: string;
  featured?: boolean;
  verified?: boolean;
  service_name?: string | null;
  business_reply?: string | null;
  professional_reply?: string | null;
};

type BarberRow = { professional_id: string; professional_name: string | null; last_visit: string; already_reviewed: boolean };

export function formatReviewDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/** Estrellas sin botones (van dentro de un botón que abre el listado). */
function SoloEstrellas({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} style={{ width: size, height: size, color: "#F5B301" }} className={n <= value ? "fill-current" : "fill-transparent opacity-40"} />
      ))}
    </span>
  );
}

export function StarRow({ value, size = 16, onChange }: { value: number; size?: number; onChange?: (n: number) => void }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!onChange}
          onClick={() => onChange?.(n)}
          className={onChange ? "cursor-pointer" : "cursor-default"}
          aria-label={`${n} estrellas`}
        >
          <Star
            style={{ width: size, height: size, color: "#F5B301" }}
            className={n <= value ? "fill-current" : "fill-transparent opacity-40"}
          />
        </button>
      ))}
    </span>
  );
}

// Flujo para dejar una reseña (WhatsApp → barberos que lo atendieron → estrellas y comentario).
// La reseña queda pendiente hasta que el negocio la aprueba.
export function LeaveReviewModal({
  businessId,
  open,
  onClose,
  accent,
  buttonText,
  light = false,
}: {
  businessId: string;
  open: boolean;
  onClose: () => void;
  accent: string;
  buttonText: string;
  light?: boolean;
}) {
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [notFound, setNotFound] = React.useState(false);
  const [barbers, setBarbers] = React.useState<BarberRow[] | null>(null);
  const [target, setTarget] = React.useState<BarberRow | null>(null);
  const [rating, setRating] = React.useState(5);
  const [comment, setComment] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  function reset() {
    onClose();
    setPhone("");
    setBarbers(null);
    setTarget(null);
    setRating(5);
    setComment("");
    setError(null);
    setDone(false);
    setNotFound(false);
  }

  async function lookup() {
    setError(null);
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8) return setError("Ingresá tu WhatsApp completo");
    setBusy(true);
    const { data, error: err } = await (supabase as any).rpc("public_find_review_barbers", {
      p_business_id: businessId,
      p_phone: phone,
    });
    setBusy(false);
    if (err) return setError("No pudimos verificar tu número. Probá de nuevo.");
    const rows = (data ?? []) as BarberRow[];
    if (rows.length === 0) return setNotFound(true);
    setBarbers(rows);
  }

  async function submit() {
    if (!target) return;
    setError(null);
    setBusy(true);
    const { error: err } = await (supabase as any).rpc("public_submit_review", {
      p_business_id: businessId,
      p_phone: phone,
      p_professional_id: target.professional_id,
      p_rating: rating,
      p_comment: comment.trim() || null,
    });
    setBusy(false);
    if (err) return setError(err.message || "No pudimos guardar tu reseña");
    setDone(true);
    setBarbers((prev) => (prev ?? []).map((b) => (b.professional_id === target.professional_id ? { ...b, already_reviewed: true } : b)));
    setTarget(null);
    setRating(5);
    setComment("");
  }

  // En modo blanco la ventana es blanca (la página remapea text-white a oscuro); en negro, oscura.
  const panel = `w-full max-w-md rounded-3xl border border-white/10 ${light ? "bg-white" : "bg-[#0d0b14]"} p-5 text-white shadow-2xl`;

  return (
    <>
      {open && !notFound ? (
        <div className="fixed inset-0 z-[250] grid place-items-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm" onClick={reset}>
          <div className={panel} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{barbers ? "¿A quién querés opinar?" : "Dejá tu reseña"}</h3>
              <button type="button" onClick={reset} className="rounded-full p-1.5 hover:bg-white/10" aria-label="Cerrar">
                <X className="h-4 w-4" />
              </button>
            </div>

            {!barbers ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-white/65">Ingresá el WhatsApp con el que reservaste para verificar que te atendiste.</p>
                <input
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ingresá tu WhatsApp"
                  className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-base text-white outline-none placeholder:text-white/40 focus:border-white/30"
                />
                {error ? <p className="text-sm text-rose-300">{error}</p> : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void lookup()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold disabled:opacity-60"
                  style={publicButtonStyle(accent, buttonText)}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Verificar
                </button>
              </div>
            ) : target ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-white/70">
                  Tu opinión para <b className="text-white">{target.professional_name ?? "tu barbero"}</b>
                </p>
                <StarRow value={rating} size={34} onChange={setRating} />
                <textarea
                  value={comment}
                  maxLength={600}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Contanos cómo fue tu experiencia (opcional)"
                  className="min-h-[110px] w-full resize-y rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-base text-white outline-none placeholder:text-white/40 focus:border-white/30"
                />
                {error ? <p className="text-sm text-rose-300">{error}</p> : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold disabled:opacity-60"
                  style={publicButtonStyle(accent, buttonText)}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Enviar reseña
                </button>
                <button type="button" onClick={() => setTarget(null)} className="w-full text-center text-sm text-white/55 underline">
                  Volver
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {done ? (
                  <div className="flex items-start gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-400/10 p-3 text-sm text-emerald-200">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>¡Gracias! Tu reseña se publica cuando el negocio la apruebe.</span>
                  </div>
                ) : (
                  <p className="text-sm text-white/65">Podés dejarle una reseña a cada barbero que te atendió.</p>
                )}
                {barbers.map((b) => (
                  <div key={b.professional_id} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{b.professional_name ?? "Barbero"}</div>
                      <div className="text-xs text-white/50">Última visita: {formatReviewDate(b.last_visit.slice(0, 10))}</div>
                    </div>
                    {b.already_reviewed ? (
                      <span className="shrink-0 text-xs font-semibold text-emerald-300">Ya dejaste tu reseña</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDone(false);
                          setError(null);
                          setTarget(b);
                        }}
                        className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold"
                        style={publicButtonStyle(accent, buttonText)}
                      >
                        Dejar reseña
                      </button>
                    )}
                  </div>
                ))}
                {barbers.every((b) => b.already_reviewed) && !done ? (
                  <p className="text-center text-sm text-white/55">Ya les dejaste tu reseña a todos tus barberos. ¡Gracias!</p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {open && notFound ? (
        <div className="fixed inset-0 z-[260] grid place-items-center bg-black/80 p-4 backdrop-blur-sm">
          <div className={`${panel} text-center`}>
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full" style={accentFill(accent, buttonText)}>
              <AlertCircle className="h-7 w-7" />
            </div>
            <p className="mt-4 text-base text-white/75">
              No encontramos tu número. Debes haber agendado al menos una vez para dejar una opinión.
            </p>
            <button
              type="button"
              onClick={() => setNotFound(false)}
              className="mt-5 w-full rounded-full py-3 text-sm font-bold uppercase tracking-wide"
              style={publicButtonStyle(accent, buttonText)}
            >
              Aceptar
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

const FEATURED_MAX = 10;

function ReviewCard({ r, className = "" }: { r: PublicReview; className?: string }) {
  return (
    <div className={"min-w-0 rounded-3xl border border-white/10 bg-white/[0.04] p-4 " + className}>
      <div className="flex items-center justify-between gap-2">
        <StarRow value={r.rating} size={15} />
        <span className="text-[11px] text-white/50">{formatReviewDate(r.review_date)}</span>
      </div>
      {r.comment ? <ComentarioPublico texto={r.comment} className="mt-2" /> : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{r.client_name}</span>
        {r.professional_name ? <span className="text-xs text-white/55">· para {r.professional_name}</span> : null}
      </div>
      {r.verified ? (
        <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-white/70">
          <BadgeCheck className="h-3.5 w-3.5" style={{ color: "#1DA1F2" }} /> Cliente verificado
        </div>
      ) : null}
      {r.business_reply ? (
        <div className="mt-2 border-l-2 border-violet-400/60 pl-3">
          <div className="text-xs font-semibold text-white/70">Respuesta del negocio</div>
          <p className="break-words text-sm text-white/65">{r.business_reply}</p>
        </div>
      ) : null}
      {r.professional_reply ? (
        <div className="mt-2 border-l-2 border-white/10 pl-3">
          <div className="text-xs font-semibold text-white/70">Respuesta de {r.professional_name ?? "quien atendió"}</div>
          <p className="break-words text-sm text-white/65">{r.professional_reply}</p>
        </div>
      ) : null}
    </div>
  );
}

// Carrusel con las reseñas más nuevas (de cualquier puntaje, sin selección del negocio), "Ver todas" al
// final y "Dejar mi reseña" abajo. Con la reputación oculta solo queda el botón.
export function ReviewsStrip({
  businessId,
  reviews,
  accent,
  buttonText,
  light = false,
  average,
  count,
  visibility = { negocio: true, profesionales: true },
  emailOnly = false,
  openSignal = 0,
}: {
  businessId: string;
  reviews: PublicReview[];
  accent: string;
  buttonText: string;
  light?: boolean;
  average: number | null;
  count: number;
  visibility?: { negocio: boolean; profesionales: boolean };
  /** Las reseñas entran solo por el enlace que llega por correo: no hay botón para dejarlas. */
  emailOnly?: boolean;
  /** Cada vez que cambia, se abre el listado (se tocó el puntaje del encabezado). */
  openSignal?: number;
}) {
  const [allOpen, setAllOpen] = React.useState(false);
  const [leaveOpen, setLeaveOpen] = React.useState(false);
  const scroller = React.useRef<HTMLDivElement | null>(null);

  // Vienen ordenadas de la más nueva a la más vieja.
  const picks = reviews.slice(0, FEATURED_MAX);
  const mostrar = visibility.negocio || visibility.profesionales;

  React.useEffect(() => {
    if (openSignal > 0) setAllOpen(true);
  }, [openSignal]);

  function scrollBy(dir: 1 | -1) {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: "smooth" });
  }

  return (
    <div className="p-5 sm:p-6">
      {mostrar ? (
        <>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 className="shrink-0 whitespace-nowrap text-[clamp(1.05rem,5.2vw,1.5rem)] font-semibold leading-tight">{visibility.negocio ? "Lo que dicen nuestros clientes" : "Opiniones sobre el equipo"}</h2>
        {count > 0 && average != null ? (
          <button type="button" onClick={() => setAllOpen(true)} className="flex items-center gap-1.5" aria-label={`${textoPromedio(average)} de 5 estrellas, ${textoCantidad(count)}. Ver reseñas`}>
            <SoloEstrellas value={Math.round(average)} />
            <span className="text-sm font-bold" aria-hidden="true">{textoPromedio(average)} ({count})</span>
          </button>
        ) : null}
      </div>

      {picks.length > 0 ? (
        <div className="group relative">
          <div
            ref={scroller}
            className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {picks.map((r) => (
              <ReviewCard key={r.id} r={r} className="w-[80%] shrink-0 snap-start sm:w-[calc((100%-1.5rem)/3)]" />
            ))}
            {reviews.length > 0 ? (
              <button
                type="button"
                onClick={() => setAllOpen(true)}
                className="grid w-[56%] shrink-0 snap-start place-items-center rounded-3xl border border-dashed border-white/25 bg-white/[0.03] p-4 text-center sm:w-[calc((100%-1.5rem)/3)]"
              >
                <span>
                  <span className="block text-sm font-bold" style={{ color: accent }}>
                    Ver todas
                  </span>
                  <span className="mt-0.5 block text-xs text-white/55">({reviews.length})</span>
                </span>
              </button>
            ) : null}
          </div>
          {picks.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => scrollBy(-1)}
                aria-label="Anteriores"
                className="absolute -left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white shadow-lg ring-1 ring-white/20 backdrop-blur hover:bg-black/80 sm:grid"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => scrollBy(1)}
                aria-label="Siguientes"
                className="absolute -right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white shadow-lg ring-1 ring-white/20 backdrop-blur hover:bg-black/80 sm:grid"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          ) : null}
        </div>
      ) : (
        <p className="rounded-3xl border border-dashed border-white/15 p-4 text-sm text-white/55">
          Todavía no hay reseñas. ¡Sé el primero en opinar!
        </p>
      )}

        </>
      ) : null}

      {emailOnly ? (
        <p className="mt-4 first:mt-0 text-center text-xs text-white/55">¿Te atendiste acá? Después de tu turno te llega por correo un enlace para opinar.</p>
      ) : (
        <button
          type="button"
          onClick={() => setLeaveOpen(true)}
          className="mt-4 first:mt-0 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold"
          style={publicButtonStyle(accent, buttonText)}
        >
          <MessageSquarePlus className="h-4 w-4" /> Dejar mi reseña
        </button>
      )}

      {allOpen ? (
        <div className="fixed inset-0 z-[240] grid place-items-center bg-black/75 p-3 backdrop-blur-sm" onClick={() => setAllOpen(false)}>
          <div
            className={`flex max-h-[90vh] w-full max-w-2xl flex-col rounded-3xl border border-white/10 ${light ? "bg-white" : "bg-[#0d0b14]"} text-white shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
              <div>
                <h3 className="text-lg font-semibold">Opiniones de clientes</h3>
                {count > 0 && average != null ? (
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <StarRow value={Math.round(average)} />
                    <span className="font-bold">{textoPromedio(average)} ({count})</span>
                  </div>
                ) : null}
              </div>
              <button type="button" onClick={() => setAllOpen(false)} className="rounded-full p-1.5 hover:bg-white/10" aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              {reviews.map((r) => (
                <ReviewCard key={r.id} r={r} />
              ))}
            </div>
            {emailOnly ? null : (
            <div className="border-t border-white/10 p-4">
              <button
                type="button"
                onClick={() => setLeaveOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold"
                style={publicButtonStyle(accent, buttonText)}
              >
                <MessageSquarePlus className="h-4 w-4" /> Dejar mi reseña
              </button>
            </div>
            )}
          </div>
        </div>
      ) : null}

      <LeaveReviewModal businessId={businessId} open={leaveOpen} onClose={() => setLeaveOpen(false)} accent={accent} buttonText={buttonText} light={light} />
    </div>
  );
}
