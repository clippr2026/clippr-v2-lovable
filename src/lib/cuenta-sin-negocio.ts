import { supabase } from "@/integrations/supabase/client";

export type EstadoCuenta = { tiene_negocio: boolean; tiene_perfil: boolean };

/** Lo que tiene la cuenta conectada: un negocio vigente y/o un perfil profesional propio. null si no se pudo saber. */
export async function estadoDeCuenta(): Promise<EstadoCuenta | null> {
  const { data, error } = await (supabase as unknown as { rpc: (n: string) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("mi_cuenta_estado");
  if (error || !data) return null;
  return data as EstadoCuenta;
}

/** Adónde va quien ya no está en ningún negocio: a su panel independiente si tiene perfil profesional; si no, a «Sin acceso». */
export const rutaSinNegocio = (estado: Pick<EstadoCuenta, "tiene_perfil"> | null): "/bienvenida" | "/sin-acceso" =>
  estado?.tiene_perfil ? "/bienvenida" : "/sin-acceso";

/** Pantallas de la app que no se pueden usar sin un negocio. */
export const PANTALLAS_DE_NEGOCIO = ["/", "/dashboard", "/professionals", "/agenda", "/cash-register", "/clients", "/settings", "/advisor", "/advisorl", "/appointments", "/inventory", "/reports", "/services", "/marketing", "/login"];
