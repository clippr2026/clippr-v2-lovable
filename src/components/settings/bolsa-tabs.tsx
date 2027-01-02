import { ClipboardList, Users } from "lucide-react";
import { SegmentadoClippr } from "@/components/settings/shared";

export type BolsaTab = "avisos" | "solicitudes";

// Pestañas de la Bolsa de trabajo del negocio: Mis avisos (lo que publica el local) y Solicitudes (de empleo y de alquiler).
export function BolsaTabs({ active, onSelect, pending }: { active: BolsaTab; onSelect: (t: BolsaTab) => void; pending?: number }) {
  return (
    <SegmentadoClippr<BolsaTab>
      size="lg"
      valor={active}
      onChange={onSelect}
      opciones={[
        { id: "avisos", label: "Mis avisos", icono: ClipboardList },
        { id: "solicitudes", label: "Solicitudes", icono: Users, badge: pending },
      ]}
    />
  );
}
