import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { dayBoundsBA } from "@/lib/caja-cierre";

// Fuente única de cash_movements (Ingresar/Retirar dinero) +
// professional_advances para el período de caja abierto — reemplaza el
// fetch que antes vivía duplicado en use-caja-hoy.ts (Inicio) y
// CierreCajaBtn (cash-register.tsx), ambos alimentando
// computeExpectedCashAndDigital con los mismos datos por separado.

export type CashMovement = {
  id: string;
  type: "ingreso" | "retiro";
  amount: number;
  method: "efectivo" | "cuenta";
  note: string | null;
  created_by: string | null;
  created_at: string;
  deposit_id?: string | null;
  deposit_event?: string | null;
  contable?: boolean | null;
  credited_at?: string | null;
};

export type ProfessionalAdvance = {
  amount: number;
  payment_method: string | null;
  // 'caja' | 'externo' | null (histórico, anterior al origen: se trata como de la caja).
  funds_source?: string | null;
  // Para listar el adelanto como egreso en Movimientos de caja.
  id?: string;
  professional_id?: string;
  note?: string | null;
  registered_by_name?: string | null;
  // Necesario para poder acotar "Efectivo del día"/"Dinero en cuenta del
  // día" (useCajaSummary) a estrictamente HOY — sin esta columna no había
  // forma de separar un adelanto de hoy de uno de un día anterior sin
  // cerrar dentro de este mismo array acumulado.
  advanced_at: string;
  // Ya entró en una liquidación (un adelanto de producto ya se descontó).
  settlement_run_id?: string | null;
};

// Pago de liquidación con origen "caja" (settlement_payments.funds_source):
// sale del efectivo/cuenta del día en que se pagó. Va aparte de los adelantos
// (esos bajan el Total a pagar; esto no).
export type SettlementOutflow = {
  id: string;
  amount: number;
  payment_method: string | null;
  paid_at: string;
};

export function useCashMovements(
  businessId: string | null,
  branchId: string | null,
  rangeStartDate: string,
) {
  const [movements, setMovements] = React.useState<CashMovement[]>([]);
  const [advances, setAdvances] = React.useState<ProfessionalAdvance[]>([]);
  const [settlementOutflows, setSettlementOutflows] = React.useState<SettlementOutflow[]>([]);
  const [loading, setLoading] = React.useState(true);
  // Solo la primera carga muestra "Cargando": las siguientes (cambio de período, refresh tras
  // registrar algo) refrescan en silencio, sin tapar la lista que ya se ve.
  const hasLoadedRef = React.useRef(false);

  const load = React.useCallback(async (): Promise<{
    movements: CashMovement[];
    advances: ProfessionalAdvance[];
    settlementOutflows: SettlementOutflow[];
  }> => {
    if (!businessId) {
      setMovements([]);
      setAdvances([]);
      setSettlementOutflows([]);
      setLoading(false);
      return { movements: [], advances: [], settlementOutflows: [] };
    }
    if (!hasLoadedRef.current) setLoading(true);

    // Huso horario de Buenos Aires EXPLÍCITO (dayBoundsBA), nunca el huso
    // local del dispositivo/proceso que ejecuta esto — mismo criterio que
    // ya usa caja-cierre.ts para el resto de los límites de día. Antes
    // `new Date(rangeStartDate+"T00:00:00")` dependía del huso del
    // navegador: en uno configurado fuera de Argentina (o en cualquier
    // ejecución server-side) el inicio del período podía correr unas
    // horas, arrastrando o dejando afuera adelantos/movimientos
    // manuales justo en el borde de la medianoche.
    const dayStart = dayBoundsBA(rangeStartDate).start.toISOString();
    // Sin tope superior: un tope con new Date() del dispositivo dejaba afuera un movimiento recién
    // registrado si el reloj de la PC estaba atrasado respecto del servidor (aparecía recién al recargar).
    const branchFilter = branchId ? `branch_id.eq.${branchId},branch_id.is.null` : null;

    let movQuery = supabase
      .from("cash_movements" as any)
      .select("id,type,amount,method,note,created_by,created_at,deposit_id,deposit_event,contable,credited_at")
      .eq("business_id", businessId)
      // Seña de un día cuya caja ya estaba cerrada: va por la extensión, no por la caja abierta.
      .eq("extension_pendiente", false)
      .gte("created_at", dayStart);
    if (branchFilter) movQuery = movQuery.or(branchFilter);

    // professional_advances no tiene branch_id (ver uso en cash-register.tsx
    // ProfesionalesTab) y puede no existir todavía en algunas bases — la
    // tabla es nueva, falla en silencio si todavía no corrió esa migración.
    const advQuery = supabase
      .from("professional_advances" as any)
      .select("*") // incluye funds_source; con select * no falla si la columna todavía no existe
      .eq("business_id", businessId)
      .gte("advanced_at", dayStart)
      // Cada sucursal ve solo sus adelantos (y no los de otra sucursal).
      .match(branchId ? { branch_id: branchId } : {});

    // Pagos de liquidación de la caja: falla en silencio (queda vacío) si la
    // columna funds_source todavía no existe en esa base.
    const settleQuery = supabase
      .from("settlement_payments" as any)
      .select("id,amount,payment_method,paid_at")
      .eq("business_id", businessId)
      .eq("funds_source", "caja")
      .gte("paid_at", dayStart)
      .match(branchId ? { branch_id: branchId } : {});

    const [movRes, advRes, settleRes] = await Promise.allSettled([
      movQuery.order("created_at", { ascending: false }),
      advQuery,
      settleQuery,
    ]);

    const freshMovements =
      movRes.status === "fulfilled" && !movRes.value.error ? ((movRes.value.data ?? []) as CashMovement[]) : [];
    const freshAdvances =
      advRes.status === "fulfilled" && !advRes.value.error ? ((advRes.value.data ?? []) as ProfessionalAdvance[]) : [];
    const freshSettlement =
      settleRes.status === "fulfilled" && !settleRes.value.error
        ? ((settleRes.value.data ?? []) as SettlementOutflow[])
        : [];
    setMovements(freshMovements);
    setAdvances(freshAdvances);
    setSettlementOutflows(freshSettlement);
    hasLoadedRef.current = true;
    setLoading(false);
    return { movements: freshMovements, advances: freshAdvances, settlementOutflows: freshSettlement };
  }, [businessId, branchId, rangeStartDate]);

  React.useEffect(() => {
    load();
  }, [load]);

  const registerMovement = React.useCallback(
    async (
      type: "ingreso" | "retiro",
      amount: number,
      note: string,
      method: "efectivo" | "cuenta",
      createdBy: string | null,
    ) => {
      if (!businessId) return;
      const { error } = await supabase.from("cash_movements" as any).insert({
        business_id: businessId,
        branch_id: branchId,
        type,
        amount,
        method,
        note: note.trim() || null,
        created_by: createdBy,
      });
      if (error) throw new Error(error.message);
      await load();
    },
    [businessId, branchId, load],
  );

  return { movements, advances, settlementOutflows, loading, refresh: load, registerMovement };
}
