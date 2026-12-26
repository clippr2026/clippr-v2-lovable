import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { cobroDelTurno, type CobroDelTurno, type VentaDeTurno } from "@/lib/cobro-del-turno";

/** Busca lo cobrado al abrir un turno cobrado. Si no se puede leer, la ventana sigue mostrando lo reservado. */
export function useCobroDelTurno(turnoId: string | null | undefined, activo: boolean) {
  const [estado, setEstado] = React.useState<{ id: string; cobro: CobroDelTurno | null } | null>(null);
  React.useEffect(() => {
    if (!activo || !turnoId) {
      setEstado(null);
      return;
    }
    let vigente = true;
    void (async () => {
      let cobro: CobroDelTurno | null = null;
      try {
        const { data, error } = await supabase
          .from("payments")
          .select("status,service_name,total,items")
          .eq("appointment_id", turnoId);
        if (!error) cobro = cobroDelTurno((data ?? []) as unknown as VentaDeTurno[]);
      } catch {
        cobro = null;
      }
      if (vigente) setEstado({ id: turnoId, cobro });
    })();
    return () => {
      vigente = false;
    };
  }, [turnoId, activo]);
  const listo = !activo || estado?.id === turnoId;
  return { cobro: activo && listo ? (estado?.cobro ?? null) : null, cargando: !listo };
}
