import * as React from "react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Briefcase, ClipboardList, Home, Scissors } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { StartShell } from "@/components/auth/start-shell";
import { LocalCard, type Local } from "@/components/auth/local-card";
import { PlacePicker, loadPlace } from "@/components/auth/place-picker";
import { AccountButton } from "@/components/auth/account-button";
import { BuscadorFiltros } from "@/components/bolsa/filtros";
import { claveProfesional, DetalleAviso, DetalleProfesional, FilaAviso, FilaProfesional, PedirCuenta, type Aviso, type PedidoCuenta, type Profesional } from "@/components/bolsa/publicaciones";
import { SegmentadoClippr } from "@/components/settings/shared";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { coincide, oficiosDe, opcionesDe, pasaAlquiler, pasaEmpleo, pasaProfesional, SIN_FILTROS, type Categoria, type Filtros } from "@/lib/bolsa-publica";
import { distanceKm, geocodeCached, type Place } from "@/lib/geo";

const CATEGORIAS = [
  { id: "empleos", label: "Empleos", Icono: ClipboardList, img: "/bolsa/ofertas.webp", titulo: "Ofertas laborales", buscar: "Buscar empleo", publicar: "Publicar una oferta", vacio: "Todavía no hay empleos publicados." },
  { id: "alquileres", label: "Alquileres", Icono: Home, img: "/bolsa/alquileres.webp", titulo: "Alquiler de puestos", buscar: "Buscar alquiler", publicar: "Publicar un alquiler", vacio: "Todavía no hay puestos para alquilar." },
  { id: "profesionales", label: "Profesionales", Icono: Briefcase, img: "/bolsa/profesionales.webp", titulo: "Profesionales", buscar: "Buscar profesional", publicar: "Publicar mi perfil", vacio: "Todavía no hay profesionales disponibles." },
] as const;

export const Route = createFileRoute("/bolsa-de-trabajo")({
  // ?tab= abre la bolsa en esa categoría (sin él, Servicios) y ?ver= el detalle de una publicación.
  validateSearch: (search: Record<string, unknown>): { tab?: Categoria; ver?: string } => ({
    ...(CATEGORIAS.some((c) => c.id === search.tab) ? { tab: search.tab as Categoria } : {}),
    ...(search.ver != null && search.ver !== "" ? { ver: String(search.ver) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Bolsa de trabajo — Clippr" },
      { name: "description", content: "Ofertas laborales de barberías y perfiles de profesionales." },
    ],
  }),
  component: BolsaPublicaPage,
});

// Ilustración de la categoría: si no carga, queda el ícono. En modo claro se usa la versión pastel.
function Ilustracion({ src, Icono }: { src: string; Icono: React.ComponentType<{ className?: string }> }) {
  const [fallo, setFallo] = React.useState(false);
  if (fallo) return <Icono className="cj-violeta h-7 w-7" />;
  return (
    <>
      <img src={src} alt="" onError={() => setFallo(true)} className="bolsa-tab-img h-full w-full object-cover" />
      <img src={src.replace(/\.webp$/, "-claro.webp")} alt="" className="bolsa-tab-img-claro hidden h-full w-full object-cover" />
    </>
  );
}

// Página pública: cualquiera mira; con sesión, el profesional se postula y el negocio invita o publica.
function BolsaPublicaPage() {
  const { session, businessId, activeBranchId, user, loading: authLoading } = useAuth();
  const { tab, ver } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const categoria = CATEGORIAS.find((c) => c.id === tab) ?? null;
  const [busqueda, setBusqueda] = React.useState("");
  const [filtros, setFiltros] = React.useState<Filtros>(SIN_FILTROS);
  const [pickSignal, setPickSignal] = React.useState(0);
  const [locales, setLocales] = React.useState<Local[] | null>(null);
  const [avisos, setAvisos] = React.useState<Aviso[] | null>(null);
  const [pros, setPros] = React.useState<Profesional[] | null>(null);
  const [fallo, setFallo] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  // Estado de las invitaciones que envió este negocio, por persona.
  const [inviteStatus, setInviteStatus] = React.useState<Record<string, string>>({});
  const [puedePublicar, setPuedePublicar] = React.useState(false);
  // Mi perfil profesional: undefined = sin leer · null = no tiene.
  const [miPerfil, setMiPerfil] = React.useState<{ is_listed: boolean } | null | undefined>(undefined);
  const [pedido, setPedido] = React.useState<PedidoCuenta | null>(null);
  const [place, setPlace] = React.useState<Place | null>(null);
  const [coords, setCoords] = React.useState<Record<string, { lat: number; lng: number } | null>>({});
  React.useEffect(() => {
    const p = loadPlace();
    setPlace(p);
    if (p) setFiltros((f) => ({ ...f, orden: "cercanos" }));
  }, []);

  const isOwner = Boolean(session && businessId);
  const isPro = Boolean(session && !businessId && (user?.user_metadata as { account_type?: string } | undefined)?.account_type === "profesional");
  const userId = user?.id ?? null;

  const load = React.useCallback(async () => {
    if (authLoading) return;
    const rpc = (supabase as any).rpc.bind(supabase);
    const [a, b, c] = await Promise.all([rpc("public_job_postings"), rpc("public_bolsa_profiles"), rpc("public_businesses")]);
    setFallo(Boolean(a.error || b.error || c.error));
    setLocales((c.data as Local[] | null) ?? []);
    setAvisos((a.data as Aviso[] | null) ?? []);
    setPros((b.data as Profesional[] | null) ?? []);
    if (isOwner && businessId) {
      const [{ data: mine }, { data: admin }] = await Promise.all([rpc("business_join_requests", { p_business: businessId }), rpc("bolsa_is_admin", { p_business: businessId })]);
      setInviteStatus(Object.fromEntries(((mine as Array<{ user_id: string; status: string }> | null) ?? []).map((r) => [r.user_id, r.status])));
      setPuedePublicar(admin === true);
    }
    if (isPro && userId) {
      const { data, error } = await (supabase as any).from("professional_profiles").select("is_listed").eq("user_id", userId).maybeSingle();
      if (!error) setMiPerfil((data as { is_listed: boolean } | null) ?? null);
    }
  }, [authLoading, session, isOwner, isPro, businessId, userId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Con una zona elegida, se ubican las direcciones de los avisos y perfiles y se ordenan por cercanía.
  React.useEffect(() => {
    if (!place) return;
    const texts = Array.from(
      new Set([...(avisos ?? []).map((x) => x.address ?? x.zone ?? ""), ...(pros ?? []).map((x) => x.zone ?? ""), ...(locales ?? []).map((x) => x.address ?? "")].map((t) => t.trim()).filter(Boolean)),
    ).slice(0, 40);
    let cancelled = false;
    void (async () => {
      for (const t of texts) {
        if (cancelled) return;
        if (t in coords) continue;
        const c = await geocodeCached(t).catch(() => null);
        if (cancelled) return;
        setCoords((cur) => ({ ...cur, [t]: c }));
        await new Promise((r) => setTimeout(r, 120));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, avisos, pros, locales]);

  // Agrega la distancia, filtra por el máximo elegido y ordena según el criterio.
  const ordenar = <T extends { distKm?: number | null; reviews_avg?: number | null; reviews_count?: number }>(filas: T[], textoDe: (r: T) => string | null | undefined, porResenas = false): T[] => {
    let out = filas.map((r) => {
      const c = place ? coords[(textoDe(r) ?? "").trim()] : null;
      return { ...r, distKm: place && c ? distanceKm(place, c) : null };
    });
    const { km, orden } = filtros;
    if (place && km) out = out.filter((r) => r.distKm == null || r.distKm <= km);
    if (orden === "cercanos") out.sort((x, y) => (x.distKm ?? 1e9) - (y.distKm ?? 1e9));
    else if (orden === "puntuados") out.sort((x, y) => (y.reviews_avg ?? 0) - (x.reviews_avg ?? 0) || (y.reviews_count ?? 0) - (x.reviews_count ?? 0));
    else if (porResenas) out.sort((x, y) => (y.reviews_count ?? 0) - (x.reviews_count ?? 0));
    return out;
  };
  const dirAviso = (p: Aviso) => p.address ?? p.zone;
  const esAlquiler = tab === "alquileres";
  const deCategoria = (avisos ?? []).filter((p) => (p.kind === "alquiler") === esAlquiler);
  const localesView = ordenar((locales ?? []).filter((l) => coincide(busqueda, [l.name, l.address])), (l) => l.address, true);
  const avisosView = ordenar(
    deCategoria.filter((p) => coincide(busqueda, [p.title, p.business_name, p.sucursal, dirAviso(p), p.description, p.price]) && (esAlquiler ? pasaAlquiler(p, filtros) : pasaEmpleo(p, filtros))),
    dirAviso,
  );
  const prosView = ordenar((pros ?? []).filter((p) => coincide(busqueda, [p.full_name, p.zone, p.bio, ...(p.specialties ?? [])]) && pasaProfesional(p, filtros)), (p) => p.zone);
  const especialidades = tab === "empleos" ? opcionesDe(deCategoria.map((p) => oficiosDe(p.title, p.description))) : tab === "profesionales" ? opcionesDe((pros ?? []).map((p) => p.specialties)) : [];
  const cargando = categoria ? (tab === "profesionales" ? pros === null : avisos === null) : locales === null;
  const visibles = !categoria ? localesView.length : tab === "profesionales" ? prosView.length : avisosView.length;
  const total = !categoria ? (locales ?? []).length : tab === "profesionales" ? (pros ?? []).length : deCategoria.length;

  const irA = (t: Categoria | null) => {
    setBusqueda("");
    setFiltros((f) => ({ ...f, especialidad: null }));
    void navigate({ to: "/bolsa-de-trabajo", search: t ? { tab: t } : {}, replace: true, resetScroll: false });
  };
  // El detalle va en la dirección: «atrás» lo cierra y el enlace se puede compartir.
  const abiertoAca = React.useRef(false);
  const abrir = (clave: string) => {
    abiertoAca.current = true;
    void navigate({ to: "/bolsa-de-trabajo", search: { tab, ver: clave }, resetScroll: false });
  };
  const cerrar = () => {
    if (abiertoAca.current) {
      abiertoAca.current = false;
      router.history.back();
    } else void navigate({ to: "/bolsa-de-trabajo", search: { tab }, replace: true, resetScroll: false });
  };
  const avisoAbierto = ver && tab !== "profesionales" ? ordenar((avisos ?? []).filter((p) => p.id === ver), dirAviso)[0] : undefined;
  const proAbierto = ver && tab === "profesionales" ? ordenar((pros ?? []).filter((p) => claveProfesional(p) === ver), (p) => p.zone)[0] : undefined;
  const aca = `/bolsa-de-trabajo?tab=${tab ?? "empleos"}${ver ? `&ver=${encodeURIComponent(ver)}` : ""}`;

  // Envía una solicitud: nunca queda "Enviando…" para siempre (15 s de tope) y siempre avisa el resultado.
  async function send(key: string, call: () => PromiseLike<{ error: { message?: string } | null }>, okText: string) {
    setBusy(key);
    try {
      const result = await Promise.race([
        call(),
        new Promise<{ error: { message: string } }>((resolve) => setTimeout(() => resolve({ error: { message: "timeout" } }), 15000)),
      ]);
      if (result.error) {
        const m = result.error.message ?? "";
        toast.error(m.includes("perfil_incompleto") ? "Primero guardá tu perfil." : m === "timeout" ? "Tardó demasiado. Revisá tu conexión y probá de nuevo." : "No se pudo enviar la solicitud.");
        return;
      }
      toast.success(okText);
      void load();
    } catch {
      toast.error("No se pudo enviar la solicitud. Probá de nuevo.");
    } finally {
      setBusy(null);
    }
  }

  async function apply(p: Aviso) {
    await send(p.id, () => (supabase as any).rpc("apply_to_posting", { p_posting: p.id }), `Postulación enviada a ${p.business_name}`);
  }

  async function applyRental(p: Aviso) {
    await send(p.id, () => (supabase as any).rpc("apply_to_rental", { p_posting: p.id }), `Solicitud enviada a ${p.business_name}`);
  }

  async function invite(p: Profesional) {
    if (!businessId) return;
    if (!p.user_id) return toast.error("Actualizá la página e iniciá sesión de nuevo para invitar.");
    const uid = p.user_id;
    await send(uid, () => (supabase as any).rpc("invite_professional", { p_business: businessId, p_user: uid, p_branch: activeBranchId ?? null }), `Invitación enviada a ${p.full_name}`);
    setInviteStatus((m) => (m[uid] ? m : { ...m, [uid]: "invited" }));
  }

  function enviarAviso(p: Aviso) {
    const alquiler = p.kind === "alquiler";
    if (!session) return setPedido({ para: alquiler ? "solicitar este puesto" : "postularte", tipo: "profesional", volver: aca });
    if (!isPro) return void toast.info(`Para ${alquiler ? "solicitar un puesto" : "postularte"} necesitás una cuenta de profesional.`);
    void (alquiler ? applyRental(p) : apply(p));
  }
  function invitar(p: Profesional) {
    // El enlace de un perfil cambia al ingresar (se identifica distinto): se vuelve a la lista.
    if (!session) return setPedido({ para: "invitar a este profesional", tipo: "negocio", volver: "/bolsa-de-trabajo?tab=profesionales" });
    if (!isOwner) return void toast.info("Para invitar necesitás una cuenta de negocio.");
    void invite(p);
  }

  // Publicar según la categoría. Solo se ofrece a quien puede hacerlo: sin sesión, primero la cuenta.
  const verPublicar = categoria !== null && !authLoading && (!session || (tab === "profesionales" ? isPro && miPerfil !== undefined : puedePublicar));
  async function publicar() {
    if (tab !== "profesionales") {
      const tipo = esAlquiler ? "alquiler" : "empleo";
      if (!session) return setPedido({ para: esAlquiler ? "publicar un alquiler" : "publicar una oferta", tipo: "negocio", volver: `/settings?section=bolsa&publicar=${tipo}` });
      return void navigate({ to: "/settings", search: { section: "bolsa", publicar: tipo } });
    }
    if (!session || !userId) return setPedido({ para: "publicar tu perfil", tipo: "profesional", volver: "/bolsa-de-trabajo?tab=profesionales" });
    if (!miPerfil) {
      toast.info("Completá y guardá tu perfil. Después volvé acá para publicarlo.");
      return void navigate({ to: "/bienvenida" });
    }
    if (miPerfil.is_listed) return void navigate({ to: "/bienvenida" });
    if (!(await confirmarClippr({ titulo: "¿Publicar tu perfil?", texto: "Cualquiera va a poder ver tu nombre, foto, zona, experiencia, trabajos y reseñas. Tu WhatsApp se comparte solo cuando hay una solicitud aceptada.", confirmar: "Publicar" }))) return;
    const { data, error } = await (supabase as any).from("professional_profiles").update({ is_listed: true }).eq("user_id", userId).select("user_id");
    if (error || !data?.length) return void toast.error("No se pudo publicar tu perfil. Probá de nuevo.");
    toast.success("Tu perfil ya está publicado.");
    void load();
  }

  const estadoInvitacion = proAbierto?.user_id ? inviteStatus[proAbierto.user_id] : undefined;
  const invitado = Boolean(estadoInvitacion && estadoInvitacion !== "rejected");
  const invitando = busy !== null && busy === proAbierto?.user_id;

  return (
    <StartShell
      solido
      sinLuces
      header={
        <div className="bolsa-panel -mt-2">
          <div className="flex items-center justify-between gap-3">
            <Link to="/" aria-label="Inicio" className="flex shrink-0 items-center gap-2">
              <img src="/clippr-logo-login.webp" alt="" className="h-8 w-8 shrink-0 object-contain" />
              <span className="cj-texto font-display text-xl font-medium">Clippr</span>
            </Link>
            <AccountButton compacto volver={aca} />
          </div>
          <div className="mt-1 flex">
            <PlacePicker
              place={place}
              onChange={(p) => {
                setPlace(p);
                setFiltros((f) => (p ? { ...f, orden: "cercanos" } : { ...f, km: null, orden: f.orden === "cercanos" ? "relevantes" : f.orden }));
              }}
              openSignal={pickSignal}
            />
          </div>
        </div>
      }
    >
      <div className="bolsa-panel -mt-3 pb-10">
        <SegmentadoClippr
          size="lg"
          unaLinea
          valor={categoria ? "bolsa" : "locales"}
          onChange={(v) => irA(v === "bolsa" ? (tab ?? "empleos") : null)}
          opciones={[
            { id: "locales", label: "Servicios", icono: Scissors },
            { id: "bolsa", label: "Bolsa de trabajo", icono: Briefcase },
          ]}
        />

        {categoria && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {CATEGORIAS.map((c) => (
              <button key={c.id} type="button" aria-pressed={tab === c.id} onClick={() => irA(c.id)} className="bolsa-categoria flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 pb-2 pt-2">
                <span className="bolsa-tab-foto grid h-[52px] w-[52px] place-items-center overflow-hidden rounded-xl">
                  <Ilustracion src={c.img} Icono={c.Icono} />
                </span>
                <span className="w-full truncate text-center text-[13px] font-semibold leading-tight">{c.label}</span>
              </button>
            ))}
          </div>
        )}

        <BuscadorFiltros
          categoria={categoria?.id ?? null}
          busqueda={busqueda}
          onBusqueda={setBusqueda}
          placeholder={categoria?.buscar ?? "Buscar negocio"}
          filtros={filtros}
          onFiltros={setFiltros}
          especialidades={especialidades}
          resultados={visibles}
          hayZona={Boolean(place)}
          pedirZona={() => {
            toast.info("Elegí tu zona para ordenar y filtrar por distancia.");
            setPickSignal((n) => n + 1);
          }}
        />

        <div className="mt-4 flex min-h-9 items-center justify-between gap-2">
          <h1 className="cj-texto min-w-0 font-display text-xl font-bold leading-tight">{categoria?.titulo ?? "Reservá tu turno"}</h1>
          {verPublicar && categoria && (
            <button type="button" onClick={() => void publicar()} className="bolsa-publicar inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-bold">
              {tab === "profesionales" && miPerfil?.is_listed ? "Editar mi perfil" : categoria.publicar}
            </button>
          )}
        </div>

        {cargando || visibles === 0 ? (
          <div className="cj-suave py-10 text-center text-base">
            {cargando ? "Cargando…" : fallo && total === 0 ? "No se pudo cargar." : total > 0 ? "No hay resultados con esa búsqueda o esos filtros." : (categoria?.vacio ?? "Todavía no hay locales.")}
            {!cargando && (total > 0 || fallo) && (
              <button type="button" onClick={() => { if (total === 0) return void load(); setBusqueda(""); setFiltros({ ...SIN_FILTROS, orden: place ? "cercanos" : "relevantes" }); }} className="cj-violeta mx-auto mt-2 block min-h-10 font-semibold">
                {total === 0 ? "Reintentar" : "Ver todo"}
              </button>
            )}
          </div>
        ) : !categoria ? (
          <div className="bolsa-locales mt-3 space-y-4">{localesView.map((l) => <LocalCard key={l.slug} l={l} />)}</div>
        ) : (
          <div className="bolsa-lista mt-2 overflow-hidden rounded-2xl">
            {tab === "profesionales"
              ? prosView.map((p) => <FilaProfesional key={claveProfesional(p)} p={p} onClick={() => abrir(claveProfesional(p))} />)
              : avisosView.map((p) => <FilaAviso key={p.id} p={p} onClick={() => abrir(p.id)} />)}
          </div>
        )}
      </div>

      {avisoAbierto && <DetalleAviso p={avisoAbierto} enviando={busy === avisoAbierto.id} onEnviar={() => enviarAviso(avisoAbierto)} onClose={cerrar} />}
      {proAbierto && (
        <DetalleProfesional
          p={proAbierto}
          etiqueta={invitando ? "Enviando…" : estadoInvitacion === "accepted" ? "Invitación aceptada" : invitado ? "Invitación enviada" : "Invitar"}
          deshabilitado={invitando || invitado}
          onInvitar={() => invitar(proAbierto)}
          onClose={cerrar}
        />
      )}
      {pedido && <PedirCuenta {...pedido} onClose={() => setPedido(null)} />}
    </StartShell>
  );
}
