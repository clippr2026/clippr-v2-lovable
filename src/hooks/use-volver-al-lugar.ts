import * as React from "react";

/** Al cerrar una ventana de detalle se vuelve al mismo lugar de la pantalla donde se estaba. */
export function useVolverAlLugar<T extends HTMLElement>() {
  const raiz = React.useRef<T | null>(null);
  const guardado = React.useRef<{ el: HTMLElement; top: number } | null>(null);
  const recordar = React.useCallback(() => {
    let el: HTMLElement | null = raiz.current;
    while (el && el !== document.body) {
      const ov = getComputedStyle(el).overflowY;
      if ((ov === "auto" || ov === "scroll") && el.scrollHeight > el.clientHeight) break;
      el = el.parentElement;
    }
    const cont = (el && el !== document.body ? el : (document.scrollingElement as HTMLElement | null)) ?? null;
    guardado.current = cont ? { el: cont, top: cont.scrollTop } : null;
  }, []);
  const volver = React.useCallback(() => {
    const g = guardado.current;
    if (g) for (const ms of [0, 60, 250]) window.setTimeout(() => g.el.scrollTo({ top: g.top }), ms);
  }, []);
  return { raiz, recordar, volver };
}
