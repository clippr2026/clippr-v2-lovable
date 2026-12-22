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
import { deudaConProfesional, type DatosDeudaProfesional } from "@/lib/finanzas-profesionales";

const rpc = (name: string, args: Record<string, unknown>) => (supabase as any).rpc(name, args);
const tabla = (name: string) => (supabase as any).from(name);

/** ¿Esta persona puede ver Finanzas? La respuesta la da la base de datos (propietario o socio), no la pantalla. */
const accesoCache = new Map<string, boolean>();
// Dispositivo compartido: al cerrar sesión se olvida, así quien entra después no hereda el acceso ni por un instante.
if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((evento) => {
    if (evento === "SIGNED_OUT") accesoCache.clear();
  });
}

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
  /** Foto chica del comprobante en «comprobantes-finanzas» (negocio/pago.jpg), si se cargó. */
  receipt_path?: string | null;
  /** Pago anulado: queda en el historial; el vencimiento volvió a pendiente. */
  voided_at?: string | null;
  voided_by?: string | null;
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
  /** Quienes pueden retirar en esta sucursal: el propietario y los socios asignados a ella o sin sucursal. */
  sociosQueRetiran: Socio[];
  defs: GastoFijoDef[];
  pagos: PagoGastoFijo[];
  otrosPendientes: GastoPendiente[];
  gastosFijosMes: number | null;
  comisionesPendientes: number;
  fijosPendientes: Array<GastoFijoDef & { cuotas: number; pendiente: number }>;
  calculo: FinanzasCalculo;
  movimientos: Movimiento[];
  libro: LibroRow[];
  refresh: () => Promise<void>;
};

/** Lo que se les debe hoy a los profesionales, con la misma cuenta que Liquidaciones (ver deudaConProfesional). */
export async function comisionesPendientes(businessId: string, profesionales: string[] | null): Promise<number> {
  const leer = async (q: any): Promise<any[]> => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const de = (nombre: string, columnas: string, campo = "professional_id") => {
    const q = tabla(nombre).select(columnas).eq("business_id", businessId);
    return profesionales ? q.in(campo, profesionales) : q;
  };
  const eventos = (nombre: string, registro: string) => {
    const q = tabla(nombre)
      .select(`amount,collected_at,${registro}!inner(professional_id)`)
      .eq("business_id", businessId)
      .is("settlement_run_id", null);
    return profesionales ? q.in(`${registro}.professional_id`, profesionales) : q;
  };
  const retenidas = tabla("appointment_deposits")
    .select("retained_prof_amount,appointments!inner(employee_id)")
    .eq("business_id", businessId)
    .eq("status", "retained")
    .gt("retained_prof_amount", 0)
    .is("prof_share_paid_at", null)
    .is("prof_share_settlement_run_id", null);
  const [com, tips, runs, comEv, tipEv, adelantos, presentismo, correcciones, senas] = await Promise.all([
    leer(de("commission_records", "sale_id,professional_id,amount,amount_services,amount_products").is("settlement_run_id", null).gt("pending_amount", 0)),
    leer(de("tip_records", "sale_id,professional_id,pending_amount").is("settlement_run_id", null).gt("pending_amount", 0)),
    leer(de("settlement_runs", "professional_id,total_to_settle,amount_paid,advance_balance_carried,prepared_at,cutoff_date,created_at").order("prepared_at", { ascending: false })),
    leer(eventos("commission_collection_events", "commission_records")),
    leer(eventos("tip_collection_events", "tip_records")),
    leer(de("professional_advances", "professional_id,amount,advanced_at,display_date").is("settlement_run_id", null)),
    leer(de("attendance_confirmations", "employee_id,date,discount_amount_applied", "employee_id").is("settlement_run_id", null).neq("discount_amount_applied", 0)),
    leer(de("commission_adjustment_queue", "professional_id,commission_amount,kind,created_at").is("applied_settlement_run_id", null).order("created_at")),
    leer(profesionales ? retenidas.in("appointments.employee_id", profesionales) : retenidas),
  ]);
  // Estado y fecha de cada venta, y cuáles se cobraron en partes (esas cuentan por cada cobro, no por la venta).
  const ids = Array.from(new Set([...com, ...tips].map((r) => r.sale_id).filter(Boolean))) as string[];
  const ventas = new Map<string, { status: string | null; created_at: string }>();
  const enPartes = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const lote = ids.slice(i, i + 200);
    const [pagos, cobros] = await Promise.all([
      leer(tabla("payments").select("id,status,created_at").in("id", lote)),
      leer(tabla("payment_collections").select("payment_id").in("payment_id", lote)),
    ]);
    for (const p of pagos) ventas.set(p.id, p);
    for (const c of cobros) enPartes.add(c.payment_id);
  }

  const porProfesional = new Map<string, DatosDeudaProfesional>();
  const ficha = (id: string) => {
    let f = porProfesional.get(id);
    if (!f) {
      f = { ultima: null, ganado: [], cobrosPosteriores: [], adelantos: [], presentismo: [], correcciones: [], senasRetenidas: [] };
      porProfesional.set(id, f);
    }
    return f;
  };
  // La última es la de corte más reciente, igual que al preparar una liquidación.
  const orden = (r: any) => `${r.cutoff_date ?? ""}|${r.created_at ?? ""}`;
  const ultima = new Map<string, any>();
  for (const r of runs) {
    const previa = ultima.get(r.professional_id);
    if (!previa || orden(r) > orden(previa)) ultima.set(r.professional_id, r);
  }
  for (const [id, r] of ultima) ficha(id).ultima = r;
  const ganado = (r: any, importe: number) => {
    const venta = ventas.get(r.sale_id);
    if (venta) ficha(r.professional_id).ganado.push({ importe, vendidoEl: venta.created_at, estado: venta.status, cobradaEnPartes: enPartes.has(r.sale_id) });
  };
  for (const r of com) ganado(r, Number(r.amount_services ?? r.amount ?? 0) + Number(r.amount_products ?? 0));
  for (const r of tips) ganado(r, Number(r.pending_amount ?? 0));
  for (const e of comEv) ficha(e.commission_records.professional_id).cobrosPosteriores.push({ importe: e.amount, cobradoEl: e.collected_at });
  for (const e of tipEv) ficha(e.tip_records.professional_id).cobrosPosteriores.push({ importe: e.amount, cobradoEl: e.collected_at });
  for (const a of adelantos) ficha(a.professional_id).adelantos.push({ importe: a.amount, fecha: a.display_date ?? a.advanced_at });
  for (const p of presentismo) ficha(p.employee_id).presentismo.push({ importe: p.discount_amount_applied, fecha: p.date });
  for (const c of correcciones) ficha(c.professional_id).correcciones.push({ importe: c.commission_amount, tipo: c.kind, creadaEl: c.created_at });
  for (const s of senas) ficha(s.appointments.employee_id).senasRetenidas.push(s.retained_prof_amount);
  const ahora = new Date();
  return Array.from(porProfesional.values()).reduce((s, d) => s + deudaConProfesional(d, ahora), 0);
}

export function useFinanzas(businessId: string | null, caja: { efectivo: number; banco: number }, branchId: string | null = null): FinanzasDatos {
  const [state, setState] = React.useState<Omit<FinanzasDatos, "branchId" | "calculo" | "refresh" | "movimientos" | "fijosPendientes" | "gastosFijosMes" | "sociosQueRetiran">>({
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
  // Sucursal asignada a cada socio (auth_user_id → branch_id). Se carga junto con el resto para que «Quién retira»
  // ya esté resuelto al abrir Retirar dinero (sin aparecer y desaparecer).
  const [sucursalDeSocio, setSucursalDeSocio] = React.useState<Map<string, string | null> | null>(null);
  const [movData, setMovData] = React.useState<{ jornadas: JornadaRow[]; salidas: SalidaRow[] }>({ jornadas: [], salidas: [] });
  // De qué negocio y sucursal son los datos guardados. Al cambiar de sucursal no se muestran los de la anterior
  // mezclados con los nuevos, y una respuesta vieja que llega tarde no pisa a la nueva.
  const clave = `${businessId ?? ""}|${branchId ?? ""}`;
  const [cargadoPara, setCargadoPara] = React.useState<string | null>(null);
  const ultimoPedido = React.useRef(0);

  const cargar = React.useCallback(async () => {
    if (!businessId) return;
    const pedido = ++ultimoPedido.current;
    const vigente = () => pedido === ultimoPedido.current;
    const para = `${businessId}|${branchId ?? ""}`;
    try {
      // Con sucursal: sus profesionales (para las comisiones) y solo lo suyo en gastos fijos y otros gastos.
      let profesionales: string[] | null = null;
      if (branchId) {
        const { data: emp } = await tabla("employees").select("id").eq("business_id", businessId).eq("branch_id", branchId);
        profesionales = ((emp ?? []) as { id: string }[]).map((e) => e.id);
      }
      const delaSucursal = (q: any) => (branchId ? q.eq("branch_id", branchId) : q);
      const [res, movs, sociosRes, defsRes, pagosRes, otrosRes, comisiones, equipoRes] = await Promise.all([
        rpc("finanzas_resumen_v1", { p_business: businessId, p_branch: branchId }),
        rpc("finanzas_movimientos_v1", { p_business: businessId, p_branch: branchId }),
        rpc("finanzas_socios_v1", { p_business: businessId }),
        delaSucursal(tabla("fixed_expense_defs").select("*").eq("business_id", businessId)).order("next_due"),
        delaSucursal(tabla("fixed_expense_payments").select("*").eq("business_id", businessId)).order("paid_at", { ascending: false }).limit(200),
        delaSucursal(tabla("payable_expenses").select("id,name,amount,due_date").eq("business_id", businessId).eq("status", "pending")).order("due_date"),
        profesionales && profesionales.length === 0 ? Promise.resolve(0) : comisionesPendientes(businessId, profesionales),
        branchId
          ? tabla("team_members").select("auth_user_id,branch_id").eq("business_id", businessId).eq("status", "active")
          : Promise.resolve({ data: null }),
      ]);
      if (res.error) throw new Error(res.error.message);
      if (!vigente()) return;
      const r = res.data ?? {};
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
      if (!vigente()) return;
      setMovData({ jornadas: (mv.jornadas ?? []) as JornadaRow[], salidas });
      const equipo = ((equipoRes as any)?.data ?? null) as { auth_user_id: string | null; branch_id: string | null }[] | null;
      setSucursalDeSocio(equipo ? new Map(equipo.filter((m) => m.auth_user_id).map((m) => [m.auth_user_id as string, m.branch_id])) : null);
      setCargadoPara(para);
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
      if (!vigente()) return;
      setCargadoPara(para);
      setState((s) => ({ ...s, loading: false, error: (e as Error).message }));
    }
  }, [businessId, branchId]);

  React.useEffect(() => {
    void cargar();
  }, [cargar]);

  const hoy = cajaDateKeyBA();
  const fijosPendientes = React.useMemo(() => gastosFijosPendientes(state.defs, hoy), [state.defs, hoy]);
  const delDefs = gastosFijosMensuales(state.defs);
  const gastosFijosMes = delDefs > 0 ? delDefs : null;
  const fijosPend = fijosPendientes.reduce((s, d) => s + d.pendiente, 0);
  const otrosPend = state.otrosPendientes.reduce((s, o) => s + o.amount, 0);

  const calculo = React.useMemo(
    () =>
      calcularFinanzas({
        efectivo: bases.efectivo + caja.efectivo,
        banco: bases.banco + caja.banco,
        reservaMeses: state.reserveMeses,
        gastosFijosMensuales: gastosFijosMes,
        comisionesPendientes: state.comisionesPendientes,
        fijosPendientes: fijosPend,
        otrosPendientes: otrosPend,
      }),
    [bases, caja.efectivo, caja.banco, state.reserveMeses, gastosFijosMes, state.comisionesPendientes, fijosPend, otrosPend],
  );

  const movimientos = React.useMemo(
    () =>
      construirMovimientos(movData.jornadas, movData.salidas, state.libro, (f) =>
        new Date(`${f}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long" }),
      ),
    [movData, state.libro],
  );

  // Cada socio retira en SU sucursal: quien está asignado a otra no aparece. Sin sucursal asignada = todas.
  const sociosQueRetiran = React.useMemo(
    () =>
      state.socios.filter((s) => {
        if (!branchId || s.role === "owner" || !sucursalDeSocio) return true;
        const b = sucursalDeSocio.get(s.user_id);
        return b == null || b === branchId;
      }),
    [state.socios, sucursalDeSocio, branchId],
  );
  return { ...state, sociosQueRetiran, loading: state.loading || cargadoPara !== clave, branchId, gastosFijosMes, fijosPendientes, calculo, movimientos, refresh: cargar };
}
