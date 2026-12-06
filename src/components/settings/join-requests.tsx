import { ComentariosProfesional } from "@/components/resenas/comentarios-profesional";
import { InstagramIcon } from "@/components/icons/instagram-icon";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import * as React from "react";
import { fmtRating } from "@/lib/rating";
import { createPortal } from "react-dom";
import { Armchair, Briefcase, Cake, ChevronRight, Instagram, Lock, MapPin, MessageCircle, Star, UserCheck, X } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { RefItem, monthLabel, type RefRow } from "@/components/auth/reference-item";
import { SectionTitle } from "@/components/auth/section-title";
import { countryFlag } from "@/lib/countries";
import { BolsaTabs, type BolsaTab } from "@/components/settings/bolsa-tabs";

export type JoinRequest = {
  id: string;
  user_id: string;
  initiated_by: string;
  status: string;
  created_at: string;
  full_name: string;
  avatar_url: string | null;
  zone: string | null;
  experience_since: string | null;
  specialties: string[] | null;
  bio: string | null;
  instagram: string | null;
  nationality: string | null;
  photos: string[] | null;
  whatsapp: string | null;
  birth_date: string | null;
  reviews_count: number;
  reviews_avg: number | null;
};




type RefPrev = { id: string; place_name: string; locality: string | null; from_date: string | null; to_date: string | null; instagram: string | null };

// Referencias sin datos de contacto: nombre del lugar y, en "Ver más", localidad y fechas.
export function RefsPreview({ userId }: { userId: string }) {
  const [rows, setRows] = React.useState<RefPrev[] | null>(null);
  React.useEffect(() => {
    void (async () => {
      const { data } = await (supabase as any).rpc("pro_references_preview", { p_user: userId });
      setRows((data as RefPrev[] | null) ?? []);
    })();
  }, [userId]);
  if (!rows || rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <SectionTitle kind="referencias" />
      {rows.map((x) => (
        <RefItem key={x.id} x={{ ...x, whatsapp: null }} />
      ))}
    </div>
  );
}

// Referencias laborales de una persona ya aceptada (la base solo las entrega si ambos aceptaron).
function AcceptedReferences({ businessId, userId }: { businessId: string; userId: string }) {
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<RefRow[] | null>(null);
  React.useEffect(() => {
    if (!open || rows !== null) return;
    void (async () => {
      const { data } = await (supabase as any).rpc("accepted_pro_references", { p_business: businessId, p_user: userId });
      setRows((data as RefRow[] | null) ?? []);
    })();
  }, [open, rows, businessId, userId]);
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen((v) => !v)} className="h-10 rounded-full bg-white/5 px-4 text-sm font-semibold text-violet-200 ring-1 ring-white/10">
        {open ? "Ocultar referencias" : "Ver referencias"}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {rows === null && <div className="text-base text-white/60">Cargando…</div>}
          {rows?.length === 0 && <div className="text-base text-white/60">No cargó referencias.</div>}
          {rows?.map((x) => <RefItem key={x.id} x={x} />)}
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  backgroundImage:
    "radial-gradient(110% 90% at 100% 0%, rgba(79,125,255,.26), transparent 60%), radial-gradient(90% 80% at 0% 100%, rgba(139,92,246,.2), transparent 65%)",
};

function yearsSince(date: string | null): number | null {
  if (!date) return null;
  const years = (Date.now() - new Date(date).getTime()) / (365.25 * 24 * 3600 * 1000);
  return years >= 0 ? Math.floor(years) : null;
}


// Solicitud recibida: vista previa corta y "Ver más" con el resto. Los datos de contacto y las referencias solo se
// muestran cuando ambas partes ya aceptaron (cuando la persona aceptó una invitación del negocio).
function PendingCard({
  r, busy, businessId, onAccept, onDecide, label, accepted, canBlock = true, hideActions = false,
}: {
  r: JoinRequest;
  busy: boolean;
  businessId: string | null;
  onAccept?: () => void;
  onDecide?: (a: "reject" | "block") => void;
  label?: string;
  accepted?: boolean;
  canBlock?: boolean;
  hideActions?: boolean;
}) {
  const [perfil, setPerfil] = React.useState(false);
  const [askCancel, setAskCancel] = React.useState(false);
  const years = yearsSince(r.experience_since);
  const bothAccepted = accepted ?? (r.status === "accepted" || r.initiated_by === "business");
  const alquiler = !!label;
  const tipo = label ?? (bothAccepted ? "Postulación aceptada" : "Postulación");
  const whatsapp = bothAccepted && r.whatsapp ? r.whatsapp.replace(/\D/g, "") : "";
  return (
    <div className="cj-tarjeta space-y-2 rounded-2xl px-3 py-2.5">
      <button type="button" onClick={() => setPerfil(true)} className="flex w-full items-center gap-3 text-left">
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/20 text-base font-semibold ring-1 ring-violet-400/40">
          {r.avatar_url ? <img src={r.avatar_url} alt={r.full_name} className="h-full w-full object-cover" /> : (r.full_name[0] || "?").toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="cj-texto block truncate text-base font-semibold leading-tight">{r.full_name}</span>
          {/* Tipo y estado: ícono lineal con color suave, sin etiqueta grande. */}
          <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", alquiler ? "cj-verde" : "cj-violeta")}>
            {alquiler ? <Armchair className="h-4 w-4" strokeWidth={1.75} /> : <Briefcase className="h-4 w-4" strokeWidth={1.75} />}
            {tipo}
          </span>
        </span>
      </button>
      <div className="cj-suave flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
        {r.zone && (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-violet-300" />
            {r.zone}
          </span>
        )}
        {years !== null && (
          <span className="inline-flex items-center gap-1.5">
            <Briefcase className="h-3.5 w-3.5 text-violet-300" />
            {years} {years === 1 ? "año" : "años"} de experiencia
          </span>
        )}
      </div>
      <ComentariosProfesional cantidad={r.reviews_count} promedio={r.reviews_avg} userId={r.user_id} />
      <div className="flex gap-2 pt-0.5">
        <button type="button" onClick={() => setPerfil(true)} className="pr-opcion h-10 flex-1 rounded-full text-sm font-semibold">
          Ver perfil
        </button>
        {whatsapp ? (
          <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-500/15 text-sm font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
            <WhatsAppIcon className="h-4 w-4" style={{ color: "#25D366" }} /> WhatsApp
          </a>
        ) : null}
        {!hideActions && !bothAccepted ? (
          <>
            <button type="button" disabled={busy} onClick={onAccept} className="h-10 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-sm font-bold text-white disabled:opacity-50">
              Aceptar
            </button>
            <button type="button" disabled={busy} onClick={() => setAskCancel(true)} aria-label="Cancelar solicitud" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-400 ring-1 ring-red-400/30 disabled:opacity-50">
              <X className="h-4 w-4" />
            </button>
          </>
        ) : null}
      </div>

      {perfil && (
        <PerfilPostulante
          r={r}
          tipo={tipo}
          alquiler={alquiler}
          bothAccepted={bothAccepted}
          businessId={businessId}
          onClose={() => setPerfil(false)}
          acciones={
            !hideActions && !bothAccepted ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPerfil(false);
                    onAccept?.();
                  }}
                  className="h-11 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50"
                >
                  Aceptar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPerfil(false);
                    setAskCancel(true);
                  }}
                  className="h-11 flex-1 rounded-full bg-white/5 text-base font-semibold text-white/80 ring-1 ring-white/10 disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>
            ) : whatsapp ? (
              <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-500/20 text-base font-semibold text-emerald-200 ring-1 ring-emerald-400/40">
                <WhatsAppIcon className="h-5 w-5" style={{ color: "#25D366" }} /> Escribir por WhatsApp
              </a>
            ) : null
          }
        />
      )}

      {askCancel &&
        createPortal(
          <div className="fixed inset-0 z-[10010] grid place-items-center bg-black/70 p-5" onClick={() => setAskCancel(false)}>
            <div className="w-full max-w-sm space-y-3 rounded-2xl border border-violet-400/30 p-5 shadow-2xl" style={{ ...cardStyle, backgroundColor: "#0b0818" }} onClick={(e) => e.stopPropagation()}>
              <div className="text-lg font-semibold text-white">{r.full_name}</div>
              <p className="text-base text-white/70">¿Qué querés hacer con esta solicitud?</p>
              <button type="button" disabled={busy} onClick={() => { setAskCancel(false); onDecide?.("reject"); }} className="h-11 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-semibold text-white disabled:opacity-60">
                Eliminar solicitud
              </button>
              {canBlock && (
                <>
                  <button type="button" disabled={busy} onClick={() => { setAskCancel(false); onDecide?.("block"); }} className="h-11 w-full rounded-full bg-rose-500/15 text-base font-semibold text-rose-200 ring-1 ring-rose-400/40 disabled:opacity-60">
                    Eliminar y bloquear
                  </button>
                  <p className="text-xs text-white/45">Si bloqueás, no va a poder volver a pedir unirse.</p>
                </>
              )}
              <button type="button" onClick={() => setAskCancel(false)} className="h-11 w-full rounded-full bg-white/5 text-base font-semibold text-white/80 ring-1 ring-white/10">
                Salir
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

// Perfil completo del postulante en su propia ventana: encabezado fijo con la X, se desplaza adentro y queda
// por encima de la barra inferior. El contacto y las referencias completas, solo cuando ambas partes aceptaron.
function PerfilPostulante({
  r,
  tipo,
  alquiler,
  bothAccepted,
  businessId,
  onClose,
  acciones,
}: {
  r: JoinRequest;
  tipo: string;
  alquiler: boolean;
  bothAccepted: boolean;
  businessId: string | null;
  onClose: () => void;
  acciones: React.ReactNode;
}) {
  useBodyScrollLock(true);
  const [foto, setFoto] = React.useState<string | null>(null);
  const years = yearsSince(r.experience_since);
  const age = yearsSince(r.birth_date);
  const datos = [
    r.zone ? { icono: <MapPin className="h-4 w-4 text-violet-300" />, texto: r.zone } : null,
    age !== null ? { icono: <Cake className="h-4 w-4 text-violet-300" />, texto: `${age} años` } : null,
    years !== null ? { icono: <Briefcase className="h-4 w-4 text-violet-300" />, texto: `${years} ${years === 1 ? "año" : "años"} en el rubro` } : null,
    r.nationality ? { icono: <span aria-hidden>{countryFlag(r.nationality)}</span>, texto: r.nationality } : null,
  ].filter(Boolean) as { icono: React.ReactNode; texto: string }[];
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-violet-400/45 bg-[#08070f] text-white shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_30px_90px_-20px_rgba(0,0,0,0.9),0_0_60px_-18px_rgba(139,92,246,0.55)] [background-image:radial-gradient(120%_45%_at_85%_0%,rgba(79,125,255,0.20),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.22),transparent_62%)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-white/10 py-2 pl-4 pr-2">
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/20 text-base font-semibold ring-1 ring-violet-400/40">
            {r.avatar_url ? <img src={r.avatar_url} alt={r.full_name} className="h-full w-full object-cover" /> : (r.full_name[0] || "?").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold leading-tight">{r.full_name}</div>
            <div className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", alquiler ? "text-emerald-300" : "text-violet-300")}>
              {alquiler ? <Armchair className="h-4 w-4" strokeWidth={1.75} /> : <Briefcase className="h-4 w-4" strokeWidth={1.75} />}
              {tipo}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/80">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3">
          {datos.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/75">
              {datos.map((d) => (
                <span key={d.texto} className="inline-flex items-center gap-1.5">
                  {d.icono}
                  {d.texto}
                </span>
              ))}
            </div>
          )}
          {r.bio && (
            <div className="space-y-1.5">
              <SectionTitle kind="sobre" />
              <p className="text-sm text-white/80">{r.bio}</p>
            </div>
          )}
          {r.specialties && r.specialties.length > 0 && (
            <div className="space-y-1.5">
              <SectionTitle kind="especialidades" />
              <div className="flex flex-wrap gap-1.5">
                {r.specialties.map((sp) => (
                  <span key={sp} className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-sm font-semibold text-violet-100 ring-1 ring-violet-400/30">
                    {sp}
                  </span>
                ))}
              </div>
            </div>
          )}
          {r.photos && r.photos.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-white/80">Portafolio</div>
              <div className="grid grid-cols-3 gap-2">
                {r.photos.map((u) => (
                  <button key={u} type="button" onClick={() => setFoto(u)} aria-label="Ampliar foto">
                    <img src={u} alt="Trabajo" className="aspect-square w-full rounded-xl object-cover ring-1 ring-white/15" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {bothAccepted && businessId ? <AcceptedReferences businessId={businessId} userId={r.user_id} /> : <RefsPreview userId={r.user_id} />}
          <div className="space-y-1.5">
            <div className="text-sm font-semibold text-white/80">Reseñas</div>
            <ComentariosProfesional cantidad={r.reviews_count} promedio={r.reviews_avg} userId={r.user_id} />
          </div>
          {bothAccepted ? (
            r.instagram ? (
              <a href={`https://instagram.com/${r.instagram}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-white/5 px-4 text-sm font-semibold text-white/80 ring-1 ring-white/10">
                <InstagramIcon className="h-4 w-4" />@{r.instagram}
              </a>
            ) : null
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] p-3 text-sm text-white/65 ring-1 ring-white/10">
              <Lock className="h-4 w-4 shrink-0" /> Si aceptás, se podrán contactar.
            </div>
          )}
        </div>
        {acciones ? <div className="shrink-0 border-t border-white/10 px-4 py-3">{acciones}</div> : null}
      </div>
      {foto && (
        <div className="fixed inset-0 z-[10020] grid place-items-center bg-black/90 p-4" onClick={(e) => { e.stopPropagation(); setFoto(null); }}>
          <img src={foto} alt="Trabajo" className="max-h-full max-w-full rounded-2xl object-contain" />
          <button type="button" aria-label="Cerrar foto" className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top,0px))] grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

// Panel "Postulaciones" de la Bolsa de trabajo: quienes se postularon o aceptaron una solicitud.
type RentalReq = {
  id: string; posting_title: string; status: string; user_id: string; full_name: string; avatar_url: string | null;
  whatsapp: string | null; instagram?: string | null; reviews_count: number; reviews_avg: number | null;
  zone?: string | null; experience_since?: string | null; nationality?: string | null; birth_date?: string | null;
  specialties?: string[] | null; bio?: string | null; photos?: string[] | null; created_at?: string;
};

// Pedido de alquiler: misma tarjeta que una postulación, con la etiqueta "Quiere alquilar".
function RentalCards({ rows, busy, onDecide }: { rows: RentalReq[]; busy: boolean; onDecide?: (id: string, a: "accept" | "reject") => void }) {
  const { businessId } = useAuth();
  return (
    <>
      {rows.map((r) => (
        <PendingCard
          key={r.id}
          r={{
            id: r.id, user_id: r.user_id, initiated_by: "professional", status: r.status, created_at: r.created_at ?? "",
            full_name: r.full_name, avatar_url: r.avatar_url, zone: r.zone ?? null, experience_since: r.experience_since ?? null,
            specialties: r.specialties ?? null, bio: r.bio ?? null, instagram: r.instagram ?? null, nationality: r.nationality ?? null,
            photos: r.photos ?? null, whatsapp: r.whatsapp, birth_date: r.birth_date ?? null,
            reviews_count: r.reviews_count, reviews_avg: r.reviews_avg,
          }}
          busy={busy}
          businessId={businessId}
          label={onDecide ? "Solicitud de alquiler" : "Solicitud aceptada · Alquiler"}
          accepted={!onDecide}
          canBlock={false}
          hideActions={!onDecide}
          onAccept={() => onDecide?.(r.id, "accept")}
          onDecide={() => onDecide?.(r.id, "reject")}
        />
      ))}
    </>
  );
}

export function PostulacionesPanel({
  onAccept,
  refreshKey,
  open = false,
  onClose = () => {},
  onSelectTab,
  inline = false,
}: {
  onAccept: (req: JoinRequest) => void;
  refreshKey: number;
  open?: boolean;
  onClose?: () => void;
  onSelectTab: (t: BolsaTab) => void;
  inline?: boolean;
}) {
  const { businessId, activeBranchId } = useAuth();
  const [rows, setRows] = React.useState<JoinRequest[]>([]);
  const [rentals, setRentals] = React.useState<RentalReq[]>([]);
  const [busy, setBusy] = React.useState(false);
  const setOpen = (v: boolean) => {
    if (!v) onClose();
  };
  const wrap = (n: React.ReactNode, _t?: unknown) => (inline ? n : createPortal(n, document.body));

  const load = React.useCallback(async () => {
    if (!businessId) return;
    const [a, b] = await Promise.all([
      (supabase as any).rpc("business_join_requests", { p_business: businessId, p_branch: activeBranchId ?? null }),
      (supabase as any).rpc("business_rental_requests", { p_business: businessId, p_branch: activeBranchId ?? null }),
    ]);
    setRows((a.data as JoinRequest[] | null) ?? []);
    setRentals((b.data as RentalReq[] | null) ?? []);
  }, [businessId, activeBranchId]);
  React.useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function decideRental(id: string, action: "accept" | "reject") {
    setBusy(true);
    const { error } = await (supabase as any).rpc("decide_rental_request", { p_id: id, p_action: action });
    setBusy(false);
    if (error) return toast.error("No se pudo completar la acción");
    void load();
  }

  // Aceptar habilita el contacto; no suma a la persona al equipo (eso se hace con la invitación por QR o código).
  async function acceptJob(id: string) {
    setBusy(true);
    const { error } = await (supabase as any).rpc("decide_join_request", { p_id: id, p_action: "accept" });
    setBusy(false);
    if (error) return toast.error("No se pudo aceptar la postulación");
    toast.success("Postulación aceptada. Para sumarla al equipo, invitala desde Equipo con QR o código.");
    void load();
  }

  async function decide(id: string, action: "reject" | "block" | "unblock") {
    setBusy(true);
    const { error } = await (supabase as any).rpc("decide_join_request", { p_id: id, p_action: action });
    setBusy(false);
    if (error) return toast.error("No se pudo completar la acción");
    void load();
  }

  const pending = rows.filter((r) => r.status === "pending");
  const blocked = rows.filter((r) => r.status === "blocked");
  const invited = rows.filter((r) => r.status === "invited");
  const accepted = rows.filter((r) => r.status === "accepted");
  const rentalPending = rentals.filter((r) => r.status === "pending");
  const rentalAccepted = rentals.filter((r) => r.status === "accepted");
  const [filter, setFilter] = React.useState<"recibidas" | "enviadas" | "aceptadas">("recibidas");

  return (
    <>
      {(open || inline) &&
        typeof document !== "undefined" &&
        wrap(
          <div
            className={inline ? "" : "fixed inset-0 z-[9999] flex items-start justify-center overflow-hidden bg-black/85 p-4 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4"}
            onClick={() => setOpen(false)}
          >
            <div
              className={inline ? "flex w-full flex-col" : "relative flex max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[oklch(0.12_0.02_275)] shadow-2xl ring-1 ring-white/10"}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={inline ? "hidden" : "flex shrink-0 items-center justify-between border-b border-white/5 px-5 py-4"}>
                <h3 className="font-display text-lg font-semibold">Bolsa de trabajo</h3>
                <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="-mr-2 grid h-12 w-12 place-items-center rounded-full text-white/80">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <BolsaTabs active="postulaciones" onSelect={onSelectTab} pending={pending.length + rentalPending.length} />
              <div className={cn("flex shrink-0 gap-1.5 pb-3 pt-2", inline ? "" : "px-4")}>
                {([["recibidas", "Recibidas", pending.length + rentalPending.length], ["enviadas", "Enviadas", invited.length], ["aceptadas", "Aceptadas", accepted.length + rentalAccepted.length]] as const).map(([id, label, n]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={cn("h-10 flex-1 rounded-full text-base font-semibold transition", filter === id ? "bg-violet-500/30 text-white ring-1 ring-violet-300/50" : "bg-white/[0.06] text-white/65")}
                  >
                    {label}{n > 0 ? ` ${n}` : ""}
                  </button>
                ))}
              </div>
              <div className={inline ? "space-y-3 py-1" : "min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3"}>
                {filter === "recibidas" && pending.length === 0 && rentalPending.length === 0 && <div className="py-10 text-center text-lg text-white/60">Todavía nadie te envió una solicitud.</div>}
                {filter === "enviadas" && invited.length === 0 && <div className="py-10 text-center text-lg text-white/60">No tenés solicitudes enviadas esperando respuesta.</div>}
                {filter === "aceptadas" && accepted.length === 0 && rentalAccepted.length === 0 && <div className="py-10 text-center text-lg text-white/60">Todavía no aceptaste a nadie.</div>}
                {filter === "recibidas" && pending.map((r) => (
                  <PendingCard key={r.id} r={r} busy={busy} businessId={businessId} onAccept={() => void acceptJob(r.id)} onDecide={(action) => void decide(r.id, action)} />
                ))}

                {filter === "enviadas" && invited.length > 0 && (
                  <div className="pt-2">
                    <div className="mb-2 text-base font-semibold text-white/60">Esperando respuesta</div>
                    {invited.map((r) => (
                      <div key={r.id} className="mb-2 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                        <span className="min-w-0 truncate text-base font-semibold">{r.full_name}</span>
                        <span className="shrink-0 rounded-full bg-amber-400/15 px-3 py-1 text-sm font-semibold text-amber-200 ring-1 ring-amber-300/30">Enviada</span>
                      </div>
                    ))}
                  </div>
                )}

                {filter === "recibidas" && <RentalCards rows={rentalPending} busy={busy} onDecide={(id, a) => void decideRental(id, a)} />}
                {filter === "aceptadas" && <RentalCards rows={rentalAccepted} busy={busy} />}

                {filter === "aceptadas" && accepted.map((r) => (
                  <PendingCard key={r.id} r={r} busy={busy} businessId={businessId} accepted hideActions />
                ))}

                {filter === "recibidas" && blocked.length > 0 && (
                  <div className="pt-2">
                    <div className="mb-2 text-base font-semibold text-white/60">Bloqueados</div>
                    {blocked.map((r) => (
                      <div key={r.id} className={cn("mb-2 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3")}>
                        <span className="min-w-0 truncate text-base font-semibold">{r.full_name}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void decide(r.id, "unblock")}
                          className="h-10 shrink-0 rounded-full bg-white/5 px-4 text-sm font-semibold text-white/80 ring-1 ring-white/10"
                        >
                          Desbloquear
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
        )}
    </>
  );
}

// Tarjeta con el código del negocio y, debajo, las solicitudes que llegaron con ese código.
export function SolicitudesPendientes({ onAccept, refreshKey }: { onAccept: (req: JoinRequest) => void; refreshKey: number }) {
  const { businessId, activeBranchId } = useAuth();
  const [rows, setRows] = React.useState<JoinRequest[]>([]);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!businessId) return;
    const reqs = await (supabase as any).rpc("business_join_requests", { p_business: businessId, p_branch: activeBranchId ?? null });
    setRows((reqs.data as JoinRequest[] | null) ?? []);
  }, [businessId, activeBranchId]);
  React.useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function reject(id: string) {
    setBusy(true);
    const { error } = await (supabase as any).rpc("decide_join_request", { p_id: id, p_action: "reject" });
    setBusy(false);
    if (error) return toast.error("No se pudo completar la acción");
    void load();
  }

  // Solo las que llegaron por el código (las que la persona inició).
  const pending = rows.filter((r) => r.status === "pending" && r.initiated_by === "professional");

  if (pending.length === 0) return null;
  return (
    <div className="rounded-2xl bg-white/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,.08),0_10px_30px_-18px_rgba(79,125,255,.5)] px-4 pb-4" style={cardStyle}>
      {pending.length > 0 && (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-2 text-base font-semibold text-white/85">
            <UserCheck className="h-4 w-4 text-violet-300" />
            {pending.length} {pending.length === 1 ? "solicitud" : "solicitudes"}
          </div>
          {pending.map((r) => (
            <div key={r.id} className="rounded-2xl border border-white/10 bg-black/25 p-3">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/20 text-lg font-semibold ring-2 ring-violet-400/40">
                  {r.avatar_url ? <img src={r.avatar_url} alt={r.full_name} className="h-full w-full object-cover" /> : (r.full_name[0] || "?").toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-lg font-semibold">{r.full_name}</div>
                </div>
              </div>
              <div className="mt-2"><ComentariosProfesional cantidad={r.reviews_count} promedio={r.reviews_avg} userId={r.user_id} /></div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAccept(r)}
                  className="h-11 flex-1 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50"
                >
                  Aceptar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void reject(r.id)}
                  className="h-11 rounded-full bg-white/5 px-5 text-base font-semibold text-white/80 ring-1 ring-white/10 disabled:opacity-50"
                >
                  Rechazar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
