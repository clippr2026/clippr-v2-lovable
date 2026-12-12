import { leerConfig, fusionarConfigSucursal } from "@/lib/config-sucursal";
import { sucursalSecundariaActiva } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { resolveServicePricing, type EmployeeServiceOverrideMap } from "@/lib/service-pricing";

// Cambio de precio de un servicio con turnos futuros ya agendados.
// · «Solo a los nuevos turnos»: los turnos agendados conservan su precio de lista (ya guardado en
//   appointments.service_price) y se les guarda el precio en efectivo que tenían (service_cash_price),
//   así Caja los cobra como estaban.
// · «A todos los turnos»: se recalculan con el precio nuevo, por profesional. No se tocan los turnos con
//   promoción ni los que tenían un precio distinto del estándar (precio acordado a mano).
// Nunca se tocan turnos cobrados, cancelados, ausentes ni pasados.

export type ServicioPrecio = { id: string; name: string; price: number; cash_discount: number | null };
export type TurnoAfectado = {
  id: string;
  employee_id: string | null;
  service_price: number | null;
  service_cash_price: number | null;
  promotion_id: string | null;
  deposit_paid: number | null;
  precio_historial: unknown;
};

const ACTIVOS = ["pending", "confirmed"];

export async function turnosFuturosDelServicio(
  businessId: string,
  servicio: { id: string; name: string; branch_id?: string | null },
): Promise<TurnoAfectado[]> {
  // Cada sucursal tiene su propio precio: solo cuentan los turnos de la sucursal del servicio.
  let q = (supabase.from("appointments") as any)
    .select("id,employee_id,service_price,service_cash_price,promotion_id,deposit_paid,precio_historial,service_id,service_name,payment_status")
    .eq("business_id", businessId)
    .gte("starts_at", new Date().toISOString())
    .in("status", ACTIVOS)
    .or(`service_id.eq.${servicio.id},and(service_id.is.null,service_name.eq.${JSON.stringify(servicio.name)})`);
  if (servicio.branch_id) q = q.eq("branch_id", servicio.branch_id);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as (TurnoAfectado & { payment_status?: string | null })[]).filter(
    (t) => (t.payment_status ?? "") !== "paid",
  );
}

function precios(servicio: ServicioPrecio, employeeId: string | null, overrides: EmployeeServiceOverrideMap | null) {
  const r = resolveServicePricing({ id: servicio.id, price: servicio.price, cash_discount: servicio.cash_discount }, employeeId, overrides);
  return { lista: Number(r.price) || 0, efectivo: r.effectivePrice == null ? null : Number(r.effectivePrice) };
}

export async function cargarOverrides(businessId: string): Promise<EmployeeServiceOverrideMap | null> {
  const { data } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  // Cada sucursal tiene sus propios precios por profesional: se suman los de la sucursal activa a los del negocio.
  const sec = sucursalSecundariaActiva();
  const rama = sec ? await leerConfig(businessId, sec) : null;
  const sched = (rama && !rama.error ? fusionarConfigSucursal(data?.schedule, rama.schedule) : (data?.schedule ?? {})) as Record<string, unknown>;
  return (sched._employeeServiceOverrides as EmployeeServiceOverrideMap | undefined) ?? null;
}

export type ResultadoCambio = { actualizados: number; sinCambio: number };

export async function aplicarCambioDePrecio({
  modo,
  turnos,
  anterior,
  nuevo,
  overrides,
  usuario,
}: {
  modo: "nuevos" | "todos";
  turnos: TurnoAfectado[];
  anterior: ServicioPrecio;
  nuevo: ServicioPrecio;
  overrides: EmployeeServiceOverrideMap | null;
  usuario: string;
}): Promise<ResultadoCambio> {
  let actualizados = 0;
  let sinCambio = 0;
  const ahora = new Date().toISOString();
  for (const t of turnos) {
    const viejo = precios(anterior, t.employee_id, overrides);
    const guardado = Number(t.service_price ?? 0) || 0;
    if (modo === "nuevos") {
      // Conserva el precio en efectivo que tenía el turno (el de lista ya está guardado).
      if (t.service_cash_price != null || viejo.efectivo == null) continue;
      const efectivo =
        guardado > 0 && viejo.lista > 0 && guardado !== viejo.lista ? Math.round((guardado * viejo.efectivo) / viejo.lista) : viejo.efectivo;
      const { error } = await (supabase.from("appointments") as any).update({ service_cash_price: efectivo }).eq("id", t.id);
      if (error) throw error;
      actualizados++;
      continue;
    }
    // «A todos»: no se tocan turnos con promoción ni precios acordados distintos del estándar.
    if (t.promotion_id || (guardado > 0 && guardado !== viejo.lista)) {
      sinCambio++;
      continue;
    }
    const nuevoPrecio = precios(nuevo, t.employee_id, overrides);
    if (nuevoPrecio.lista === guardado && t.service_cash_price == null) continue;
    const historial = Array.isArray(t.precio_historial) ? t.precio_historial : [];
    const { error } = await (supabase.from("appointments") as any)
      .update({
        service_price: nuevoPrecio.lista,
        service_cash_price: null,
        precio_historial: [...historial, { ts: ahora, de: guardado, a: nuevoPrecio.lista, por: usuario }],
      })
      .eq("id", t.id);
    if (error) throw error;
    actualizados++;
  }
  return { actualizados, sinCambio };
}

/**
 * Precio de un turno al cobrarlo: el guardado en el turno (lista y efectivo), no el del catálogo de hoy.
 * Si el turno no guardó efectivo, se usa la misma proporción que el precio en efectivo actual.
 */
export function precioDelTurno(
  turno: { service_price?: number | null; service_cash_price?: number | null } | null | undefined,
  actual: { price: number; cashPrice: number | null | undefined },
): { price: number; cashPrice: number | null } | null {
  const lista = Number(turno?.service_price ?? 0) || 0;
  if (!turno || lista <= 0) return null;
  const actualLista = Number(actual.price) || 0;
  if (turno.service_cash_price != null && Number(turno.service_cash_price) > 0) {
    return { price: lista, cashPrice: Number(turno.service_cash_price) };
  }
  if (lista === actualLista) return { price: lista, cashPrice: actual.cashPrice ?? null };
  const cash = actual.cashPrice != null && actualLista > 0 ? Math.round((lista * Number(actual.cashPrice)) / actualLista) : null;
  return { price: lista, cashPrice: cash };
}
