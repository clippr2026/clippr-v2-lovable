import * as React from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Camera, Crown, Globe, Handshake, Loader2, Pencil, Scissors, Share2, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { enlaceNegocio } from "@/lib/enlaces-publicos";
import { nombreAcceso } from "@/lib/puestos";
import { ColorModeToggle } from "@/components/color-mode";
import { avisarPerfilActualizado } from "@/lib/perfil-profesional";

// Cabecera de perfil personal arriba de Configuración: foto (con cámara para cambiarla), nombre (con lápiz),
// estado de acceso, rol, negocio y accesos a la página pública de reservas. Solo datos reales de la cuenta.

/** Evento para que el avatar del encabezado se actualice al cambiar la foto. */
export const EVENTO_FOTO_PERFIL = "clippr:foto-perfil";

const ESTILO_ROL: Record<string, { icono: typeof Crown; color: string }> = {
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
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", 0.85));
    return blob ?? file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PerfilCabecera() {
  const { user, profile, businessId, jobTitle } = useAuth();
  const userId = user?.id ?? null;
  const employeeId = profile?.employee_id ?? null;
  const [foto, setFoto] = React.useState<string | null>(null);
  const [negocio, setNegocio] = React.useState<{ nombre: string; slug: string } | null>(null);
  const [nombre, setNombre] = React.useState<string>("");
  const [subiendo, setSubiendo] = React.useState(false);
  const archivo = React.useRef<HTMLInputElement>(null);
  // Estado de la página pública (mismo dato que el menú del sitio en Inicio). null = todavía cargando.
  const [mantenimiento, setMantenimiento] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!businessId) return;
    let cancelado = false;
    const cargar = () =>
      void supabase
        .from("business_settings")
        .select("schedule")
        .eq("business_id", businessId)
        .maybeSingle()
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
  }, [businessId]);

  React.useEffect(() => {
    const meta = (user?.user_metadata ?? {}) as { full_name?: string };
    setNombre(profile?.full_name || meta.full_name || user?.email?.split("@")[0] || "");
  }, [profile?.full_name, user]);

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
      .select("name, slug")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const d = data as { name?: string | null; slug?: string | null } | null;
        if (!cancelado) setNegocio({ nombre: (d?.name ?? "").trim(), slug: (d?.slug ?? "").trim() });
      });
    const alCambiarSlug = (e: Event) => {
      const s = (e as CustomEvent).detail?.slug;
      if (typeof s === "string") setNegocio((n) => (n ? { ...n, slug: s } : n));
    };
    window.addEventListener("clippr:slug-updated", alCambiarSlug);
    return () => {
      cancelado = true;
      window.removeEventListener("clippr:slug-updated", alCambiarSlug);
    };
  }, [businessId]);

  const rol = businessId ? nombreAcceso(profile?.role ?? "owner", jobTitle) ?? "Equipo" : "Profesional";
  const estiloRol = ESTILO_ROL[rol] ?? { icono: UserRound, color: "#c4a5ff" };
  const IconoRol = estiloRol.icono;
  const origen = import.meta.env.DEV ? window.location.origin : "https://myclippr.com";
  const enlace = negocio?.slug ? enlaceNegocio(origen, negocio.slug) : "";

  async function cambiarFoto(file: File) {
    if (!file.type.startsWith("image/")) return toast.error("Elegí una imagen JPG, PNG o WEBP");
    if (!userId) return;
    setSubiendo(true);
    try {
      const blob = await comprimirFoto(file);
      const ext = blob.type === "image/webp" ? "webp" : (file.name.split(".").pop() || "jpg");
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

  function abrirPagina() {
    if (!enlace) return toast.error("Primero configurá la página pública");
    window.open(enlace, "_blank", "noopener,noreferrer");
  }

  async function compartir() {
    if (!enlace) return toast.error("Primero configurá la página pública");
    const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
    if (typeof nav.share === "function") {
      try {
        await nav.share({ title: negocio?.nombre || "Reservá tu turno", url: enlace });
        return;
      } catch (e) {
        if ((e as { name?: string })?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(enlace);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar el enlace");
    }
  }

  const inicial = (nombre || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="perfil-cabecera relative overflow-hidden rounded-3xl px-4 pb-3.5 pt-4 text-center">
      {/* Modo claro/oscuro: arriba a la derecha de Configuración (fuera del encabezado de Inicio). */}
      <ColorModeToggle className="absolute right-3 top-3" />
      <div className="relative mx-auto h-[68px] w-[68px]">
        <div className="perfil-cabecera-foto grid h-full w-full place-items-center overflow-hidden rounded-full">
          {foto ? (
            <img src={foto} alt="" className="no-invert h-full w-full object-cover" />
          ) : (
            <span className="text-2xl font-bold">{inicial}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => archivo.current?.click()}
          disabled={subiendo}
          aria-label="Cambiar foto de perfil"
          className="absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-lg ring-2 ring-[var(--perfil-fondo)] disabled:opacity-70"
        >
          {subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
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

      <div className="mt-2 flex items-center justify-center gap-1.5">
        <h2 className="perfil-cabecera-nombre truncate text-xl font-bold">{nombre || "Mi cuenta"}</h2>
        <Link to="/mi-perfil" aria-label="Editar perfil" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-violet-300 transition hover:bg-white/10">
          <Pencil className="h-4 w-4" />
        </Link>
      </div>

      <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm font-semibold">
        <span className="inline-flex items-center gap-1.5" style={{ color: estiloRol.color }}>
          <IconoRol className="h-4 w-4" />
          {rol}
        </span>
      </div>
      {negocio?.nombre ? <div className="perfil-cabecera-suave mt-0.5 truncate text-sm">{negocio.nombre}</div> : null}

      {businessId && mantenimiento !== null ? (
        <div className="mt-2.5 flex justify-center">
          <span
            className={
              "perfil-estado inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold " +
              (mantenimiento ? "perfil-estado-mantenimiento" : "perfil-estado-online")
            }
          >
            <span className="h-2 w-2 rounded-full bg-current shadow-[0_0_8px_currentColor]" />
            {mantenimiento ? "Página en mantenimiento · no recibe reservas" : "Página online · recibiendo reservas"}
          </span>
        </div>
      ) : null}

      {businessId ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={abrirPagina} className="perfil-cabecera-boton flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold">
            <Globe className="h-4 w-4 text-sky-300" />
            Ver página
          </button>
          <button type="button" onClick={() => void compartir()} className="perfil-cabecera-boton flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold">
            <Share2 className="h-4 w-4 text-violet-300" />
            Compartir
          </button>
        </div>
      ) : null}

    </div>
  );
}
