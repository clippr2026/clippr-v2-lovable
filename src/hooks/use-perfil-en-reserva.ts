import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

/**
 * Estado de «Mi perfil» en la página de reservas:
 * - activo: la base ya entrega descripción, especialidades y portafolio.
 * - habilitado: el negocio encendió «Mostrar Sobre mí y portafolio» para esta persona.
 */
export function usePerfilEnReserva() {
  const { businessId, profile } = useAuth();
  const empleado = (profile as { employee_id?: string | null } | null)?.employee_id ?? null;
  const [estado, setEstado] = React.useState({ activo: false, habilitado: false });
  React.useEffect(() => {
    let vigente = true;
    void (async () => {
      const prueba = await (supabase as unknown as { rpc: (n: string, a: unknown) => PromiseLike<{ error: unknown }> }).rpc("perfiles_de_reserva", {
        p_business: "00000000-0000-0000-0000-000000000000",
      });
      let habilitado = false;
      if (businessId && empleado) {
        const { data } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
        habilitado = ((data?.schedule as Record<string, Record<string, boolean>> | null)?._employeePerfilReserva ?? {})[empleado] === true;
      }
      if (vigente) setEstado({ activo: !prueba.error, habilitado });
    })();
    return () => {
      vigente = false;
    };
  }, [businessId, empleado]);
  return estado;
}
