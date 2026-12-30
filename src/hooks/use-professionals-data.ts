import { clasificarServiciosLiquidados } from "@/lib/liquidacion-detalle";
import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leerPorIds, leerTodo } from "@/lib/supabase-paginate";
import {
  mergePendingSaleIds,
  withOperativeDates,
  type PendingSaleRow,
  type LiquidacionRecoveredRow,
  type HistorialVentaAnuladaRow,
} from "@/lib/historial-movimientos";

// Ids de price_catalog: los ítems de un cobro pendiente usan «__pending__…» y no son del catálogo.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Portado de cjLoadProfesionales / cjVerPagosProf / cjVerProduccion (app.js)
 * Tablas: employees, payments, professional_payouts, appointments
 */

export type Professional = {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  role_label?: string | null;
  commission_pct: number;
  commission_fixed?: number | null;
  is_active: boolean;
};

export type ProfStats = {
  facturacion: number;
  comision: number;
  pagado: number;
  pendiente: number;
  ventasCount: number;
  // Total descontado por tardanza (fichaje) — ya restado de `pendiente`,
  // se expone aparte para mostrarlo como línea de detalle, nunca un
  // número oculto.
  descuentoTardanza: number;
};

export type ProfPayment = {
  id: string;
  amount: number;
  date: string;
  method: string | null;
  note: string | null;
  created_by: string | null;
  created_at?: string | null;
};

export type ProfSale = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  total: number;
  created_at: string;
  method: string | null;
  // Pago múltiple (ej. Efectivo + Transferencia): lista de métodos usados,
  // sin importes por método — eso queda para el detalle de la venta, no
  // para el listado de Historial de ventas. null/vacío = un solo método,
  // usar `method` en su lugar.
  splits: { method: string; amount: number }[] | null;
  // Comisión REAL ya calculada de esta venta (commission_records.amount —
  // ver useProfSalesEnriched en professionals.tsx). Opcional porque
  // useProfSales (no usado actualmente) no la provee; cuando falta, el
  // consumidor no debe recalcularla con un % plano (eso ya no refleja el
  // tope de precio efectivo ni el descuento real de esa venta puntual).
  commission?: number;
};

export type ProfTurno = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  service_price: number | null;
  starts_at: string;
  ends_at: string | null;
  status: string;
  notes: string | null;
  // audit fields
  charge_origin: string | null;
  charged_by: string | null;
  payment_method: string | null;
  deposit_status?: string | null;
  // Promoción prevista guardada en el turno (misma que ve la Agenda del dueño).
  promotion_id?: string | null;
  promotion_snapshot?: { name: string; discountType: string; discountValue: string } | null;
};

// ── Professionals list ─────────────────────────────────────────────────────
export function useProfessionals(businessId: string | null, branchId?: string | null) {
  return useQuery({
    queryKey: ["professionals", businessId, branchId ?? null],
    queryFn: async () => {
      let query = supabase
        .from("employees")
        .select("id,full_name,avatar_url,role_label,commission_pct,commission_fixed,is_active")
        .eq("business_id", businessId!);
      if (branchId) query = query.eq("branch_id", branchId);
      const { data, error } = await query.order("full_name", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as Professional[];
    },
    enabled: !!businessId,
    staleTime: 60_000,
  });
}

// ── Stats for one professional in date range ──────────────────────────────
// `pendiente` es la cuenta corriente real (comisión generada - pagada, sin
// importar rango) — fuente: commission_records, la misma que usa Caja >
// Liquidaciones. `comision`/`ventasCount` sí se filtran por rango (lo que
// generó en ese período), pero nunca alteran el pendiente total.
// Nota: como en Caja > Liquidaciones, esto solo contempla commission_pct —
// un profesional con comisión fija (commission_fixed) sin % configurado no
// genera filas en commission_records y va a mostrar comisión/pendiente $0.
export function useProfStats(
  businessId: string | null,
  empId: string | null,
  from: string,
  to: string
) {
  return useQuery({
    queryKey: ["prof-stats", businessId, empId, from, to],
    queryFn: async (): Promise<ProfStats> => {
      if (!from || !to || isNaN(new Date(from).getTime()) || isNaN(new Date(to).getTime())) {
        return { facturacion: 0, comision: 0, pagado: 0, pendiente: 0, ventasCount: 0, descuentoTardanza: 0 };
      }
      const fromISO = from + "T00:00:00";
      const toISO = to + "T23:59:59";

      const [{ data: pays }, { data: commissions }, { data: settlements }, { data: legacyPayouts }, { data: latenessDiscounts }] =
        await Promise.all([
          leerTodo(() => supabase
            .from("payments")
            .select("total,amount")
            .eq("business_id", businessId!)
            .eq("employee_id", empId!)
            .gte("created_at", fromISO)
            .lte("created_at", toISO)
            .order("id")),
          leerTodo(() => supabase
            .from("commission_records" as any)
            .select("amount,paid_amount,pending_amount,sale_date")
            .eq("business_id", businessId!)
            .eq("professional_id", empId!)
            .order("id")),
          supabase
            .from("professional_settlements" as any)
            .select("amount_paid,paid_at")
            .eq("business_id", businessId!)
            .eq("professional_id", empId!)
            .gte("paid_at", fromISO)
            .lte("paid_at", toISO),
          supabase
            .from("professional_payouts")
            .select("amount,date")
            .eq("business_id", businessId!)
            .eq("employee_id", empId!)
            .gte("date", from)
            .lte("date", to),
          // Fichaje → tardanza: igual que `pendiente` (comentario arriba),
          // es cuenta corriente real, no se filtra por rango.
          supabase
            .from("lateness_discounts" as any)
            .select("discount_amount_applied")
            .eq("business_id", businessId!)
            .eq("employee_id", empId!),
        ]);

      const facturacion = (pays ?? []).reduce((s, p) => s + Number(p.total ?? p.amount ?? 0), 0);
      const allCommissions = (commissions ?? []) as Array<{ amount: number; pending_amount: number; sale_date: string }>;
      const descuentoTardanza = ((latenessDiscounts ?? []) as any[]).reduce(
        (s, d) => s + Number(d.discount_amount_applied ?? 0),
        0,
      );
      const pendiente = Math.max(
        0,
        allCommissions.reduce((s, c) => s + Number(c.pending_amount ?? 0), 0) - descuentoTardanza,
      );
      const comision = allCommissions
        .filter((c) => c.sale_date >= from && c.sale_date <= to)
        .reduce((s, c) => s + Number(c.amount ?? 0), 0);
      const pagado =
        (settlements ?? []).reduce((s: number, p: any) => s + Number(p.amount_paid ?? 0), 0) +
        (legacyPayouts ?? []).reduce((s, p) => s + Number(p.amount ?? 0), 0);

      return {
        facturacion,
        comision,
        pagado,
        pendiente,
        ventasCount: (pays ?? []).length,
        descuentoTardanza,
      };
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });
}

// ── Payment history (all time) ────────────────────────────────────────────
// Combina professional_settlements (pagos nuevos, con saldo anterior/
// posterior) + professional_payouts (pagos de antes de existir la cuenta
// corriente — esos no tienen saldo anterior/posterior, ver balanceBefore/
// balanceAfter en null).
export function useProfPayments(
  businessId: string | null,
  empId: string | null,
  from?: string,
  to?: string,
) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-payments", businessId, empId, from ?? null, to ?? null],
    queryFn: async (): Promise<ProfPayment[]> => {
      let settlementsQuery = supabase
        .from("professional_settlements" as any)
        .select(
          "id,amount_paid,already_paid_before,commission_total_in_range,pending_after,payment_method,note,paid_by_name,paid_at",
        )
        .eq("business_id", businessId!)
        .eq("professional_id", empId!);
      let payoutsQuery = supabase
        .from("professional_payouts")
        .select("id,amount,date,method,note,created_by,created_at")
        .eq("business_id", businessId!)
        .eq("employee_id", empId!);

      if (from) {
        settlementsQuery = settlementsQuery.gte("paid_at", `${from}T00:00:00`);
        payoutsQuery = payoutsQuery.gte("date", from);
      }
      if (to) {
        settlementsQuery = settlementsQuery.lte("paid_at", `${to}T23:59:59.999`);
        payoutsQuery = payoutsQuery.lte("date", to);
      }

      const [{ data: settlements, error: settlementsError }, { data: payouts, error: payoutsError }] =
        await Promise.all([
          settlementsQuery.order("paid_at", { ascending: false }),
          payoutsQuery.order("date", { ascending: false }),
        ]);
      if (settlementsError) throw new Error(settlementsError.message);
      if (payoutsError) throw new Error(payoutsError.message);

      const fromSettlements = ((settlements ?? []) as any[]).map((s) => ({
        id: s.id,
        amount: Number(s.amount_paid ?? 0),
        date: String(s.paid_at ?? "").slice(0, 10),
        method: s.payment_method,
        note: s.note,
        created_by: s.paid_by_name,
        created_at: s.paid_at,
      }));
      const fromPayouts = ((payouts ?? []) as any[]).map((p) => ({
        id: p.id,
        amount: Number(p.amount ?? 0),
        date: p.date,
        method: p.method,
        note: p.note,
        created_by: p.created_by,
        created_at: p.created_at,
      }));

      return [...fromSettlements, ...fromPayouts].sort((a, b) =>
        String(b.created_at ?? b.date ?? "").localeCompare(String(a.created_at ?? a.date ?? "")),
      ) as ProfPayment[];
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  // Realtime: cuando se registra un pago (p.ej. desde Caja → Liquidaciones),
  // refrescar el historial de pagos y los stats al instante, sin recargar
  // la página ni cambiar de pestaña. Sin filtro server-side para no
  // depender de REPLICA IDENTITY FULL; RLS acota las filas igual.
  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-payouts-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "professional_settlements" },
        () => {
          qc.invalidateQueries({ queryKey: ["prof-payments", businessId, empId] });
          qc.invalidateQueries({ queryKey: ["prof-stats", businessId, empId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "commission_records" },
        () => {
          qc.invalidateQueries({ queryKey: ["prof-stats", businessId, empId] });
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [businessId, empId, qc]);

  return query;
}

// ── Sales history in date range ───────────────────────────────────────────
export function useProfSales(
  businessId: string | null,
  empId: string | null,
  from: string,
  to: string
) {
  return useQuery({
    queryKey: ["prof-sales", businessId, empId, from, to],
    queryFn: async (): Promise<ProfSale[]> => {
      if (!from || !to || isNaN(new Date(from).getTime()) || isNaN(new Date(to).getTime())) return [];
      // "splits" (métodos de pago múltiple) puede no existir todavía como
      // columna en `payments` — a diferencia de un UPDATE, un SELECT con una
      // columna inexistente tira error duro (PGRST 42703) en vez de fallar
      // en silencio, así que un reintento sin "splits" evita romper todo
      // Historial de ventas / Rendimiento si la columna no está.
      let data: any[] | null;
      let error: { code?: string; message: string } | null;
      ({ data, error } = await leerTodo(() => supabase
        .from("payments")
        .select("id,client_name,service_name,total,amount,method,payment_method,splits,created_at")
        .eq("business_id", businessId!)
        .eq("employee_id", empId!)
        .gte("created_at", from + "T00:00:00")
        .lte("created_at", to + "T23:59:59")
        .order("created_at", { ascending: false })
        .order("id")));
      if (error?.code === "42703") {
        ({ data, error } = await leerTodo(() => supabase
          .from("payments")
          .select("id,client_name,service_name,total,amount,method,payment_method,created_at")
          .eq("business_id", businessId!)
          .eq("employee_id", empId!)
          .gte("created_at", from + "T00:00:00")
          .lte("created_at", to + "T23:59:59")
          .order("created_at", { ascending: false })
          .order("id")));
      }
      if (error) throw new Error(error.message);
      return (data ?? []).map((p) => ({
        id: p.id,
        client_name: p.client_name,
        service_name: p.service_name,
        total: Number(p.total ?? p.amount ?? 0),
        method: (p.method ?? p.payment_method ?? null) as string | null,
        splits: ((p as { splits?: unknown }).splits ?? null) as { method: string; amount: number }[] | null,
        created_at: p.created_at,
      }));
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });
}

// ── Today's appointments for one professional ─────────────────────────────
export function useProfTurnos(
  businessId: string | null,
  empId: string | null,
  from?: string,
  to?: string,
) {
  const today = new Date().toISOString().slice(0, 10);
  const validFrom = from || today;
  const validTo = to || today;

  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-turnos", businessId, empId, validFrom, validTo],
    queryFn: async (): Promise<ProfTurno[]> => {
      // Expand query range by 1 day on each side to avoid losing appointments
      // near midnight due to UTC offset (e.g. AR is UTC-3, so a 22:00 local
      // appointment is stored as T01:00:00Z the next day).
      const fromDate = new Date(validFrom + "T00:00:00");
      fromDate.setDate(fromDate.getDate() - 1);
      const toDate = new Date(validTo + "T23:59:59");
      toDate.setDate(toDate.getDate() + 1);

      // Sin .neq("status", "cancelled") a propósito: professionals.tsx separa
      // activeTurnos (agenda) de cancelledTurnos (contador "Cancelados" +
      // modal de detalle) a partir de este mismo array — filtrar acá los
      // turnos cancelados los dejaba afuera del fetch por completo, así que
      // el contador de Cancelados quedaba en 0 para siempre sin importar
      // cuántos se cancelaran ni cuántas veces se refetcheara.
      const { data, error } = await supabase
        .from("appointments")
        .select("id,client_name,service_name,service_price,starts_at,ends_at,status,notes,employee_id,deposit_status,promotion_id,promotion_snapshot")
        .eq("business_id", businessId!)
        .eq("employee_id", empId!)
        .gte("starts_at", fromDate.toISOString())
        .lte("starts_at", toDate.toISOString())
        .order("starts_at", { ascending: true });
      if (error) throw new Error(error.message);

      // Filter locally using local date string to avoid any UTC mismatch
      return (data ?? [])
        .filter((row) => {
          // Convert the UTC ISO timestamp to local YYYY-MM-DD for comparison
          const localDate = new Date(row.starts_at).toLocaleDateString("sv-SE"); // "sv-SE" gives YYYY-MM-DD
          return localDate >= validFrom && localDate <= validTo;
        })
        .map((row) => ({
          id: row.id,
          client_name: row.client_name,
          service_name: row.service_name,
          service_price: row.service_price,
          starts_at: row.starts_at,
          ends_at: row.ends_at,
          status: row.status,
          notes: row.notes,
          charge_origin: null,
          charged_by: null,
          payment_method: null,
          deposit_status: (row as { deposit_status?: string | null }).deposit_status ?? null,
          promotion_id: (row as { promotion_id?: string | null }).promotion_id ?? null,
          promotion_snapshot: (row as { promotion_snapshot?: ProfTurno["promotion_snapshot"] }).promotion_snapshot ?? null,
        })) as ProfTurno[];
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  // Realtime: re-fetch cuando cambia cualquier appointment del negocio
  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-turnos-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "appointments", filter: `business_id=eq.${businessId}` },
        () => { qc.invalidateQueries({ queryKey: ["prof-turnos", businessId, empId] }); }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [businessId, empId, qc]);

  return query;
}

// ── Register payment ──────────────────────────────────────────────────────
export type NewPayoutInput = {
  empId: string;
  amount: number;
  method: string;
  note?: string;
  createdBy?: string;
};

export function useRegisterPayout(businessId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewPayoutInput) => {
      if (!businessId) throw new Error("Sin negocio");
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user?.id) throw new Error("Sesión inválida — volvé a iniciar sesión");

      // Transaccional en el server: aplica el pago contra las comisiones
      // pendientes más viejas primero (commission_records) y crea el
      // registro de liquidación con los snapshots — misma función que usa
      // Caja > Liquidaciones, así el saldo nunca se desincroniza entre
      // las dos pantallas.
      const { error } = await supabase.rpc("register_settlement_payment" as any, {
        p_business_id: businessId,
        p_professional_id: input.empId,
        p_amount: input.amount,
        p_payment_method: input.method || null,
        p_note: input.note?.trim() || null,
        p_paid_by: user.id,
        p_paid_by_name: input.createdBy ?? "Profesionales",
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["prof-payments", businessId, vars.empId] });
      qc.invalidateQueries({ queryKey: ["prof-stats"] });
    },
  });
}

// ── Mis liquidaciones (Panel del profesional) ─────────────────────────────
// Lee las mismas tablas que Caja > Liquidaciones (settlement_runs /
// settlement_payments) — el profesional y el administrador siempre ven
// los mismos importes, porque es la misma fuente de datos.
export type SettlementRun = {
  id: string;
  run_number: number;
  professional_name: string | null;
  cutoff_date: string;
  period_start: string | null;
  period_start_at: string | null;
  previous_settlement_run_id: string | null;
  previous_balance: number;
  new_commissions: number;
  // Propinas de este período — siempre separadas de new_commissions (ver
  // prepare_settlement_run en 20260927010000_tips_system.sql).
  new_tips: number;
  adjustments: number;
  deductions: number;
  adjustment_items: { amount: number; reason: string }[];
  deduction_items: { amount: number; reason: string }[];
  adjustment_movement_number: number | null;
  deduction_movement_number: number | null;
  advances: number;
  total_to_settle: number;
  amount_paid: number;
  service_count: number;
  status: "pendiente" | "parcial" | "pagada" | "observada";
  prepared_by_name: string;
  prepared_at: string;
  professional_confirmed_at: string | null;
  professional_observation: string | null;
  professional_observed_at: string | null;
  recovered_commissions?: number | null;
  recovered_tips?: number | null;
  presentismo_adjustment?: number | null;
  presentismo_items?: Array<{ date: string; status: string; late_minutes?: number | null; discount_amount_applied: number }> | null;
  advance_balance_carried?: number | null;
};

export function useProfSettlementRuns(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-settlement-runs", businessId, empId],
    queryFn: async (): Promise<SettlementRun[]> => {
      const { data, error } = await supabase
        .from("settlement_runs" as any)
        .select(
          "id,run_number,professional_name,cutoff_date,period_start,period_start_at,previous_settlement_run_id,previous_balance,new_commissions,new_tips,adjustments,deductions,adjustment_items,deduction_items,adjustment_movement_number,deduction_movement_number,advances,advance_balance_carried,recovered_commissions,recovered_tips,presentismo_adjustment,presentismo_items,total_to_settle,amount_paid,service_count,status,prepared_by_name,prepared_at,professional_confirmed_at,professional_observation,professional_observed_at",
        )
        .eq("business_id", businessId!)
        .eq("professional_id", empId!)
        .order("cutoff_date", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as SettlementRun[];
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-settlement-runs-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "settlement_runs", filter: `professional_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-settlement-runs", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

export function useProfSettlementRunPayments(businessId: string | null, empId: string | null) {
  return useQuery({
    queryKey: ["prof-settlement-run-payments", businessId, empId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settlement_payments" as any)
        .select(
          "id,settlement_run_id,amount,payment_method,note,balance_before,balance_after,paid_by_name,paid_at,movement_number",
        )
        .eq("business_id", businessId!)
        .eq("professional_id", empId!)
        .order("paid_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{
        id: string;
        settlement_run_id: string;
        amount: number;
        payment_method: string | null;
        note: string | null;
        balance_before: number;
        balance_after: number;
        paid_by_name: string;
        paid_at: string;
        movement_number: number | null;
      }>;
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });
}

export type ProfAdvance = {
  id: string;
  amount: number;
  payment_method: string | null;
  note: string | null;
  advanced_at: string;
  // Ver 20261028170000_professional_advances_display_date.sql — null/
  // ausente = mostrar advanced_at, como siempre. Nunca reemplaza
  // advanced_at para el período de liquidación (isWithinCutoff lo sigue
  // leyendo directo, nunca a través de este campo).
  display_date?: string | null;
  registered_by_name: string;
  movement_number: number | null;
  settlement_run_id: string | null;
  // Origen del adelanto: 'caja' | 'externo' | null (anterior al origen, sin reclasificar).
  funds_source?: string | null;
};

export function useProfAdvances(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-advances", businessId, empId],
    queryFn: async (): Promise<ProfAdvance[]> => {
      const { data, error } = await supabase
        .from("professional_advances" as any)
        .select("*") // incluye funds_source; con select * no falla si la columna todavía no existe
        .eq("business_id", businessId!)
        .eq("professional_id", empId!)
        .order("advanced_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as ProfAdvance[];
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-advances-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "professional_advances", filter: `professional_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-advances", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

// attendance_confirmations de UN profesional — mismo patrón exacto que
// useProfAdvances (query + realtime), para que Panel del profesional >
// Movimientos muestre presentismo con la MISMA fuente y fórmula que Caja >
// Liquidaciones (computeLiquidacionSummary/buildHistorialMovimientos en
// historial-movimientos.ts), nunca una reimplementada acá.
export type ProfPresentismo = {
  id: string;
  employee_id: string;
  date: string;
  status: "a_tiempo" | "tarde" | "ausente";
  expected_start_at: string | null;
  effective_clock_in_at: string | null;
  late_minutes: number;
  discount_amount_applied: number;
  penalty_overridden: boolean;
  confirmed_by_name: string;
  confirmed_at: string;
  settlement_run_id: string | null;
};

export function useProfPresentismo(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-presentismo", businessId, empId],
    queryFn: async (): Promise<ProfPresentismo[]> => {
      const { data, error } = await supabase
        .from("attendance_confirmations" as any)
        .select(
          "id,employee_id,date,status,expected_start_at,effective_clock_in_at,late_minutes,discount_amount_applied,penalty_overridden,confirmed_by_name,confirmed_at,settlement_run_id",
        )
        .eq("business_id", businessId!)
        .eq("employee_id", empId!)
        .order("date", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as ProfPresentismo[];
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-presentismo-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attendance_confirmations", filter: `employee_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-presentismo", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

// commission_records/tip_records de UN profesional, sin filtrar por
// settlement_run_id ni rango de fechas — misma fuente cruda que allCommissions/
// allTips en Caja > Liquidaciones (ahí se cargan para TODO el negocio de
// una, acá solo para el profesional elegido). Alimentan
// computeLiquidacionSummary (historial-movimientos.ts) para que Panel del
// profesional > Movimientos muestre "Comisiones generadas"/"Adelantos"/
// "Total a pagar" con la MISMA fórmula, nunca una reimplementada acá.
export type ProfLiquidacionPendingRow = {
  professional_id: string;
  settlement_run_id: string | null;
  pending_amount: number;
  created_at: string;
  sale_id?: string | null;
  payment_status?: string | null;
};

// withOperativeDates (historial-movimientos.ts) necesita la fecha real del
// payment por sale_id — un solo fetch extra acá en vez de que cada
// consumidor de commission_records/tip_records tenga que acordarse de
// hacerlo. Sin esto, computeLiquidacionSummary seguía comparando contra
// commission_records.created_at (congelado al cobrar, nunca se corrige)
// — ver mismo comentario en historial-movimientos.ts.
export async function resolveOperativeDates<
  T extends { sale_id?: string | null; created_at: string; payment_status?: string | null },
>(rows: T[]): Promise<T[]> {
  const saleIds = Array.from(new Set(rows.map((r) => r.sale_id).filter(Boolean))) as string[];
  if (saleIds.length === 0) return rows;
  // status además de created_at: computeLiquidacionSummary (historial-
  // movimientos.ts) lo necesita para excluir ventas pendientes/parciales
  // de "nuevo disponible" — su plata real sale de commission_collection_events/
  // tip_collection_events, nunca de pending_amount crudo (ver
  // sumNewPending/sumRecovered).
  const { data, error } = await leerPorIds(saleIds, (tanda) =>
    supabase
      .from("payments" as any)
      .select("id,created_at,status")
      .in("id", tanda),
  );
  if (error) throw new Error(error.message);
  const infoBySaleId = Object.fromEntries(
    (data ?? []).map((p: any) => [p.id, { created_at: p.created_at as string | null, status: p.status as string | null }]),
  );
  return withOperativeDates(rows, infoBySaleId);
}

// "Venta anulada" (ver 20261026020000_void_adjustment_settlement_tracking.sql)
// — commission_adjustment_queue + sus joins resueltos a mano: payments
// (datos de la venta), commission_records (% y la liquidación ORIGINAL
// donde se pagó), settlement_runs (número de esa liquidación y de la que
// compensó, si ya compensó), payment_authorization_log (motivo/quién
// anuló/quién autorizó, vía authorization_log_id), employees (nombre del
// profesional). Varios fetches simples + merge en JS en vez de un select
// anidado de PostgREST — commission_adjustment_queue no tiene una FK
// directa a la liquidación ORIGINAL (sale indirectamente de
// commission_records.settlement_run_id, dos saltos), así que un embed
// anidado no alcanza en un solo viaje. Mismo criterio que
// resolveOperativeDates, arriba. Compartida por Caja > Liquidaciones
// (sin professionalId, trae las de todo el negocio) y por Panel del
// profesional (useProfVentasAnuladas, abajo, con professionalId).
export async function fetchVentasAnuladas(
  businessId: string,
  professionalId?: string | null,
): Promise<HistorialVentaAnuladaRow[]> {
  let query = supabase
    .from("commission_adjustment_queue" as any)
    .select(
      "id,sale_id,professional_id,commission_amount,reason,created_at,applied_settlement_run_id,authorization_log_id,kind,concepto,origen",
    )
    .eq("business_id", businessId);
  if (professionalId) query = query.eq("professional_id", professionalId);
  const { data: queueData, error: queueError } = await query;
  if (queueError) throw new Error(queueError.message);
  const rows = (queueData ?? []) as any[];
  if (rows.length === 0) return [];

  const saleIds = Array.from(new Set(rows.map((r) => r.sale_id).filter(Boolean)));
  const profIds = Array.from(new Set(rows.map((r) => r.professional_id).filter(Boolean)));
  const logIds = Array.from(new Set(rows.map((r) => r.authorization_log_id).filter(Boolean)));

  const [salesRes, commissionsRes, employeesRes, logsRes] = await Promise.all([
    saleIds.length
      ? supabase
          .from("payments" as any)
          .select("id,created_at,client_name,service_name,total,amount,method,payment_method")
          .in("id", saleIds)
      : Promise.resolve({ data: [] as any[], error: null }),
    saleIds.length
      ? supabase.from("commission_records" as any).select("sale_id,commission_pct,settlement_run_id").in("sale_id", saleIds)
      : Promise.resolve({ data: [] as any[], error: null }),
    profIds.length
      ? supabase.from("employees" as any).select("id,full_name").in("id", profIds)
      : Promise.resolve({ data: [] as any[], error: null }),
    logIds.length
      ? supabase
          .from("payment_authorization_log" as any)
          .select("id,reason,performed_by_name,authorized_by_name,action_type")
          .in("id", logIds)
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);
  if (salesRes.error) throw new Error(salesRes.error.message);
  if (commissionsRes.error) throw new Error(commissionsRes.error.message);
  if (employeesRes.error) throw new Error(employeesRes.error.message);
  if (logsRes.error) throw new Error(logsRes.error.message);

  const originalRunIds = Array.from(
    new Set((commissionsRes.data ?? []).map((c: any) => c.settlement_run_id).filter(Boolean)),
  );
  const appliedRunIds = Array.from(new Set(rows.map((r) => r.applied_settlement_run_id).filter(Boolean)));
  const allRunIds = Array.from(new Set([...originalRunIds, ...appliedRunIds]));
  const runsRes = allRunIds.length
    ? await supabase.from("settlement_runs" as any).select("id,run_number,prepared_at").in("id", allRunIds)
    : { data: [] as any[], error: null };
  if (runsRes.error) throw new Error(runsRes.error.message);

  const saleById = Object.fromEntries((salesRes.data ?? []).map((p: any) => [p.id, p]));
  const commissionBySaleId = Object.fromEntries((commissionsRes.data ?? []).map((c: any) => [c.sale_id, c]));
  const employeeById = Object.fromEntries((employeesRes.data ?? []).map((e: any) => [e.id, e]));
  const logById = Object.fromEntries((logsRes.data ?? []).map((l: any) => [l.id, l]));
  const runById = Object.fromEntries((runsRes.data ?? []).map((r: any) => [r.id, r]));

  return rows.map((r): HistorialVentaAnuladaRow => {
    const sale = saleById[r.sale_id] ?? {};
    const commission = commissionBySaleId[r.sale_id] ?? {};
    // log: null para filas viejas sin authorization_log_id (de antes de
    // 20261026020000) — ahí cae al reason ya compuesto en la propia cola
    // ("Venta anulada (ya liquidada) — <motivo>"), sin quién anuló/autorizó
    // por separado (esa info no quedaba linkeada todavía).
    const log = r.authorization_log_id ? logById[r.authorization_log_id] : undefined;
    const originalRun = commission.settlement_run_id ? runById[commission.settlement_run_id] : undefined;
    const appliedRun = r.applied_settlement_run_id ? runById[r.applied_settlement_run_id] : undefined;
    return {
      id: r.id,
      saleId: r.sale_id,
      saleCreatedAt: sale.created_at ?? null,
      clientName: sale.client_name ?? null,
      serviceName: sale.service_name ?? null,
      saleTotal: Number(sale.total ?? sale.amount ?? 0),
      method: sale.method ?? sale.payment_method ?? null,
      commissionPct: commission.commission_pct != null ? Number(commission.commission_pct) : null,
      commissionAmount: Number(r.commission_amount ?? 0),
      kind: r.kind === "credito" ? "credito" : "deduccion",
      concepto: r.concepto === "propina" ? "propina" : "comision",
      origen: r.origen === "correccion" ? "correccion" : r.origen === "anulacion" ? "anulacion" : null,
      accion: log?.action_type === "void" || log?.action_type === "restoration" || log?.action_type === "correction" ? log.action_type : null,
      reason: log?.reason ?? r.reason ?? null,
      performedByName: log?.performed_by_name ?? null,
      authorizedByName: log?.authorized_by_name ?? null,
      voidedAt: r.created_at,
      professionalId: r.professional_id,
      professionalName: employeeById[r.professional_id]?.full_name ?? null,
      originalSettlementRunNumber: originalRun?.run_number ?? null,
      appliedSettlementRunId: r.applied_settlement_run_id ?? null,
      appliedSettlementRunNumber: appliedRun?.run_number ?? null,
      appliedAt: appliedRun?.prepared_at ?? null,
    };
  });
}

// Panel del profesional > Movimientos — mismo patrón que useProfAdvances
// (arriba): react-query + canal realtime propio de commission_adjustment_queue,
// invalidando el query en cualquier cambio (insert al anular, update al
// compensar/restablecer).
export function useProfVentasAnuladas(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-ventas-anuladas", businessId, empId],
    queryFn: () => fetchVentasAnuladas(businessId!, empId),
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-ventas-anuladas-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "commission_adjustment_queue", filter: `professional_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-ventas-anuladas", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

export function useProfCommissionRecords(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-commission-records", businessId, empId],
    queryFn: async (): Promise<ProfLiquidacionPendingRow[]> => {
      const { data, error } = await leerTodo(() =>
        supabase
          .from("commission_records" as any)
          .select("professional_id,settlement_run_id,pending_amount,created_at,sale_id")
          .eq("business_id", businessId!)
          .eq("professional_id", empId!)
          .order("id"),
      );
      if (error) throw new Error(error.message);
      return resolveOperativeDates((data ?? []) as ProfLiquidacionPendingRow[]);
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-commission-records-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "commission_records", filter: `professional_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-commission-records", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

export function useProfTipRecords(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-tip-records", businessId, empId],
    queryFn: async (): Promise<ProfLiquidacionPendingRow[]> => {
      // Igual que allTips en Caja: tabla opcional (migración de propinas
      // puede no haber corrido todavía) — un error acá no debe tirar abajo
      // el resto del resumen, solo deja las propinas en 0.
      try {
        const { data, error } = await leerTodo(() =>
          supabase
            .from("tip_records" as any)
            .select("professional_id,settlement_run_id,pending_amount,created_at,sale_id")
            .eq("business_id", businessId!)
            .eq("professional_id", empId!)
            .order("id"),
        );
        if (error) throw error;
        return await resolveOperativeDates((data ?? []) as ProfLiquidacionPendingRow[]);
      } catch {
        return [];
      }
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-tip-records-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tip_records", filter: `professional_id=eq.${empId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-tip-records", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

// Eventos de cobro de comisión/propina de pendientes — commission_records/
// tip_records de este profesional (ver useProfCommissionRecords/
// useProfTipRecords arriba) NUNCA alcanzan por sí solos para una venta que
// nació pendiente/parcial: su pending_amount incluye plata todavía no
// cobrada. Lo realmente disponible de esas ventas vive acá, un renglón por
// cobro real (ver 20261023010000_pending_payments_schema.sql) — mismos
// `commissionEvents`/`tipEvents` que computeLiquidacionSummary necesita
// para no repetir el bug de Daniel (24/10/2026) en Panel del profesional.
// `!inner` + filtro por professional_id embebido: estas tablas no tienen
// professional_id propio, solo llegan a él vía commission_record_id/
// tip_record_id.
export function useProfCommissionEvents(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-commission-events", businessId, empId],
    queryFn: async (): Promise<LiquidacionRecoveredRow[]> => {
      const { data, error } = await supabase
        .from("commission_collection_events" as any)
        .select("amount,collected_at,settlement_run_id,commission_records!inner(professional_id)")
        .eq("business_id", businessId!)
        .eq("commission_records.professional_id", empId!);
      if (error) throw new Error(error.message);
      return (data ?? []).map((r: any) => ({
        professional_id: empId!,
        settlement_run_id: r.settlement_run_id,
        amount: Number(r.amount ?? 0),
        collected_at: r.collected_at,
      }));
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-commission-events-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "commission_collection_events", filter: `business_id=eq.${businessId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-commission-events", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

export function useProfTipEvents(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["prof-tip-events", businessId, empId],
    queryFn: async (): Promise<LiquidacionRecoveredRow[]> => {
      try {
        const { data, error } = await supabase
          .from("tip_collection_events" as any)
          .select("amount,collected_at,settlement_run_id,tip_records!inner(professional_id)")
          .eq("business_id", businessId!)
          .eq("tip_records.professional_id", empId!);
        if (error) throw error;
        return (data ?? []).map((r: any) => ({
          professional_id: empId!,
          settlement_run_id: r.settlement_run_id,
          amount: Number(r.amount ?? 0),
          collected_at: r.collected_at,
        }));
      } catch {
        return [];
      }
    },
    enabled: !!businessId && !!empId,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (!businessId || !empId) return;
    const channel = supabase
      .channel(`prof-tip-events-${empId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tip_collection_events", filter: `business_id=eq.${businessId}` },
        () => qc.invalidateQueries({ queryKey: ["prof-tip-events", businessId, empId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, empId, qc]);

  return query;
}

// Servicios incluidos en una liquidación puntual (para "Ver servicios
// incluidos" dentro de Mis liquidaciones y para "Servicios incluidos" del
// detalle de Historial en Caja).
//
// Ya NO hace join en vivo a payments — commission_records guarda su propia
// fotografía (snapshot_*) tomada por prepare_settlement_run en el momento
// exacto en que bloqueó cada fila dentro de este run, así que el
// comprobante queda fijo para siempre aunque después se edite o borre el
// cliente/servicio/precio original. `sale` se arma igual que antes (mismo
// shape) para no tener que tocar los componentes que ya lo consumen.
export async function fetchSettlementRunServices(settlementRunId: string) {
  const { data: commissionRows, error } = await supabase
    .from("commission_records" as any)
    .select(
      "id,professional_id,amount,pending_amount,commission_pct,sale_date,created_at,sale_id,snapshot_client_name,snapshot_service_name,snapshot_sale_total,snapshot_payment_method",
    )
    .eq("settlement_run_id", settlementRunId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (commissionRows ?? []).map((c: any) => ({
    ...c,
    sale: {
      client_name: c.snapshot_client_name,
      service_name: c.snapshot_service_name,
      total: c.snapshot_sale_total,
      amount: c.snapshot_sale_total,
      method: c.snapshot_payment_method,
      payment_method: c.snapshot_payment_method,
    },
  }));
}

// Ventas incluidas en una liquidación — fuente NUEVA (settlement_run_sales,
// ver 20261010010000_settlement_run_sales_snapshot.sql), solo existe para
// liquidaciones preparadas desde esa migración en adelante. A diferencia de
// fetchSettlementRunServices (arriba, basado en commission_records —
// liquidaciones viejas, 4 campos), esta trae TODA venta de ese profesional
// en el período (con o sin comisión) y el detalle crudo completo
// (discount/original_amount/promotion_id/promotion_name/tip_amount) para
// que <VentaRow> (unified-row.tsx) muestre tachado/promo/propina exactos,
// igual que una venta pendiente en vivo — mismo componente, mismo shape de
// `sale`, cero lógica nueva de presentación.
export async function fetchSettlementRunSales(settlementRunId: string) {
  const { data, error } = await supabase
    .from("settlement_run_sales" as any)
    .select(
      "id,sale_id,professional_id,occurred_at,client_name,service_name,total,method,discount,original_amount,promotion_id,promotion_name,tip_amount,commission_amount,observations",
    )
    .eq("settlement_run_id", settlementRunId)
    .order("occurred_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as any[];
  // settlement_run_sales es un snapshot (ver comentario arriba) y nunca
  // guardó los items crudos del carrito — se recuperan acá con un solo
  // query extra a payments por sale_id, para que VentaRow pueda filtrar el
  // concepto (productos sin comisión activa) igual que en Movimientos, sin
  // duplicar esa lógica para Historial.
  const saleIds = rows.map((r) => r.sale_id).filter(Boolean);
  let itemsBySaleId: Record<string, any> = {};
  if (saleIds.length > 0) {
    const { data: pays } = await supabase
      .from("payments" as any)
      .select("id,items,status,collected_amount")
      .in("id", saleIds);
    itemsBySaleId = Object.fromEntries((pays ?? []).map((p: any) => [p.id, p]));
  }
  return rows.map((row) => ({
    id: row.id,
    sale_id: row.sale_id as string | null,
    professional_id: row.professional_id,
    created_at: row.occurred_at,
    amount: row.commission_amount,
    sale: {
      client_name: row.client_name,
      service_name: row.service_name,
      total: row.total,
      method: row.method,
      payment_method: row.method,
      discount: row.discount,
      original_amount: row.original_amount,
      promotion_id: row.promotion_id,
      promotion_name: row.promotion_name,
      tip_amount: row.tip_amount,
      observations: row.observations,
      items: itemsBySaleId[row.sale_id]?.items ?? null,
      status: itemsBySaleId[row.sale_id]?.status ?? null,
      collected_amount: itemsBySaleId[row.sale_id]?.collected_amount ?? null,
    },
  }));
}

// Match tolerante (trim + lowercase) entre payments.service_name (texto
// congelado al momento de la venta) y price_catalog.name (puede haberse
// re-tipeado con otra capitalización/espacios desde entonces) — usado solo
// para el fallback visual de "precio de lista" cuando una venta no tiene
// original_amount guardado (ver fetchPendingVentasForProfessional).
function normalizeServiceName(name: unknown): string {
  return String(name ?? "").trim().toLowerCase();
}

// Ventas con comisión TODAVÍA NO liquidada (settlement_run_id null) de un
// profesional — misma fuente/criterio exacto que usa Caja > Liquidaciones
// (antes vivía solo ahí, duplicada en espíritu en Panel del profesional >
// Movimientos con su propio criterio vía useProfSalesEnriched). Una vez que
// una venta entra en una liquidación deja de aparecer acá — pasa a vivir
// dentro del detalle de esa liquidación (ver fetchSettlementRunServices).
// Devuelve filas listas para <VentaRow c={...} /> (unified-row.tsx): cada
// una trae `sale` con los campos crudos de `payments` + `listPriceFallback`
// (precio de lista actual del catálogo, solo como aproximación visual para
// ventas viejas sin original_amount).
export async function fetchPendingVentasForProfessional(businessId: string, professionalId: string) {
  const [
    { data: commissionRows, error },
    { data: tipRows, error: tipError },
    { data: commissionEventRows, error: ceError },
    { data: tipEventRows, error: teError },
  ] = await Promise.all([
    supabase
      .from("commission_records" as any)
      .select("id,professional_id,amount,pending_amount,commission_pct,sale_date,created_at,sale_id")
      .eq("business_id", businessId)
      .eq("professional_id", professionalId)
      .is("settlement_run_id", null)
      // pending_amount > 0: una comisión ya cancelada (ej. por el trigger
      // de anulación/reembolso, ver 20261019030000) tiene settlement_run_id
      // null pero nada pendiente — nunca debe aparecer como "venta
      // pendiente".
      .gt("pending_amount", 0)
      .order("created_at", { ascending: false }),
    // Ventas con propina pendiente del mismo profesional — ver
    // mergePendingSaleIds (historial-movimientos.ts): una venta con
    // comisión $0 (producto/servicio sin comisión activa) nunca generó fila
    // en commission_records, así que sin esto quedaba invisible acá aunque
    // su propina sí sumara bien en el total de Liquidaciones.
    supabase
      .from("tip_records" as any)
      .select("id,professional_id,amount,pending_amount,sale_date,created_at,sale_id")
      .eq("business_id", businessId)
      .eq("professional_id", professionalId)
      .is("settlement_run_id", null)
      .gt("pending_amount", 0),
    // Eventos de cobro de pendientes sin liquidar — ver el mismo fix en
    // openDetail (cash-register.tsx) y computeLiquidacionSummary
    // (historial-movimientos.ts): el pending_amount de una venta
    // pendiente/parcial incluye plata TODAVÍA NO cobrada, nunca debe
    // listarse como "venta pendiente de liquidar" con ese monto — lo
    // realmente disponible de esas ventas sale de acá, un renglón por
    // cobro real.
    supabase
      .from("commission_collection_events" as any)
      .select(
        "id,commission_record_id,amount,collected_at,commission_records!inner(professional_id,sale_id,commission_pct)",
      )
      .eq("business_id", businessId)
      .is("settlement_run_id", null)
      .eq("commission_records.professional_id", professionalId),
    supabase
      .from("tip_collection_events" as any)
      .select("id,tip_record_id,amount,collected_at,tip_records!inner(professional_id,sale_id)")
      .eq("business_id", businessId)
      .is("settlement_run_id", null)
      .eq("tip_records.professional_id", professionalId),
  ]);
  if (error) throw new Error(error.message);
  if (tipError) throw new Error(tipError.message);
  if (ceError) throw new Error(ceError.message);
  if (teError) throw new Error(teError.message);

  const saleIdsForStatus = Array.from(
    new Set([
      ...(commissionRows ?? []).map((c: any) => c.sale_id),
      ...(tipRows ?? []).map((t: any) => t.sale_id),
      ...((commissionEventRows ?? []) as any[]).map((e) => e.commission_records?.sale_id),
      ...((tipEventRows ?? []) as any[]).map((e) => e.tip_records?.sale_id),
    ]),
  ).filter(Boolean);
  let paymentsById: Record<string, any> = {};
  if (saleIdsForStatus.length > 0) {
    const { data: pays, error: payError } = await supabase
      .from("payments" as any)
      .select(
        "id,client_name,service_name,total,amount,method,payment_method,created_at,discount,original_amount,promotion_id,promotion_name,tip_amount,items,notes,observations,status,collected_amount,adjustment_of_payment_id",
      )
      .in("id", saleIdsForStatus);
    if (payError) throw new Error(payError.message);
    paymentsById = Object.fromEntries((pays ?? []).map((p: any) => [p.id, p]));
  }

  // Ventas pendientes/parciales nunca entran con su pending_amount crudo —
  // lo que sí está disponible de esas ventas entra como fila sintética por
  // cada evento de cobro, más abajo. Una venta ya cobrada del todo por el
  // flujo de pendientes vuelve a pending_amount=0 (status='cobrado' en ese
  // punto), así que ni siquiera pasa el .gt("pending_amount", 0) de arriba.
  const normalCommissionRows = (commissionRows ?? []).filter((c: any) => {
    const st = paymentsById[c.sale_id]?.status;
    return st !== "pendiente" && st !== "parcial";
  });
  const normalTipRows = (tipRows ?? []).filter((t: any) => {
    const st = paymentsById[t.sale_id]?.status;
    return st !== "pendiente" && st !== "parcial";
  });
  const syntheticCommissionRows = ((commissionEventRows ?? []) as any[]).map((e) => ({
    id: `recovered-commission-${e.id}`,
    professional_id: professionalId,
    amount: Number(e.amount ?? 0),
    pending_amount: Number(e.amount ?? 0),
    commission_pct: e.commission_records?.commission_pct ?? null,
    sale_date: e.collected_at,
    created_at: e.collected_at,
    sale_id: e.commission_records?.sale_id,
    __recovered: true,
  }));
  const syntheticTipRows = ((tipEventRows ?? []) as any[]).map((e) => ({
    id: `recovered-tip-${e.id}`,
    professional_id: professionalId,
    amount: Number(e.amount ?? 0),
    pending_amount: Number(e.amount ?? 0),
    commission_pct: null,
    sale_date: e.collected_at,
    created_at: e.collected_at,
    sale_id: e.tip_records?.sale_id,
    __recovered: true,
  }));

  // Mismo orden que antes (más reciente primero) — el merge junta primero
  // comisiones (ya vienen ordenadas) y después las filas sintéticas de
  // propina-sin-comisión (sin orden propio), así que hay que reordenar el
  // resultado completo. Las filas recuperadas (un renglón por cobro real)
  // se agregan DESPUÉS del merge: a diferencia de mergePendingSaleIds (que
  // deduplica por sale_id, pensado para "comisión + propina de la misma
  // venta"), una venta puede tener varios cobros reales distintos — nunca
  // deben deduplicarse entre sí.
  const mergedRows: PendingSaleRow[] = [
    ...mergePendingSaleIds(
      normalCommissionRows as PendingSaleRow[],
      normalTipRows.map((t: any) => ({ ...t, commission_pct: null, __soloPropina: true })) as PendingSaleRow[],
    ),
    ...(syntheticCommissionRows as unknown as PendingSaleRow[]),
    ...(syntheticTipRows as unknown as PendingSaleRow[]),
  ].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

  // Fallback SOLO visual de "precio de lista" para ventas viejas que no
  // guardaron original_amount — precio ACTUAL del catálogo, por id de ítem
  // y, si no matchea, por nombre normalizado (ver normalizeServiceName).
  const salesNeedingFallback = Object.values(paymentsById).filter(
    (p: any) => !(Number(p?.original_amount ?? 0) > 0),
  );
  const missingListPriceItemIds = Array.from(
    new Set(
      salesNeedingFallback
        .flatMap((p: any) => (Array.isArray(p?.items) ? p.items : []))
        .map((i: any) => i?.id)
        .filter((id: any) => typeof id === "string" && UUID_RE.test(id)),
    ),
  );
  let catalogPriceById: Record<string, number> = {};
  if (missingListPriceItemIds.length > 0) {
    const { data: catalogRows, error: catalogError } = await supabase
      .from("price_catalog" as any)
      .select("id,price")
      .in("id", missingListPriceItemIds);
    // Solo visual: si falla, la venta se muestra igual sin precio de lista.
    if (!catalogError) catalogPriceById = Object.fromEntries((catalogRows ?? []).map((r: any) => [r.id, Number(r.price ?? 0)]));
  }
  let catalogPriceByName: Record<string, number> = {};
  if (salesNeedingFallback.length > 0) {
    const { data: catalogByName, error: catalogByNameError } = await supabase
      .from("price_catalog" as any)
      .select("name,price")
      .eq("business_id", businessId);
    if (catalogByNameError) throw new Error(catalogByNameError.message);
    catalogPriceByName = Object.fromEntries(
      (catalogByName ?? []).map((r: any) => [normalizeServiceName(r.name), Number(r.price ?? 0)]),
    );
  }

  return mergedRows.map((c) => {
    const sale = paymentsById[c.sale_id] ?? null;
    let listPriceFallback: number | null = null;
    if (sale && !(Number(sale.original_amount ?? 0) > 0)) {
      if (Array.isArray(sale.items) && sale.items.length > 0) {
        const sum = sale.items.reduce((s: number, i: any) => {
          const unitPrice = catalogPriceById[i?.id] ?? null;
          if (unitPrice == null) return s;
          return s + unitPrice * Number(i?.qty ?? 1);
        }, 0);
        if (sum > 0) listPriceFallback = sum;
      }
      if (listPriceFallback == null) {
        const byName = catalogPriceByName[normalizeServiceName(sale.service_name)] ?? null;
        if (byName != null && byName > 0) listPriceFallback = byName;
      }
    }
    return { ...c, sale, listPriceFallback };
  });
}

export function useConfirmSettlementRun(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (settlementRunId: string) => {
      const { error } = await supabase.rpc("confirm_settlement_run" as any, {
        p_settlement_run_id: settlementRunId,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["prof-settlement-runs", businessId, empId] });
    },
  });
}

export function useObserveSettlementRun(businessId: string | null, empId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { settlementRunId: string; observation: string }) => {
      const { error } = await supabase.rpc("observe_settlement_run" as any, {
        p_settlement_run_id: input.settlementRunId,
        p_observation: input.observation,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["prof-settlement-runs", businessId, empId] });
    },
  });
}

// Servicios de una liquidación ya hecha: los que de verdad entraron y, aparte, las demás ventas del
// período (sin comisión, sin cobrar o anuladas) con su motivo.
export async function fetchServiciosLiquidados(settlementRunId: string) {
  let ventas: any[] = [];
  try {
    ventas = await fetchSettlementRunSales(settlementRunId);
  } catch {
    // settlement_run_sales puede no existir todavía: cae al listado por comisiones.
    ventas = [];
  }
  if (ventas.length === 0) {
    const filas = await fetchSettlementRunServices(settlementRunId);
    // El saldo pendiente de estas filas ya está en cero: se muestra la comisión de la venta.
    const incluidas = filas.filter((f: any) => Number(f.amount ?? 0) > 0).reverse().map(({ pending_amount: _, ...f }: any) => f);
    return { incluidas: incluidas as any[], otras: [] as Array<{ fila: any; motivo: string }> };
  }
  const [comisiones, propinas, eventos, eventosPropina] = await Promise.all([
    supabase.from("commission_records" as any).select("sale_id,amount,status").eq("settlement_run_id", settlementRunId),
    supabase.from("tip_records" as any).select("sale_id,amount,status").eq("settlement_run_id", settlementRunId),
    supabase
      .from("commission_collection_events" as any)
      .select("id,amount,collected_at,commission_records!inner(sale_id)")
      .eq("settlement_run_id", settlementRunId),
    supabase
      .from("tip_collection_events" as any)
      .select("id,amount,collected_at,tip_records!inner(sale_id)")
      .eq("settlement_run_id", settlementRunId),
  ]);
  for (const r of [comisiones, propinas, eventos, eventosPropina]) if (r.error) throw new Error(r.error.message);
  const cobros = [
    ...((eventos.data ?? []) as any[]).map((e) => ({ id: `c-${e.id}`, sale_id: e.commission_records?.sale_id ?? null, amount: e.amount, collected_at: e.collected_at })),
    ...((eventosPropina.data ?? []) as any[]).map((e) => ({ id: `p-${e.id}`, sale_id: e.tip_records?.sale_id ?? null, amount: e.amount, collected_at: e.collected_at })),
  ];
  // Un cobro puede ser de una venta anterior al período: se trae aparte.
  const conocidas = new Set(ventas.map((v) => String(v.sale_id)));
  const faltan = Array.from(new Set(cobros.map((c) => String(c.sale_id)).filter((id) => !conocidas.has(id))));
  let anteriores: any[] = [];
  if (faltan.length > 0) {
    const { data, error } = await supabase
      .from("payments" as any)
      .select("id,client_name,service_name,total,amount,method,payment_method,created_at,discount,original_amount,promotion_id,promotion_name,tip_amount,items,observations,status,collected_amount,adjustment_of_payment_id")
      .in("id", faltan);
    if (error) throw new Error(error.message);
    anteriores = (data ?? []) as any[];
  }
  const resultado = clasificarServiciosLiquidados({
    ventas,
    comisiones: (comisiones.data ?? []) as any[],
    propinas: (propinas.data ?? []) as any[],
    cobros,
  });
  const professionalId = ventas[0]?.professional_id ?? null;
  return {
    otras: resultado.otras,
    incluidas: resultado.incluidas.map((f) => ({
      ...f,
      professional_id: f.professional_id ?? professionalId,
      sale: f.sale ?? anteriores.find((p) => p.id === f.sale_id) ?? null,
    })),
  };
}


// Señas retenidas por inasistencia cuya parte del profesional todavía no se liquidó: entran a su
// liquidación como «Seña retenida» (ver prepare_settlement_run, migración 20261211210000).
export type SenaRetenidaPendiente = {
  id: string;
  professional_id: string;
  amount: number;
  decided_at: string;
  client_name: string | null;
  service_name: string | null;
};

export async function fetchSenasRetenidasPendientes(businessId: string, professionalId?: string | null): Promise<SenaRetenidaPendiente[]> {
  let query = supabase
    .from("appointment_deposits" as any)
    .select("id,retained_prof_amount,decided_at,appointments!inner(employee_id,client_name,service_name)")
    .eq("business_id", businessId)
    .eq("status", "retained")
    .gt("retained_prof_amount", 0)
    .is("prof_share_paid_at", null)
    .is("prof_share_settlement_run_id", null);
  if (professionalId) query = query.eq("appointments.employee_id", professionalId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[])
    .map((r) => {
      const a = Array.isArray(r.appointments) ? r.appointments[0] : r.appointments;
      return {
        id: String(r.id),
        professional_id: String(a?.employee_id ?? ""),
        amount: Number(r.retained_prof_amount ?? 0),
        decided_at: String(r.decided_at ?? ""),
        client_name: a?.client_name ?? null,
        service_name: a?.service_name ?? null,
      };
    })
    .filter((r) => r.professional_id && r.amount > 0);
}

export function useSenasRetenidasPendientes(businessId: string | null, professionalId?: string | null) {
  const query = useQuery({
    queryKey: ["senas-retenidas-pendientes", businessId, professionalId ?? "todos"],
    queryFn: () => fetchSenasRetenidasPendientes(businessId!, professionalId),
    enabled: !!businessId,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
  return query.data ?? [];
}
