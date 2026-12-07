import * as React from "react";
import { Check, Moon, Smartphone, Sun } from "lucide-react";
import { readTema, setTema, type Tema } from "@/lib/color-mode";

// Configuración → Apariencia: tema de la app (se guarda en este dispositivo). No cambia la página pública.
const OPCIONES: Array<{ id: Tema; titulo: string; detalle: string; icono: typeof Sun }> = [
  { id: "claro", titulo: "Claro", detalle: "Fondo blanco", icono: Sun },
  { id: "oscuro", titulo: "Oscuro", detalle: "Fondo negro", icono: Moon },
  { id: "automatico", titulo: "Automático", detalle: "Igual que tu celular", icono: Smartphone },
];

export function AparienciaSection() {
  const [tema, setTemaActual] = React.useState<Tema>("claro");
  React.useEffect(() => setTemaActual(readTema()), []);

  return (
    <div className="cj-tarjeta space-y-3 p-4">
      <div>
        <h3 className="cj-texto text-base font-bold">Tema</h3>
        <p className="cj-suave mt-0.5 text-sm">Se aplica en este dispositivo cuando tenés la sesión iniciada. Quien no inició sesión ve siempre el modo claro.</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {OPCIONES.map((o) => {
          const activo = tema === o.id;
          const Icono = o.icono;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={activo}
              onClick={() => {
                setTema(o.id);
                setTemaActual(o.id);
              }}
              className="pr-opcion relative flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center"
            >
              <Icono className="h-5 w-5" />
              <span className="text-sm font-bold">{o.titulo}</span>
              <span className="cj-suave text-[11px] leading-tight">{o.detalle}</span>
              {activo ? (
                <span className="absolute right-1.5 top-1.5 grid h-4 w-4 place-items-center rounded-full bg-violet-500 text-white">
                  <Check className="h-3 w-3" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
