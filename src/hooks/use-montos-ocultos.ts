import * as React from "react";

const KEY = "clippr_caja_montos_ocultos";
const EVENTO = "clippr:montos-ocultos";
export const MONTO_OCULTO = "$ ****";

type Opciones = { clave?: string; ocultoPorDefecto?: boolean };

function leer(o: Opciones = {}): boolean {
  const defecto = o.ocultoPorDefecto ?? false;
  try {
    const v = localStorage.getItem(o.clave ?? KEY);
    return v == null ? defecto : v === "1";
  } catch {
    return defecto;
  }
}

/**
 * Ocultar/mostrar los montos de "Caja de hoy" (como en el banco). Se acuerda de la elección y es una sola
 * para Caja e Inicio: ocultar en una pantalla oculta también en la otra.
 */
export function useMontosOcultos(o: Opciones = {}): [boolean, () => void] {
  const clave = o.clave ?? KEY;
  const defecto = o.ocultoPorDefecto ?? false;
  const [oculto, setOculto] = React.useState(defecto);
  React.useEffect(() => {
    const op = { clave, ocultoPorDefecto: defecto };
    setOculto(leer(op));
    const sync = () => setOculto(leer(op));
    window.addEventListener(EVENTO, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENTO, sync);
      window.removeEventListener("storage", sync);
    };
  }, [clave, defecto]);
  const alternar = React.useCallback(() => {
    try {
      localStorage.setItem(clave, leer({ clave, ocultoPorDefecto: defecto }) ? "0" : "1");
    } catch {
      /* sin almacenamiento: no se guarda */
    }
    window.dispatchEvent(new Event(EVENTO));
  }, [clave, defecto]);
  return [oculto, alternar];
}
