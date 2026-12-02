import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

const tabla = () => (supabase as any).from("professional_profiles");

/** Crea el perfil profesional propio, sin publicarlo. Si ya existe, no toca nada. */
export async function crearPerfilProfesional(userId: string, nombre: string): Promise<boolean> {
  const { error } = await tabla().upsert(
    { user_id: userId, full_name: (nombre.trim() || "Profesional").slice(0, 60), is_public: false, is_listed: false },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  return !error;
}

/** ¿Esta cuenta ya tiene perfil profesional? null mientras se averigua. */
export function useTienePerfilProfesional(userId: string | null | undefined, version = 0): boolean | null {
  const [tiene, setTiene] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!userId) return;
    let vigente = true;
    void tabla()
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle()
      .then(({ data }: { data: unknown }) => vigente && setTiene(!!data));
    return () => {
      vigente = false;
    };
  }, [userId, version]);
  return tiene;
}
