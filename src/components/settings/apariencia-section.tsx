import * as React from "react";
import { Check, Moon, Sun } from "lucide-react";
import { readLightMode, setLightMode } from "@/lib/color-mode";

// Configuración → Apariencia: modo claro u oscuro de la app (se guarda en este dispositivo).
export function AparienciaSection() {
  const [claro, setClaro] = React.useState(false);
  React.useEffect(() => setClaro(readLightMode()), []);

  const opciones = [
    { id: false, titulo: "Oscuro", detalle: "Fondo negro con detalles violeta", icono: Moon },
    { id: true, titulo: "Claro", detalle: "Fondo blanco, ideal con mucha luz", icono: Sun },
  ] as const;

  return (
    <div className="cj-tarjeta space-y-3 p-4">
      <div>
        <h3 className="cj-texto text-base font-bold">Modo de la app</h3>
        <p className="cj-suave mt-0.5 text-sm">Se aplica en este dispositivo. Tu página de reservas no cambia.</p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {opciones.map((o) => {
          const activo = claro === o.id;
          const Icono = o.icono;
          return (
            <button
              key={o.titulo}
              type="button"
              aria-pressed={activo}
              onClick={() => {
                setLightMode(o.id);
                setClaro(o.id);
              }}
              className="pr-opcion relative flex flex-col items-start gap-2 rounded-2xl p-3.5 text-left"
            >
              <Icono className="h-5 w-5" />
              <span className="text-sm font-bold">{o.titulo}</span>
              <span className="cj-suave text-xs leading-snug">{o.detalle}</span>
              {activo ? (
                <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-violet-500 text-white">
                  <Check className="h-3.5 w-3.5" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
