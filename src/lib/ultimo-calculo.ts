// El último cálculo visto queda en el dispositivo para mostrarlo al instante mientras llega el actualizado (la base
// puede tardar varios segundos). La clave incluye al usuario: nadie ve lo que calculó otra cuenta con otros permisos.

const PREFIJO = "clippr_ultimo_";
const VIGENCIA_MS = 7 * 24 * 3600 * 1000;

export function leerUltimo<T>(clave: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIJO + clave);
    if (!raw) return undefined;
    const g = JSON.parse(raw) as { ts: number; dato: T };
    return Date.now() - g.ts > VIGENCIA_MS ? undefined : g.dato;
  } catch {
    return undefined;
  }
}

export function guardarUltimo(clave: string, dato: unknown): void {
  try {
    localStorage.setItem(PREFIJO + clave, JSON.stringify({ ts: Date.now(), dato }));
  } catch {
    // Sin lugar o sin almacenamiento: se calcula como siempre.
  }
}

/** Al cerrar sesión no quedan importes en el dispositivo (puede ser una computadora compartida del local). */
export function borrarUltimos(): void {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIJO))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Sin almacenamiento no hay nada que borrar.
  }
}
