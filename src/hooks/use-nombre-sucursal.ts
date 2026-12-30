import { useAuth } from "@/hooks/use-auth";

/** Nombre de la sucursal que se está mirando. Sin una elegida: «Todas las sucursales», o null si el negocio tiene una sola. */
export function useNombreSucursal(): string | null {
  const { branches, activeBranchId } = useAuth();
  return branches.find((b) => b.id === activeBranchId)?.name ?? (branches.length > 1 ? "Todas las sucursales" : null);
}
