import * as React from "react";
import { Globe } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SelectorEnlaces, type EnlaceReserva } from "@/components/equipo/selector-enlaces";
import { enlacePerfil } from "@/lib/enlace-perfil";
import { enlaceCortoProfesional, enlaceNegocio, puedeEnlaceCorto } from "@/lib/enlaces-publicos";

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
        // La lista pública, la misma que ve quien reserva: por permisos, cada profesional lee solo su sucursal en `branches`.
        (supabase.from("public_booking_branches" as never) as any).select("id,name,slug").eq("business_id", businessId),
      ]);
      if (!vigente) return;
      const f = ficha.data as { branch_id?: string | null; is_active?: boolean | null } | null;
      setDatos({
        slug: ((negocio.data as { slug?: string } | null)?.slug ?? "").trim(),
        sucursal: f?.branch_id ?? null,
        visible: f?.is_active !== false,
        nombre: (corto.data as { slug?: string } | null)?.slug ?? null,
        sucursales: ((ramas.data ?? []) as Array<{ id: string; name: string; slug: string | null }>).filter((b) => b.slug),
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
  const enlaces: EnlaceReserva[] = [
    { id: "personal", titulo: "Mi enlace personal", descripcion: "Quien reserve te elige a vos directamente.", url },
    ...(variasSucursales && urlNegocio ? [{ id: "todas", titulo: "Todas las sucursales", descripcion: "Quien reserve elige la sucursal.", url: urlNegocio }] : []),
    ...(urlSucursal ? [{ id: "sucursal", titulo: `Sucursal ${miSucursal!.name.replace(/^sucursal\s+/i, "")}`, descripcion: "Página de tu sucursal, con todos sus servicios.", url: urlSucursal }] : []),
  ];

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
          <div className="text-lg font-semibold leading-tight text-white">Enlaces de reservas</div>
        </div>
        {datos && !datos.visible ? (
          <p className="mt-3 rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
            Tu perfil todavía no aparece en la reserva online. Pedile al negocio que lo active.
          </p>
        ) : null}
        <SelectorEnlaces enlaces={enlaces} inicial="personal" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
