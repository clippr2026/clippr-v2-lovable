import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

// Tarjeta de fichaje de Inicio.
// · Configurado = el negocio ya usó el fichaje de alguna forma: hay al menos un fichaje registrado, una regla de
//   tardanza o un código QR de fichaje generado. Ahí se ve la tarjeta de siempre (Fichaje de hoy) y no se puede ocultar.
// · Sin configurar: tarjeta "Fichaje de jornada" con "Configurar fichaje" y la opción "Ocultar".
// · Ocultar se guarda en el dispositivo, por negocio. Se vuelve a mostrar desde Configuración → Reglas de tardanza.
//   Si después se configura el fichaje, la tarjeta vuelve a aparecer sola.

const clave = (businessId: string) => `clippr_fichaje_tarjeta_oculta_${businessId}`;
const EVENTO = "clippr:fichaje-tarjeta";

export function tarjetaFichajeOculta(businessId: string | null): boolean {
  if (!businessId) return false;
  try {
    return localStorage.getItem(clave(businessId)) === "1";
  } catch {
    return false;
  }
}

export function ocultarTarjetaFichaje(businessId: string, oculta: boolean) {
  try {
    if (oculta) localStorage.setItem(clave(businessId), "1");
    else localStorage.removeItem(clave(businessId));
  } catch {
    // Sin almacenamiento: dura hasta recargar.
  }
  window.dispatchEvent(new Event(EVENTO));
}

/** Si la tarjeta está oculta; se actualiza al ocultarla o mostrarla desde otra pantalla. */
export function useTarjetaFichajeOculta(businessId: string | null): boolean {
  const [oculta, setOculta] = React.useState(() => tarjetaFichajeOculta(businessId));
  React.useEffect(() => {
    const leer = () => setOculta(tarjetaFichajeOculta(businessId));
    leer();
    window.addEventListener(EVENTO, leer);
    return () => window.removeEventListener(EVENTO, leer);
  }, [businessId]);
  return oculta;
}

/** null mientras se averigua. Ante un error se toma como configurado (se ve la tarjeta de siempre). */
/** ¿El fichaje está en uso? Con `branchId`, solo en esa sucursal (una sucursal nueva arranca sin fichaje). */
export function useFichajeConfigurado(businessId: string | null, branchId: string | null = null): boolean | null {
  const [configurado, setConfigurado] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    // Al cambiar de sucursal se vuelve a averiguar desde cero (no se arrastra el resultado de la anterior).
    setConfigurado(null);
    const hay = async (tabla: string) => {
      let q = supabase.from(tabla as any).select("business_id").eq("business_id", businessId);
      if (branchId) q = q.eq("branch_id", branchId);
      const { data, error } = await q.limit(1);
      if (error) throw error;
      return (data ?? []).length > 0;
    };
    // En una sucursal: fichajes, reglas o profesionales propios (los códigos QR se crean solos al mirarlos).
    const tablas = branchId ? ["work_sessions", "lateness_rules", "employees"] : ["work_sessions", "lateness_rules", "branch_checkin_codes"];
    void Promise.all(tablas.map(hay))
      .then((r) => vigente && setConfigurado(r.some(Boolean)))
      .catch(() => vigente && setConfigurado(true));
    return () => {
      vigente = false;
    };
  }, [businessId, branchId]);
  return configurado;
}
