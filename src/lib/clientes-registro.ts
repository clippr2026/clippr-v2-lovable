import { supabase } from "@/integrations/supabase/client";

// Alta y búsqueda por teléfono de clientes, hechas en el servidor con los permisos de cada rol.
// Hay una sola ficha por cliente en todo el negocio: si ya existe una con ese teléfono (aunque sea de otra
// sucursal), se usa esa y no se crea otra.

export type ClienteRegistrado = { id: string; existente: boolean; nombre: string | null };

export async function registrarCliente(p: {
  businessId: string;
  branchId: string | null;
  nombre: string;
  telefono: string | null;
  email?: string | null;
  nacimiento?: string | null;
  notas?: string | null;
  /** «¿Cómo nos conoció?»: id del canal (acquisition-channels.ts) y texto libre si es «Otro». Opcional. */
  origen?: string | null;
  origenOtro?: string | null;
}): Promise<ClienteRegistrado> {
  const { data, error } = await supabase.rpc("clientes_registrar_v2" as never, {
    p_business: p.businessId,
    p_branch: p.branchId,
    p_nombre: p.nombre,
    p_telefono: p.telefono,
    p_email: p.email ?? null,
    p_nacimiento: p.nacimiento || null,
    p_notas: p.notas ?? null,
    p_origen: p.origen || null,
    p_origen_otro: p.origenOtro || null,
  } as never);
  if (error) {
    if ((error.message ?? "").includes("sin_permiso_registrar_clientes")) {
      throw new Error("Tu rol no tiene permiso para registrar clientes.");
    }
    throw new Error(error.message);
  }
  const r = data as unknown as { id: string; existente: boolean; full_name: string | null };
  return { id: r.id, existente: !!r.existente, nombre: r.full_name ?? null };
}

/** Ficha del negocio con ese teléfono exacto (puede ser de otra sucursal). Solo id y nombre. */
export async function clientePorTelefono(
  businessId: string,
  telefono: string,
  excluir?: string | null,
): Promise<{ id: string; full_name: string | null } | null> {
  const { data, error } = await supabase.rpc("clientes_por_telefono_v1" as never, {
    p_business: businessId,
    p_telefono: telefono,
    p_excluir: excluir ?? null,
  } as never);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as Array<{ id: string; full_name: string | null }>;
  return filas[0] ?? null;
}
