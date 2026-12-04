import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { EVENTO_IDENTIDAD, identidadSucursal, leerConfig, sucursalSecundaria, type Identidad } from "@/lib/config-sucursal";

/** Nombre comercial, logo y portada de la sucursal elegida (se actualiza al cambiar de sucursal o al editarla). */
export function useIdentidadComercial(): Identidad | null {
  const { businessId, activeBranchId, branches } = useAuth();
  const secundaria = sucursalSecundaria(branches, activeBranchId);
  const [identidad, setIdentidad] = React.useState<Identidad | null>(null);
  const [version, setVersion] = React.useState(0);
  React.useEffect(() => {
    const alCambiar = () => setVersion((v) => v + 1);
    window.addEventListener(EVENTO_IDENTIDAD, alCambiar);
    window.addEventListener("clippr:slug-updated", alCambiar);
    return () => {
      window.removeEventListener(EVENTO_IDENTIDAD, alCambiar);
      window.removeEventListener("clippr:slug-updated", alCambiar);
    };
  }, []);
  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    void Promise.all([
      supabase.from("businesses").select("name,avatar_url,logo_url,cover_url").eq("id", businessId).maybeSingle(),
      secundaria ? leerConfig(businessId, secundaria) : Promise.resolve(null),
    ]).then(([neg, cfg]) => {
      if (!vigente) return;
      const branding = (cfg?.schedule?._branding ?? null) as Record<string, unknown> | null;
      setIdentidad(identidadSucursal(neg.data as never, branding, !!secundaria));
    });
    return () => {
      vigente = false;
    };
  }, [businessId, secundaria, version]);
  return identidad;
}
