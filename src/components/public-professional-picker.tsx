import * as React from "react";
import { ArrowRight, Briefcase, Star, UserRound, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { legibleAccent, publicButtonStyle } from "@/lib/public-button";
import { PerfilTrabajoPublico, type PerfilTrabajo } from "@/components/perfil-trabajo-publico";
import { ComentarioPublico } from "@/components/comentario-publico";

export type ProfessionalPickerItem = {
  id: string;
  name: string;
  avatarUrl: string | null;
  listPrice: number;
  effectivePrice: number | null;
  promoPrice: number | null;
  promoPercent: number | null;
  priceChanged: boolean;
  duration: number;
  // Perfil público (Configuración → Equipo). Cada dato se muestra solo si está cargado.
  ageYears?: number | null;
  nationality?: string | null;
  experienceYears?: number | null;
  // «Mi perfil» de cada profesional.
  perfil?: PerfilTrabajo | null;
  /** Se ve su perfil, pero no acepta reservas online. */
  sinReservas?: boolean;
};

export type ProfessionalRating = { avg: number; count: number };

export type ProfessionalReview = {
  id: string;
  client_name: string;
  rating: number;
  comment: string | null;
  review_date: string;
  featured?: boolean;
};

const CSS = `
  @keyframes pp-card-in { from { opacity: 0; transform: translateY(14px) scale(.96); } to { opacity: 1; transform: none; } }
  @keyframes pp-strip-in { from { opacity: 0; transform: translateY(-12px); } to { opacity: 1; transform: none; } }
  @keyframes pp-grid-in { from { opacity: 0; transform: scale(.97); } to { opacity: 1; transform: none; } }
  .pp-card-in { animation: pp-card-in .32s cubic-bezier(.2,.8,.2,1) both; }
  .pp-strip-in { animation: pp-strip-in .3s cubic-bezier(.2,.8,.2,1) both; }
  .pp-grid-in { animation: pp-grid-in .28s ease both; }
  @media (prefers-reduced-motion: reduce) { .pp-card-in, .pp-strip-in, .pp-grid-in { animation: none; } }
`;

function Avatar({ item, className, icon, style }: { item: ProfessionalPickerItem; className: string; icon: string; style?: React.CSSProperties }) {
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-white/10", className)} style={style}>
      {item.avatarUrl ? (
        <img loading="lazy" decoding="async" src={item.avatarUrl} alt={item.name} className="h-full w-full object-cover" />
      ) : (
        <UserRound className={icon} />
      )}
    </span>
  );
}

// Bandera para las nacionalidades más comunes; con otra, un globo.
const FLAGS: [RegExp, string][] = [
  [/argentin/i, "🇦🇷"], [/uruguay/i, "🇺🇾"], [/paraguay/i, "🇵🇾"], [/chile/i, "🇨🇱"], [/bolivia/i, "🇧🇴"],
  [/per[uú]/i, "🇵🇪"], [/brasil|brazil/i, "🇧🇷"], [/colombia/i, "🇨🇴"], [/venezuela/i, "🇻🇪"], [/ecuador/i, "🇪🇨"],
  [/mexic|méxic/i, "🇲🇽"], [/espa[nñ]/i, "🇪🇸"], [/ital/i, "🇮🇹"], [/cuba/i, "🇨🇺"], [/dominican/i, "🇩🇴"],
];
const flagFor = (nat: string) => FLAGS.find(([re]) => re.test(nat))?.[1] ?? "🌎";

const reviewDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const avg1 = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Paso "Profesional" de la página de reservas: grilla con todos los profesionales; al tocar uno
// se abre en grande (sin cambiar de pantalla) y los demás pasan a una tira arriba.
export function PublicProfessionalPicker({
  items,
  ratings,
  reviews = {},
  openId,
  onOpenChange,
  light = false,
  accent,
  buttonText,
  hasServices,
  formatMoney,
  onChoose,
  onAny,
  multi,
}: {
  items: ProfessionalPickerItem[];
  ratings: Record<string, ProfessionalRating>;
  // Reseñas publicadas de cada profesional (se ven abajo al abrirlo).
  reviews?: Record<string, ProfessionalReview[]>;
  // Profesional abierto (lo maneja la página, para que "Volver" lo cierre).
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  // Tema claro de la página: define el color de las letras sobre las superficies propias de este módulo.
  light?: boolean;
  accent: string;
  buttonText: string;
  hasServices: boolean;
  formatMoney: (n: number) => string;
  onChoose: (id: string) => void;
  onAny: () => void;
  // Reserva grupal con profesionales distintos: se marcan varios en la misma grilla.
  multi?: { selectedIds: string[]; labelFor: (id: string) => string | null; onToggle: (id: string) => void };
}) {
  const [showAllReviews, setShowAllReviews] = React.useState(false);
  const open = items.find((i) => i.id === openId) ?? null;
  const resenasRef = React.useRef<HTMLDivElement>(null);
  // Tocar el puntaje: muestra todas las reseñas de ese profesional y las trae a la vista.
  const verResenas = () => {
    setShowAllReviews(true);
    resenasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Las páginas públicas en tema claro fuerzan oscuro cualquier texto con "text-white". Las superficies
  // propias (recuadros de precio, fila de datos) fijan su color de letra en línea, con WebkitTextFillColor,
  // que ese cambio no pisa; así se leen con cualquier color de acento y en los dos temas.
  const fg = light ? "#111827" : "#ffffff";
  const fgMuted = light ? "rgba(17,24,39,0.62)" : "rgba(255,255,255,0.62)";
  const solid = (c: string): React.CSSProperties => ({ color: c, WebkitTextFillColor: c });
  const accentText = legibleAccent(accent, light);
  React.useEffect(() => {
    setShowAllReviews(false);
  }, [openId]);

  // Mismos recuadros de precio que la lista de servicios: título chico arriba, monto abajo, letras
  // blancas y borde neón (lista con el color principal, efectivo/promo con el de acento).
  const priceBlock = (item: ProfessionalPickerItem, big: boolean) => {
    if (!hasServices || item.sinReservas) return null;
    const chip = (label: string, value: string, kind: "list" | "accent") => (
      <span
        key={label}
        className={cn(
          "block min-w-0 flex-1 border-2 px-2 text-center leading-tight",
          big ? "rounded-[1.6rem] py-2.5" : "rounded-xl py-0.5",
          kind === "list" && !big ? "border-white/20 bg-white/[0.05]" : "",
        )}
        style={
          kind === "list"
            ? big
              ? {
                  borderColor: `color-mix(in oklch, ${accent} 50%, ${light ? "black" : "white"})`,
                  borderWidth: 1.5,
                  background: light ? "#ffffff" : "rgba(255,255,255,0.04)",
                }
              : { boxShadow: "0 0 7px color-mix(in oklch, var(--c-primary) 85%, transparent), inset 0 0 6px -2px var(--c-primary)" }
            : {
                borderColor: accent,
                borderWidth: big ? 1.5 : undefined,
                background: big
                  ? light
                    ? `linear-gradient(180deg, color-mix(in oklch, ${accent} 26%, white), color-mix(in oklch, ${accent} 14%, white))`
                    : `linear-gradient(180deg, color-mix(in oklch, ${accent} 48%, #170a33), color-mix(in oklch, ${accent} 30%, #170a33))`
                  : `color-mix(in oklch, ${accent} 32%, transparent)`,
                boxShadow: big ? `0 0 20px -2px ${accent}, inset 0 0 10px -3px ${accent}` : `0 0 7px ${accent}, inset 0 0 6px -2px ${accent}`,
              }
        }
      >
        {big ? (
          <>
            <span
              className="block text-[11px] font-bold uppercase tracking-wider"
              style={kind === "accent" ? solid(light ? fg : `color-mix(in oklch, ${accent} 50%, white)`) : solid(fgMuted)}
            >
              {label}
            </span>
            <span className="block text-xl font-extrabold" style={solid(fg)}>{value}</span>
          </>
        ) : (
          <span className="flex items-baseline justify-between gap-1">
            <span className="text-[10px] font-bold">{label}</span>
            <span className="text-sm font-extrabold">{value}</span>
          </span>
        )}
      </span>
    );
    const second =
      item.promoPrice != null
        ? chip(big ? `Promo${item.promoPercent != null ? ` (-${item.promoPercent}%)` : ""}` : "Promo", formatMoney(item.promoPrice), "accent")
        : item.effectivePrice != null
          ? chip(big ? "Precio efectivo" : "Efectivo", formatMoney(item.effectivePrice), "accent")
          : null;
    return (
      <div className={cn("flex", big ? "flex-row gap-2" : "flex-col gap-1")}>
        {chip(big ? "Precio de lista" : "Lista", formatMoney(item.listPrice), "list")}
        {second}
      </div>
    );
  };

  return (
    <div className="mt-3">
      <style>{CSS}</style>
      {open ? (
        <div>
          {/* Los demás profesionales, arriba, en una tira; tocar otro cambia el abierto. */}
          <div className="pp-strip-in -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {items.map((item) => {
              const active = item.id === open.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenChange(item.id)}
                  className="flex w-[60px] shrink-0 flex-col items-center gap-0.5 text-center"
                  aria-pressed={active}
                >
                  <Avatar
                    item={item}
                    icon="h-6 w-6"
                    className={cn(
                      "h-12 w-12 border-2 transition",
                      active ? "scale-110 border-white/80" : "border-white/20 opacity-75",
                    )}
                  />
                  <span className={cn("w-full truncate text-[10px] font-semibold", active ? "" : "text-white/65")}>{item.name.split(" ")[0]}</span>
                </button>
              );
            })}
          </div>

          <div key={open.id} className="pp-card-in relative mt-3.5 rounded-[2rem] border border-white/10 bg-white/[0.03] px-4 pb-4 pt-5 text-center">
            {open.priceChanged ? (
              <span
                className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border px-4 py-1 text-xs font-bold"
                style={{ borderColor: accent, background: `color-mix(in oklch, ${accent} 30%, #0b0818)`, color: "#ffffff", WebkitTextFillColor: "#ffffff" }}
              >
                Precio diferencial
              </span>
            ) : null}
            <Avatar
              item={open}
              icon="h-10 w-10"
              className="mx-auto h-24 w-24 border-2 border-white/40"
              style={{ boxShadow: `0 0 24px 5px color-mix(in oklch, ${accent} 65%, transparent)` }}
            />
            <h3 className="mt-2 text-xl font-extrabold uppercase leading-tight">{open.name}</h3>
            {ratings[open.id]?.count > 0 ? (
              <button type="button" onClick={verResenas} className="mx-auto mt-1.5 flex items-center gap-1.5" aria-label={`${avg1(ratings[open.id].avg)} de 5 estrellas, ${ratings[open.id].count} reseñas. Ver reseñas`}>
                <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} className={cn("h-4 w-4", n <= Math.round(ratings[open.id].avg) ? "fill-current text-amber-400" : "text-white/25")} />
                  ))}
                </span>
                <span className="text-sm font-bold" aria-hidden="true">{avg1(ratings[open.id].avg)} ({ratings[open.id].count})</span>
              </button>
            ) : null}
            <div className="mt-3">{priceBlock(open, true)}</div>
            {open.ageYears != null || open.nationality || open.experienceYears != null ? (
              <div
                className="mt-3 grid grid-flow-col auto-cols-fr rounded-3xl border py-3"
                style={{
                  borderColor: `color-mix(in oklch, ${accent} 65%, transparent)`,
                  background: light ? `color-mix(in oklch, ${accent} 8%, white)` : "rgba(0,0,0,0.28)",
                  boxShadow: `0 0 14px -5px ${accent}`,
                  ["--pp-line" as string]: `color-mix(in oklch, ${accent} 55%, transparent)`,
                }}
              >
                {[
                  open.ageYears != null
                    ? {
                        key: "edad",
                        icon: <UserRound className="mx-auto mb-1 h-6 w-6" strokeWidth={1.6} style={{ color: accentText }} />,
                        label: "Edad",
                        value: `${open.ageYears} años`,
                      }
                    : null,
                  open.nationality
                    ? {
                        key: "nac",
                        icon: <span className="mx-auto mb-1 grid h-6 w-6 place-items-center overflow-hidden rounded-full text-sm leading-none" style={{ background: light ? "rgba(17,24,39,0.08)" : "rgba(255,255,255,0.15)" }}>{flagFor(open.nationality)}</span>,
                        label: "Nacionalidad",
                        value: open.nationality,
                      }
                    : null,
                  open.experienceYears != null
                    ? {
                        key: "exp",
                        icon: <Briefcase className="mx-auto mb-1 h-6 w-6" strokeWidth={1.6} style={{ color: accentText }} />,
                        label: "Experiencia",
                        value: open.experienceYears === 1 ? "1 año" : `${open.experienceYears} años`,
                      }
                    : null,
                ]
                  .filter((c): c is NonNullable<typeof c> => c != null)
                  .map((c) => (
                    <div
                      key={c.key}
                      className="relative px-2 text-center leading-tight after:absolute after:right-0 after:top-1/2 after:h-11 after:w-px after:-translate-y-1/2 after:bg-[var(--pp-line)] last:after:hidden"
                    >
                      {c.icon}
                      <span className="block text-[10px] font-bold uppercase tracking-wider" style={solid(fgMuted)}>{c.label}</span>
                      <span className="block text-sm font-bold" style={solid(fg)}>{c.value}</span>
                    </div>
                  ))}
              </div>
            ) : null}
            {(() => {
              // Las especialidades ayudan a elegir con quién atenderse: van antes del botón (solo si están cargadas y el perfil está habilitado).
              const especialidades = (open.perfil?.specialties ?? []).filter((x) => x.trim());
              return especialidades.length > 0 ? (
                <div className="mt-3 text-center">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider" style={solid(fgMuted)}>Especialidades</span>
                  <ul className="flex flex-wrap justify-center gap-1.5">
                    {especialidades.map((e) => (
                      <li
                        key={e}
                        className="rounded-full border px-3 py-1 text-xs font-semibold"
                        style={{
                          ...solid(fg),
                          borderColor: `color-mix(in oklch, ${accent} 55%, transparent)`,
                          background: light ? `color-mix(in oklch, ${accent} 10%, white)` : `color-mix(in oklch, ${accent} 18%, transparent)`,
                        }}
                      >
                        {e}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })()}
            {hasServices && !open.sinReservas ? (
              <p className="mt-2 text-xs" style={solid(fgMuted)}>🕒 {open.duration} min</p>
            ) : null}
            {open.sinReservas ? (
              <p className="mt-3 rounded-2xl border px-3 py-2.5 text-sm font-semibold" style={{ ...solid(fg), borderColor: `color-mix(in oklch, ${accent} 45%, transparent)` }}>
                Por ahora no recibe reservas online.
              </p>
            ) : (
            <button
              type="button"
              onClick={() => onChoose(open.id)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-bold uppercase tracking-wide transition hover:brightness-110"
              style={publicButtonStyle(accent, buttonText)}
            >
              {hasServices ? "Elegir profesional" : "Elegir servicios"} <ArrowRight className="h-4 w-4" />
            </button>
            )}
          </div>

          {open.perfil ? (
            <PerfilTrabajoPublico
              key={`perfil-${open.id}`}
              perfil={open.perfil}
              sinEspecialidades
              nombre={open.name}
              fondo={light ? "#ffffff" : "rgba(255,255,255,0.04)"}
              borde={light ? "rgba(17,24,39,0.12)" : "rgba(255,255,255,0.1)"}
              texto={fg}
            />
          ) : null}

          {(() => {
            const all = [...(reviews[open.id] ?? [])].sort(
              (a, b) => Number(!!b.featured) - Number(!!a.featured) || b.review_date.localeCompare(a.review_date),
            );
            const rating = ratings[open.id];
            if (all.length === 0 && !(rating && rating.count > 0)) return null;
            const shown = showAllReviews ? all : all.slice(0, 5);
            return (
              <div key={`rev-${open.id}`} ref={resenasRef} className="pp-card-in mt-4 scroll-mt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">Reseñas de {open.name.split(" ")[0]}</h4>
                  {rating && rating.count > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                      <Star className="h-4 w-4 fill-current text-amber-400" aria-label={`${avg1(rating.avg)} de 5 estrellas`} />
                      {avg1(rating.avg)}
                      <span className="font-medium text-white/60">({rating.count})</span>
                    </span>
                  ) : null}
                </div>
                <div className="space-y-2.5">
                  {shown.map((r) => (
                    <div key={r.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-0.5" aria-label={`${r.rating} de 5 estrellas`}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star key={n} className={cn("h-3.5 w-3.5", n <= r.rating ? "fill-current text-amber-400" : "text-white/25")} />
                          ))}
                        </span>
                        <span className="text-[11px] text-white/50">{reviewDate(r.review_date)}</span>
                      </div>
                      {r.comment ? <ComentarioPublico texto={r.comment} className="mt-2" /> : null}
                      <p className="mt-2 text-xs font-semibold">{r.client_name}</p>
                    </div>
                  ))}
                </div>
                {all.length > 5 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllReviews((v) => !v)}
                    className="mt-3 w-full text-center text-xs font-semibold"
                    style={{ color: accentText }}
                  >
                    {showAllReviews ? "Ver menos" : `Ver todas (${all.length})`}
                  </button>
                ) : null}
              </div>
            );
          })()}
        </div>
      ) : (
        <div className="pp-grid-in">
          <div className="grid grid-cols-2 gap-2.5">
            {items.map((item) => {
              const r = ratings[item.id];
              const second =
                item.promoPrice != null
                  ? { label: "Promo", value: item.promoPrice }
                  : item.effectivePrice != null
                    ? { label: "Efectivo", value: item.effectivePrice }
                    : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => (multi ? multi.onToggle(item.id) : onOpenChange(item.id))}
                  className={cn(
                    "relative flex min-w-0 flex-col gap-3 rounded-3xl border bg-white/[0.04] px-2 py-3.5 text-left transition hover:bg-white/[0.055] active:scale-[0.98]",
                    multi?.selectedIds.includes(item.id) ? "border-transparent" : "border-white/10",
                  )}
                  style={multi?.selectedIds.includes(item.id) ? { boxShadow: `0 0 0 2px ${accent}, 0 0 18px -2px ${accent}` } : undefined}
                >
                  {multi && multi.labelFor(item.id) ? (
                    <span
                      className="absolute right-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={multi.selectedIds.includes(item.id) ? publicButtonStyle(accent, buttonText) : { background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.65)", WebkitTextFillColor: "rgba(255,255,255,0.65)" }}
                    >
                      {multi.labelFor(item.id)}
                    </span>
                  ) : null}
                  {item.priceChanged ? (
                    <span
                      className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[8px] font-bold leading-tight"
                      style={{ borderColor: accent, background: `color-mix(in oklch, ${accent} 30%, #0b0818)`, color: "#ffffff", WebkitTextFillColor: "#ffffff" }}
                    >
                      Precio diferencial
                    </span>
                  ) : null}
                  <span className="flex items-center gap-2">
                    <span
                      className="grid h-[52px] w-[52px] shrink-0 place-items-center overflow-hidden rounded-full bg-white/10"
                      style={{ boxShadow: `0 0 16px 3px color-mix(in oklch, ${accent} 65%, transparent)` }}
                    >
                      {item.avatarUrl ? (
                        <img loading="lazy" decoding="async" src={item.avatarUrl} alt={item.name} className="h-full w-full object-cover" />
                      ) : (
                        <UserRound className="h-6 w-6" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block break-words text-xs font-extrabold uppercase tracking-tight">{item.name.split(" ")[0]}</span>
                      {r && r.count > 0 ? (
                        <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-white/75">
                          <Star className="h-3 w-3 fill-current text-amber-400" />
                          {avg1(r.avg)} ({r.count})
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {item.sinReservas ? (
                    <span className="text-xs font-semibold text-white/60">Sin reservas online</span>
                  ) : hasServices ? (
                    // Dos columnas compartidas: los títulos quedan centrados en el ancho de "Efectivo"
                    // (así "Lista" no queda pegado a la izquierda con un hueco) y los montos a la derecha.
                    <span className="grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-1">
                      <span className="text-center text-[11px] font-bold text-white/60">Lista</span>
                      <span className={cn("whitespace-nowrap text-right text-lg font-extrabold tracking-tight text-white/70", item.promoPrice != null && "line-through")}>{formatMoney(item.listPrice)}</span>
                      {second ? (
                        <>
                          <span className="text-center text-[11px] font-bold" style={{ color: accentText }}>
                            {second.label}
                            {second.label === "Promo" && item.promoPercent != null ? ` -${item.promoPercent}%` : ""}
                          </span>
                          <span className="whitespace-nowrap text-right text-lg font-extrabold tracking-tight" style={{ color: accentText }}>{formatMoney(second.value)}</span>
                        </>
                      ) : null}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {multi || items.every((i) => i.sinReservas) ? null : <button
            type="button"
            onClick={onAny}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-3xl border border-white/10 bg-white/[0.04] p-2.5 text-sm font-semibold transition hover:bg-white/[0.055]"
          >
            <UsersRound className="h-4 w-4" style={{ color: accentText }} /> Sin preferencia
            <span className="text-xs font-normal text-white/55">· Disponible</span>
          </button>}
        </div>
      )}
    </div>
  );
}
