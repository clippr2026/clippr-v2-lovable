import { ComentariosProfesional } from "@/components/resenas/comentarios-profesional";
import { InstagramIcon } from "@/components/icons/instagram-icon";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import * as React from "react";
import { createPortal } from "react-dom";
import { Armchair, Briefcase, Cake, Lock, MapPin, UserCheck, X } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { RefItem, monthLabel, type RefRow } from "@/components/auth/reference-item";
import { SectionTitle } from "@/components/auth/section-title";
import { countryFlag } from "@/lib/countries";
import type { Solicitud } from "@/lib/bolsa";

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


const PILDORA: Record<Solicitud["estado"], { label: string; clase: string }> = {
  pendiente: { label: "Pendiente", clase: "cj-ambar bg-amber-500/15" },
  aceptada: { label: "Aceptada", clase: "cj-verde bg-emerald-500/15" },
  rechazada: { label: "Rechazada", clase: "cj-rojo bg-rose-500/15" },
  bloqueada: { label: "Bloqueada", clase: "cj-suave bg-slate-500/15" },
};

// Solicitud de empleo o de alquiler con su estado. El contacto y las referencias completas solo se ven si las dos
// partes aceptaron; aceptar habilita el contacto, no suma a nadie al equipo.
function TarjetaSolicitud({
  r, busy, businessId, onAceptar, onDecidir,
}: {
  r: Solicitud;
  busy: boolean;
  businessId: string | null;
  onAceptar: () => void;
  onDecidir: (a: "reject" | "block") => void;
}) {
  const [perfil, setPerfil] = React.useState(false);
  const [askCancel, setAskCancel] = React.useState(false);
  const years = yearsSince(r.experience_since);
  const bothAccepted = r.estado === "aceptada";
  const responder = r.direccion === "recibida" && r.estado === "pendiente";
  const alquiler = r.tipo === "alquiler";
  const canBlock = !alquiler;
  const tipo = r.aviso ?? (r.direccion === "enviada" ? "Invitación a tu equipo" : alquiler ? "Alquiler de puesto" : "Empleo");
  const pildora = PILDORA[r.estado];
  const whatsapp = bothAccepted && r.whatsapp ? r.whatsapp.replace(/\D/g, "") : "";
  return (
    <div className="cj-tarjeta space-y-2 rounded-2xl px-3.5 py-3">
      <button type="button" onClick={() => setPerfil(true)} className="flex w-full items-center gap-3 text-left">
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-500/20 text-base font-semibold ring-1 ring-violet-400/40">
          {r.avatar_url ? <img src={r.avatar_url} alt={r.full_name} className="h-full w-full object-cover" /> : (r.full_name[0] || "?").toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="cj-texto block truncate text-base font-semibold leading-tight">{r.full_name}</span>
          <span className={cn("flex min-w-0 items-center gap-1.5 text-sm font-semibold", alquiler ? "cj-verde" : "cj-violeta")}>
            {alquiler ? <Armchair className="h-4 w-4 shrink-0" strokeWidth={1.75} /> : <Briefcase className="h-4 w-4 shrink-0" strokeWidth={1.75} />}
            <span className="truncate">{tipo}</span>
          </span>
        </span>
        <span className={cn("shrink-0 self-start rounded-full px-2.5 py-1 text-xs font-bold", pildora.clase)}>{pildora.label}</span>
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
        {responder ? (
          <>
            <button type="button" disabled={busy} onClick={onAceptar} className="pr-guardar h-10 flex-1 rounded-full text-sm font-bold disabled:opacity-50">
              Aceptar
            </button>
            <button type="button" disabled={busy} onClick={() => setAskCancel(true)} aria-label={`Rechazar a ${r.full_name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-400 ring-1 ring-red-400/30 disabled:opacity-50">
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
          puedeResponder={responder}
          acciones={
            responder ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPerfil(false);
                    onAceptar();
                  }}
                  className="pr-guardar h-11 flex-1 rounded-full text-base font-bold disabled:opacity-50"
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
                  Rechazar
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
            <div className="w-full max-w-sm space-y-3 rounded-2xl border border-violet-400/25 bg-[#0c0a14] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="text-lg font-semibold text-white">{r.full_name}</div>
              <p className="text-base text-white/70">¿Querés rechazar esta solicitud?</p>
              <button type="button" disabled={busy} onClick={() => { setAskCancel(false); onDecidir("reject"); }} className="pr-guardar h-11 w-full rounded-full text-base font-semibold disabled:opacity-60">
                Rechazar
              </button>
              {canBlock && (
                <>
                  <button type="button" disabled={busy} onClick={() => { setAskCancel(false); onDecidir("block"); }} className="h-11 w-full rounded-full bg-rose-500/15 text-base font-semibold text-rose-200 ring-1 ring-rose-400/40 disabled:opacity-60">
                    Rechazar y bloquear
                  </button>
                  <p className="text-xs text-white/45">Si bloqueás, no va a poder volver a postularse.</p>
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
  puedeResponder,
  businessId,
  onClose,
  acciones,
}: {
  r: Solicitud;
  tipo: string;
  alquiler: boolean;
  bothAccepted: boolean;
  puedeResponder: boolean;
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
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-violet-400/25 bg-[#0c0a14] text-white shadow-2xl"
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
          ) : !puedeResponder ? null : (
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] p-3 text-sm text-white/65 ring-1 ring-white/10">
              <Lock className="h-4 w-4 shrink-0" /> Si aceptás, se habilita el contacto. No se suma a tu equipo.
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

// Pestaña «Solicitudes»: Recibidas y Enviadas; cada una muestra su estado.
export function SolicitudesBolsa({ solicitudes, recargar }: { solicitudes: Solicitud[] | null | undefined; recargar: () => Promise<void> }) {
  const { businessId } = useAuth();
  const [busy, setBusy] = React.useState(false);
  const [direccion, setDireccion] = React.useState<Solicitud["direccion"]>("recibida");

  async function decidir(r: Solicitud, action: "accept" | "reject" | "block" | "unblock") {
    setBusy(true);
    const { error } = await (supabase as any).rpc(r.tipo === "alquiler" ? "decide_rental_request" : "decide_join_request", { p_id: r.id, p_action: action });
    await recargar();
    setBusy(false);
    if (error) return toast.error(String(error.message ?? "").includes("ya_resuelta") ? "Esta solicitud ya estaba respondida." : "No se pudo completar la acción. Probá de nuevo.");
    if (action === "accept") toast.success(r.tipo === "alquiler" ? "Solicitud aceptada. Ya se pueden contactar." : "Solicitud aceptada. Ya se pueden contactar; para sumar a esta persona, invitala desde Equipo.");
  }

  const lista = (solicitudes ?? []).filter((s) => s.direccion === direccion && s.estado !== "bloqueada");
  const bloqueadas = direccion === "recibida" ? (solicitudes ?? []).filter((s) => s.estado === "bloqueada") : [];
  return (
    <>
      <div className="flex gap-2">
        {([["recibida", "Recibidas"], ["enviada", "Enviadas"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={direccion === id} onClick={() => setDireccion(id)} className="pr-opcion h-10 flex-1 rounded-full text-base font-semibold">
            {label}
          </button>
        ))}
      </div>
      {solicitudes === undefined ? (
        <div className="cj-suave py-8 text-center">Cargando…</div>
      ) : solicitudes === null ? (
        <div className="cj-suave py-8 text-center text-base">
          No se pudieron cargar las solicitudes.
          <button type="button" onClick={() => void recargar()} className="cj-violeta mx-auto mt-2 block font-semibold">
            Reintentar
          </button>
        </div>
      ) : lista.length === 0 ? (
        <div className="cj-suave py-8 text-center text-base">{direccion === "recibida" ? "No tenés solicitudes recibidas." : "No tenés solicitudes enviadas."}</div>
      ) : null}
      {lista.map((r) => (
        <TarjetaSolicitud key={r.id} r={r} busy={busy} businessId={businessId} onAceptar={() => void decidir(r, "accept")} onDecidir={(a) => void decidir(r, a)} />
      ))}
      {bloqueadas.length > 0 ? (
        <div className="space-y-2 pt-2">
          <div className="cj-suave text-base font-semibold">Bloqueados</div>
          {bloqueadas.map((r) => (
            <div key={r.id} className="cj-tarjeta flex items-center justify-between gap-3 rounded-2xl p-3">
              <span className="cj-texto min-w-0 truncate text-base font-semibold">{r.full_name}</span>
              <button type="button" disabled={busy} onClick={() => void decidir(r, "unblock")} className="pr-opcion h-10 shrink-0 rounded-full px-4 text-sm font-semibold">
                Desbloquear
              </button>
            </div>
          ))}
        </div>
      ) : null}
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
    <div className="superficie-clippr rounded-2xl bg-white/[0.04] px-4 pb-4" style={cardStyle}>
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
                  Sumar al equipo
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
