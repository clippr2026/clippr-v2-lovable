import { supabase } from "@/integrations/supabase/client";
import { sucursalSecundariaActiva } from "@/hooks/use-auth";

/**
 * Los movimientos de stock no guardan la sucursal: pertenecen a la sucursal del producto (catálogo).
 * Devuelve el filtro de PostgREST (`.or(...)`) que deja solo los movimientos de los productos de la
 * sucursal activa. Los movimientos viejos sin producto asociado son de la principal.
 * Devuelve null si no se pudo resolver (en ese caso no se filtra, como antes).
 */
export async function filtroMovimientosDeSucursal(
  businessId: string,
  branchId: string | null | undefined,
): Promise<string | null> {
  if (!branchId) return null;
  const { data, error } = await supabase
    .from("price_catalog")
    .select("id")
    .eq("business_id", businessId)
    .eq("branch_id", branchId);
  if (error || !data) return null;
  const ids = data.map((r: { id: string }) => r.id);
  const esPrincipal = !sucursalSecundariaActiva();
  const partes: string[] = [];
  if (ids.length > 0) partes.push(`product_id.in.(${ids.join(",")})`);
  if (esPrincipal) partes.push("product_id.is.null");
  // Sin productos en la sucursal (y no es la principal): no hay movimientos que mostrar.
  return partes.length > 0 ? partes.join(",") : "product_id.eq.00000000-0000-0000-0000-000000000000";
}
