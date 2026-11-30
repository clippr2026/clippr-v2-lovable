// Cada persona tiene un solo nombre: el que guarda en «Mi perfil» pasa a ser el de su cuenta.
import type { SupabaseClient } from "@supabase/supabase-js";

type Cliente = Pick<SupabaseClient, "auth" | "from">;

export async function unificarNombre(cliente: Cliente, userId: string, nombre: string): Promise<boolean> {
  const limpio = nombre.trim();
  if (!limpio) return false;
  const { data } = await cliente.auth.getUser();
  const cuenta = data.user;
  if (!cuenta || cuenta.id !== userId) return false;
  if ((cuenta.user_metadata as { full_name?: string } | undefined)?.full_name === limpio) return true;
  const [metadatos, perfil] = await Promise.all([
    cliente.auth.updateUser({ data: { full_name: limpio } }),
    cliente.from("profiles").update({ full_name: limpio }).eq("id", userId),
  ]);
  return !metadatos.error && !perfil.error;
}
