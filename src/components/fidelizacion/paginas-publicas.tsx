import * as React from "react";
import { CalendarPlus, CheckCircle2, Gift, Loader2, Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ProximaRecompensa, TarjetaSellos } from "@/components/fidelizacion/tarjeta-sellos";
import { emailValido, limpiarTelefono } from "@/lib/contacto-valido";
import { textoProgreso, vistaTarjeta, type Diseno, type Negocio, type Recompensa, type RecompensaConfig } from "@/lib/fidelizacion";

// Páginas para clientes, sin cuenta: /fidelizacion/<negocio> (el QR) y /tarjeta/<enlace personal>.

const rpc = supabase.rpc.bind(supabase) as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
const ES_ENLACE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const guardarToken = (slug: string, token: string) => {
  try {
    localStorage.setItem(`clippr:fid:${slug}`, token);
  } catch {
    // Sin almacenamiento: no pasa nada, se vuelve a verificar.
  }
};
const leerToken = (slug: string) => {
  try {
    return localStorage.getItem(`clippr:fid:${slug}`);
  } catch {
    return null;
  }
};

function Pantalla({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#07060f] px-4 py-8 text-white">
      <div className="mx-auto w-full max-w-md space-y-4">{children}</div>
      <p className="mt-8 text-center text-xs text-white/35">Programa de fidelización · Powered by Clippr</p>
    </main>
  );
}
const Cargando = () => (
  <Pantalla>
    <Loader2 className="mx-auto mt-24 h-7 w-7 animate-spin text-violet-300" aria-label="Cargando" />
  </Pantalla>
);
const Aviso = ({ titulo, texto }: { titulo: string; texto?: string }) => (
  <div className="rounded-3xl border border-white/10 bg-[#121019] p-6 text-center">
    <h1 className="text-lg font-bold">{titulo}</h1>
    {texto ? <p className="mt-1 text-sm text-white/60">{texto}</p> : null}
  </div>
);
const campo = "h-12 w-full rounded-2xl border border-white/10 bg-[#0b0a12] px-4 text-base outline-none placeholder:text-white/35 focus:border-violet-400/60";
const boton = "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#6d3fd1] text-base font-bold disabled:opacity-40";

type Publica = {
  negocio: Negocio;
  programa: { activo: boolean; visitas: number; recompensa: string; recompensas: RecompensaConfig[]; diseno: Diseno; inscripcion: boolean } | null;
};

const MENSAJES: Record<string, string> = {
  incorrecto: "El código no es correcto.",
  vencido: "El código venció o ya se usó. Pedí uno nuevo.",
  bloqueado: "Demasiados intentos. Pedí un código nuevo.",
  inactivo: "El programa está pausado: por ahora no se entregan tarjetas nuevas.",
  sin_tarjeta: "Tu tarjeta se activa en el local. Pedila en tu próxima visita.",
  sin_ficha: "Este programa es para clientes invitados por el negocio. Consultá en el local.",
  telefono_existente: "Ya hay una ficha con ese teléfono. Pedí en el local que agreguen tu correo y vas a poder ver tu tarjeta.",
  nombre: "Escribí tu nombre.",
  telefono: "Revisá el teléfono.",
  error: "No pudimos completar el pedido. Probá de nuevo en un rato.",
};

export function ProgramaPublico({ slug }: { slug: string }) {
  const [datos, setDatos] = React.useState<Publica | null | "error">(null);
  const [paso, setPaso] = React.useState<"inicio" | "correo" | "codigo" | "inscribir">("inicio");
  const [email, setEmail] = React.useState("");
  const [codigo, setCodigo] = React.useState("");
  const [ticket, setTicket] = React.useState<string | null>(null);
  const [nombre, setNombre] = React.useState("");
  const [telefono, setTelefono] = React.useState("");
  const [ocupado, setOcupado] = React.useState(false);
  const [mensaje, setMensaje] = React.useState<string | null>(null);
  const guardado = typeof window !== "undefined" ? leerToken(slug) : null;

  React.useEffect(() => {
    void rpc("fidelizacion_publica", { p_slug: slug }).then(({ data, error }) => setDatos(error ? "error" : (data as Publica | null)));
  }, [slug]);

  const abrirTarjeta = (token: string) => {
    guardarToken(slug, token);
    window.location.assign(`/tarjeta/${token}`);
  };

  async function pedirCodigo() {
    const e = email.trim().toLowerCase();
    if (!emailValido(e)) return setMensaje("Revisá el correo.");
    setOcupado(true);
    setMensaje(null);
    const { error } = await supabase.functions.invoke("fidelizacion", { body: { accion: "codigo", slug, email: e } });
    setOcupado(false);
    if (error) return setMensaje(MENSAJES.error);
    setCodigo("");
    setPaso("codigo");
  }

  async function verificar() {
    setOcupado(true);
    setMensaje(null);
    const { data, error } = await rpc("fidelizacion_verificar", { p_slug: slug, p_email: email.trim().toLowerCase(), p_codigo: codigo.trim() });
    setOcupado(false);
    const r = data as { estado: string; token?: string; ticket?: string; restantes?: number } | null;
    if (error || !r) return setMensaje(MENSAJES.error);
    if (r.estado === "tarjeta" && r.token) return abrirTarjeta(r.token);
    if (r.estado === "inscribir" && r.ticket) {
      setTicket(r.ticket);
      return setPaso("inscribir");
    }
    if (r.estado === "incorrecto") return setMensaje(`${MENSAJES.incorrecto}${r.restantes ? ` Te quedan ${r.restantes} intentos.` : ""}`);
    setMensaje(MENSAJES[r.estado] ?? MENSAJES.error);
  }

  async function inscribir() {
    setOcupado(true);
    setMensaje(null);
    const { data, error } = await rpc("fidelizacion_inscribir", { p_ticket: ticket, p_nombre: nombre, p_telefono: telefono });
    setOcupado(false);
    const r = data as { estado: string; token?: string } | null;
    if (error || !r) return setMensaje(MENSAJES.error);
    if (r.estado === "tarjeta" && r.token) return abrirTarjeta(r.token);
    setMensaje(MENSAJES[r.estado] ?? MENSAJES.error);
  }

  if (datos === null) return <Cargando />;
  if (datos === "error") return <Pantalla><Aviso titulo="No pudimos abrir el programa." texto="Probá de nuevo en un rato." /></Pantalla>;
  const p = datos?.programa;
  if (!datos || !p)
    return (
      <Pantalla>
        <Aviso titulo={datos?.negocio?.nombre ?? "Programa de fidelización"} texto="El programa de fidelización no está disponible por ahora." />
      </Pantalla>
    );

  return (
    <Pantalla>
      <div className="text-center">
        <Gift className="mx-auto size-9 text-violet-300" />
        <h1 className="mt-2 text-2xl font-bold">Tarjeta de fidelización</h1>
        <p className="mt-1 text-white/65">{p.activo ? `Cada visita a ${datos.negocio.nombre} suma un sello y tiene premio.` : "El programa está pausado. Si ya tenés tu tarjeta, podés verla: tus sellos se conservan."}</p>
      </div>
      <TarjetaSellos nombre={datos.negocio.nombre} sucursal={datos.negocio.sucursal} logo={datos.negocio.logo} visitas={p.visitas} marcados={0} recompensas={p.recompensas ?? []} linea={p.activo ? "Los sellos se suman solos al pagar." : undefined} diseno={p.diseno} />

      <div className="rounded-3xl border border-white/10 bg-[#121019] p-5">
        {paso === "inicio" ? (
          <div className="space-y-3">
            {guardado && ES_ENLACE.test(guardado) ? (
              <button type="button" className={boton} onClick={() => window.location.assign(`/tarjeta/${guardado}`)}>
                Abrir mi tarjeta
              </button>
            ) : null}
            <button type="button" className={guardado ? "h-12 w-full rounded-full border border-white/15 text-base font-semibold" : boton} onClick={() => setPaso("correo")}>
              {p.inscripcion ? "Ver mi tarjeta o inscribirme" : "Ver mi tarjeta"}
            </button>
            <p className="text-center text-xs text-white/45">No hace falta descargar nada ni crear una cuenta.</p>
          </div>
        ) : null}

        {paso === "correo" ? (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-white/80" htmlFor="fid-correo">Tu correo electrónico</label>
            <input id="fid-correo" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@correo.com" className={campo} />
            <p className="text-xs text-white/45">Te enviamos un código para confirmar que sos vos.</p>
            <button type="button" disabled={ocupado || !email.trim()} onClick={() => void pedirCodigo()} className={boton}>
              {ocupado ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />} Enviarme el código
            </button>
          </div>
        ) : null}

        {paso === "codigo" ? (
          <div className="space-y-3">
            <p className="text-sm text-white/70">
              Si podés recibir correos en <span className="font-semibold text-white">{email.trim()}</span>, te llegó un código de 6 números. Revisá también el spam.
            </p>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} placeholder="000000" className={`${campo} text-center text-2xl tracking-[0.5em]`} />
            <button type="button" disabled={ocupado || codigo.length !== 6} onClick={() => void verificar()} className={boton}>
              {ocupado ? <Loader2 className="size-4 animate-spin" /> : null} Confirmar
            </button>
            <button type="button" onClick={() => setPaso("correo")} className="w-full text-sm text-violet-300 underline">
              Pedir otro código o cambiar el correo
            </button>
          </div>
        ) : null}

        {paso === "inscribir" ? (
          <div className="space-y-3">
            <p className="text-sm text-white/70">Correo confirmado. Completá tus datos para activar tu tarjeta.</p>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" placeholder="Nombre y apellido" className={campo} />
            <input value={telefono} onChange={(e) => setTelefono(limpiarTelefono(e.target.value))} type="tel" inputMode="tel" autoComplete="tel" placeholder="Teléfono (opcional)" className={campo} />
            <button type="button" disabled={ocupado || nombre.trim().length < 2} onClick={() => void inscribir()} className={boton}>
              {ocupado ? <Loader2 className="size-4 animate-spin" /> : null} Activar mi tarjeta
            </button>
          </div>
        ) : null}

        {mensaje ? <p className="mt-3 text-center text-sm text-rose-300">{mensaje}</p> : null}
      </div>
    </Pantalla>
  );
}

type TarjetaPublicaDatos = {
  cancelada?: boolean;
  negocio: Negocio;
  programa: { activo: boolean; visitas: number; recompensa: string; recompensas: RecompensaConfig[]; diseno: Diseno };
  cliente: string;
  profesional?: string | null;
  sellos: number;
  usadas: number[];
  disponibles: Recompensa[];
  canjeadas: number;
  historial: Array<{ tipo: string; fecha: string; detalle?: string }>;
  tiene_correo: boolean;
  acepta_correos: boolean;
};

const HISTORIAL: Record<string, string> = {
  sello: "Sello sumado",
  sello_anulado: "Sello anulado",
  recompensa: "Recompensa ganada",
  canje: "Recompensa canjeada",
  recompensa_revocada: "Recompensa anulada",
  cancelada: "Tarjeta cancelada",
  reactivada: "Tarjeta reactivada",
};

export function TarjetaPublica({ token, baja }: { token: string; baja: boolean }) {
  const [t, setT] = React.useState<TarjetaPublicaDatos | null | "error" | "invalida">(null);
  const [ocupado, setOcupado] = React.useState(false);

  React.useEffect(() => {
    if (!ES_ENLACE.test(token)) return setT("invalida");
    void rpc("fidelizacion_tarjeta", { p_token: token }).then(({ data, error }) => {
      if (error) return setT("error");
      const d = data as TarjetaPublicaDatos | null;
      if (!d) return setT("invalida");
      if (d.negocio.slug) guardarToken(d.negocio.slug, token);
      setT(d);
    });
  }, [token]);

  async function cambiarCorreos(acepta: boolean) {
    setOcupado(true);
    const { error } = await rpc("fidelizacion_baja", { p_token: token, p_acepta: acepta });
    setOcupado(false);
    if (!error && t && typeof t === "object") setT({ ...t, acepta_correos: acepta });
  }

  if (t === null) return <Cargando />;
  if (t === "invalida") return <Pantalla><Aviso titulo="El enlace no es válido." /></Pantalla>;
  if (t === "error") return <Pantalla><Aviso titulo="No pudimos abrir tu tarjeta." texto="Probá de nuevo en un rato." /></Pantalla>;

  if (t.cancelada)
    return (
      <Pantalla>
        <Aviso titulo="Esta tarjeta fue cancelada." texto={`Ya no suma sellos. Si creés que es un error, consultá en ${t.negocio.nombre}.`} />
      </Pantalla>
    );

  const disponibles = t.disponibles.length;
  const recompensas = t.programa.recompensas ?? [];
  const vista = vistaTarjeta(t.sellos, t.programa.visitas, t.disponibles, t.usadas ?? []);
  return (
    <Pantalla>
      <div className="text-center">
        <h1 className="text-2xl font-bold">{t.cliente ? `Hola, ${t.cliente}` : "Tu tarjeta"}</h1>
        <p className="mt-1 text-white/60">{disponibles ? "¡Tenés una recompensa esperándote!" : "Cada visita suma un sello."}</p>
      </div>
      <TarjetaSellos
        nombre={t.negocio.nombre}
        sucursal={t.negocio.sucursal}
        logo={t.negocio.logo}
        visitas={t.programa.visitas}
        marcados={vista.marcados}
        listas={vista.listas}
        usadas={vista.usadas}
        recompensas={recompensas}
        linea={disponibles ? textoProgreso(t.sellos, t.programa.visitas, recompensas, t.disponibles, "cliente") : undefined}
        diseno={t.programa.diseno}
      />
      {!disponibles ? <ProximaRecompensa sellos={t.sellos} visitas={t.programa.visitas} recompensas={recompensas} diseno={t.programa.diseno} /> : null}
      {t.profesional ? <p className="text-center text-sm text-white/60">Sumás sellos atendiéndote con {t.profesional}.</p> : null}
      {disponibles ? (
        <div className="flex items-start gap-3 rounded-3xl border border-emerald-400/35 bg-emerald-400/[0.08] p-4">
          <Gift className="mt-0.5 size-5 shrink-0 text-emerald-300" />
          <p className="text-sm text-white/80">
            En tu próxima visita podés usar <span className="font-semibold text-white">{t.disponibles.map((d) => d.descripcion).join(" y ")}</span>. Avisá al
            pagar; si preferís, la guardás para otra visita.
          </p>
        </div>
      ) : null}
      {!t.programa.activo ? <p className="text-center text-sm text-white/50">El programa está pausado por ahora: tus sellos se conservan.</p> : null}
      {t.negocio.slug ? (
        <a href={`/reservar/${encodeURIComponent(t.negocio.slug)}`} className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-white/15 text-base font-semibold">
          <CalendarPlus className="size-4" /> Reservar próximo turno
        </a>
      ) : null}

      {t.historial.length ? (
        <div className="rounded-3xl border border-white/10 bg-[#121019] p-4">
          <h2 className="mb-2 text-sm font-bold text-white/80">Historial</h2>
          <ul className="space-y-1.5">
            {t.historial.slice(0, 30).map((h, i) => (
              <li key={i} className="flex justify-between gap-3 text-sm">
                <span className={h.tipo.endsWith("anulado") || h.tipo === "recompensa_revocada" ? "text-white/40 line-through" : "text-white/80"}>
                  {HISTORIAL[h.tipo] ?? h.tipo}
                  {h.detalle ? <span className="text-white/45"> · {h.detalle}</span> : null}
                </span>
                <span className="shrink-0 text-xs text-white/45">{new Date(h.fecha).toLocaleDateString("es-AR", { day: "numeric", month: "short" })}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {t.tiene_correo ? (
        <div className="rounded-3xl border border-white/10 bg-[#121019] p-4 text-center">
          {baja && t.acepta_correos ? <p className="mb-3 text-sm text-white/70">¿No querés recibir más los correos de tu tarjeta?</p> : null}
          {t.acepta_correos ? (
            <button type="button" disabled={ocupado} onClick={() => void cambiarCorreos(false)} className="text-sm text-white/60 underline disabled:opacity-40">
              Dejar de recibir la tarjeta por correo
            </button>
          ) : (
            <div className="space-y-2">
              <p className="flex items-center justify-center gap-2 text-sm text-white/60">
                <CheckCircle2 className="size-4 text-emerald-300" /> No vas a recibir más estos correos.
              </p>
              <button type="button" disabled={ocupado} onClick={() => void cambiarCorreos(true)} className="text-sm text-violet-300 underline disabled:opacity-40">
                Volver a recibirlos
              </button>
            </div>
          )}
        </div>
      ) : null}
    </Pantalla>
  );
}
