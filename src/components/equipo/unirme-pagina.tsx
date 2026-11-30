import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { StartShell, startCardCls, startCardStyle } from "@/components/auth/start-shell";
import { NOMBRE_ROL, nombrePuesto, type Puesto } from "@/lib/puestos";
import { errorInvitacion, limpiarCodigo, mostrarCodigo } from "@/lib/invitaciones";

type Vista = {
  status: "pending" | "awaiting" | "accepted" | "rejected" | "cancelled" | "expired" | "used" | "invalid";
  business_name?: string;
  role?: string;
  job_title?: string | null;
};

const rpc = (nombre: string, args: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a: unknown) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc(nombre, args);

const campo =
  "h-14 w-full min-w-0 rounded-2xl border border-white/10 bg-black/30 px-4 text-lg font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none";
const principal = "h-14 w-full rounded-full bg-violet-600 text-lg font-semibold text-white disabled:opacity-60";

const MENSAJE: Record<string, string> = {
  awaiting: "Listo. Falta que el negocio apruebe tu incorporación.",
  accepted: "Ya sos parte del equipo. Entrá a Clippr con tu cuenta.",
  rejected: "El negocio no aprobó esta invitación.",
  cancelled: "Esta invitación fue cancelada. Pedí una nueva.",
  expired: "Esta invitación venció. Pedí una nueva.",
  used: "Esta invitación ya se usó o se canceló. Pedí una nueva.",
  invalid: "No encontramos esa invitación. Revisá el código.",
};

export function UnirmePagina({ codigo }: { codigo?: string }) {
  const { session, user, loading, signOut } = useAuth();
  const [code, setCode] = React.useState(() => limpiarCodigo(codigo ?? ""));
  const [escrito, setEscrito] = React.useState("");
  const [vista, setVista] = React.useState<Vista | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [ocupado, setOcupado] = React.useState(false);
  const [registrando, setRegistrando] = React.useState(false);
  const [nombre, setNombre] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [clave, setClave] = React.useState("");
  const volver = `/unirme?c=${code}`;

  const cargar = React.useCallback(async () => {
    if (!code) return;
    const { data, error: err } = await rpc("team_invitation_preview", { p_code: code });
    if (err) return setError(errorInvitacion(err.message));
    setVista(data as Vista);
  }, [code]);

  React.useEffect(() => {
    if (!loading) void cargar();
  }, [cargar, loading, user?.id]);

  React.useEffect(() => {
    const meta = (user?.user_metadata ?? {}) as { full_name?: string };
    if (meta.full_name) setNombre((n) => n || meta.full_name!);
  }, [user]);

  async function aceptar() {
    if (!nombre.trim()) return setError("Ingresá tu nombre.");
    setOcupado(true);
    setError(null);
    const { error: err } = await rpc("claim_team_invitation", { p_code: code, p_name: nombre.trim() });
    setOcupado(false);
    if (err) return setError(errorInvitacion(err.message));
    await cargar();
  }

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    const correo = email.trim().toLowerCase();
    if (!nombre.trim()) return setError("Ingresá tu nombre.");
    if (!correo) return setError("Ingresá tu correo.");
    if (clave.length < 8) return setError("La contraseña debe tener al menos 8 caracteres.");
    setOcupado(true);
    setError(null);
    // Cuenta personal: no crea un negocio propio.
    const { data, error: err } = await supabase.auth.signUp({
      email: correo,
      password: clave,
      options: {
        emailRedirectTo: `${window.location.origin}${volver}`,
        data: { full_name: nombre.trim(), account_type: "profesional", role: "profesional" },
      },
    });
    setOcupado(false);
    if (err || (data.user && data.user.identities?.length === 0)) {
      return setError(err && !/registered|already/i.test(err.message) ? "No se pudo crear la cuenta. Probá de nuevo." : "Ese correo ya tiene cuenta. Iniciá sesión.");
    }
    if (!data.session) setAviso(`Te enviamos un correo a ${correo}. Confirmalo y volvé a abrir este enlace (vence a los 30 minutos de creado).`);
  }

  const rol = vista?.role ? [...new Set([NOMBRE_ROL[vista.role], nombrePuesto((vista.job_title ?? null) as Puesto | null)])].filter(Boolean).join(" · ") : "";

  return (
    <StartShell>
      <div className={`${startCardCls} space-y-4 p-5 text-white`} style={startCardStyle}>
        {!code ? (
          <>
            <h1 className="text-2xl font-bold">Unirme a un equipo</h1>
            <input value={escrito} onChange={(e) => setEscrito(limpiarCodigo(e.target.value))} placeholder="Código de invitación" autoCapitalize="characters" autoComplete="off" className={`${campo} text-center tracking-[0.2em]`} />
            <button type="button" disabled={escrito.length !== 10} onClick={() => setCode(escrito)} className={principal}>Continuar</button>
          </>
        ) : !vista || loading ? (
          <p className="py-6 text-center text-white/60">{error ?? "Cargando invitación…"}</p>
        ) : (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-bold">{vista.business_name ?? "Invitación"}</h1>
              {rol ? <p className="mt-1 text-base text-violet-200">Te invitan como {rol}</p> : null}
              <p className="mt-1 text-sm tracking-[0.18em] text-white/45">{mostrarCodigo(code)}</p>
            </div>
            {vista.status !== "pending" ? (
              <>
                <p className="text-center text-lg font-semibold">{MENSAJE[vista.status]}</p>
                {vista.status === "awaiting" ? <button type="button" onClick={() => void cargar()} className={principal}>Actualizar estado</button> : null}
                {vista.status === "accepted" ? <button type="button" onClick={() => window.location.assign("/dashboard")} className={principal}>Entrar a Clippr</button> : null}
              </>
            ) : aviso ? (
              <p className="text-center text-base font-semibold text-amber-200">{aviso}</p>
            ) : session ? (
              <>
                <p className="text-center text-sm text-white/60">Vas a aceptar con {user?.email}</p>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" maxLength={80} className={campo} />
                <button type="button" disabled={ocupado} onClick={() => void aceptar()} className={principal}>{ocupado ? "Enviando…" : "Aceptar invitación"}</button>
                <button type="button" onClick={() => void signOut()} className="h-11 w-full text-sm font-semibold text-white/60">Usar otra cuenta</button>
              </>
            ) : registrando ? (
              <form onSubmit={registrar} className="space-y-3">
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" autoComplete="name" maxLength={80} className={campo} />
                <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Tu correo" autoComplete="email" className={campo} />
                <input value={clave} onChange={(e) => setClave(e.target.value)} type="password" placeholder="Elegí una contraseña" autoComplete="new-password" className={campo} />
                <button type="submit" disabled={ocupado} className={principal}>{ocupado ? "Creando…" : "Crear cuenta"}</button>
                <button type="button" onClick={() => setRegistrando(false)} className="h-11 w-full text-sm font-semibold text-white/60">Volver</button>
              </form>
            ) : (
              <>
                <button type="button" onClick={() => window.location.assign(`/login?volver=${encodeURIComponent(volver)}`)} className={principal}>Ya tengo cuenta</button>
                <button type="button" onClick={() => setRegistrando(true)} className="h-14 w-full rounded-full border border-white/15 text-lg font-semibold">Crear mi cuenta</button>
              </>
            )}
            {error && vista.status === "pending" ? <p className="text-center text-sm font-semibold text-rose-300">{error}</p> : null}
          </>
        )}
      </div>
    </StartShell>
  );
}
