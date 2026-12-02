import * as React from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { registrarPendiente } from "@/lib/legal/aceptacion";
import { crearPerfilProfesional } from "@/lib/perfil-profesional";

/**
 * Sin pantalla: en cuanto hay sesión, termina lo que se eligió al registrarse y no se pudo hacer sin sesión
 * (cuando hay que confirmar el correo): guarda la aceptación de los documentos y crea el perfil profesional
 * si se contestó «Sí, soy profesional».
 */
export function RegistroAceptacion() {
  const { user } = useAuth();
  const hecho = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user || hecho.current === user.id) return;
    hecho.current = user.id;
    const meta = user.user_metadata as { quiere_perfil?: boolean | null; full_name?: string } | undefined;
    void registrarPendiente(meta as never);
    if (meta?.quiere_perfil === true) {
      void crearPerfilProfesional(user.id, meta.full_name ?? "").then((ok) => {
        if (ok) void supabase.auth.updateUser({ data: { quiere_perfil: null } });
      });
    }
  }, [user]);
  return null;
}
