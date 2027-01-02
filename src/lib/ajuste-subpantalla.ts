import * as React from "react";

// Una sección de Configuración puede abrir una pantalla interna (por ejemplo, el historial de Seguridad). En el celular usa
// el encabezado que ya está arriba: cambia el título y la flecha vuelve a la sección, sin repetir otro encabezado.
export type Subpantalla = { titulo: string; volver: () => void };
const EVENTO = "clippr:ajuste-subpantalla";
let actual: Subpantalla | null = null;

function poner(s: Subpantalla | null) {
  actual = s;
  window.dispatchEvent(new Event(EVENTO));
}

/** La usa la pantalla interna mientras está abierta. */
export function useSubpantallaAjuste(titulo: string, volver: () => void) {
  const ref = React.useRef(volver);
  ref.current = volver;
  React.useEffect(() => {
    poner({ titulo, volver: () => ref.current() });
    return () => poner(null);
  }, [titulo]);
}

/** La usa el encabezado de Configuración. */
export function useSubpantallaActual(): Subpantalla | null {
  return React.useSyncExternalStore(
    (f) => {
      window.addEventListener(EVENTO, f);
      return () => window.removeEventListener(EVENTO, f);
    },
    () => actual,
    () => null,
  );
}
