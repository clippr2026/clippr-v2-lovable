import * as React from "react";
import { GRUPOS_CLIENTE, type ClientGrupo } from "@/components/clientes/grupo-cliente";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";

const ORDEN: ClientGrupo[] = ["sin_visitas", "nuevo", "una_visita", "semanal", "quincenal", "tres_semanas", "mensual", "dos_meses", "en_riesgo", "perdido"];

/** Explicación de cada categoría de clientes. */
export function ClasificacionClientes({ abierta, onClose }: { abierta: boolean; onClose: () => void }) {
  return (
    <PantallaClientes abierta={abierta} titulo="Clasificación de clientes" soloVolver onClose={onClose}>
      <p className="cj-suave text-sm leading-relaxed">Los clientes se clasifican automáticamente según sus visitas y la frecuencia con la que regresan.</p>
      <div className="cj-tarjeta rounded-2xl! px-4">
        {ORDEN.map((k) => {
          const g = GRUPOS_CLIENTE.find((x) => x.key === k)!;
          return (
            <div key={k} className="cj-linea border-b py-3 last:border-b-0">
              <h3 className="cli-color text-sm font-bold" style={{ "--cli": g.rgb } as React.CSSProperties}>{g.label}</h3>
              <p className="cj-texto mt-0.5 text-sm leading-relaxed">{g.regla}</p>
            </div>
          );
        })}
      </div>
      <p className="cj-suave text-sm leading-relaxed">Si tienen un próximo turno vigente, no se consideran en riesgo ni perdidos.</p>
    </PantallaClientes>
  );
}
