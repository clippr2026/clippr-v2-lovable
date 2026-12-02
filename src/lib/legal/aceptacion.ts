import { supabase } from "@/integrations/supabase/client";
import { PRIVACIDAD } from "./privacidad";
import { TERMINOS } from "./terminos";

export type OrigenAceptacion = "registro" | "invitacion" | "reaceptacion";

/** Versiones vigentes de los documentos: es lo que se registra al aceptar. */
export const VERSIONES_LEGALES = { terminos: TERMINOS.version, privacidad: PRIVACIDAD.version } as const;

/**
 * Los documentos todavía son borradores: no se le exige una nueva aceptación a quien ya tiene cuenta.
 * Se pasa a true cuando estén aprobados; desde entonces, un cambio de versión pide aceptar de nuevo.
 */
export const EXIGIR_REACEPTACION = false;

/** Lo que se guarda con la cuenta al registrarse; se pasa a la base en cuanto hay sesión (ver RegistroAceptacion). */
export const metadataLegal = (origen: OrigenAceptacion) => ({
  legal: { ...VERSIONES_LEGALES, origen, aceptado_en: new Date().toISOString() },
});

type Metadata = { legal?: { terminos?: string; privacidad?: string; origen?: OrigenAceptacion } | null } | undefined;

export async function registrarAceptacion(terminos: string, privacidad: string, origen: OrigenAceptacion) {
  const { error } = await supabase.rpc("registrar_aceptacion_legal" as never, { p_terminos: terminos, p_privacidad: privacidad, p_origen: origen } as never);
  return !error;
}

/** Si la cuenta se creó aceptando los documentos y todavía no se registró, lo registra y limpia la marca. */
export async function registrarPendiente(metadata: Metadata): Promise<void> {
  const legal = metadata?.legal;
  if (!legal?.terminos || !legal.privacidad) return;
  const ok = await registrarAceptacion(legal.terminos, legal.privacidad, legal.origen ?? "registro");
  if (ok) await supabase.auth.updateUser({ data: { legal: null } });
}

export type AceptacionVigente = { terminos: string | null; privacidad: string | null };
export async function miAceptacion(): Promise<AceptacionVigente | null> {
  const { data, error } = await supabase.rpc("mi_aceptacion_legal" as never);
  return error ? null : (data as AceptacionVigente);
}
