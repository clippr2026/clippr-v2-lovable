import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

/** true cuando la base ya pasa «Mi perfil» a la ficha: recién ahí la ficha del negocio queda en solo lectura. */
export function usePerfilPropio() {
  const [activo, setActivo] = React.useState(false);
  React.useEffect(() => {
    let vigente = true;
    void (supabase as unknown as { rpc: (n: string) => PromiseLike<{ data: unknown; error: unknown }> })
      .rpc("perfil_propio_activo")
      .then(({ data, error }) => vigente && setActivo(!error && data === true));
    return () => {
      vigente = false;
    };
  }, []);
  return activo;
}
