/** Hay una sesión guardada en este dispositivo que la app todavía puede recuperar. */
export function haySesionGuardada(): boolean {
  try {
    return (
      !!localStorage.getItem("clippr_session") ||
      (localStorage.getItem("clippr_remember_login") === "1" && !!localStorage.getItem("clippr_refresh_token"))
    );
  } catch {
    return false;
  }
}

/**
 * ¿Se muestra el formulario de ingreso? Antes aparecía mientras la sesión guardada se recuperaba, y parecía que la app
 * pedía la contraseña otra vez. `guardada` es null hasta leer el dispositivo; `demorado`, si tardó demasiado.
 */
export function mostrarIngreso(e: { guardada: boolean | null; cargando: boolean; conSesion: boolean; demorado: boolean }): boolean {
  if (e.guardada === null) return false;
  if (e.demorado) return true;
  if (e.conSesion) return false;
  return !e.cargando || !e.guardada;
}
