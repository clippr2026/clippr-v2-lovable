import * as React from "react";
import { useRouterState } from "@tanstack/react-router";
import { Moon, Sun } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { applyColorMode, readLightMode, setLightMode } from "@/lib/color-mode";
import { cn } from "@/lib/utils";

/** Mantiene el modo elegido al navegar (las páginas públicas quedan sin invertir). */
export function ColorModeFlag() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { session } = useAuth();
  const conSesion = !!session;
  // Al navegar y al iniciar o cerrar sesión: visitante = claro; con sesión = su preferencia.
  // Mientras carga la sesión se usa lo guardado en el dispositivo, igual que el script de arranque.
  React.useEffect(() => applyColorMode(pathname, conSesion || undefined), [pathname, conSesion]);
  // En automático, sigue al celular cuando cambia de claro a oscuro.
  React.useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    if (!mq) return;
    const alCambiar = () => applyColorMode(window.location.pathname);
    mq.addEventListener?.("change", alCambiar);
    return () => mq.removeEventListener?.("change", alCambiar);
  }, []);
  return null;
}

export function ColorModeToggle({ className }: { className?: string }) {
  const [light, setLight] = React.useState(false);
  React.useEffect(() => setLight(readLightMode(true)), []);
  // Muestra el modo al que se pasa: en claro la luna, en oscuro el sol.
  const Icon = light ? Moon : Sun;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={light}
      aria-label="Modo claro"
      title={light ? "Volver al modo oscuro" : "Pasar a modo claro"}
      onClick={() => {
        setLightMode(!light);
        setLight(!light);
      }}
      className={cn(
        "boton-cabecera grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition hover:bg-white/[0.1] active:scale-95",
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" />
    </button>
  );
}
