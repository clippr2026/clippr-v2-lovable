import * as React from "react";
import { Copy, ExternalLink, Globe, Pencil, Share2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enlacePerfil } from "@/lib/enlace-perfil";
import { enlaceCortoProfesional, limpiarNombreDeEnlace, nombreDeEnlaceValido, puedeEnlaceCorto } from "@/lib/enlaces-publicos";

const accion =
  "inline-flex items-center justify-center gap-2 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-sm font-medium text-white/90 ring-1 ring-white/10 transition hover:bg-white/[0.08] disabled:opacity-45";

type Datos = { slug: string; sucursal: string | null; visible: boolean; nombre: string | null };

const MOTIVOS: Record<string, string> = {
  enlace_ocupado: "Ese nombre ya lo usa otra persona del local.",
  enlace_invalido: "Usá entre 2 y 30 letras, números o guiones.",
};

/** Globo de la cabecera de cada profesional: su enlace de reservas. */
export function PerfilWwwMenu({ employeeId }: { employeeId: string }) {
  const { businessId } = useAuth();
  const [datos, setDatos] = React.useState<Datos | null>(null);
  const [editando, setEditando] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    let vigente = true;
    if (!businessId) return;
    void (async () => {
      const [negocio, ficha, corto] = await Promise.all([
        supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle(),
        supabase.from("employees").select("branch_id,is_active").eq("id", employeeId).maybeSingle(),
        (supabase.from("clippr_enlaces" as never) as any).select("slug").eq("professional_id", employeeId).eq("principal", true).maybeSingle(),
      ]);
      if (!vigente) return;
      const f = ficha.data as { branch_id?: string | null; is_active?: boolean | null } | null;
      setDatos({
        slug: ((negocio.data as { slug?: string } | null)?.slug ?? "").trim(),
        sucursal: f?.branch_id ?? null,
        visible: f?.is_active !== false,
        nombre: (corto.data as { slug?: string } | null)?.slug ?? null,
      });
    })();
    return () => {
      vigente = false;
    };
  }, [businessId, employeeId]);

  const origen = import.meta.env.DEV ? window.location.origin : "https://myclippr.com";
  // Sin enlace corto disponible se comparte el de siempre.
  const corto = Boolean(datos?.nombre && datos.slug && puedeEnlaceCorto(datos.slug));
  const url = !datos?.slug ? "" : corto ? enlaceCortoProfesional(origen, datos.slug, datos.nombre!) : enlacePerfil(origen, datos.slug, employeeId, datos.sucursal);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo copiar el link");
    }
  }

  async function compartir() {
    const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
    if (typeof nav.share !== "function") return copiar();
    try {
      await nav.share({ title: "Reservá conmigo", url });
    } catch {
      /* canceló */
    }
  }

  async function guardar() {
    const nombre = (editando ?? "").replace(/-+$/, "");
    if (!nombreDeEnlaceValido(nombre)) return void toast.error(MOTIVOS.enlace_invalido);
    setGuardando(true);
    const { error } = await (supabase as unknown as { rpc: (n: string, a: unknown) => PromiseLike<{ error: { message: string } | null }> }).rpc("cambiar_enlace", {
      p_professional: employeeId,
      p_slug: nombre,
    });
    setGuardando(false);
    if (error) return void toast.error(MOTIVOS[error.message] ?? "No se pudo cambiar el enlace.");
    setDatos((d) => (d ? { ...d, nombre } : d));
    setEditando(null);
    toast.success("Enlace actualizado. El anterior sigue funcionando.");
  }

  return (
    <DropdownMenu onOpenChange={(v) => !v && setEditando(null)}>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Mi enlace de reservas"
          title="Mi enlace de reservas"
          className="boton-cabecera relative grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition hover:bg-white/[0.1] active:scale-95"
        >
          <Globe className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        className="menu-tema w-[calc(100vw-2rem)] rounded-3xl border-white/10 bg-[oklch(0.10_0.025_265/0.98)] p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:w-[430px]"
      >
        <div className="flex items-center gap-2">
          <Globe className="h-6 w-6 shrink-0 text-white/65" />
          <div className="text-lg font-semibold leading-tight text-white">Mi enlace de reservas</div>
        </div>
        <p className="mt-1 pl-8 text-sm text-white/55">Quien reserve ve tu perfil y elige los servicios.</p>
        {datos && !datos.visible ? (
          <p className="mt-3 rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
            Tu perfil todavía no aparece en la reserva online. Pedile al negocio que lo active.
          </p>
        ) : null}
        <div className="mt-3 break-all text-base font-semibold text-white">{url ? url.replace(/^https?:\/\//, "") : "El negocio todavía no configuró su página."}</div>
        {corto ? (
          editando == null ? (
            <button type="button" onClick={() => setEditando(datos!.nombre)} className="mt-2 inline-flex h-9 items-center gap-1.5 text-sm font-semibold text-violet-300">
              <Pencil className="h-4 w-4" /> Cambiar el nombre del enlace
            </button>
          ) : (
            <div className="mt-2 flex gap-2" onKeyDown={(e) => e.stopPropagation()}>
              <input
                value={editando}
                onChange={(e) => setEditando(limpiarNombreDeEnlace(e.target.value))}
                aria-label="Nombre del enlace"
                autoCapitalize="none"
                className="pr-campo h-11 min-w-0 flex-1 rounded-xl px-3 text-base outline-none"
              />
              <button type="button" disabled={guardando} onClick={() => void guardar()} className="pr-guardar h-11 shrink-0 rounded-full px-4 text-sm font-bold disabled:opacity-50">
                {guardando ? "Guardando…" : "Guardar"}
              </button>
            </div>
          )
        ) : null}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button type="button" disabled={!url} onClick={() => void copiar()} className={accion}>
            <Copy className="h-4 w-4" /> Copiar
          </button>
          <button type="button" disabled={!url} onClick={() => void compartir()} className={accion}>
            <Share2 className="h-4 w-4" /> Compartir
          </button>
          <button type="button" disabled={!url} onClick={() => window.open(url, "_blank", "noopener,noreferrer")} className={accion}>
            <ExternalLink className="h-4 w-4" /> Abrir
          </button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
