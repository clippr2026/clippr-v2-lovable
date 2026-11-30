import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BadgeCheck, Flag, Info, Loader2, MessageCircle, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { textoCantidad, textoPromedio } from "@/lib/texto-resenas";
import { formatReviewDate } from "@/components/public-reviews";
import {
  MOTIVOS_DENUNCIA,
  SIN_FILTROS,
  claveProfesional,
  filtrarResenas,
  resumenResenas,
  visibilidadResenas,
  type Filtros,
  type ResenaNegocio,
  type Visibilidad,
} from "@/lib/resenas-negocio";

const POR_PAGINA = 20;
const COLUMNAS = "id,professional_id,professional_name,client_name,rating,comment,review_date,created_at,status,source,verified,service_name,branch_id,business_reply";

function hoyAR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

function Estrellas({ valor, clase = "h-4 w-4" }: { valor: number; clase?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${valor} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn(clase, "fill-current", n > valor && "opacity-25")} style={{ color: "#F5B301" }} />
      ))}
    </span>
  );
}

const BOTON = "pr-opcion inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-40";

function Resena({ r, denunciada, anterior, onCambio, onDenunciada }: {
  r: ResenaNegocio;
  denunciada: boolean;
  /** El profesional ya no está en el equipo. */
  anterior: boolean;
  onCambio: (cambios: Partial<ResenaNegocio>) => void;
  onDenunciada: () => void;
}) {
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
    if (!(await llamar("review_reply", { p_review: r.id, p_as: "business", p_text: valor }))) return;
    onCambio({ business_reply: valor || null });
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
      <p className="cj-suave text-sm">
        {r.professional_name ? `Atendido por ${r.professional_name}${anterior ? " (ya no está en el equipo)" : ""}` : "Sin profesional"}
        {r.service_name ? ` · ${r.service_name}` : ""}
      </p>
      {r.comment ? <p className="cj-texto mt-2 break-words text-sm leading-snug">{r.comment}</p> : null}
      {r.business_reply ? (
        <div className="cj-linea mt-2.5 border-l-2 pl-3">
          <p className="cj-violeta text-xs font-semibold">Respuesta del negocio</p>
          <p className="cj-suave break-words text-sm">{r.business_reply}</p>
        </div>
      ) : null}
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
          <button type="button" aria-pressed={panel === "responder"} onClick={() => { setTexto(r.business_reply ?? ""); setPanel(panel === "responder" ? null : "responder"); }} className={BOTON}>
            <MessageCircle className="h-4 w-4" /> {r.business_reply ? "Editar respuesta" : "Responder"}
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
          <button type="button" disabled={ocupado || (!texto.trim() && !r.business_reply)} onClick={() => void responder()} className="pr-guardar h-11 w-full rounded-full text-sm font-bold disabled:opacity-40">
            {!texto.trim() && r.business_reply ? "Quitar respuesta" : "Publicar respuesta"}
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

export function ResenasSection() {
  const { businessId } = useAuth();
  const [cargando, setCargando] = useState(true);
  const [lista, setLista] = useState<ResenaNegocio[]>([]);
  const [equipo, setEquipo] = useState<{ id: string; is_active: boolean | null }[]>([]);
  const [sucursales, setSucursales] = useState<{ id: string; name: string }[]>([]);
  const [denunciadas, setDenunciadas] = useState<Set<string>>(new Set());
  const [visibilidad, setVisibilidad] = useState<Visibilidad>({ negocio: true, profesionales: true });
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [cuantas, setCuantas] = useState(POR_PAGINA);

  const cargar = useCallback(async () => {
    if (!businessId) return;
    const resenas: ResenaNegocio[] = [];
    // De a mil: se traen todas.
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await (supabase.from("reviews" as any) as any)
        .select(COLUMNAS)
        .eq("business_id", businessId)
        .order("review_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(desde, desde + 999);
      if (error) {
        toast.error("No se pudieron cargar las reseñas");
        break;
      }
      resenas.push(...((data ?? []) as ResenaNegocio[]));
      if ((data ?? []).length < 1000) break;
    }
    const [em, su, de, aj] = await Promise.all([
      supabase.from("employees").select("id,is_active").eq("business_id", businessId),
      (supabase.from("branches" as any) as any).select("id,name").eq("business_id", businessId),
      (supabase.from("review_reports" as any) as any).select("review_id"),
      supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle(),
    ]);
    setLista(resenas);
    setEquipo((em.data ?? []) as { id: string; is_active: boolean | null }[]);
    setSucursales((su.data ?? []) as { id: string; name: string }[]);
    setDenunciadas(new Set(((de.data ?? []) as { review_id: string }[]).map((x) => x.review_id)));
    setVisibilidad(visibilidadResenas(aj.data?.schedule));
    setCargando(false);
  }, [businessId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function cambiarVisibilidad(cambios: Partial<Visibilidad>) {
    if (!businessId) return;
    const antes = visibilidad;
    const nueva = { ...visibilidad, ...cambios };
    setVisibilidad(nueva);
    // Se relee antes de guardar para no pisar otras configuraciones.
    const { data, error: errorLectura } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
    const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
    const { error } = errorLectura
      ? { error: errorLectura }
      : await supabase
          .from("business_settings")
          .upsert({ business_id: businessId, schedule: { ...schedule, _reviews: { show_business: nueva.negocio, show_pros: nueva.profesionales } } }, { onConflict: "business_id" });
    if (error) {
      setVisibilidad(antes);
      toast.error("No se pudo guardar");
    } else toast.success("Guardado");
  }

  const activos = useMemo(() => new Set(equipo.filter((e) => e.is_active !== false).map((e) => e.id)), [equipo]);
  const profesionales = useMemo(() => {
    const m = new Map<string, string>();
    lista.forEach((r) => {
      const k = claveProfesional(r);
      if (k && !m.has(k)) m.set(k, `${r.professional_name ?? "Profesional"}${r.professional_id && activos.has(r.professional_id) ? "" : " (anterior)"}`);
    });
    return [...m].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [lista, activos]);

  const hoy = hoyAR();
  const resumen = resumenResenas(lista);
  const pendientes = lista.filter((r) => r.status === "pending");
  const filtradas = filtrarResenas(lista.filter((r) => r.status !== "pending"), filtros, hoy);
  const filtrar = (cambios: Partial<Filtros>) => {
    setFiltros((f) => ({ ...f, ...cambios }));
    setCuantas(POR_PAGINA);
  };
  const tarjeta = (r: ResenaNegocio) => (
    <Resena
      key={r.id}
      r={r}
      denunciada={denunciadas.has(r.id)}
      anterior={!r.professional_id || !activos.has(r.professional_id)}
      onCambio={(c) => setLista((l) => l.map((x) => (x.id === r.id ? { ...x, ...c } : x)))}
      onDenunciada={() => setDenunciadas((s) => new Set(s).add(r.id))}
    />
  );

  if (cargando)
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="cj-violeta h-6 w-6 animate-spin" />
      </div>
    );

  return (
    <div className="pr-editor space-y-4 pb-24">
      <section className="cj-tarjeta px-3.5 pt-3.5">
        <h2 className="cj-texto pb-1 text-base font-bold">Visibilidad en tu página</h2>
        {(
          [
            { clave: "negocio", titulo: "Mostrar reputación del negocio", detalle: "Mostrar las estrellas, puntuación y reseñas del establecimiento en la página pública." },
            { clave: "profesionales", titulo: "Mostrar reputación de los profesionales", detalle: "Mostrar las estrellas, puntuación y reseñas de los profesionales en la página pública del establecimiento." },
          ] as const
        ).map((o) => (
          <div key={o.clave} className="cj-linea flex items-center gap-3 border-t py-3">
            <div className="min-w-0 flex-1">
              <div className="cj-texto text-sm font-bold">{o.titulo}</div>
              <div className="cj-suave mt-0.5 text-sm leading-snug">{o.detalle}</div>
            </div>
            <Toggle on={visibilidad[o.clave]} onChange={(v) => void cambiarVisibilidad({ [o.clave]: v })} />
          </div>
        ))}
        <p className="cj-linea cj-suave flex items-start gap-2 border-t py-3 text-xs leading-snug">
          <Info className="cj-violeta mt-0.5 h-3.5 w-3.5 shrink-0" />
          Ocultar la reputación no elimina las reseñas ni modifica las puntuaciones históricas.
        </p>
      </section>

      <section className="cj-tarjeta p-3.5">
        <div className="flex items-center gap-4">
          <div className="shrink-0 text-center">
            <div className="cj-texto text-4xl font-bold leading-none">{resumen.promedio == null ? "—" : textoPromedio(resumen.promedio)}</div>
            <div className="mt-1.5"><Estrellas valor={Math.round(resumen.promedio ?? 0)} clase="h-3.5 w-3.5" /></div>
            <div className="cj-suave mt-1 text-xs">{textoCantidad(resumen.cantidad)}</div>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            {resumen.porEstrella.map((p) => (
              <div key={p.estrellas} className="flex items-center gap-2">
                <span className="cj-suave w-6 text-xs tabular-nums">{p.estrellas}★</span>
                <span className="pr-campo h-2 flex-1 overflow-hidden rounded-full">
                  <span className="block h-full" style={{ width: `${resumen.cantidad ? (p.cantidad / resumen.cantidad) * 100 : 0}%`, background: "#F5B301" }} />
                </span>
                <span className="cj-suave w-7 text-right text-xs tabular-nums">{p.cantidad}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {pendientes.length > 0 ? (
        <section className="space-y-2">
          <h2 className="cj-texto text-base font-bold">Pendientes ({pendientes.length})</h2>
          {pendientes.map(tarjeta)}
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="cj-texto text-base font-bold">Reseñas recibidas</h2>
        <div className="grid grid-cols-2 gap-2">
          <SelectClippr className="col-span-2" opciones={[{ id: "", label: "Todos los profesionales" }, ...profesionales]} valor={filtros.profesional} onChange={(v) => filtrar({ profesional: v })} />
          {sucursales.length > 1 ? (
            <SelectClippr className="col-span-2" opciones={[{ id: "", label: "Todas las sucursales" }, ...sucursales.map((s) => ({ id: s.id, label: s.name }))]} valor={filtros.sucursal} onChange={(v) => filtrar({ sucursal: v })} />
          ) : null}
          <SelectClippr opciones={[{ id: "todo", label: "Siempre" }, { id: "30", label: "30 días" }, { id: "90", label: "90 días" }, { id: "365", label: "1 año" }]} valor={filtros.periodo} onChange={(v) => filtrar({ periodo: v as Filtros["periodo"] })} />
          <SelectClippr opciones={[{ id: "0", label: "Todas ★" }, ...[5, 4, 3, 2, 1].map((n) => ({ id: String(n), label: n === 1 ? "1 estrella" : `${n} estrellas` }))]} valor={String(filtros.estrellas)} onChange={(v) => filtrar({ estrellas: Number(v) })} />
        </div>
        <p className="cj-suave text-xs">{textoCantidad(filtradas.length)}</p>
        {filtradas.slice(0, cuantas).map(tarjeta)}
        {filtradas.length === 0 ? <p className="cj-tarjeta cj-suave p-6 text-center text-sm">No hay reseñas con esos filtros.</p> : null}
        {filtradas.length > cuantas ? (
          <button type="button" onClick={() => setCuantas((n) => n + POR_PAGINA)} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">Cargar más reseñas</button>
        ) : null}
      </section>
    </div>
  );
}
