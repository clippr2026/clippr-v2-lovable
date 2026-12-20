import * as React from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Camera, Crown, Handshake, Loader2, Pencil, Scissors, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { nombreAcceso } from "@/lib/puestos";
import { avisarPerfilActualizado } from "@/lib/perfil-profesional";
import { guardarMantenimiento } from "@/lib/estado-pagina-publica";
import { leerConfigActual } from "@/lib/config-sucursal";
import { useIdentidadComercial } from "@/hooks/use-identidad";

// Cabecera de perfil personal arriba de Configuración: foto (con cámara para cambiarla), nombre (con lápiz),
// estado de acceso, rol, negocio y accesos a la página pública de reservas. Solo datos reales de la cuenta.

/** Evento para que el avatar del encabezado se actualice al cambiar la foto. */
export const EVENTO_FOTO_PERFIL = "clippr:foto-perfil";

export const ESTILO_ROL: Record<string, { icono: typeof Crown; color: string }> = {
  Propietario: { icono: Crown, color: "#f5c451" },
  Socio: { icono: Handshake, color: "#c4a5ff" },
  Administrador: { icono: ShieldCheck, color: "#7cc8ff" },
  Encargado: { icono: ShieldCheck, color: "#7cc8ff" },
  Recepcionista: { icono: ShieldCheck, color: "#7cc8ff" },
  Profesional: { icono: Scissors, color: "#6ee7b7" },
};

async function comprimirFoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = mal;
      i.src = url;
    });
    // Recorte cuadrado centrado, 512 px como máximo.
    const lado = Math.min(img.naturalWidth, img.naturalHeight);
    const destino = Math.min(512, lado);
    const canvas = document.createElement("canvas");
    canvas.width = destino;
    canvas.height = destino;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, destino, destino);
    let blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", 0.85));
    // Safari/iPhone devuelve PNG sin comprimir en vez de WebP: ahí se guarda JPEG.
    if (!blob || blob.type !== "image/webp") blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    return blob ?? file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Estado de la página pública (mismo dato que el botón Online/Mantenimiento de Inicio). null = cargando. */
export function useEstadoPaginaPublica(businessId: string | null): boolean | null {
  // La sucursal elegida tiene su propio estado: se vuelve a leer al cambiarla.
  const { activeBranchId } = useAuth();
  const [mantenimiento, setMantenimiento] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!businessId) return;
    let cancelado = false;
    const cargar = () =>
      void leerConfigActual(businessId)
        .then(({ data }) => {
          const schedule = ((data as { schedule?: unknown } | null)?.schedule ?? {}) as Record<string, unknown>;
          const estado = (schedule._publicSiteStatus ?? {}) as Record<string, unknown>;
          if (!cancelado) setMantenimiento(estado.maintenance === true);
        });
    cargar();
    const alCambiar = (e: Event) => {
      const m = (e as CustomEvent).detail?.maintenance;
      if (typeof m === "boolean") setMantenimiento(m);
      else cargar();
    };
    window.addEventListener("clippr:public-site-status-updated", alCambiar);
    return () => {
      cancelado = true;
      window.removeEventListener("clippr:public-site-status-updated", alCambiar);
    };
  }, [businessId, activeBranchId]);

  return mantenimiento;
}

export function PerfilCabecera() {
  const { user, profile, businessId, jobTitle, permissions } = useAuth();
  const mantenimiento = useEstadoPaginaPublica(businessId);
  // Nombre comercial de la sucursal elegida (el del principal o el propio).
  const identidad = useIdentidadComercial();
  const [guardandoEstado, setGuardandoEstado] = React.useState(false);
  const userId = user?.id ?? null;
  const employeeId = profile?.employee_id ?? null;
  // La foto se recuerda en el equipo: al volver a entrar aparece al instante en vez de mostrar la
  // predeterminada hasta que carga la real. Mientras no se sabe cuál es, no se muestra ninguna.
  const claveFoto = userId ? `clippr:foto-cabecera:${userId}` : null;
  const [foto, setFotoEstado] = React.useState<string | null>(() => {
    try {
      return claveFoto ? window.localStorage.getItem(claveFoto) || null : null;
    } catch {
      return null;
    }
  });
  const [fotoResuelta, setFotoResuelta] = React.useState<boolean>(Boolean(foto));
  const setFoto = React.useCallback(
    (url: string | null) => {
      setFotoEstado(url);
      setFotoResuelta(true);
      try {
        if (claveFoto) {
          if (url) window.localStorage.setItem(claveFoto, url);
          else window.localStorage.removeItem(claveFoto);
        }
      } catch {
        // sin almacenamiento local: solo se pierde el recuerdo
      }
    },
    [claveFoto],
  );
  const [negocio, setNegocio] = React.useState<{ nombre: string } | null>(null);
  const [nombre, setNombre] = React.useState<string>("");
  const [subiendo, setSubiendo] = React.useState(false);
  const archivo = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    const meta = (user?.user_metadata ?? {}) as { full_name?: string };
    setNombre(profile?.full_name || meta.full_name || user?.email?.split("@")[0] || "");
  }, [profile?.full_name, user]);

  React.useEffect(() => {
    if (!claveFoto) return;
    try {
      const guardada = window.localStorage.getItem(claveFoto);
      if (guardada) {
        setFotoEstado((actual) => actual ?? guardada);
        setFotoResuelta(true);
      }
    } catch {
      // sin almacenamiento local
    }
  }, [claveFoto]);

  // Foto: la de la ficha de profesional vinculada y, si no hay, la del perfil profesional (igual que el encabezado).
  React.useEffect(() => {
    let cancelado = false;
    if (!userId) return;
    void (async () => {
      let url: string | null = null;
      if (employeeId) {
        const { data } = await supabase.from("employees").select("avatar_url").eq("id", employeeId).maybeSingle();
        url = (data as { avatar_url?: string | null } | null)?.avatar_url ?? null;
      }
      if (!url) {
        const { data } = await (supabase as any).from("professional_profiles").select("avatar_url").eq("user_id", userId).maybeSingle();
        url = (data as { avatar_url?: string | null } | null)?.avatar_url ?? null;
      }
      if (!cancelado) setFoto(url || null);
    })();
    return () => {
      cancelado = true;
    };
  }, [userId, employeeId]);

  React.useEffect(() => {
    if (!businessId) return;
    let cancelado = false;
    void supabase
      .from("businesses")
      .select("name")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const d = data as { name?: string | null } | null;
        if (!cancelado) setNegocio({ nombre: (d?.name ?? "").trim() });
      });
    return () => {
      cancelado = true;
    };
  }, [businessId]);

  const rol = businessId ? nombreAcceso(profile?.role ?? "owner", jobTitle) ?? "Equipo" : "Profesional";
  const estiloRol = ESTILO_ROL[rol] ?? { icono: UserRound, color: "#c4a5ff" };
  const IconoRol = estiloRol.icono;

  async function cambiarFoto(file: File) {
    if (!file.type.startsWith("image/")) return toast.error("Elegí una imagen JPG, PNG o WEBP");
    if (!userId) return;
    setSubiendo(true);
    try {
      const blob = await comprimirFoto(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/jpeg" ? "jpg" : (file.name.split(".").pop() || "jpg");
      const carpeta = businessId ?? userId;
      const path = `${carpeta}/${employeeId ?? userId}-perfil-${Date.now()}.${ext}`;
      const { error: errSubida } = await supabase.storage
        .from("professionals")
        .upload(path, blob, { cacheControl: "3600", upsert: true, contentType: blob.type || "image/webp" });
      if (errSubida) throw new Error(errSubida.message);
      const url = supabase.storage.from("professionals").getPublicUrl(path).data.publicUrl;
      let guardada = false;
      if (employeeId) {
        const { data, error } = await supabase.from("employees").update({ avatar_url: url } as never).eq("id", employeeId).select("id");
        if (error) throw new Error(error.message);
        guardada = (data?.length ?? 0) > 0;
      }
      if (!guardada) {
        const { data, error } = await (supabase as any).from("professional_profiles").update({ avatar_url: url }).eq("user_id", userId).select("user_id");
        if (error) throw new Error(error.message);
        guardada = (data?.length ?? 0) > 0;
      }
      if (!guardada) throw new Error("Tu cuenta no tiene una ficha de profesional donde guardar la foto.");
      setFoto(url);
      window.dispatchEvent(new CustomEvent(EVENTO_FOTO_PERFIL, { detail: { url } }));
      avisarPerfilActualizado();
      toast.success("Foto actualizada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar la foto");
    } finally {
      setSubiendo(false);
      if (archivo.current) archivo.current.value = "";
    }
  }

  const inicial = (nombre || "?").trim().charAt(0).toUpperCase();

  const puedeCambiarEstado = Boolean(businessId && permissions.branding);

  async function cambiarEstado() {
    if (!businessId || mantenimiento === null || guardandoEstado) return;
    const siguiente = !mantenimiento;
    setGuardandoEstado(true);
    const ok = await guardarMantenimiento(businessId, siguiente);
    setGuardandoEstado(false);
    if (!ok) return toast.error("No se pudo guardar el estado de la página. Probá de nuevo.");
    // Mismo aviso que usa Inicio: todo lo que muestra el estado se actualiza solo.
    window.dispatchEvent(new CustomEvent("clippr:public-site-status-updated", { detail: { maintenance: siguiente } }));
    toast.success(siguiente ? "Página en mantenimiento" : "Página online");
  }

  return (
    <div className="perfil-cabecera relative overflow-hidden rounded-3xl p-3.5">
      {businessId && mantenimiento !== null ? (
        <button
          type="button"
          onClick={() => void cambiarEstado()}
          disabled={!puedeCambiarEstado || guardandoEstado}
          aria-label={mantenimiento ? "Página en mantenimiento. Tocá para ponerla online" : "Página online. Tocá para ponerla en mantenimiento"}
          className={
            "perfil-estado absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition active:scale-95 disabled:cursor-default " +
            (mantenimiento ? "perfil-estado-mantenimiento" : "perfil-estado-online")
          }
        >
          <span className={"relative h-5 w-9 shrink-0 rounded-full ring-1 transition " + (mantenimiento ? "bg-yellow-400/30 ring-yellow-300/50" : "bg-emerald-500/35 ring-emerald-400/50")}>
            <span className={"absolute top-0.5 grid h-4 w-4 place-items-center rounded-full shadow transition-all " + (mantenimiento ? "left-0.5 bg-yellow-300" : "left-[18px] bg-emerald-400")}>
              {guardandoEstado ? <Loader2 className="h-3 w-3 animate-spin text-black/60" /> : null}
            </span>
          </span>
          {mantenimiento ? "Mantenimiento" : "Online"}
        </button>
      ) : null}

      <div className="flex items-center gap-3.5">
        <div className="relative h-[70px] w-[70px] shrink-0">
          <div className="perfil-cabecera-foto grid h-full w-full place-items-center overflow-hidden rounded-full">
            {fotoResuelta ? <img src={foto || "/avatar-barbero.webp"} alt="" className="no-invert h-full w-full object-cover" onError={(e) => { if (!e.currentTarget.src.endsWith("/avatar-barbero.webp")) e.currentTarget.src = "/avatar-barbero.webp"; }} /> : null}
          </div>
          <button
            type="button"
            onClick={() => archivo.current?.click()}
            disabled={subiendo}
            aria-label="Cambiar foto de perfil"
            className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-md ring-2 ring-[var(--perfil-fondo)] disabled:opacity-70"
          >
            {subiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
          </button>
          <input
            ref={archivo}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void cambiarFoto(f);
            }}
          />
        </div>

        <div className="min-w-0 flex-1 pr-[7.5rem] text-left max-[380px]:pr-[6.5rem]">
          <div className="flex min-w-0 items-center gap-1">
            <h2 className="perfil-cabecera-nombre truncate text-lg font-bold leading-tight">{nombre || "Mi cuenta"}</h2>
            <Link to="/mi-perfil" search={{ desde: "configuracion" }} aria-label="Editar perfil" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-violet-300 transition hover:bg-white/10">
              <Pencil className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="perfil-rol mt-0.5 inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: estiloRol.color }}>
            <IconoRol className="h-3.5 w-3.5" />
            {rol}
          </div>
          {identidad?.nombre || negocio?.nombre ? <div className="perfil-cabecera-suave truncate text-[13px]">{identidad?.nombre || negocio?.nombre}</div> : null}
        </div>
      </div>
    </div>
  );
}
