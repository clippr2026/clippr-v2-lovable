import * as React from "react";
import { Store } from "lucide-react";
import { SelectClippr } from "@/components/ui/select-clippr";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

/**
 * Selector de sucursal — compacto, pensado para vivir en el header de
 * Agenda/Caja/Equipo/Inventario. Un solo componente, un solo estado
 * (useAuth().activeBranchId), así cambiar de sucursal en una pantalla se
 * refleja en todas sin recargar la página.
 *
 * Con una sola sucursal se muestra su nombre sin flecha; con 2 o más, desplegable para elegir.
 * Sin sucursales (negocio todavía no migrado) no se muestra nada.
 */
// Bloqueo temporal del selector (por ejemplo, mientras se revisa un cierre de caja): se ve la sucursal
// activa sin flecha y no se puede cambiar hasta salir de esa pantalla.
let bloqueos = 0;
const oyentes = new Set<() => void>();
function suscribir(fn: () => void) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
export function useBloquearSucursal(activo: boolean) {
  React.useEffect(() => {
    if (!activo) return;
    bloqueos += 1;
    oyentes.forEach((f) => f());
    return () => {
      bloqueos -= 1;
      oyentes.forEach((f) => f());
    };
  }, [activo]);
}
function useSucursalBloqueada() {
  return React.useSyncExternalStore(suscribir, () => bloqueos > 0, () => false);
}

export function BranchSelector({ className }: { className?: string }) {
  const { branches, activeBranchId, setActiveBranchId, profile, sucursalFija } = useAuth();
  const bloqueada = useSucursalBloqueada();

  // Un profesional con una sola sucursal no elige; con varias asignadas, elige entre las suyas.
  if (profile?.role === "profesional" && branches.length <= 1) return null;
  if (branches.length === 0) return null;

  // Una sola sucursal, o la persona quedó asignada a una: solo su nombre, sin flecha.
  const fija = sucursalFija
    ? branches.find((b) => b.id === sucursalFija)
    : bloqueada
      ? branches.find((b) => b.id === activeBranchId)
      : null;
  if (branches.length === 1 || fija) {
    const nombre = fija?.name ?? branches[0].name;
    return (
      <div
        className={cn(
          "selector-sucursal flex h-9 max-w-full items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/12 px-3.5 text-sm font-semibold text-white",
          className,
        )}
      >
        <Store className="h-4 w-4 shrink-0 text-violet-300" />
        <span className="truncate">{nombre}</span>
      </div>
    );
  }

  return (
    <SelectClippr
      compact
      icono={<Store className="h-4 w-4 shrink-0 text-violet-300" />}
      className={cn("min-w-[190px]", className)}
      valor={activeBranchId ?? ""}
      onChange={setActiveBranchId}
      opciones={branches.map((b) => ({ id: b.id, label: b.name }))}
    />
  );
}

/**
 * Selector de sucursal centrado para el celular, dentro de cada sección (Clientes, Agenda, Caja, Asesor IA,
 * Configuración). En la computadora ya está en el encabezado. No se muestra a un profesional ni sin sucursales.
 */
export function BarraSucursal({ className }: { className?: string }) {
  const { branches, profile } = useAuth();
  if ((profile?.role === "profesional" && branches.length <= 1) || branches.length === 0) return null;
  return (
    <div className={cn("flex justify-center lg:hidden", className)}>
      <BranchSelector />
    </div>
  );
}
