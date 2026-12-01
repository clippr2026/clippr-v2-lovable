import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

/** true cuando la base ya entrega descripción, especialidades y portafolio a la página de reservas. */
export function usePerfilEnReserva() {
  const [activo, setActivo] = React.useState(false);
  React.useEffect(() => {
    let vigente = true;
    void (supabase as unknown as { rpc: (n: string, a: unknown) => PromiseLike<{ error: unknown }> })
      .rpc("perfiles_de_reserva", { p_business: "00000000-0000-0000-0000-000000000000" })
      .then(({ error }) => vigente && setActivo(!error));
    return () => {
      vigente = false;
    };
  }, []);
  return activo;
}
