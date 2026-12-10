import * as React from "react";
import { PreguntaProfesional } from "@/components/equipo/pregunta-profesional";
import { crearPerfilProfesional, useTienePerfilProfesional } from "@/lib/perfil-profesional";
import { AceptacionLegal } from "@/components/legal/aceptacion-legal";
import { metadataLegal } from "@/lib/legal/aceptacion";
import { Building2, CircleCheck, Eye, EyeOff, KeyRound, Mail, Unlink, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { StartShell } from "@/components/auth/start-shell";
import { botonPrincipal, botonSecundario, IngresarCodigo, tarjetaSolida } from "@/components/equipo/ingresar-codigo";
import { nombreAcceso } from "@/lib/puestos";
import { codigoDeCuenta, codigoDeTexto, debeAceptarSola, errorInvitacion, olvidarInvitacion, recordarInvitacion } from "@/lib/invitaciones";

type Vista = {
  status: "pending" | "awaiting" | "accepted" | "rejected" | "cancelled" | "expired" | "used" | "invalid";
  business_name?: string;
  logo_url?: string | null;
  branch_name?: string | null;
  role?: string;
  job_title?: string | null;
};

const rpc = (nombre: string, args: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a: unknown) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc(nombre, args);

const campo =
  "h-14 w-full min-w-0 rounded-2xl pr-campo pl-12 pr-4 text-lg font-semibold cj-texto  focus:border-violet-400/50 focus:outline-none";
const principal = botonPrincipal;

// Motivo por el que una invitación no se puede usar.
const NO_DISPONIBLE: Record<string, string> = {
  invalid: "No encontramos esa invitación.",
  expired: "La invitación venció.",
  used: "La invitación ya fue utilizada o dejó de estar vigente.",
  cancelled: "La invitación fue cancelada.",
  rejected: "El negocio no aprobó esta solicitud.",
};

export function UnirmePagina({ codigo }: { codigo?: string }) {
  const { session, user, profile, businessId, loading, signOut } = useAuth();
  // El código solo se usa por dentro: no se muestra en pantalla.
  const code = codigoDeTexto(codigo ?? "") ?? "";
  const [otroCodigo, setOtroCodigo] = React.useState(false);
  const [verClave, setVerClave] = React.useState(false);
  const enviada = React.useRef(false);
  const [yaParte, setYaParte] = React.useState(false);
  const [vista, setVista] = React.useState<Vista | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [ocupado, setOcupado] = React.useState(false);
  const [registrando, setRegistrando] = React.useState(false);
  const [okTerminos, setOkTerminos] = React.useState(false);
  // «¿También sos profesional?» solo se pregunta a quien entra con un rol que no es Profesional.
  const [quierePerfil, setQuierePerfil] = React.useState(true);
  const [okPrivacidad, setOkPrivacidad] = React.useState(false);
  const [nombre, setNombre] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [clave, setClave] = React.useState("");
  const { nombreCuenta, foto, mismoNegocio } = useCuentaAbierta(user, profile?.full_name, businessId, vista?.business_name);
  const volver = `/unirme?c=${code}`;
  const preguntaPerfil = !!vista?.role && vista.role !== "profesional";
  const [versionPerfil, setVersionPerfil] = React.useState(0);
  const tienePerfil = useTienePerfilProfesional(user?.id, versionPerfil);
  // Si ya contestó «¿También sos profesional?» al crear la cuenta, no se vuelve a preguntar: se respeta esa respuesta.
  const respuestaPrevia = (user?.user_metadata as { quiere_perfil?: unknown } | undefined)?.quiere_perfil;
  const yaRespondio = typeof respuestaPrevia === "boolean";
  React.useEffect(() => {
    if (typeof respuestaPrevia === "boolean") setQuierePerfil(respuestaPrevia);
  }, [respuestaPrevia]);

  const cargar = React.useCallback(async () => {
    if (!code) return;
    const { data, error: err } = await rpc("team_invitation_preview", { p_code: code });
    if (err) return setError(errorInvitacion(err.message));
    const nueva = data as Vista;
    // Se recuerda mientras haga falta entrar o registrarse; después ya no.
    if (nueva.status === "pending") recordarInvitacion(code);
    else {
      olvidarInvitacion();
      const { data: s } = await supabase.auth.getUser();
      if (codigoDeCuenta(s.user?.user_metadata) === code) void supabase.auth.updateUser({ data: { invitacion: null } });
    }
    setVista(nueva);
  }, [code]);

  // Quien creó su cuenta desde esta invitación no tiene que hacer nada más.
  React.useEffect(() => {
    if (!session || businessId || vista?.status !== "pending" || enviada.current || !debeAceptarSola(code, user?.user_metadata)) return;
    enviada.current = true;
    void (async () => {
      setOcupado(true);
      const perfil = user ? await perfilProfesional(user.id).catch(() => null) : null;
      const { error: err } = await rpc("claim_team_invitation", { p_code: code, p_name: perfil?.full_name?.trim() || null });
      setOcupado(false);
      if (err) return fallo(err.message);
      await cargar();
    })();
  }, [session, businessId, vista?.status, code, user?.user_metadata, cargar]);

  function fallo(mensaje: string) {
    if (mensaje.includes("ya_sos_parte")) return setYaParte(true);
    setError(errorInvitacion(mensaje));
  }

  // Recarga completa para tomar el rol y los permisos recién asignados.
  // Va directo al panel (sin pasar por el ingreso): la sesión ya está abierta.
  const entrar = React.useCallback(() => window.location.assign("/mi-perfil?inicio=1"), []);
  React.useEffect(() => {
    if (vista?.status !== "accepted" || !session) return;
    const id = window.setTimeout(entrar, 1500);
    return () => window.clearTimeout(id);
  }, [vista?.status, session, entrar]);

  function iniciarSesion() {
    window.location.assign(`/login?volver=${encodeURIComponent(volver)}`);
  }

  React.useEffect(() => {
    if (!loading) void cargar();
  }, [cargar, loading, user?.id]);

  // Mientras espera la aprobación, el estado se actualiza solo.
  React.useEffect(() => {
    if (vista?.status !== "awaiting") return;
    const id = window.setInterval(() => void cargar(), 10000);
    return () => window.clearInterval(id);
  }, [vista?.status, cargar]);

  React.useEffect(() => {
    const meta = (user?.user_metadata ?? {}) as { full_name?: string };
    if (meta.full_name) setNombre((n) => n || meta.full_name!);
  }, [user]);

  async function aceptar() {
    const elegido = nombreCuenta || nombre.trim();
    if (!elegido) return setError("Ingresá tu nombre.");
    setOcupado(true);
    setError(null);
    const { error: err } = await rpc("claim_team_invitation", { p_code: code, p_name: elegido });
    if (err) {
      setOcupado(false);
      return fallo(err.message);
    }
    if (preguntaPerfil && quierePerfil && user) await crearPerfilProfesional(user.id, elegido);
    setOcupado(false);
    setVersionPerfil((n) => n + 1);
    await cargar();
  }

  async function retirar() {
    if (!window.confirm("¿Cancelar tu solicitud? Para volver a pedirlo vas a necesitar una invitación nueva.")) return;
    setOcupado(true);
    setError(null);
    const { error: err } = await rpc("withdraw_team_invitation", { p_code: code });
    setOcupado(false);
    if (err) return setError(errorInvitacion(err.message));
    salir();
  }

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    const correo = email.trim().toLowerCase();
    if (!nombre.trim()) return setError("Ingresá tu nombre.");
    if (!correo) return setError("Ingresá tu correo.");
    if (clave.length < 8) return setError("La contraseña debe tener al menos 8 caracteres.");
    if (!okTerminos || !okPrivacidad) return setError("Para crear tu cuenta aceptá los Términos y condiciones y confirmá que leíste la Política de privacidad.");
    setOcupado(true);
    setError(null);
    // Cuenta personal: no crea un negocio propio.
    const { data, error: err } = await supabase.auth.signUp({
      email: correo,
      password: clave,
      options: {
        emailRedirectTo: `${window.location.origin}${volver}`,
        data: { full_name: nombre.trim(), account_type: "profesional", role: "profesional", invitacion: code, ...(preguntaPerfil ? { quiere_perfil: quierePerfil } : vista?.role === "profesional" ? { quiere_perfil: true } : {}), ...metadataLegal("invitacion") },
      },
    });
    setOcupado(false);
    if (err || (data.user && data.user.identities?.length === 0)) {
      return setError(err && !/registered|already/i.test(err.message) ? "No se pudo crear la cuenta. Probá de nuevo." : "Ese correo ya tiene cuenta. Iniciá sesión.");
    }
    if (!data.session) setAviso(`Te enviamos un correo a ${correo}. Confirmalo antes de que venza la invitación (30 minutos desde que se generó) y la solicitud se envía sola.`);
  }

  if (!codigo || otroCodigo) {
    return (
      <StartShell solido>
        <IngresarCodigo />
      </StartShell>
    );
  }

  // /login lleva a quien ya tiene la sesión abierta a su cuenta; si no la tiene, le pide entrar.
  const salir = () => {
    olvidarInvitacion();
    window.location.assign("/login");
  };
  const otro = () => {
    olvidarInvitacion();
    setOtroCodigo(true);
    try {
      window.history.replaceState(null, "", "/unirme");
    } catch {
      /* la dirección queda como estaba */
    }
  };

  if (!code || (vista && vista.status in NO_DISPONIBLE)) {
    return (
      <StartShell solido>
        <div className={`${tarjetaSolida} space-y-4 p-6 text-center cj-texto`}>
          <span className="mx-auto grid h-20 w-20 place-items-center rounded-3xl pr-campo cj-violeta">
            <Unlink className="h-9 w-9" />
          </span>
          <h1 className="text-2xl font-bold">Invitación no disponible</h1>
          <p className="text-base cj-suave">
            {NO_DISPONIBLE[code ? vista!.status : "invalid"]} Solicitá una nueva invitación al negocio para unirte al equipo.
          </p>
          <button type="button" onClick={salir} className={principal}>Volver a Clippr</button>
          <button type="button" onClick={otro} className="h-11 w-full text-sm font-semibold cj-violeta">Ingresar otro código</button>
        </div>
      </StartShell>
    );
  }

  const datos: [string, string | null | undefined][] = [
    // «Monserrat», no «Sucursal Monserrat»: la etiqueta ya dice Sucursal.
    ["Sucursal", vista?.branch_name?.replace(/^sucursal\s+/i, "")],
    ["Rol", nombreAcceso(vista?.role, vista?.job_title)],
  ];

  return (
    <StartShell solido>
      <div className={`${tarjetaSolida} space-y-3 p-4 cj-texto`}>
        {!vista || loading ? (
          <p className="py-6 text-center cj-suave">{error ?? "Cargando invitación…"}</p>
        ) : (
          <>
            <div className="text-center">
              {vista.status === "pending" && !(session && (businessId || yaParte)) ? <p className="mb-3 text-xl font-bold leading-snug">Te invitaron a unirte al equipo</p> : null}
              <span className="mx-auto grid h-16 w-16 place-items-center overflow-hidden rounded-2xl pr-campo cj-violeta">
                {vista.logo_url ? <img src={vista.logo_url} alt="" className="h-full w-full object-cover" /> : <Building2 className="h-9 w-9" />}
              </span>
              <h1 className="mt-2 text-xl font-bold">{vista.business_name ?? "Invitación"}</h1>
            </div>
            {vista.role ? (
              <dl className="divide-y cj-linea divide-y rounded-2xl pr-campo px-4">
                {datos
                  .filter(([, valor]) => !!valor)
                  .map(([nombreDato, valor]) => (
                    <div key={nombreDato} className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-sm cj-suave">{nombreDato}</dt>
                      <dd className="min-w-0 truncate text-base font-semibold">{valor}</dd>
                    </div>
                  ))}
              </dl>
            ) : null}
            {vista.status === "awaiting" ? (
              <div className="space-y-3 text-center">
                <p className="text-2xl font-bold">Solicitud enviada</p>
                <p className="text-base cj-suave">El negocio debe aprobar tu incorporación al equipo.</p>
                {tienePerfil ? <button type="button" onClick={() => window.location.assign("/mi-perfil")} className={botonSecundario}>Completar mi perfil profesional</button> : null}
                <button type="button" onClick={() => void cargar()} className={principal}>Actualizar estado</button>
                <button type="button" disabled={ocupado} onClick={() => void retirar()} className="cj-rojo h-10 w-full text-sm font-semibold disabled:opacity-50">Cancelar solicitud</button>
              </div>
            ) : vista.status === "accepted" ? (
              <div className="space-y-3 text-center">
                <p className="text-2xl font-bold">¡Ya sos parte del equipo!</p>
                <button type="button" onClick={entrar} className={principal}>Entrar a Clippr</button>
              </div>
            ) : aviso ? (
              <p className="text-center text-base font-semibold cj-amarillo">{aviso}</p>
            ) : session && (businessId || yaParte) ? (
              // La cuenta abierta ya está en un equipo: no tiene nada que aceptar.
              <div className="space-y-3 text-center">
                <p className="text-xl font-bold">{yaParte || mismoNegocio ? "Ya formás parte de este equipo" : "Esta cuenta ya está en otro negocio"}</p>
                <Cuenta nombre={nombreCuenta} correo={user?.email} foto={foto} />
                <button type="button" onClick={entrar} className={principal}>Entrar a Clippr</button>
                <button type="button" onClick={() => { setYaParte(false); void signOut(); }} className={botonSecundario}>Usar otra cuenta</button>
              </div>
            ) : session ? (
              <>
                <div>
                  <p className="mb-1 text-sm cj-suave">Tu cuenta</p>
                  <Cuenta nombre={nombreCuenta} correo={user?.email} foto={foto} />
                </div>
                {/* Solo se pide el nombre si la cuenta todavía no tiene uno. */}
                {!nombreCuenta ? <Campo icono={UserRound} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" maxLength={80} /> : null}
                {preguntaPerfil && tienePerfil === false && !yaRespondio ? <PreguntaProfesional valor={quierePerfil} onChange={setQuierePerfil} /> : null}
                <button type="button" disabled={ocupado} onClick={() => void aceptar()} className={principal}>{ocupado ? "Enviando…" : "Aceptar invitación"}</button>
                <button type="button" onClick={() => void signOut()} className="cj-violeta h-10 w-full text-sm font-semibold">Usar otra cuenta</button>
              </>
            ) : registrando ? (
              <form onSubmit={registrar} className="space-y-3">
                <Campo icono={UserRound} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" autoComplete="name" maxLength={80} />
                <Campo icono={Mail} value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Tu correo" autoComplete="email" />
                <Campo icono={KeyRound} value={clave} onChange={(e) => setClave(e.target.value)} type={verClave ? "text" : "password"} placeholder="Elegí una contraseña" autoComplete="new-password">
                  <button type="button" onClick={() => setVerClave((v) => !v)} aria-label={verClave ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={verClave} className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full cj-suave">
                    {verClave ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </Campo>
                {preguntaPerfil ? <PreguntaProfesional valor={quierePerfil} onChange={setQuierePerfil} /> : null}
                <AceptacionLegal terminos={okTerminos} privacidad={okPrivacidad} onTerminos={setOkTerminos} onPrivacidad={setOkPrivacidad} />
                <button type="submit" disabled={ocupado} className={principal}>{ocupado ? "Creando…" : "Crear mi cuenta"}</button>
                <p className="cj-suave pt-1 text-center text-sm">
                  ¿Ya tenés cuenta?{" "}
                  <button type="button" onClick={iniciarSesion} className="cj-violeta font-semibold underline underline-offset-4">Iniciar sesión</button>
                </p>
              </form>
            ) : (
              <>
                <button type="button" onClick={() => setRegistrando(true)} className={principal}>Crear mi cuenta</button>
                <p className="cj-suave pt-1 text-center text-sm">
                  ¿Ya tenés cuenta?{" "}
                  <button type="button" onClick={iniciarSesion} className="cj-violeta font-semibold underline underline-offset-4">Iniciar sesión</button>
                </p>
              </>
            )}
            {error && (vista.status === "pending" || vista.status === "awaiting") ? <p className="text-center text-sm font-semibold cj-rojo">{error}</p> : null}
          </>
        )}
      </div>
    </StartShell>
  );
}

// Mismo campo que el registro general de Clippr (/crear-cuenta).
function Campo({ icono: Icono, children, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { icono: typeof Mail }) {
  return (
    <div className="relative">
      <Icono className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 cj-suave" />
      <input {...props} className={cn(campo, !!children && "pr-14")} />
      {children}
    </div>
  );
}

/** Lo que la persona cargó en «Mi perfil»: manda sobre el nombre escrito al crear la cuenta. */
async function perfilProfesional(userId: string) {
  const { data } = await (supabase as any).from("professional_profiles").select("full_name,avatar_url").eq("user_id", userId).limit(1).maybeSingle();
  return data as { full_name?: string | null; avatar_url?: string | null } | null;
}

/** Nombre y foto reales de la cuenta abierta, y si ya trabaja en el negocio que invita. */
function useCuentaAbierta(
  user: { id: string; user_metadata?: Record<string, unknown> } | null | undefined,
  nombrePerfil: string | null | undefined,
  businessId: string | null,
  negocioInvita: string | undefined,
) {
  const [foto, setFoto] = React.useState<string | null>(null);
  const [nombrePro, setNombrePro] = React.useState<string | null>(null);
  const [propio, setPropio] = React.useState<string | null>(null);
  const userId = user?.id ?? null;
  React.useEffect(() => {
    setFoto(null);
    setNombrePro(null);
    if (!userId) return;
    let vigente = true;
    void (async () => {
      const buscar = async (tabla: string, columna: string) => {
        const { data } = await (supabase as any).from(tabla).select("avatar_url").eq(columna, userId).limit(1).maybeSingle();
        return (data as { avatar_url?: string | null } | null)?.avatar_url || null;
      };
      const perfil = await perfilProfesional(userId);
      const url = perfil?.avatar_url || (await buscar("employees", "user_id")) || (await buscar("profiles", "id"));
      if (!vigente) return;
      setNombrePro(perfil?.full_name?.trim() || null);
      setFoto(url);
    })().catch(() => {});
    return () => {
      vigente = false;
    };
  }, [userId]);
  React.useEffect(() => {
    setPropio(null);
    if (!businessId) return;
    void (async () => {
      const { data } = await (supabase as any).from("businesses").select("name").eq("id", businessId).maybeSingle();
      setPropio((data as { name?: string } | null)?.name ?? null);
    })().catch(() => {});
  }, [businessId]);
  const meta = (user?.user_metadata ?? {}) as { full_name?: string };
  return {
    nombreCuenta: (nombrePro || meta.full_name || nombrePerfil || "").trim(),
    foto,
    mismoNegocio: !!propio && propio === negocioInvita,
  };
}

function Cuenta({ nombre, correo, foto }: { nombre: string; correo?: string | null; foto: string | null }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl pr-campo p-3 text-left">
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full pr-campo cj-violeta">
        {foto ? <img src={foto} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        {nombre ? <span className="block truncate text-base font-bold">{nombre}</span> : null}
        <span className="block truncate text-sm cj-suave">{correo}</span>
      </span>
      <CircleCheck className="h-5 w-5 shrink-0 text-emerald-300" />
    </div>
  );
}
