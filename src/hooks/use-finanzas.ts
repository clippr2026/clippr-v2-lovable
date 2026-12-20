import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import {
  calcularFinanzas,
  construirMovimientos,
  gastosFijosMensuales,
  gastosFijosPendientes,
  RESERVA_MESES_DEFECTO,
  type FinanzasCalculo,
  type GastoFijoDef,
  type JornadaRow,
  type LibroRow,
  type Movimiento,
  type SalidaRow,
} from "@/lib/finanzas";

const rpc = (name: string, args: Record<string, unknown>) => (supabase as any).rpc(name, args);
const tabla = (name: string) => (supabase as any).from(name);

/** ¿Esta persona puede ver Finanzas? La respuesta la da la base de datos (propietario o socio), no la pantalla. */
const accesoCache = new Map<string, boolean>();

export function useFinanzasAcceso(businessId: string | null) {
  const [acceso, setAcceso] = React.useState<boolean | null>(() => (businessId ? (accesoCache.get(businessId) ?? null) : null));
  React.useEffect(() => {
    let vivo = true;
    if (!businessId) {
      setAcceso(null);
      return;
    }
    setAcceso(accesoCache.get(businessId) ?? null);
    rpc("finanzas_can_access", { p_business: businessId }).then(({ data, error }: any) => {
      const r = error ? false : data === true;
      accesoCache.set(businessId, r);
      if (vivo) setAcceso(r);
    });
    return () => {
      vivo = false;
    };
  }, [businessId]);
  return acceso;
}

export type Socio = {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  role: "owner" | "socio";
  share_pct: number;
  monthly_limit: number | null;
  notify_withdrawals: boolean;
};

export type PagoGastoFijo = {
  id: string;
  def_id: string | null;
  name: string;
  amount: number;
  due_date: string | null;
  payment_method: string;
  origin: "caja" | "fondos";
  note: string | null;
  paid_by: string | null;
  paid_at: string;
};

export type GastoPendiente = { id: string; name: string; amount: number; due_date: string };

export type FinanzasDatos = {
  branchId: string | null;
  loading: boolean;
  error: string | null;
  configurado: boolean;
  startDate: string | null;
  reserveAmount: number;
  reserveMeses: number;
  socios: Socio[];
  defs: GastoFijoDef[];
  pagos: PagoGastoFijo[];
  otrosPendientes: GastoPendiente[];
  gastosFijosMes: number | null;
  gastosFijosOrigen: "cargados" | "historial" | null;
  comisionesPendientes: number;
  fijosPendientes: GastoFijoDef[];
  calculo: FinanzasCalculo;
  movimientos: Movimiento[];
  libro: LibroRow[];
  refresh: () => Promise<void>;
};

async function comisionesPendientes(businessId: string, profesionales: string[] | null): Promise<number> {
  const sinFiltrar = async (tabla_: string) => {
    let q = tabla(tabla_)
      .select("sale_id,pending_amount,professional_id")
      .eq("business_id", businessId);
    if (profesionales) q = q.in("professional_id", profesionales);
    const { data } = await q
      .is("settlement_run_id", null)
      .gt("pending_amount", 0);
    return (data ?? []) as { sale_id: string | null; pending_amount: number }[];
  };
  // Cobros posteriores de ventas pendientes; con sucursal, solo los de los profesionales de esa sucursal.
  const eventos = (tabla_: string, registro: string) => {
    if (!profesionales) return tabla(tabla_).select("amount").eq("business_id", businessId).is("settlement_run_id", null);
    return tabla(tabla_).select(`amount,${registro}!inner(professional_id)`).eq("business_id", businessId).is("settlement_run_id", null).in(`${registro}.professional_id`, profesionales);
  };
  const [com, tips, runsRes, comEv, tipEv] = await Promise.all([
    sinFiltrar("commission_records"),
    sinFiltrar("tip_records"),
    (() => {
      const q = tabla("settlement_runs").select("professional_id,status,total_to_settle,amount_paid,prepared_at").eq("business_id", businessId);
      return profesionales ? q.in("professional_id", profesionales) : q;
    })(),
    eventos("commission_collection_events", "commission_records"),
    eventos("tip_collection_events", "tip_records"),
  ]);
  // Una venta todavía sin cobrar (o cobrada en parte) no es una obligación: la plata no entró. Mismo criterio que Liquidaciones.
  const ids = Array.from(new Set([...com, ...tips].map((r) => r.sale_id).filter(Boolean))) as string[];
  const sinCobrar = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await tabla("payments").select("id,status").in("id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as { id: string; status: string }[]) {
      if (p.status === "pendiente" || p.status === "parcial") sinCobrar.add(p.id);
    }
  }
  const sumar = (rows: { sale_id: string | null; pending_amount: number }[]) =>
    rows.filter((r) => !(r.sale_id && sinCobrar.has(r.sale_id))).reduce((s, r) => s + Number(r.pending_amount ?? 0), 0);
  const recuperado = [...(comEv.data ?? []), ...(tipEv.data ?? [])].reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
  // Saldo que quedó sin pagar de la última liquidación de cada profesional.
  const ultima = new Map<string, any>();
  for (const r of (runsRes.data ?? []) as any[]) {
    const prev = ultima.get(r.professional_id);
    if (!prev || String(r.prepared_at ?? "") > String(prev.prepared_at ?? "")) ultima.set(r.professional_id, r);
  }
  let saldoRuns = 0;
  for (const r of ultima.values()) {
    if (r.status === "parcial") saldoRuns += Math.max(Number(r.total_to_settle) - Number(r.amount_paid), 0);
  }
  return Math.round(sumar(com) + sumar(tips) + recuperado + saldoRuns);
}

export function useFinanzas(businessId: string | null, caja: { efectivo: number; banco: number }, branchId: string | null = null): FinanzasDatos {
  const [state, setState] = React.useState<Omit<FinanzasDatos, "branchId" | "calculo" | "refresh" | "movimientos" | "fijosPendientes" | "gastosFijosMes" | "gastosFijosOrigen">>({
    loading: true,
    error: null,
    configurado: false,
    startDate: null,
    reserveAmount: 0,
    reserveMeses: RESERVA_MESES_DEFECTO,
    socios: [],
    defs: [],
    pagos: [],
    otrosPendientes: [],
    comisionesPendientes: 0,
    libro: [],
  });
  const [bases, setBases] = React.useState({ efectivo: 0, banco: 0 });
  const [movData, setMovData] = React.useState<{ jornadas: JornadaRow[]; salidas: SalidaRow[] }>({ jornadas: [], salidas: [] });
  const [promedioFijos, setPromedioFijos] = React.useState<number | null>(null);

  const cargar = React.useCallback(async () => {
    if (!businessId) return;
    try {
      // Con sucursal: sus profesionales (para las comisiones) y solo lo suyo en gastos fijos y otros gastos.
      let profesionales: string[] | null = null;
      if (branchId) {
        const { data: emp } = await tabla("employees").select("id").eq("business_id", businessId).eq("branch_id", branchId);
        profesionales = ((emp ?? []) as { id: string }[]).map((e) => e.id);
      }
      const delaSucursal = (q: any) => (branchId ? q.eq("branch_id", branchId) : q);
      const [res, movs, sociosRes, defsRes, pagosRes, otrosRes, comisiones] = await Promise.all([
        rpc("finanzas_resumen_v1", { p_business: businessId, p_branch: branchId }),
        rpc("finanzas_movimientos_v1", { p_business: businessId, p_branch: branchId }),
        rpc("finanzas_socios_v1", { p_business: businessId }),
        delaSucursal(tabla("fixed_expense_defs").select("*").eq("business_id", businessId)).order("next_due"),
        delaSucursal(tabla("fixed_expense_payments").select("*").eq("business_id", businessId)).order("paid_at", { ascending: false }).limit(200),
        delaSucursal(tabla("payable_expenses").select("id,name,amount,due_date").eq("business_id", businessId).eq("status", "pending")).order("due_date"),
        profesionales && profesionales.length === 0 ? Promise.resolve(0) : comisionesPendientes(businessId, profesionales),
      ]);
      if (res.error) throw new Error(res.error.message);
      const r = res.data ?? {};
      // Promedio de gastos fijos cargados en Caja en los últimos 3 meses completos: solo si todavía no hay gastos fijos
      // definidos en Finanzas (para que "Gastos fijos mensuales" no quede en cero si ya se venían cargando).
      let prom: number | null = null;
      if ((defsRes.data ?? []).filter((d: any) => d.active).length === 0) {
        const hoy = cajaDateKeyBA();
        const [y, m] = hoy.split("-").map(Number);
        const desde = new Date(Date.UTC(y, m - 4, 1)).toISOString().slice(0, 10);
        const hasta = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
        const { data: fij } = await tabla("expenses")
          .select("amount")
          .eq("business_id", businessId)
          .eq("type", "fijo")
          .match(branchId ? { branch_id: branchId } : {})
          .gte("date", desde)
          .lte("date", hasta);
        const total = ((fij ?? []) as any[]).reduce((s, e) => s + Number(e.amount ?? 0), 0);
        prom = total > 0 ? Math.round(total / 3) : null;
      }
      setPromedioFijos(prom);
      setBases({ efectivo: Number(r.efectivo_base ?? 0), banco: Number(r.banco_base ?? 0) });
      const mv = movs.data ?? {};
      const salidas = (mv.salidas ?? []) as SalidaRow[];
      // Quién recibió cada liquidación o adelanto (solo lectura, para mostrarlo en la lista).
      try {
        const idsLiq = salidas.filter((x) => x.tipo === "liquidacion").map((x) => x.id);
        const idsAde = salidas.filter((x) => x.tipo === "adelanto").map((x) => x.id);
        if (idsLiq.length + idsAde.length > 0) {
          const [liq, ade, emp] = await Promise.all([
            idsLiq.length ? tabla("settlement_payments").select("id,professional_id").in("id", idsLiq) : { data: [] },
            idsAde.length ? tabla("professional_advances").select("id,professional_id").in("id", idsAde) : { data: [] },
            tabla("employees").select("id,full_name").eq("business_id", businessId),
          ]);
          const nombre = new Map<string, string>(((emp.data ?? []) as any[]).map((e) => [e.id, e.full_name]));
          const prof = new Map<string, string | undefined>([...((liq.data ?? []) as any[]), ...((ade.data ?? []) as any[])].map((x) => [x.id, nombre.get(x.professional_id)]));
          for (const x of salidas) if (x.tipo !== "gasto") x.profesional = prof.get(x.id) ?? null;
        }
      } catch {
        // Sin el nombre del profesional la lista sigue funcionando.
      }
      setMovData({ jornadas: (mv.jornadas ?? []) as JornadaRow[], salidas });
      setState({
        loading: false,
        error: null,
        configurado: r.configured === true,
        startDate: r.start_date ?? null,
        reserveAmount: Number(r.reserve_amount ?? 0),
        reserveMeses: Number(r.reserve_target_months ?? RESERVA_MESES_DEFECTO),
        socios: ((sociosRes.data ?? []) as any[]).map((s) => ({ ...s, share_pct: Number(s.share_pct ?? 0), monthly_limit: s.monthly_limit == null ? null : Number(s.monthly_limit) })),
        defs: ((defsRes.data ?? []) as any[]).map((d) => ({ ...d, amount: Number(d.amount) })),
        pagos: ((pagosRes.data ?? []) as any[]).map((p) => ({ ...p, amount: Number(p.amount) })),
        otrosPendientes: ((otrosRes.data ?? []) as any[]).map((o) => ({ ...o, amount: Number(o.amount) })),
        comisionesPendientes: comisiones,
        libro: ((mv.libro ?? []) as LibroRow[]).map((l) => ({ ...l, delta: Number(l.delta) })),
      });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: (e as Error).message }));
    }
  }, [businessId, branchId]);

  React.useEffect(() => {
    void cargar();
  }, [cargar]);

  const hoy = cajaDateKeyBA();
  const fijosPendientes = React.useMemo(() => gastosFijosPendientes(state.defs, hoy), [state.defs, hoy]);
  const delDefs = gastosFijosMensuales(state.defs);
  const gastosFijosMes = delDefs > 0 ? delDefs : promedioFijos;
  const gastosFijosOrigen: FinanzasDatos["gastosFijosOrigen"] = delDefs > 0 ? "cargados" : promedioFijos ? "historial" : null;
  const fijosPend = fijosPendientes.reduce((s, d) => s + d.amount, 0);
  const otrosPend = state.otrosPendientes.reduce((s, o) => s + o.amount, 0);

  const calculo = React.useMemo(
    () =>
      calcularFinanzas({
        efectivo: bases.efectivo + caja.efectivo,
        banco: bases.banco + caja.banco,
        reservaSeparada: state.reserveAmount,
        reservaMeses: state.reserveMeses,
        gastosFijosMensuales: gastosFijosMes,
        comisionesPendientes: state.comisionesPendientes,
        fijosPendientes: fijosPend,
        otrosPendientes: otrosPend,
      }),
    [bases, caja.efectivo, caja.banco, state.reserveAmount, state.reserveMeses, gastosFijosMes, state.comisionesPendientes, fijosPend, otrosPend],
  );

  const movimientos = React.useMemo(
    () =>
      construirMovimientos(movData.jornadas, movData.salidas, state.libro, (f) =>
        new Date(`${f}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long" }),
      ),
    [movData, state.libro],
  );

  return { ...state, branchId, gastosFijosMes, gastosFijosOrigen, fijosPendientes, calculo, movimientos, refresh: cargar };
}
