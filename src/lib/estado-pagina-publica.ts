import { guardarConfigActual, leerConfigActual } from "@/lib/config-sucursal";

/**
 * Pone la página pública de la sucursal elegida en mantenimiento u online (schedule._publicSiteStatus.maintenance:
 * en la principal, la del negocio; en una secundaria, la suya). Devuelve true solo si quedó guardado.
 */
export async function guardarMantenimiento(businessId: string, mantenimiento: boolean): Promise<boolean> {
  const leido = await leerConfigActual(businessId);
  if (leido.error) return false;
  const schedule = leido.data?.schedule ?? {};
  const estado = (schedule._publicSiteStatus ?? {}) as Record<string, unknown>;
  const { error } = await guardarConfigActual(businessId, { ...schedule, _publicSiteStatus: { ...estado, maintenance: mantenimiento } });
  if (error) return false;
  // Se vuelve a leer lo guardado: solo cuenta como hecho si de verdad quedó en la base.
  const vuelta = await leerConfigActual(businessId);
  const st = (vuelta.data?.schedule ?? {})._publicSiteStatus as Record<string, unknown> | undefined;
  return !vuelta.error && (st?.maintenance === true) === mantenimiento;
}
