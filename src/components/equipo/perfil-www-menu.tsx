import * as React from "react";
import { Copy, ExternalLink, Globe, Share2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enlacePerfil } from "@/lib/enlace-perfil";
import { enlaceCortoProfesional, enlaceNegocio, puedeEnlaceCorto } from "@/lib/enlaces-publicos";

const accion =
  "inline-flex items-center justify-center gap-2 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-sm font-medium text-white/90 ring-1 ring-white/10 transition hover:bg-white/[0.08] disabled:opacity-45";

type Datos = { slug: string; sucursal: string | null; visible: boolean; nombre: string | null; sucursales: Array<{ id: string; name: string; slug: string | null }> };

/** Globo de la cabecera de cada profesional: su enlace de reservas. */
export function PerfilWwwMenu({ employeeId }: { employeeId: string }) {
  const { businessId } = useAuth();
  const [datos, setDatos] = React.useState<Datos | null>(null);

  React.useEffect(() => {
    let vigente = true;
    if (!businessId) return;
    void (async () => {
      const [negocio, ficha, corto, ramas] = await Promise.all([
        supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle(),
        supabase.from("employees").select("branch_id,is_active").eq("id", employeeId).maybeSingle(),
        (supabase.from("clippr_enlaces" as never) as any).select("slug").eq("professional_id", employeeId).eq("principal", true).maybeSingle(),
        (supabase.from("branches" as never) as any).select("id,name,slug,is_active").eq("business_id", businessId),
      ]);
      if (!vigente) return;
      const f = ficha.data as { branch_id?: string | null; is_active?: boolean | null } | null;
      setDatos({
        slug: ((negocio.data as { slug?: string } | null)?.slug ?? "").trim(),
        sucursal: f?.branch_id ?? null,
        visible: f?.is_active !== false,
        nombre: (corto.data as { slug?: string } | null)?.slug ?? null,
        sucursales: ((ramas.data ?? []) as Array<{ id: string; name: string; slug: string | null; is_active: boolean }>).filter((b) => b.is_active),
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

  const urlNegocio = datos?.slug ? enlaceNegocio(origen, datos.slug) : "";
  const miSucursal = datos?.sucursales.find((b) => b.id === datos.sucursal) ?? null;
  const urlSucursal = urlNegocio && miSucursal?.slug ? `${urlNegocio}/${miSucursal.slug}` : "";
  const variasSucursales = (datos?.sucursales.length ?? 0) > 1;
  const enlaces: Array<{ titulo: string; url: string }> = [
    ...(variasSucursales ? [{ titulo: "Todas las sucursales", url: urlNegocio }] : []),
    ...(variasSucursales && urlSucursal ? [{ titulo: `Sucursal ${miSucursal!.name.replace(/^sucursal\s+/i, "")}`, url: urlSucursal }] : []),
    { titulo: variasSucursales ? "Mi enlace personal" : "", url },
  ];

  async function copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo copiar el link");
    }
  }

  async function compartir(url: string) {
    const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
    if (typeof nav.share !== "function") return copiar(url);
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
          aria-label="Mi enlace de reservas"
          title="Mi enlace de reservas"
          className="boton-cabecera relative grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition hover:bg-white/[0.1] active:scale-95"
        >
          <Globe className="h-4 w-4" />
          {datos && !datos.visible ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-yellow-400 ring-2 ring-black" aria-hidden /> : null}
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
        <div className="mt-3 space-y-4">
          {enlaces.map((e) => (
            <div key={e.titulo || "personal"}>
              {e.titulo ? <div className="text-sm font-semibold text-white">{e.titulo}</div> : null}
              <div className="mt-1 break-all text-base font-semibold text-white">{e.url ? e.url.replace(/^https?:\/\//, "") : "El negocio todavía no configuró su página."}</div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button type="button" disabled={!e.url} onClick={() => void copiar(e.url)} className={accion}>
                  <Copy className="h-4 w-4" /> Copiar
                </button>
                <button type="button" disabled={!e.url} onClick={() => void compartir(e.url)} className={accion}>
                  <Share2 className="h-4 w-4" /> Compartir
                </button>
                <button type="button" disabled={!e.url} onClick={() => window.open(e.url, "_blank", "noopener,noreferrer")} className={accion}>
                  <ExternalLink className="h-4 w-4" /> Abrir
                </button>
              </div>
            </div>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
