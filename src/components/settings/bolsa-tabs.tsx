import { ClipboardList, Users } from "lucide-react";
import { SegmentadoClippr } from "@/components/settings/shared";

export type BolsaTab = "avisos" | "postulaciones";

// Pestañas de la Bolsa de trabajo del negocio: Mis avisos (lo que publica el local) y Postulaciones (postulaciones y
// solicitudes de alquiler que llegan de profesionales). Mismo segmentado que las pestañas de Página pública.
export function BolsaTabs({ active, onSelect, pending }: { active: BolsaTab; onSelect: (t: BolsaTab) => void; pending?: number }) {
  return (
    <div className="shrink-0 pb-1">
      <SegmentadoClippr<BolsaTab>
        size="lg"
        valor={active}
        onChange={onSelect}
        opciones={[
          { id: "avisos", label: "Mis avisos", icono: ClipboardList },
          { id: "postulaciones", label: "Postulaciones", icono: Users, badge: pending },
        ]}
      />
    </div>
  );
}
