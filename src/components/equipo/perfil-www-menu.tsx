import * as React from "react";
import { Globe } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { SelectorEnlaces, VentanaEnlaces, type EnlaceReserva } from "@/components/equipo/selector-enlaces";
import { recibeReservas } from "@/lib/atiende-clientes";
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
        supabase.from("employees").select("branch_id,is_active,accepts_online_booking").eq("id", employeeId).maybeSingle(),
        (supabase.from("clippr_enlaces" as never) as any).select("slug").eq("professional_id", employeeId).eq("principal", true).maybeSingle(),
        // La lista pública, la misma que ve quien reserva: por permisos, cada profesional lee solo su sucursal en `branches`.
        (supabase.from("public_booking_branches" as never) as any).select("id,name,slug").eq("business_id", businessId),
      ]);
      if (!vigente) return;
      const f = ficha.data as { branch_id?: string | null; is_active?: boolean | null; accepts_online_booking?: boolean | null } | null;
      setDatos({
        slug: ((negocio.data as { slug?: string } | null)?.slug ?? "").trim(),
        sucursal: f?.branch_id ?? null,
        visible: !f || recibeReservas(f),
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
    { id: "personal", titulo: "Mi enlace personal", descripcion: "El cliente reserva directamente con vos.", url },
    ...(variasSucursales && urlNegocio ? [{ id: "todas", titulo: "Todas las sucursales", descripcion: "El cliente elige la sucursal al reservar.", url: urlNegocio }] : []),
    ...(!variasSucursales && urlNegocio ? [{ id: "local", titulo: "Página del local", descripcion: "Con todos sus servicios y profesionales.", url: urlNegocio }] : []),
    ...(variasSucursales && urlSucursal ? [{ id: "sucursal", titulo: `Sucursal ${miSucursal!.name.replace(/^sucursal\s+/i, "")}`, descripcion: "Página de tu sucursal, con todos sus servicios.", url: urlSucursal }] : []),
  ];

  return (
    <VentanaEnlaces
      boton={
        <button
          aria-label="Mi enlace de reservas"
          title="Mi enlace de reservas"
          className="boton-cabecera relative grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition hover:bg-white/[0.1] active:scale-95"
        >
          <Globe className="h-4 w-4" />
          {datos && !datos.visible ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-yellow-400 ring-2 ring-black" aria-hidden /> : null}
        </button>
      }
      aviso={
        datos && !datos.visible ? (
          <p className="mt-3 rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
            Los clientes todavía no pueden reservar online con vos. Pedile al negocio que lo active.
          </p>
        ) : null
      }
    >
      <SelectorEnlaces enlaces={enlaces} inicial="personal" />
    </VentanaEnlaces>
  );
}
