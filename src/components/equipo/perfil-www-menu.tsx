import * as React from "react";
import { Copy, ExternalLink, Globe, Share2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enlacePerfil } from "@/lib/enlace-perfil";

const accion =
  "inline-flex items-center justify-center gap-2 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-sm font-medium text-white/90 ring-1 ring-white/10 transition hover:bg-white/[0.08] disabled:opacity-45";

/** Botón WWW de cada profesional: su perfil en la página de reservas del negocio. */
export function PerfilWwwMenu({ employeeId }: { employeeId: string }) {
  const { businessId } = useAuth();
  const [datos, setDatos] = React.useState<{ slug: string; sucursal: string | null; visible: boolean } | null>(null);

  React.useEffect(() => {
    let vigente = true;
    if (!businessId) return;
    void (async () => {
      const [negocio, ficha] = await Promise.all([
        supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle(),
        supabase.from("employees").select("branch_id,is_active").eq("id", employeeId).maybeSingle(),
      ]);
      if (!vigente) return;
      const f = ficha.data as { branch_id?: string | null; is_active?: boolean | null } | null;
      setDatos({ slug: ((negocio.data as { slug?: string } | null)?.slug ?? "").trim(), sucursal: f?.branch_id ?? null, visible: f?.is_active !== false });
    })();
    return () => {
      vigente = false;
    };
  }, [businessId, employeeId]);

  const origen = import.meta.env.DEV ? window.location.origin : "https://myclippr.com";
  const url = datos?.slug ? enlacePerfil(origen, datos.slug, employeeId, datos.sucursal) : "";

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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Mi perfil en reservas"
          className="www-boton www-activo inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold tracking-tight transition active:scale-[0.96] hover:brightness-110"
        >
          <Globe className="h-4 w-4" />
          WWW
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        className="menu-tema w-[calc(100vw-2rem)] rounded-3xl border-white/10 bg-[oklch(0.10_0.025_265/0.98)] p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:w-[430px]"
      >
        <div className="flex items-center gap-2">
          <Globe className="h-6 w-6 shrink-0 text-white/65" />
          <div className="text-lg font-semibold leading-tight text-white">Mi perfil en reservas</div>
        </div>
        <p className="mt-1 pl-8 text-sm text-white/55">Quien reserve ve tu perfil y elige los servicios.</p>
        {datos && !datos.visible ? (
          <p className="mt-3 rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
            Tu perfil todavía no aparece en la reserva online. Pedile al negocio que lo active.
          </p>
        ) : null}
        <div className="mt-3 break-all text-sm text-white/55">{url ? url.replace(/^https?:\/\//, "") : "El negocio todavía no configuró su página."}</div>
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
