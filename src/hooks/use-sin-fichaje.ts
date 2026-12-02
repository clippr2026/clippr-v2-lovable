import * as React from "react";
import { getFichasDeAdministradores } from "@/lib/fichaje";

/**
 * ¿Esta persona queda fuera del fichaje? Propietario, administrador general y socio no fichan su jornada,
 * aunque atiendan clientes. Mientras no se sabe, se la trata como fuera: así no parpadea el botón.
 */
export function useSinFichaje(businessId: string | null, employeeId: string | null): boolean {
  const [sin, setSin] = React.useState(true);
  React.useEffect(() => {
    if (!businessId || !employeeId) return;
    let vigente = true;
    void getFichasDeAdministradores(businessId).then((ids) => {
      if (vigente) setSin(ids.has(employeeId));
    });
    return () => {
      vigente = false;
    };
  }, [businessId, employeeId]);
  return sin;
}
