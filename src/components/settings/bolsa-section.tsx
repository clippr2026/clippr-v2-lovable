import * as React from "react";
import { AvisosBolsa } from "@/components/settings/job-postings";
import { SolicitudesBolsa } from "@/components/settings/join-requests";
import { BolsaTabs, type BolsaTab } from "@/components/settings/bolsa-tabs";
import { useAuth } from "@/hooks/use-auth";
import { leerSolicitudes, porResponder, type Solicitud } from "@/lib/bolsa";

// Configuración → Bolsa de trabajo: Mis avisos (empleo y alquiler de puestos) y Solicitudes (recibidas y enviadas).
export function BolsaSection() {
  const { businessId, activeBranchId } = useAuth();
  const [tab, setTab] = React.useState<BolsaTab>("avisos");
  // undefined = cargando · null = no se pudieron leer.
  const [solicitudes, setSolicitudes] = React.useState<Solicitud[] | null | undefined>(undefined);
  const pedido = React.useRef(0);
  const cargar = React.useCallback(async () => {
    if (!businessId) return;
    const n = ++pedido.current;
    const lista = await leerSolicitudes(businessId, activeBranchId ?? null);
    if (n === pedido.current) setSolicitudes(lista);
  }, [businessId, activeBranchId]);
  React.useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <div className="bolsa-panel space-y-3">
      <BolsaTabs active={tab} onSelect={setTab} pending={porResponder(solicitudes ?? [])} />
      {tab === "avisos" ? (
        <AvisosBolsa solicitudes={solicitudes ?? null} onVerSolicitudes={() => setTab("solicitudes")} onCambio={() => void cargar()} />
      ) : (
        <SolicitudesBolsa solicitudes={solicitudes} recargar={cargar} />
      )}
    </div>
  );
}
