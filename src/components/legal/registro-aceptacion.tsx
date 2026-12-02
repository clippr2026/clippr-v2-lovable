import * as React from "react";
import { useAuth } from "@/hooks/use-auth";
import { registrarPendiente } from "@/lib/legal/aceptacion";

/** Sin pantalla: en cuanto hay sesión, guarda en la base la aceptación hecha al registrarse. */
export function RegistroAceptacion() {
  const { user } = useAuth();
  const hecho = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user || hecho.current === user.id) return;
    hecho.current = user.id;
    void registrarPendiente(user.user_metadata as never);
  }, [user]);
  return null;
}
