import * as React from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { Briefcase, ChevronRight, Clock, MapPin, Star, X } from "lucide-react";
import { RefItem } from "@/components/auth/reference-item";
import { SectionTitle } from "@/components/auth/section-title";
import { ComentariosProfesional, type ComentarioProfesional } from "@/components/resenas/comentarios-profesional";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { alquilerCorto, aniosDesde, claveDe, horarioCorto, lugarDe, pagoCorto } from "@/lib/bolsa-publica";
import { countryFlag } from "@/lib/countries";
import { formatKm } from "@/lib/geo";
import { fmtRating } from "@/lib/rating";
import { cn } from "@/lib/utils";

export type Aviso = {
  id: string; business_name: string; title: string; kind?: string; description: string | null; price?: string | null; schedule?: string | null;
  zone: string | null; address?: string | null; sucursal?: string | null; request_status?: string | null; logo_url?: string | null; cover_url?: string | null;
  reviews_avg?: number | null; reviews_count?: number; business_start_date?: string | null; distKm?: number | null;
};
export type Profesional = {
  user_id?: string | null; full_name: string; avatar_url: string | null; zone: string | null; experience_since: string | null;
  specialties: string[] | null; bio: string | null; nationality: string | null; photos: string[] | null; reviews_count: number; reviews_avg: number | null; distKm?: number | null;
  refs?: Array<{ n: string; l: string | null; f: string | null; t: string | null; i?: string | null }> | null;
  reviews?: ComentarioProfesional[] | null;
};
export const claveProfesional = (p: Profesional) => p.user_id ?? claveDe(`${p.full_name}|${p.avatar_url ?? ""}|${p.experience_since ?? ""}`);

const experiencia = (fecha?: string | null) => {
  const a = aniosDesde(fecha);
  return a ? `${a} ${a === 1 ? "año" : "años"} de experiencia` : null;
};
const unir = (...t: Array<string | null | undefined | false>) => t.filter(Boolean).join(" · ");

function Puntaje({ promedio, cantidad }: { promedio?: number | null; cantidad?: number }) {
  if (!cantidad) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
      <span className="cj-texto font-semibold">{fmtRating(promedio)}</span>
      <span className="cj-suave">({cantidad})</span>
    </span>
  );
}

function Imagen({ src, nombre, redonda, className }: { src?: string | null; nombre: string; redonda?: boolean; className: string }) {
  return (
    <span className={cn("bolsa-imagen grid shrink-0 place-items-center overflow-hidden text-lg font-semibold", redonda ? "rounded-full" : "rounded-2xl", className)}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : (nombre[0] || "?").toUpperCase()}
    </span>
  );
}

// Publicación en la lista: tres renglones. Las fotos grandes y la descripción están en el detalle.
function Fila({ imagen, titulo, lugar, dato, verde, estado, onClick }: { imagen: React.ReactNode; titulo: string; lugar: React.ReactNode; dato?: string | null; verde?: boolean; estado?: string | null; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="bolsa-fila flex w-full items-center gap-3 px-3.5 py-3 text-left">
      {imagen}
      <span className="min-w-0 flex-1">
        <span className="cj-texto block truncate text-[17px] font-semibold leading-snug">{titulo}</span>
        <span className="cj-suave flex items-center gap-1.5 text-sm">{lugar}</span>
        {dato ? <span className={cn("block truncate text-[15px] font-semibold", verde ? "cj-verde" : "cj-texto")}>{dato}</span> : null}
        {estado ? <span className="cj-violeta block text-sm font-semibold">{estado}</span> : null}
      </span>
      <ChevronRight className="cj-suave h-5 w-5 shrink-0" />
    </button>
  );
}

export function FilaAviso({ p, onClick }: { p: Aviso; onClick: () => void }) {
  const alquiler = p.kind === "alquiler";
  const horario = horarioCorto(p.schedule);
  return (
    <Fila
      imagen={<Imagen src={p.logo_url} nombre={p.business_name} className="h-14 w-14" />}
      titulo={p.title}
      lugar={<><span className="truncate">{lugarDe(p.business_name, p.sucursal, p.address ?? p.zone)}</span>{p.distKm != null && <span className="shrink-0">· {formatKm(p.distKm)}</span>}</>}
      // Con el pago a la vista alcanzan los días; el horario completo está en el detalle.
      dato={alquiler ? alquilerCorto(p.price) || horario : p.price ? unir(pagoCorto(p.price), horario.split(" · ")[0]) : horario}
      verde={alquiler && !!p.price}
      estado={estadoAviso(p)}
      onClick={onClick}
    />
  );
}
export function FilaProfesional({ p, onClick }: { p: Profesional; onClick: () => void }) {
  return (
    <Fila
      imagen={<Imagen src={p.avatar_url} nombre={p.full_name} redonda className="h-14 w-14" />}
      titulo={p.full_name}
      lugar={<><span className="truncate">{unir(p.specialties?.slice(0, 2).join(", "), p.zone) || "Profesional"}</span>{p.distKm != null && <span className="shrink-0">· {formatKm(p.distKm)}</span>}<Puntaje promedio={p.reviews_avg} cantidad={p.reviews_count} /></>}
      dato={experiencia(p.experience_since)}
      onClick={onClick}
    />
  );
}

/** Estado de la solicitud que ya mandó quien está mirando. */
export function estadoAviso(p: Aviso): string | null {
  const que = p.kind === "alquiler" ? "Solicitud" : "Postulación";
  return p.request_status === "accepted" ? `${que} aceptada` : p.request_status === "pending" ? `${que} enviada` : null;
}

function Dato({ Icono, children }: { Icono: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icono className="cj-violeta mt-0.5 h-[18px] w-[18px] shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

// Ventana del detalle: el contenido se desplaza y el botón queda siempre a la vista.
function Ventana({ titulo, onClose, accion, children }: { titulo: string; onClose: () => void; accion: React.ReactNode; children: React.ReactNode }) {
  useBodyScrollLock(true);
  return createPortal(
    <div className="bolsa-panel fixed inset-0 z-[9998] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="bolsa-hoja relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 z-20 grid h-10 w-10 place-items-center rounded-full" style={{ background: "rgba(7,6,15,.72)", color: "#fff" }}>
          <X className="h-5 w-5" />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        <div className="bolsa-pie px-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3">{accion}</div>
      </div>
    </div>,
    document.body,
  );
}
const BotonAccion = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-60" />;

export function DetalleAviso({ p, enviando, onEnviar, onClose }: { p: Aviso; enviando: boolean; onEnviar: () => void; onClose: () => void }) {
  const alquiler = p.kind === "alquiler";
  const estado = estadoAviso(p);
  const anios = experiencia(p.business_start_date);
  return (
    <Ventana titulo={p.title} onClose={onClose} accion={<BotonAccion disabled={!!estado || enviando} onClick={onEnviar}>{estado ?? (enviando ? "Enviando…" : alquiler ? "Solicitar puesto" : "Postularme")}</BotonAccion>}>
      {p.cover_url ? <img src={p.cover_url} alt="" decoding="async" className="h-52 w-full object-cover" /> : null}
      <div className="space-y-4 p-5">
        <div className={cn("flex items-center gap-3", !p.cover_url && "pr-10")}>
          <Imagen src={p.logo_url} nombre={p.business_name} className="h-12 w-12" />
          <div className="min-w-0 text-[15px]">
            <div className="cj-texto truncate font-semibold">{lugarDe(p.business_name, p.sucursal)}</div>
            <Puntaje promedio={p.reviews_avg} cantidad={p.reviews_count} />
          </div>
        </div>
        <div>
          <h2 className="cj-texto font-display text-2xl font-bold leading-tight">{p.title}</h2>
          {p.price ? <div className="cj-verde mt-1 text-lg font-semibold">{p.price}</div> : null}
        </div>
        <div className="cj-texto space-y-2 text-base">
          {p.schedule ? <Dato Icono={Clock}>{p.schedule}</Dato> : null}
          {p.address ?? p.zone ? <Dato Icono={MapPin}>{unir(p.address ?? p.zone, p.distKm != null && formatKm(p.distKm))}</Dato> : null}
          {anios ? <Dato Icono={Briefcase}>Negocio con {anios}</Dato> : null}
        </div>
        {p.description ? <p className="cj-texto whitespace-pre-line break-words text-base leading-relaxed">{p.description}</p> : null}
      </div>
    </Ventana>
  );
}

export function DetalleProfesional({ p, etiqueta, deshabilitado, onInvitar, onClose }: { p: Profesional; etiqueta: string; deshabilitado: boolean; onInvitar: () => void; onClose: () => void }) {
  const [foto, setFoto] = React.useState<number | null>(null);
  const anios = experiencia(p.experience_since);
  const fotos = p.photos ?? [];
  return (
    <Ventana titulo={p.full_name} onClose={onClose} accion={<BotonAccion disabled={deshabilitado} onClick={onInvitar}>{etiqueta}</BotonAccion>}>
      <div className="space-y-5 p-5">
        <div className="flex items-center gap-4 pr-10">
          <Imagen src={p.avatar_url} nombre={p.full_name} redonda className="h-20 w-20" />
          <h2 className="cj-texto min-w-0 break-words font-display text-2xl font-bold leading-tight">{p.full_name}</h2>
        </div>
        <div className="cj-texto space-y-2 text-base">
          {p.zone ? <Dato Icono={MapPin}>{unir(p.zone, p.distKm != null && formatKm(p.distKm))}</Dato> : null}
          {anios ? <Dato Icono={Briefcase}>{anios}</Dato> : null}
          {p.nationality ? <div className="flex items-center gap-2.5"><span aria-hidden className="w-[18px]">{countryFlag(p.nationality)}</span>{p.nationality}</div> : null}
        </div>
        {fotos.length > 0 && (
          <div className={cn("grid gap-2", fotos.length > 1 && "grid-cols-2")}>
            {fotos.map((u, i) => (
              <button key={u} type="button" onClick={() => setFoto(i)} aria-label={`Ver foto ${i + 1}`} className={cn("block", fotos.length === 3 && i === 0 && "col-span-2")}>
                <img src={u} alt={`Trabajo de ${p.full_name}`} loading="lazy" decoding="async" className={cn("w-full rounded-2xl object-cover", fotos.length === 2 || i > 0 ? "aspect-square" : "aspect-[4/3]")} />
              </button>
            ))}
          </div>
        )}
        {p.specialties && p.specialties.length > 0 && (
          <div className="space-y-2">
            <SectionTitle kind="especialidades" />
            <div className="flex flex-wrap gap-1.5">{p.specialties.map((e) => <span key={e} className="bolsa-etiqueta rounded-full px-3 py-1 text-sm font-semibold">{e}</span>)}</div>
          </div>
        )}
        {p.bio ? (
          <div className="space-y-2">
            <SectionTitle kind="sobre" />
            <p className="cj-texto whitespace-pre-line break-words text-base leading-relaxed">{p.bio}</p>
          </div>
        ) : null}
        <ComentariosProfesional cantidad={p.reviews_count} promedio={p.reviews_avg} comentarios={p.reviews} userId={p.reviews ? null : (p.user_id ?? undefined)} />
        {p.refs && p.refs.length > 0 && (
          <div className="space-y-2">
            <SectionTitle kind="referencias" />
            {p.refs.map((x, i) => <RefItem key={`${x.n}-${i}`} x={{ id: String(i), place_name: x.n, locality: x.l, from_date: x.f, to_date: x.t, instagram: x.i ?? null, whatsapp: null }} />)}
          </div>
        )}
      </div>
      {foto !== null && <VisorFotos fotos={fotos} indice={foto} onIndice={setFoto} onClose={() => setFoto(null)} />}
    </Ventana>
  );
}

// Foto en grande, con flechas para pasar a la siguiente.
function VisorFotos({ fotos, indice, onIndice, onClose }: { fotos: string[]; indice: number; onIndice: (i: number) => void; onClose: () => void }) {
  const ir = (d: number) => (e: React.MouseEvent) => { e.stopPropagation(); onIndice((indice + d + fotos.length) % fotos.length); };
  const boton = "absolute grid h-12 w-12 place-items-center rounded-full text-2xl";
  const estilo = { background: "rgba(255,255,255,.16)", color: "#fff" };
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,.92)" }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <img src={fotos[indice]} alt="Trabajo" className="max-h-[85vh] max-w-full rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
      <button type="button" onClick={(e) => { e.stopPropagation(); onClose(); }} aria-label="Cerrar" className={cn(boton, "right-4 top-4")} style={estilo}><X className="h-5 w-5" /></button>
      {fotos.length > 1 && (
        <>
          <button type="button" aria-label="Anterior" onClick={ir(-1)} className={cn(boton, "left-3 top-1/2 -translate-y-1/2")} style={estilo}>‹</button>
          <button type="button" aria-label="Siguiente" onClick={ir(1)} className={cn(boton, "right-3 top-1/2 -translate-y-1/2")} style={estilo}>›</button>
        </>
      )}
    </div>,
    document.body,
  );
}

export type PedidoCuenta = { para: string; tipo: "profesional" | "negocio"; volver: string };
// Sin sesión: crear la cuenta que corresponde o ingresar y volver a donde estaba.
export function PedirCuenta({ para, tipo, volver, onClose }: PedidoCuenta & { onClose: () => void }) {
  return createPortal(
    <div className="bolsa-panel fixed inset-0 z-[9999] grid place-items-center bg-black/75 p-5" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Necesitás una cuenta" className="bolsa-hoja w-full max-w-sm rounded-3xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="cj-texto font-display text-xl font-bold leading-snug">Registrate para {para}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="cj-suave -mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full"><X className="h-5 w-5" /></button>
        </div>
        <p className="cj-suave mt-1 text-base">{tipo === "negocio" ? "Necesitás una cuenta de negocio." : "Necesitás una cuenta de profesional."}</p>
        <div className="mt-5 flex flex-col gap-2">
          <Link to="/crear-cuenta" search={{ tipo }} className="pr-guardar inline-flex h-12 items-center justify-center rounded-full text-base font-bold">Crear cuenta</Link>
          <Link to="/login" search={{ volver } as never} className="bolsa-campo inline-flex h-12 items-center justify-center rounded-full text-base font-semibold">Ya tengo cuenta</Link>
        </div>
      </div>
    </div>,
    document.body,
  );
}
