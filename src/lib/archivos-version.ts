// Después de publicar una versión nueva, una pantalla puede pedir un archivo que ya no existe o que
// quedó mal guardado en el navegador. Recargar solo no alcanza: el navegador vuelve a usar la copia
// guardada. Acá se bajan de nuevo los archivos, salteando esa copia, y recién después se recarga.

const CLAVE = "clippr_recarga_version";
const VENTANA_MS = 60_000;
const MAX_RECARGAS = 2;

export function esErrorDeArchivo(error: unknown): boolean {
  const msg = String((error as { message?: string } | null)?.message ?? error ?? "");
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|MIME type|Unable to preload CSS/i.test(msg);
}

/** Recargas automáticas hechas en el último minuto (para no quedar recargando sin parar). */
export function recargasRecientes(guardado: string | null, ahora: number): number[] {
  return (guardado ?? "")
    .split(",")
    .map(Number)
    .filter((t) => t > 0 && ahora - t < VENTANA_MS);
}

/** Direcciones de los archivos de la app, sin repetir. */
export function archivosDeLaApp(urls: string[], origen: string): string[] {
  return [...new Set(urls)].filter((u) => u.startsWith(`${origen}/assets/`));
}

async function bajarDeNuevo(): Promise<void> {
  const urls = archivosDeLaApp(
    [
      ...performance.getEntriesByType("resource").map((e) => e.name),
      ...Array.from(document.querySelectorAll<HTMLLinkElement>("link[href]")).map((l) => l.href),
      ...Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]")).map((s) => s.src),
    ],
    window.location.origin,
  );
  // Con mala señal no se espera más de unos segundos.
  await Promise.race([
    Promise.allSettled(urls.map((u) => fetch(u, { cache: "reload" }).then((r) => r.arrayBuffer()))),
    new Promise((listo) => setTimeout(listo, 6000)),
  ]);
}

let enCurso = false;

/** Baja de nuevo los archivos y recarga. En automático, hasta dos veces por minuto; con el botón, siempre. */
export function recargarVersion({ manual = false }: { manual?: boolean } = {}): boolean {
  if (enCurso) return true;
  try {
    const previas = recargasRecientes(sessionStorage.getItem(CLAVE), Date.now());
    if (!manual && previas.length >= MAX_RECARGAS) return false;
    sessionStorage.setItem(CLAVE, [...previas, Date.now()].join(","));
  } catch {
    // Sin dónde anotar las recargas, solo se recarga a pedido.
    if (!manual) return false;
  }
  enCurso = true;
  void bajarDeNuevo()
    .catch(() => undefined)
    .then(() => window.location.reload());
  return true;
}
