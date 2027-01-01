// Detalle del mes del Asesor IA: las estadísticas que se abren con "Ver detalles" en cada
// tarjeta del Rendimiento mensual (facturación, gastos, pago a profesionales, ventas, ticket
// promedio y clientes). Se piden recién cuando se abre el módulo, así la pantalla principal
// no carga más datos de los necesarios.
import { diaAR, fechaHoraAR } from "@/lib/fecha-ar";
import { plegarAjustes } from "@/lib/ventas-ajustes";
import { leerConfigActual } from "@/lib/config-sucursal";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { monthBounds, type MonthlyPerformance } from "@/lib/monthly-performance";
import { DAY_KEYS, parseTimeStrict, resolveDaySchedule } from "@/lib/availability";
import { parseCapacityContext } from "@/lib/agenda-capacity";

import { NOMBRE_CLIENTE_GENERICO } from "@/lib/cliente-generico";

const IN_CHUNK = 150;

export type DetailPayment = {
  id: string;
  debt_cancelled_at?: string | null;
  total: number | null;
  amount: number | null;
  original_amount: number | null;
  discount: number | null;
  promotion_name: string | null;
  service_name: string | null;
  items: unknown;
  tip_amount: number | null;
  status: string | null;
  method: string | null;
  payment_method: string | null;
  employee_id: string | null;
  client_id: string | null;
  client_name: string | null;
  created_at: string;
  appointment_id: string | null;
  // Corrección de un cobro de un día cerrado: suma su importe, pero no es otra venta, servicio ni atención.
  adjustment_of_payment_id?: string | null;
};
/** Cuántas ventas representa un pago: una corrección no es otra venta. */
const cuentaVenta = (p: { adjustment_of_payment_id?: string | null }) => (p.adjustment_of_payment_id ? 0 : 1);
export type DetailExpense = {
  id: string;
  name: string | null;
  amount: number | null;
  type: string | null;
  category: string | null;
  date: string | null;
  funds_source: string | null;
  payment_method: string | null;
};
export type DetailCommission = {
  id: string;
  sale_id: string | null;
  professional_id: string | null;
  amount: number | null;
  paid_amount: number | null;
  pending_amount: number | null;
  settlement_run_id: string | null;
  amount_services: number | null;
  amount_products: number | null;
};
export type DetailAdvance = {
  id: string;
  professional_id: string | null;
  amount: number | null;
  note: string | null;
  funds_source: string | null;
  /** Liquidación en la que ya se descontó; sin dato, sigue pendiente. */
  settlement_run_id?: string | null;
};
export type DetailAppt = {
  id: string;
  status: string;
  starts_at: string;
  employee_id: string | null;
};
export type MonthlyDetailRaw = {
  // Horarios de la Agenda (business_settings.schedule) y profesionales: de ahí sale cuántos
  // barberos están programados cada día de la semana.
  schedule?: unknown;
  employees?: Array<{ id: string; is_active?: boolean | null }>;
  payments: DetailPayment[];
  expenses: DetailExpense[];
  commissions: DetailCommission[];
  advances: DetailAdvance[];
  appts: DetailAppt[];
  // Días (AAAA-MM-DD) en que alguien fichó: jornadas trabajadas aunque no haya habido ventas.
  jornadas?: string[];
};

/**
 * Un gasto fijo pagado desde Finanzas se guarda como «Gasto del negocio» para que en Caja no se vea de qué es. Acá se le
 * pone su nombre: la base solo se lo muestra a quien tiene acceso a Finanzas; los demás siguen viendo el genérico.
 */
async function conNombreReal(expenses: DetailExpense[]): Promise<DetailExpense[]> {
  const ids = expenses.filter((e) => e.type === "fijo").map((e) => e.id);
  if (ids.length === 0) return expenses;
  const { data } = await (supabase.from("fixed_expense_payments" as any).select("expense_id,fixed_expense_defs(name)").in("expense_id", ids) as any);
  const nombres = new Map<string, string>();
  for (const f of (data ?? []) as Array<{ expense_id: string; fixed_expense_defs: { name: string | null } | Array<{ name: string | null }> | null }>) {
    const def = Array.isArray(f.fixed_expense_defs) ? f.fixed_expense_defs[0] : f.fixed_expense_defs;
    if (def?.name) nombres.set(f.expense_id, def.name);
  }
  return expenses.map((e) => (nombres.has(e.id) ? { ...e, name: nombres.get(e.id)! } : e));
}

const TIPO_DE_GASTO: Record<string, string> = { fijo: "Fijo", variable: "Variable", ocasional: "Ocasional" };
/**
 * Redondea cada parte a pesos enteros de modo que sumen exactamente el total redondeado: con centavos, redondear cada
 * una por su lado podía dejar $1 de diferencia. Si las partes no son todo el total, solo las redondea.
 */
export function redondearPartes(valores: number[], total: number): number[] {
  const suma = valores.reduce((s, v) => s + v, 0);
  if (Math.abs(suma - total) > 0.5) return valores.map(Math.round);
  const base = valores.map(Math.floor);
  let faltan = Math.round(total) - base.reduce((s, v) => s + v, 0);
  const orden = valores.map((v, i) => [v - base[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of orden) {
    if (faltan <= 0) break;
    base[i] += 1;
    faltan -= 1;
  }
  return base;
}

export type GastoAgrupado = { clave: string; name: string; amount: number; cantidad: number; date: string; type: string };
/** Los gastos con el mismo nombre se suman, de mayor a menor. */
export function gastosPorNombre(expenses: DetailExpense[]): GastoAgrupado[] {
  const grupos = new Map<string, GastoAgrupado>();
  for (const e of expenses) {
    const name = (e.name ?? "").trim() || "Gasto";
    const clave = name.toLowerCase();
    const tipo = TIPO_DE_GASTO[e.type ?? ""] ?? "Sin tipo";
    const g = grupos.get(clave);
    if (!g) {
      grupos.set(clave, { clave, name: name.charAt(0).toUpperCase() + name.slice(1), amount: Number(e.amount ?? 0), cantidad: 1, date: e.date ?? "", type: tipo });
      continue;
    }
    g.amount += Number(e.amount ?? 0);
    g.cantidad += 1;
    if (g.type !== tipo) g.type = "";
  }
  return [...grupos.values()].sort((a, b) => b.amount - a.amount);
}

export async function fetchMonthlyDetailRaw(
  businessId: string,
  branchId: string | null,
  monthKey: string,
): Promise<MonthlyDetailRaw> {
  const { start, end, firstDay, lastDay } = monthBounds(monthKey);
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const branchFilter = branchId ? `branch_id.eq.${branchId},branch_id.is.null` : null;

  const payments = await fetchAllRows<DetailPayment>((from, to) => {
    let q = supabase
      .from("payments")
      .select(
        "id,total,amount,original_amount,discount,promotion_name,service_name,items,tip_amount,status,method,payment_method,employee_id,client_id,client_name,created_at,appointment_id,adjustment_of_payment_id,debt_cancelled_at",
      )
      .eq("business_id", businessId)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .order("id", { ascending: true });
    if (branchFilter) q = q.or(branchFilter);
    return q.range(from, to) as any;
  });

  const expensesAll = await fetchAllRows<DetailExpense & { deposit_id?: string | null }>((from, to) => {
    let q = supabase
      .from("expenses")
      .select("id,name,amount,type,category,date,funds_source,payment_method,deposit_id")
      .eq("business_id", businessId)
      .gte("date", firstDay)
      .lte("date", lastDay)
      .order("id", { ascending: true });
    if (branchFilter) q = q.or(branchFilter);
    return q.range(from, to) as any;
  });

  // Las devoluciones de señas no son gasto del negocio (ver monthly-performance).
  const expenses = await conNombreReal(expensesAll.filter((e) => !e.deposit_id));

  const saleIds = payments.filter((p) => p.status !== "anulado" && p.status !== "reembolsado").map((p) => p.id);
  const commissions: DetailCommission[] = [];
  for (let i = 0; i < saleIds.length; i += IN_CHUNK) {
    const { data } = await supabase
      .from("commission_records")
      .select("id,sale_id,professional_id,amount,paid_amount,pending_amount,settlement_run_id,amount_services,amount_products")
      .eq("business_id", businessId)
      .in("sale_id", saleIds.slice(i, i + IN_CHUNK));
    commissions.push(...((data ?? []) as any[]));
  }

  let advances: DetailAdvance[] = [];
  try {
    advances = await fetchAllRows<DetailAdvance>((from, to) =>
      supabase
        .from("professional_advances" as any)
        .select("id,professional_id,amount,note,funds_source,settlement_run_id")
        .eq("business_id", businessId)
        .gte("advanced_at", startIso)
        .lte("advanced_at", endIso)
        .order("id", { ascending: true })
        .range(from, to) as any,
    );
  } catch {
    advances = [];
  }

  let appts: DetailAppt[] = [];
  try {
    appts = await fetchAllRows<DetailAppt>((from, to) => {
      let q = supabase
        .from("appointments")
        .select("id,status,starts_at,employee_id")
        .eq("business_id", businessId)
        .gte("starts_at", startIso)
        .lte("starts_at", endIso)
        .order("id", { ascending: true });
      if (branchFilter) q = q.or(branchFilter);
      return q.range(from, to) as any;
    });
  } catch {
    appts = [];
  }

  let schedule: unknown = null;
  let employees: Array<{ id: string; is_active?: boolean | null }> = [];
  let deOtraSucursal = new Set<string>();
  try {
    const { data } = await leerConfigActual(businessId);
    schedule = (data as any)?.schedule ?? null;
    const emp = await supabase.from("employees").select("id,is_active,branch_id").eq("business_id", businessId);
    deOtraSucursal = new Set(((emp.data ?? []) as any[]).filter((e) => branchId && e.branch_id !== branchId).map((e) => e.id as string));
    employees = ((emp.data ?? []) as any[]).filter((e) => !deOtraSucursal.has(e.id)).map((e) => ({ id: e.id, is_active: e.is_active }));
  } catch {
    schedule = null;
    employees = [];
  }

  let jornadas: string[] = [];
  try {
    const sesiones = await fetchAllRows<{ clock_in_at: string }>((from, to) => {
      let q = supabase
        .from("work_sessions" as any)
        .select("id,clock_in_at")
        .eq("business_id", businessId)
        .gte("clock_in_at", startIso)
        .lte("clock_in_at", endIso)
        .order("id", { ascending: true });
      if (branchFilter) q = q.or(branchFilter);
      return q.range(from, to) as any;
    });
    jornadas = Array.from(new Set(sesiones.map((x) => arDateKey(x.clock_in_at))));
  } catch {
    jornadas = [];
  }

  // Un retiro o adelanto es de la sucursal de su profesional (mismo criterio que el resultado del mes).
  advances = advances.filter((a) => !a.professional_id || !deOtraSucursal.has(a.professional_id));

  return { schedule, employees, payments, expenses, commissions, advances, appts, jornadas };
}

// ───────────────────────────── cálculo ─────────────────────────────

export type ShareRow = { label: string; value: number; count?: number; extra?: number };
export type DayRow = {
  label: string;
  total: number;
  ventas: number;
  dias: number;
  promedio: number;
  ticket: number;
  // Barberos que vendieron ese día de la semana (promedio por jornada) y lo que le toca a cada
  // uno: lo que factura y lo que gana (su comisión) en una jornada de ese día.
  barberos: number;
  barberosMin: number;
  barberosMax: number;
  // Cantidad de barberos más frecuente en ese día de la semana (la "habitual").
  barberosHabitual: number;
  // El local no abre ese día de la semana según los horarios (una venta suelta, como una seña, no lo hace día de trabajo).
  cerrado: boolean;
  /** Se atendió, pero el horario semanal del local no abre ese día: fue una apertura puntual. */
  excepcional: boolean;
  facturaPorBarbero: number;
  ganaPorBarbero: number;
};
export type QuincenaRow = { label: string; estado: "terminada" | "en_curso" | "sin_empezar"; total: number; ventas: number; dias: number; promedio: number; ticket: number };
export type DateRow = { date: string; total: number; ventas: number };

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const arDateKey = diaAR;
const arHour = (iso: string) => Number(fechaHoraAR(iso).slice(11, 13));
const weekdayOf = (dateKey: string) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).getDay();
};
const payTotal = (p: DetailPayment) => Number(p.total ?? p.amount ?? 0);
// Descuento otorgado en una venta: precio de lista menos lo que se cobró (se mira la venta entera, con su seña incluida).
const descuentoDe = (p: DetailPayment) => {
  const fromOriginal = Number(p.original_amount ?? 0) - payTotal(p);
  return Math.max(0, fromOriginal > 0 ? fromOriginal : Number(p.discount ?? 0));
};
const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const clientKey = (p: Pick<DetailPayment, "client_id" | "client_name">) => p.client_id || norm(p.client_name) || "";

type Line = { name: string; qty: number; amount: number; isProduct: boolean };

// Líneas de una venta con su monto repartido para que sumen EXACTAMENTE el total cobrado
// (el descuento o la promo ya vienen aplicados).
function linesOf(p: DetailPayment): Line[] {
  const total = payTotal(p);
  // Una corrección suma su importe al servicio que corrige, sin contar otro servicio.
  if (p.adjustment_of_payment_id) {
    return [{ name: (p.service_name ?? "").replace(/^Ajuste — /, "").trim() || "Servicio", qty: 0, amount: total, isProduct: false }];
  }
  const raw = Array.isArray(p.items) ? (p.items as any[]).filter((it) => it && typeof it === "object") : [];
  if (raw.length === 0) {
    return [{ name: (p.service_name ?? "").trim() || "Servicio", qty: 1, amount: total, isProduct: false }];
  }
  const lines = raw.map((it) => ({
    name: String(it.name ?? "").trim() || "Servicio",
    qty: Number(it.qty ?? 1) > 0 ? Number(it.qty ?? 1) : 1,
    amount: Math.max(0, Number(it.amount ?? 0)),
    // Al cobrar un turno, lo que acompaña al servicio son productos reservados: si la Caja no lo encontró en el
    // catálogo quedó como «__pending__<turno>__1» (o 2, 3…) sin la marca de producto.
    isProduct: Boolean(it.is_catalog) || /^__pending__.+__[1-9]\d*$/.test(String(it.id ?? "")),
  }));
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  const factor = sum > 0 ? total / sum : 0;
  return lines.map((l) => ({ ...l, amount: sum > 0 ? l.amount * factor : total / lines.length }));
}

function groupRows(map: Map<string, { value: number; count: number; extra?: number }>): ShareRow[] {
  return [...map.entries()]
    .map(([label, v]) => ({ label, value: v.value, count: v.count, extra: v.extra }))
    .sort((a, b) => b.value - a.value);
}

const median = (arr: number[]) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const quantile = (arr: number[], q: number) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

export type DetailClient = { id: string; name: string; created_at: string; status: string; vipTag: string | null; grupo?: string | null; /** Su primera visita en la sucursal. */ firstVisitAt?: string | null };
// Clasificación actual de Clientes (la misma de esa pantalla).
const NOMBRE_GRUPO: Record<string, string> = {
  sin_visitas: "Sin visitas", nuevo: "Nuevos", una_visita: "Una visita", semanal: "Semanal", quincenal: "2 semanas",
  tres_semanas: "3 semanas", mensual: "Mensual", mas_un_mes: "+1 mes", dos_meses: "+2 meses", en_riesgo: "En riesgo", perdido: "Perdidos",
};

export type MonthlyDetail = {
  ventasCount: number;
  // Facturación
  facturacion: {
    ventasServicios: number;
    ventasProductos: number;
    consumos: number;
    total: number;
    porServicio: ShareRow[];
    porProducto: ShareRow[];
    /** Señas devueltas que no son de ningún profesional (en negativo). */
    devueltasSinProfesional: number;
    // Señas sin un servicio hecho: retenidas o devueltas. Las demás suman en el servicio que se señó.
    senasAparte: ShareRow[];
    consumosSinDescontar: number;
    porProfesional: ShareRow[];
    porPromo: ShareRow[]; // value = facturado, count = ventas, extra = descuento otorgado
    sinPromo: { ventas: number; facturado: number };
    descuentoTotal: number;
    porDiaSemana: DayRow[];
    mejorDia: DayRow | null;
    peorDia: DayRow | null;
    porQuincena: QuincenaRow[];
    porFranja: ShareRow[];
    propinas: number;
  };
  // Gastos
  gastos: {
    total: number;
    cantidad: number;
    porTipo: ShareRow[];
    porOrigen: ShareRow[];
    porMedio: ShareRow[];
    porCategoria: ShareRow[];
    porSemana: ShareRow[];
    mayores: GastoAgrupado[];
    promedioPorDia: number;
    porcentajeDeFacturacion: number | null;
    diaMayorGasto: { date: string; total: number } | null;
  };
  // Pago a profesionales
  profesionales: {
    filas: Array<{
      id: string;
      name: string;
      facturacion: number;
      comision: number;
      comisionPct: number | null;
      puntualidad: number;
      tardes: number;
      ausencias: number;
      pagoNeto: number;
      adelantos: number;
      consumos: number;
      saldo: number;
      propinas: number;
    }>;
    comisionTotal: number;
    comisionServicios: number;
    comisionProductos: number;
    incluidaEnLiquidacion: number;
    sinLiquidar: number;
    puntualidadTotal: number;
    tardes: number;
    ausencias: number;
    adelantosTotal: number;
    adelantosPorOrigen: ShareRow[];
    consumosTotal: number;
    consumosPorProducto: ShareRow[];
    /** Retiros del mes por integrante: el total y, en `extra`, lo que todavía no se descontó. */
    consumosPorProfesional: ShareRow[];
    consumosPendientes: number;
    propinasTotal: number;
    comisionSobreFacturacion: number | null;
  };
  // Ventas
  ventas: {
    total: number;
    anuladas: { count: number; monto: number };
    sinCobrar: { count: number; monto: number };
    conTurno: number;
    sinTurno: number;
    /** Compras sin turno y sin ningún servicio: no son una atención por orden de llegada. */
    soloProductos: number;
    /** Ventas con un servicio que es un combo del catálogo («Corte + Barba»). */
    conCombo: number;
    /** Ventas con dos o más servicios cobrados. */
    variosServicios: number;
    conProducto: number;
    porServicio: ShareRow[];
    /** Unidades de cada producto en las ventas del mes, sin las cortesías. */
    porProducto: ShareRow[];
    porProfesional: ShareRow[];
    porDiaSemana: DayRow[];
    porFranja: Array<ShareRow & { porHora: number | null }>;
    promedioPorDia: number;
    diasConVentas: number;
    diasTrabajados: number;
    mejorDia: DayRow | null;
  };
  // Ticket promedio
  ticket: {
    promedio: number;
    mediana: number;
    maximo: number;
    minimo: number;
    q1: number;
    q3: number;
    porProfesional: ShareRow[];
    porDiaSemana: DayRow[];
    porMedio: ShareRow[];
    conPromo: { ventas: number; ticket: number };
    sinPromo: { ventas: number; ticket: number };
    conTurno: { ventas: number; ticket: number };
    sinTurno: { ventas: number; ticket: number };
    unServicio: { ventas: number; ticket: number };
    combo: { ventas: number; ticket: number };
    /** Ventas con servicios y ningún producto. */
    soloServicios: { ventas: number; ticket: number };
    /** Ventas con servicios y además algún producto. */
    conProductos: { ventas: number; ticket: number };
  };
  // Clientes
  clientes: {
    atendidos: number;
    nuevos: number;
    recurrentes: number;
    sinFicha: number;
    vip: number;
    porEstado: ShareRow[];
    frecuencia: ShareRow[];
    topClientes: Array<{ id: string | null; name: string; visitas: number; gasto: number }>;
    turnos: {
      agendados: number;
      cobrados: number;
      cancelados: number;
      noAsistieron: number;
      /** Ya pasaron (de un día anterior) y nadie los cobró, canceló ni marcó como ausentes. */
      sinCerrar: number;
      /** Los que faltan, con los cancelados de fechas futuras y los de hoy todavía sin cobrar. */
      proximos: number;
      tasaCancelacion: number | null;
      tasaNoAsistencia: number | null;
    };
    ventasSinTurno: number;
  };
};

const avg = (sum: number, n: number) => (n > 0 ? sum / n : 0);

// Cantidad de barberos de cada día de la semana (0 = domingo … 6 = sábado): los que la Agenda
// (panel de horarios) tiene programados ese día, con sus horarios especiales por fecha. Es el
// promedio redondeado de los barberos programados en cada jornada trabajada. Sin horarios,
// devuelve vacío.
function habitualBarbers(payments: DetailPayment[], raw: MonthlyDetailRaw): Map<number, number> {
  const out = new Map<number, number>();
  if (!raw.schedule || !raw.employees || raw.employees.length === 0) return out;
  const ctx = parseCapacityContext(raw.schedule);
  const active = raw.employees.filter((e) => e.is_active !== false).map((e) => e.id);
  const datesByDow = new Map<number, Set<string>>();
  for (const p of payments) {
    const key = arDateKey(p.created_at);
    const dow = weekdayOf(key);
    const set = datesByDow.get(dow) ?? new Set<string>();
    set.add(key);
    datesByDow.set(dow, set);
  }
  for (const [dow, dates] of datesByDow) {
    let sum = 0;
    for (const key of dates) {
      const [y, m, d] = key.split("-").map(Number);
      const date = new Date(y, m - 1, d, 12, 0, 0);
      let scheduled = 0;
      for (const empId of active) {
        const day = resolveDaySchedule(ctx.businessSchedule, ctx.employeeSchedules, ctx.businessSpecial, ctx.employeeSpecial, empId, date);
        if (day && day.enabled !== false) scheduled += 1;
      }
      sum += scheduled;
    }
    const typical = Math.round(sum / Math.max(1, dates.size));
    if (typical > 0) out.set(dow, typical);
  }
  return out;
}

/** Días de la semana (0 = domingo) en que el local no abre según su horario semanal, sin contar fechas especiales. */
function diasSinAbrir(raw: MonthlyDetailRaw): Set<number> {
  const semana = raw.schedule ? parseCapacityContext(raw.schedule).businessSchedule : null;
  return new Set(semana ? [0, 1, 2, 3, 4, 5, 6].filter((d) => semana[DAY_KEYS[d]]?.enabled === false) : []);
}

/** Desde y hasta qué hora hubo atención programada cada día: el horario del local y el de sus profesionales. */
function ventanasDeAtencion(fechas: Iterable<string>, raw: MonthlyDetailRaw): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  if (!raw.schedule) return out;
  const ctx = parseCapacityContext(raw.schedule);
  const quienes: Array<string | null> = [null, ...(raw.employees ?? []).filter((e) => e.is_active !== false).map((e) => e.id)];
  for (const key of fechas) {
    const [y, m, d] = key.split("-").map(Number);
    const fecha = new Date(y, m - 1, d, 12, 0, 0);
    for (const id of quienes) {
      const dia = resolveDaySchedule(ctx.businessSchedule, ctx.employeeSchedules, ctx.businessSpecial, ctx.employeeSpecial, id, fecha);
      const [a, b] = dia && dia.enabled !== false ? [parseTimeStrict(dia.start), parseTimeStrict(dia.end)] : [null, null];
      if (a == null || b == null || b <= a) continue;
      const cur = out.get(key);
      out.set(key, cur ? [Math.min(cur[0], a), Math.max(cur[1], b)] : [a, b]);
    }
  }
  return out;
}

function byWeekday(
  payments: DetailPayment[],
  comBySale: Map<string, number> = new Map(),
  habitual: Map<number, number> = new Map(),
  noAbre: Set<number> = new Set(),
): DayRow[] {
  const acc = WEEKDAYS.map((label) => ({
    label,
    total: 0,
    ventas: 0,
    comision: 0,
    fechas: new Set<string>(),
    barberosPorFecha: new Map<string, Set<string>>(),
  }));
  for (const p of payments) {
    const key = arDateKey(p.created_at);
    const d = weekdayOf(key);
    acc[d].total += payTotal(p);
    acc[d].ventas += cuentaVenta(p);
    acc[d].comision += comBySale.get(p.id) ?? 0;
    acc[d].fechas.add(key);
    if (p.employee_id) {
      const set = acc[d].barberosPorFecha.get(key) ?? new Set<string>();
      set.add(p.employee_id);
      acc[d].barberosPorFecha.set(key, set);
    }
  }
  // Lunes primero, domingo al final.
  return [1, 2, 3, 4, 5, 6, 0]
    .map((d) => ({ ...acc[d], dow: d }))
    .map((a) => {
      const sizes = [...a.barberosPorFecha.values()].map((set) => set.size);
      const barberDays = sizes.reduce((s, n) => s + n, 0);
      return {
        label: a.label,
        total: a.total,
        ventas: a.ventas,
        dias: a.fechas.size,
        promedio: avg(a.total, a.fechas.size),
        ticket: avg(a.total, a.ventas),
        barberos: avg(barberDays, a.fechas.size),
        barberosMin: sizes.length ? Math.min(...sizes) : 0,
        barberosMax: sizes.length ? Math.max(...sizes) : 0,
        cerrado: habitual.size > 0 && !habitual.has(a.dow),
        excepcional: a.fechas.size > 0 && noAbre.has(a.dow),
        barberosHabitual: habitual.get(a.dow) ?? (() => {
          const freq = new Map<number, number>();
          for (const n of sizes) freq.set(n, (freq.get(n) ?? 0) + 1);
          // La más repetida; si empatan, la mayor.
          return [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
        })(),
        facturaPorBarbero: (() => {
          const hab = habitual.get(a.dow);
          // Con los barberos programados: promedio por día ÷ barberos habituales.
          return hab && hab > 0 ? avg(a.total, a.fechas.size) / hab : avg(a.total, barberDays);
        })(),
        ganaPorBarbero: avg(a.comision, barberDays),
      };
    });
}

function pickBestWorst(rows: DayRow[]): { best: DayRow | null; worst: DayRow | null } {
  // Una apertura puntual no compite como mejor ni peor día.
  const active = rows.filter((r) => r.dias > 0 && !r.excepcional);
  if (active.length === 0) return { best: null, worst: null };
  const sorted = [...active].sort((a, b) => b.promedio - a.promedio);
  return { best: sorted[0], worst: sorted.length > 1 ? sorted[sorted.length - 1] : null };
}

export function computeMonthlyDetail(
  monthKey: string,
  raw: MonthlyDetailRaw,
  perf: MonthlyPerformance,
  clients: DetailClient[],
): MonthlyDetail {
  const voided = raw.payments.filter((p) => p.status === "anulado" || p.status === "reembolsado");
  const sales = plegarAjustes(raw.payments.filter((p) => p.status !== "anulado" && p.status !== "reembolsado"));
  const pending = sales.filter((p) => (p.status === "pendiente" || p.status === "parcial") && !p.debt_cancelled_at);
  const total = sales.reduce((s, p) => s + payTotal(p), 0);
  // Facturación del detalle: lo cobrado, en la fecha de cada pago (las ventas, el ticket y los clientes siguen por
  // la fecha del servicio).
  const ventaPorId = new Map(raw.payments.map((p) => [p.id, p]));
  const ventaPorTurno = new Map(sales.filter((p) => p.appointment_id).map((p) => [p.appointment_id as string, p]));
  const cobradas = perf.ingresos.map((i, n) => {
    const venta = ((i.sale_id ? ventaPorId.get(i.sale_id) : undefined) ?? i.venta ?? null) as DetailPayment | null;
    const esSena = i.tipo === "sena" || i.tipo === "devolucion";
    // La seña es un pago del servicio que se señó: suma ahí, sin contar otro servicio. Retenida o devuelta va aparte.
    const estado = i.sena?.estado;
    const aparte = !esSena ? null : i.tipo === "devolucion" || estado === "returned" ? "Señas devueltas" : estado === "retained" ? "Señas retenidas" : null;
    const ventaSenada = esSena && !aparte && i.sena?.appointment_id ? (ventaPorTurno.get(i.sena.appointment_id) ?? null) : null;
    const servicioSena = aparte ?? ventaSenada?.service_name ?? i.sena?.service_name ?? "Señas";
    return {
      ...(venta ?? {}),
      id: `${i.sale_id ?? i.tipo}-${n}`,
      employee_id: i.employee_id,
      total: i.monto,
      amount: i.monto,
      created_at: i.fecha,
      tip_amount: 0,
      items: esSena ? ventaSenada?.items : venta?.items,
      service_name: esSena ? servicioSena : venta?.service_name,
      promotion_name: esSena ? ventaSenada?.promotion_name : venta?.promotion_name,
      senaAparte: aparte,
      esSena,
      // Descuento de la venta. En una venta pagada en partes, la parte que corresponde a este cobro.
      descuento: esSena || !venta ? 0 : descuentoDe(venta) * (i.tipo === "cobro" && payTotal(venta) > 0 ? Math.min(1, i.monto / payTotal(venta)) : 1),
    } as unknown as DetailPayment & { senaAparte: string | null; esSena: boolean; descuento: number };
  });

  // ── Servicios / productos ──
  const svc = new Map<string, { value: number; count: number }>();
  let ventasServicios = 0;
  let ventasProductos = 0;
  const prods = new Map<string, { value: number; count: number }>();
  const senasAparte = new Map<string, { value: number; count: number }>();
  for (const p of cobradas) {
    if (p.senaAparte) {
      const cur = senasAparte.get(p.senaAparte) ?? { value: 0, count: 0 };
      senasAparte.set(p.senaAparte, { value: cur.value + payTotal(p), count: cur.count + 1 });
      ventasServicios += payTotal(p);
      continue;
    }
    for (const l of linesOf(p)) {
      if (l.isProduct) {
        ventasProductos += l.amount;
        const prod = prods.get(l.name) ?? { value: 0, count: 0 };
        prods.set(l.name, { value: prod.value + l.amount, count: prod.count + (p.esSena ? 0 : l.qty) });
        continue;
      }
      ventasServicios += l.amount;
      const cur = svc.get(l.name) ?? { value: 0, count: 0 };
      cur.value += l.amount;
      cur.count += p.esSena ? 0 : l.qty;
      svc.set(l.name, cur);
    }
  }

  const svcVentas = new Map<string, { value: number; count: number }>();
  const prodVentas = new Map<string, { value: number; count: number }>();
  for (const p of sales) {
    for (const l of linesOf(p)) {
      if (l.isProduct) {
        if (l.amount <= 0) continue;
        const prod = prodVentas.get(l.name) ?? { value: 0, count: 0 };
        prodVentas.set(l.name, { value: prod.value + l.amount, count: prod.count + l.qty });
        continue;
      }
      const cur = svcVentas.get(l.name) ?? { value: 0, count: 0 };
      cur.value += l.amount;
      cur.count += l.qty;
      svcVentas.set(l.name, cur);
    }
  }

  const nameOf = new Map(perf.profesionales.map((p) => [p.id, p.name]));
  const proName = (id: string | null) => (id ? nameOf.get(id) ?? "Profesional" : "Sin profesional");

  const porProf = new Map<string, { value: number; count: number }>();
  const porProfVentas = new Map<string, { value: number; count: number }>();
  const sumarProf = (m: Map<string, { value: number; count: number }>, lista: DetailPayment[]) => {
    for (const p of lista) {
      const k = proName(p.employee_id);
      const cur = m.get(k) ?? { value: 0, count: 0 };
      cur.value += payTotal(p);
      cur.count += cuentaVenta(p);
      m.set(k, cur);
    }
  };
  // Una seña devuelta sin turno asociado no es de ningún profesional: no entra al reparto (se muestra aparte,
  // como en «Por servicio»), para que no aparezca «Sin profesional» con un importe negativo.
  sumarProf(porProf, cobradas.filter((p) => p.employee_id || p.senaAparte !== "Señas devueltas"));
  sumarProf(porProfVentas, sales);

  // ── Promos ──
  const promos = new Map<string, { value: number; count: number; extra: number }>();
  let sinPromo = { ventas: 0, facturado: 0 };
  let descuentoTotal = 0;
  for (const p of cobradas) {
    const name = (p.promotion_name ?? "").trim();
    const disc = p.descuento;
    descuentoTotal += disc;
    if (!name) {
      sinPromo = { ventas: sinPromo.ventas + 1, facturado: sinPromo.facturado + payTotal(p) };
      continue;
    }
    // "Promo AMIGOS" y "Promo Amigos" son la misma promo.
    const key = name.replace(/\s+/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    const cur = promos.get(key) ?? { value: 0, count: 0, extra: 0 };
    cur.value += payTotal(p);
    cur.count += 1;
    cur.extra += disc;
    promos.set(key, cur);
  }

  // ── Días / fechas / franjas ──
  const comBySale = new Map<string, number>();
  for (const c of perf.comisionesDetalle) {
    if (c.sale_id) comBySale.set(c.sale_id, (comBySale.get(c.sale_id) ?? 0) + Number(c.amount ?? 0));
  }
  // Las estadísticas de atención usan la fecha y hora del turno; sin turno, las de la venta.
  const inicioTurno = new Map(raw.appts.map((a) => [a.id, a.starts_at]));
  const atendidas = sales.map((p) => {
    const inicio = p.appointment_id ? inicioTurno.get(p.appointment_id) : undefined;
    return inicio ? { ...p, created_at: inicio } : p;
  });
  const noAbre = diasSinAbrir(raw);
  const dias = byWeekday(atendidas, comBySale, habitualBarbers(atendidas, raw), noAbre);
  // Promedio por profesional: lo cobrado ese día de la semana ÷ jornadas en que cada profesional atendió.
  const diasCobrados = byWeekday(cobradas, comBySale, habitualBarbers(cobradas, raw), noAbre).map((r) => {
    const atencion = dias.find((d) => d.label === r.label);
    const jornadas = atencion ? atencion.barberos * atencion.dias : 0;
    return { ...r, facturaPorBarbero: jornadas > 0 ? r.total / jornadas : 0 };
  });
  const { best, worst } = pickBestWorst(diasCobrados);
  const fechasVentas = new Set(atendidas.map((p) => arDateKey(p.created_at)));
  const hoy = arDateKey(new Date().toISOString());
  const fechasTrabajadas = new Set(
    [...fechasVentas, ...(raw.jornadas ?? [])].filter((d) => d.startsWith(monthKey) && d <= hoy),
  );
  const fechasMap = new Map<string, DateRow>();
  for (const p of cobradas) {
    const key = arDateKey(p.created_at);
    const cur = fechasMap.get(key) ?? { date: key, total: 0, ventas: 0 };
    cur.total += payTotal(p);
    cur.ventas += cuentaVenta(p);
    fechasMap.set(key, cur);
  }
  const porFecha = [...fechasMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const lastDayNum = new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0).getDate();
  const porQuincena: QuincenaRow[] = [
    { label: "Del 1 al 15", from: 1, to: 15 },
    { label: `Del 16 al ${lastDayNum}`, from: 16, to: lastDayNum },
  ].map((q) => {
    const rows = porFecha.filter((r) => {
      const day = Number(r.date.slice(8, 10));
      return day >= q.from && day <= q.to;
    });
    const tot = rows.reduce((s, r) => s + r.total, 0);
    const vts = rows.reduce((s, r) => s + r.ventas, 0);
    const dia = hoy.startsWith(monthKey) ? Number(hoy.slice(8, 10)) : hoy.slice(0, 7) < monthKey ? 0 : 99;
    const estado = dia > q.to ? "terminada" : dia >= q.from ? "en_curso" : "sin_empezar";
    return { label: q.label, estado, total: tot, ventas: vts, dias: rows.length, promedio: avg(tot, rows.length), ticket: avg(tot, vts) };
  });
  const FRANJAS = ["Mañana (antes de las 13)", "Tarde (13 a 18)", "Noche (desde las 18)"];
  const franjaOf = (p: DetailPayment) => {
    const h = arHour(p.created_at);
    return h < 13 ? FRANJAS[0] : h < 18 ? FRANJAS[1] : FRANJAS[2];
  };
  const enFranjas = (lista: DetailPayment[]) => {
    const franjas = new Map<string, { value: number; count: number }>();
    for (const p of lista) {
      const k = franjaOf(p);
      const cur = franjas.get(k) ?? { value: 0, count: 0 };
      cur.value += payTotal(p);
      cur.count += cuentaVenta(p);
      franjas.set(k, cur);
    }
    return [...franjas.entries()]
      .map(([label, v]) => ({ label, value: v.value, count: v.count }))
      .sort((a, b) => FRANJAS.indexOf(a.label) - FRANJAS.indexOf(b.label));
  };
  const porFranja = enFranjas(cobradas);
  const franjaVentas = enFranjas(atendidas);
  // Ventas por hora de atención: las franjas no duran lo mismo. Solo días terminados y ventas dentro del horario.
  const ventanas = ventanasDeAtencion([...fechasTrabajadas].filter((f) => f < hoy), raw);
  const LIMITES = [[0, 13 * 60], [13 * 60, 18 * 60], [18 * 60, 24 * 60]];
  const ritmo = LIMITES.map(([a, b]) => {
    let minutos = 0;
    for (const [x, y] of ventanas.values()) minutos += Math.max(0, Math.min(b, y) - Math.max(a, x));
    return { minutos, ventas: 0 };
  });
  for (const p of atendidas) {
    const v = ventanas.get(arDateKey(p.created_at));
    const [h, m] = fechaHoraAR(p.created_at).slice(11, 16).split(":").map(Number);
    const min = h * 60 + m;
    if (v && min >= v[0] && min < v[1]) ritmo[FRANJAS.indexOf(franjaOf(p))].ventas += cuentaVenta(p);
  }
  const porHora = Object.fromEntries(FRANJAS.map((f, i) => [f, ritmo[i].minutos >= 60 ? (ritmo[i].ventas * 60) / ritmo[i].minutos : null]));
  const propinas = sales.reduce((s, p) => s + Number(p.tip_amount ?? 0), 0);

  // ── Gastos ──
  const gTipo = new Map<string, { value: number; count: number }>();
  const gOrigen = new Map<string, { value: number; count: number }>();
  const gMedio = new Map<string, { value: number; count: number }>();
  const gCat = new Map<string, { value: number; count: number }>();
  const gSemana = new Map<string, { value: number; count: number }>();
  const gDia = new Map<string, number>();
  const add = (m: Map<string, { value: number; count: number }>, k: string, v: number) => {
    const cur = m.get(k) ?? { value: 0, count: 0 };
    cur.value += v;
    cur.count += 1;
    m.set(k, cur);
  };
  let gastosTotal = 0;
  for (const e of raw.expenses) {
    const amount = Number(e.amount ?? 0);
    gastosTotal += amount;
    add(gTipo, TIPO_DE_GASTO[e.type ?? ""] ?? "Sin tipo", amount);
    add(gOrigen, e.funds_source === "otros" ? "No descontado de caja" : "Descontado de caja", amount);
    const med = norm(e.payment_method);
    add(gMedio, med.startsWith("efect") ? "Efectivo" : med ? "Transferencia / cuenta" : "Sin medio", amount);
    if ((e.category ?? "").trim()) add(gCat, (e.category ?? "").trim(), amount);
    const day = Number((e.date ?? "").slice(8, 10)) || 1;
    add(gSemana, `Semana ${Math.min(5, Math.ceil(day / 7))} (días ${(Math.ceil(day / 7) - 1) * 7 + 1} al ${Math.min(Math.ceil(day / 7) * 7, new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0).getDate())})`, amount);
    if (e.date) gDia.set(e.date, (gDia.get(e.date) ?? 0) + amount);
  }
  const mayorDia = [...gDia.entries()].sort((a, b) => b[1] - a[1])[0];
  const daysInMonth = new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0).getDate();

  // ── Profesionales ──
  const comPorPro = new Map<string, { com: number; svc: number; prod: number }>();
  let comisionTotal = 0;
  let liquidada = 0;
  let comServ = 0;
  let comProd = 0;
  const registro = new Map(raw.commissions.map((c) => [c.sale_id, c]));
  for (const c of perf.comisionesDetalle) {
    const a = c.amount;
    comisionTotal += a;
    if (c.liquidada) liquidada += a;
    // Reparto entre servicios y productos en la proporción de la comisión de esa venta.
    const r = registro.get(c.sale_id);
    const entero = Number(r?.amount ?? 0);
    const parte = entero > 0 ? a / entero : 0;
    comServ += Number(r?.amount_services ?? 0) * parte;
    comProd += Number(r?.amount_products ?? 0) * parte;
    const cur = comPorPro.get(c.professional_id) ?? { com: 0, svc: 0, prod: 0 };
    cur.com += a;
    comPorPro.set(c.professional_id, cur);
  }
  const isStock = (a: DetailAdvance) => (a.note ?? "").startsWith("Retiro de stock:");
  const advByPro = new Map<string, { adel: number; cons: number }>();
  const advOrigen = new Map<string, { value: number; count: number }>();
  const stockProducts = new Map<string, { value: number; count: number }>();
  let adelantosTotal = 0;
  let consumosTotal = 0;
  let consumosPendientes = 0;
  const stockPros = new Map<string, { value: number; count: number; extra: number }>();
  for (const a of raw.advances) {
    const amount = Number(a.amount ?? 0);
    const cur = advByPro.get(a.professional_id ?? "") ?? { adel: 0, cons: 0 };
    if (isStock(a)) {
      consumosTotal += amount;
      cur.cons += amount;
      const prod = (a.note ?? "").replace("Retiro de stock:", "").replace(/\s*[x×]\s*\d+.*$/i, "").trim() || "Producto";
      add(stockProducts, prod, amount);
      const pendiente = a.settlement_run_id ? 0 : amount;
      consumosPendientes += pendiente;
      const quien = proName(a.professional_id);
      const deQuien = stockPros.get(quien) ?? { value: 0, count: 0, extra: 0 };
      stockPros.set(quien, { value: deQuien.value + amount, count: deQuien.count + 1, extra: deQuien.extra + pendiente });
    } else {
      adelantosTotal += amount;
      cur.adel += amount;
      add(advOrigen, a.funds_source === "externo" ? "No descontado de caja" : a.funds_source === "caja" ? "Descontado de caja" : "Sin origen registrado", amount);
    }
    advByPro.set(a.professional_id ?? "", cur);
  }
  const tipByPro = new Map<string, number>();
  for (const p of sales) {
    if (p.employee_id) tipByPro.set(p.employee_id, (tipByPro.get(p.employee_id) ?? 0) + Number(p.tip_amount ?? 0));
  }
  const filas = perf.profesionales
    .map((pr) => {
      const com = comPorPro.get(pr.id)?.com ?? 0;
      const adv = advByPro.get(pr.id) ?? { adel: 0, cons: 0 };
      const pagoNeto = com - pr.descuentoPuntualidad;
      return {
        id: pr.id,
        name: pr.name,
        facturacion: pr.facturacion,
        comision: com,
        comisionPct: pr.facturacion > 0 ? (com / pr.facturacion) * 100 : null,
        puntualidad: pr.descuentoPuntualidad,
        tardes: pr.tardes,
        ausencias: pr.ausencias,
        pagoNeto,
        adelantos: adv.adel,
        consumos: adv.cons,
        saldo: pagoNeto - adv.adel - adv.cons,
        propinas: tipByPro.get(pr.id) ?? 0,
      };
    })
    .sort((a, b) => b.facturacion - a.facturacion);

  // ── Ticket ──
  const ticketsOf = (list: DetailPayment[]) => list.map(payTotal);
  const allTickets = ticketsOf(sales);
  const tk = (list: DetailPayment[]) => ({ ventas: list.length, ticket: avg(list.reduce((s, p) => s + payTotal(p), 0), list.length) });
  // Combo: más de un servicio en la venta, o un servicio armado como combo ("Corte + Barba").
  const comboOf = (p: DetailPayment) => {
    const svcLines = linesOf(p).filter((l) => !l.isProduct);
    return svcLines.reduce((s, l) => s + l.qty, 0) > 1 || svcLines.some((l) => l.name.includes("+"));
  };
  const tkProf = new Map<string, { value: number; count: number }>();
  const tkMedio = new Map<string, { value: number; count: number }>();
  for (const p of sales) {
    add(tkProf, proName(p.employee_id), payTotal(p));
    add(tkMedio, norm(p.method ?? p.payment_method) || "otro", payTotal(p));
  }
  const toTicketRows = (m: Map<string, { value: number; count: number }>): ShareRow[] =>
    [...m.entries()]
      .map(([label, v]) => ({ label, value: avg(v.value, v.count), count: v.count }))
      .sort((a, b) => b.value - a.value);

  // ── Clientes ──
  const byId = new Map(clients.map((c) => [c.id, c]));
  const byName = new Map(clients.map((c) => [norm(c.name), c]));
  const served = new Map<string, { name: string; visitas: number; gasto: number; client?: DetailClient; anonimo?: boolean }>();
  for (const p of sales) {
    const nombreLimpio = norm(p.client_name);
    const anonimo = !p.client_id && (nombreLimpio === "" || nombreLimpio === "sin turno");
    const key = anonimo ? `anonimo:${p.id}` : clientKey(p);
    const cur = served.get(key) ?? {
      name: (p.client_name ?? "").trim() || "Cliente",
      visitas: 0,
      gasto: 0,
      client: anonimo ? undefined : (p.client_id ? byId.get(p.client_id) : undefined) ?? byName.get(norm(p.client_name)),
      anonimo,
    };
    cur.visitas += 1;
    cur.gasto += payTotal(p);
    served.set(key, cur);
  }
  const monthPrefix = monthKey;
  let nuevos = 0;
  let sinFicha = 0;
  let vip = 0;
  // "Sin agendar" es la ficha genérica de quien no se registró: junta a muchas personas, no es un cliente.
  const esGenerico = (s: { name: string; client?: DetailClient }) => norm(s.client?.name ?? s.name) === norm(NOMBRE_CLIENTE_GENERICO);
  const estado = new Map<string, { value: number; count: number }>();
  for (const s of served.values()) {
    if (!s.client) {
      sinFicha += 1;
      continue;
    }
    // Nuevo = vino por primera vez este mes, aunque haya reservado (y quedado con ficha) antes.
    if (arDateKey(s.client.firstVisitAt ?? s.client.created_at).startsWith(monthPrefix)) nuevos += 1;
    if (s.client.vipTag === "vip") vip += 1;
    if (esGenerico(s)) continue;
    add(estado, (s.client.grupo && NOMBRE_GRUPO[s.client.grupo]) || "Sin clasificar", 1);
  }
  const atendidos = served.size;
  const frec = new Map<string, { value: number; count: number }>();
  // Solo clientes con ficha: sin ella no se puede saber si la misma persona volvió.
  for (const s of served.values()) {
    if (!s.client || esGenerico(s)) continue;
    const k = s.visitas >= 3 ? "3 o más visitas" : s.visitas === 2 ? "2 visitas" : "1 visita";
    add(frec, k, 1);
  }
  const appts = raw.appts.filter((a) => a.status !== "blocked");
  const agendados = appts.length;
  // Cada estado cuenta solo turnos que ya pasaron, igual que su porcentaje; los que faltan (o los de hoy sin cobrar)
  // van aparte: todavía pueden cobrarse, cancelarse o no venir.
  const ahora = Date.now();
  const cobrado = (a: DetailAppt) => a.status === "charged" || a.status === "completed";
  const abierto = (a: DetailAppt) => a.status === "pending" || a.status === "confirmed";
  const falta = (a: DetailAppt) => !cobrado(a) && (Date.parse(a.starts_at) > ahora || (abierto(a) && arDateKey(a.starts_at) === hoy));
  const pasados = appts.filter((a) => !falta(a));
  const cuantos = (f: (a: DetailAppt) => boolean) => pasados.filter(f).length;
  const cancelados = cuantos((a) => a.status === "cancelled");
  const noAsistieron = cuantos((a) => a.status === "no_show");
  const tasaDe = (n: number) => (pasados.length > 0 ? (n / pasados.length) * 100 : null);

  const mejor = pickBestWorst(dias);
  const soloProducto = (p: DetailPayment) => !p.appointment_id && linesOf(p).every((l) => l.isProduct);
  const porLlegada = (p: DetailPayment) => !p.appointment_id && !soloProducto(p);
  const soloProductosCount = sales.filter(soloProducto).length;
  const sinTurnoCount = sales.filter(porLlegada).length;
  const conProducto = sales.filter((p) => linesOf(p).some((l) => l.isProduct)).length;

  return {
    ventasCount: sales.length,
    facturacion: {
      ventasServicios,
      ventasProductos,
      consumos: perf.consumosProfesionales,
      total: perf.facturacion,
      porServicio: groupRows(svc),
      porProducto: groupRows(prods),
      devueltasSinProfesional: cobradas.filter((p) => !p.employee_id && p.senaAparte === "Señas devueltas").reduce((t, p) => t + payTotal(p), 0),
      senasAparte: groupRows(senasAparte).filter((r) => Math.round(r.value) !== 0),
      consumosSinDescontar: perf.consumosSinDescontar,
      porProfesional: groupRows(porProf),
      porPromo: groupRows(promos),
      sinPromo,
      descuentoTotal,
      porDiaSemana: diasCobrados,
      mejorDia: best,
      peorDia: worst,
      porQuincena,
      porFranja,
      propinas,
    },
    gastos: {
      total: gastosTotal,
      cantidad: raw.expenses.length,
      porTipo: groupRows(gTipo),
      porOrigen: groupRows(gOrigen),
      porMedio: groupRows(gMedio),
      porCategoria: groupRows(gCat),
      porSemana: [...gSemana.entries()]
        .map(([label, v]) => ({ label, value: v.value, count: v.count }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      mayores: gastosPorNombre(raw.expenses).slice(0, 5),
      promedioPorDia: gastosTotal / daysInMonth,
      porcentajeDeFacturacion: perf.facturacion > 0 ? (gastosTotal / perf.facturacion) * 100 : null,
      diaMayorGasto: mayorDia ? { date: mayorDia[0], total: mayorDia[1] } : null,
    },
    profesionales: {
      filas,
      comisionTotal,
      comisionServicios: comServ,
      comisionProductos: comProd,
      incluidaEnLiquidacion: liquidada,
      sinLiquidar: comisionTotal - liquidada,
      puntualidadTotal: perf.descuentoPuntualidad,
      tardes: perf.profesionales.reduce((s, p) => s + p.tardes, 0),
      ausencias: perf.profesionales.reduce((s, p) => s + p.ausencias, 0),
      adelantosTotal,
      adelantosPorOrigen: groupRows(advOrigen),
      consumosTotal,
      consumosPorProducto: groupRows(stockProducts),
      consumosPorProfesional: groupRows(stockPros),
      consumosPendientes,
      propinasTotal: propinas,
      comisionSobreFacturacion: perf.facturacion > 0 ? (comisionTotal / perf.facturacion) * 100 : null,
    },
    ventas: {
      total: sales.length,
      anuladas: { count: voided.length, monto: voided.reduce((s, p) => s + payTotal(p), 0) },
      sinCobrar: { count: pending.length, monto: perf.pendienteDeCobro },
      conTurno: sales.length - sinTurnoCount - soloProductosCount,
      sinTurno: sinTurnoCount,
      soloProductos: soloProductosCount,
      conCombo: sales.filter((p) => linesOf(p).some((l) => !l.isProduct && l.name.includes("+"))).length,
      variosServicios: sales.filter((p) => linesOf(p).reduce((s, l) => s + (l.isProduct ? 0 : l.qty), 0) > 1).length,
      conProducto,
      porServicio: groupRows(svcVentas).map((r) => ({ ...r, value: r.count ?? 0, extra: r.value })),
      porProducto: groupRows(prodVentas).map((r) => ({ ...r, value: r.count ?? 0, extra: r.value })),
      porProfesional: groupRows(porProfVentas).map((r) => ({ ...r, value: r.count ?? 0, extra: r.value })).sort((a, b) => b.value - a.value),
      porDiaSemana: dias,
      porFranja: franjaVentas.map((r) => ({ ...r, value: r.count ?? 0, extra: r.value, porHora: porHora[r.label] ?? null })),
      promedioPorDia: avg(sales.length, fechasTrabajadas.size || fechasVentas.size),
      diasConVentas: fechasVentas.size,
      diasTrabajados: fechasTrabajadas.size || fechasVentas.size,
      mejorDia: [...dias].filter((d) => d.dias > 0).sort((a, b) => b.ventas / b.dias - a.ventas / a.dias)[0] ?? mejor.best,
    },
    ticket: {
      promedio: avg(total, sales.length),
      mediana: median(allTickets),
      maximo: allTickets.length ? Math.max(...allTickets) : 0,
      minimo: allTickets.length ? Math.min(...allTickets) : 0,
      q1: quantile(allTickets, 0.25),
      q3: quantile(allTickets, 0.75),
      porProfesional: toTicketRows(tkProf),
      porDiaSemana: dias,
      porMedio: toTicketRows(tkMedio),
      conPromo: tk(sales.filter((p) => (p.promotion_name ?? "").trim())),
      sinPromo: tk(sales.filter((p) => !(p.promotion_name ?? "").trim())),
      conTurno: tk(sales.filter((p) => p.appointment_id)),
      sinTurno: tk(sales.filter(porLlegada)),
      unServicio: tk(sales.filter((p) => !comboOf(p))),
      combo: tk(sales.filter(comboOf)),
      soloServicios: tk(sales.filter((p) => linesOf(p).every((l) => !l.isProduct))),
      conProductos: tk(sales.filter((p) => linesOf(p).some((l) => l.isProduct) && linesOf(p).some((l) => !l.isProduct))),
    },
    clientes: {
      atendidos,
      nuevos,
      recurrentes: Math.max(0, atendidos - sinFicha - nuevos),
      sinFicha,
      vip,
      porEstado: groupRows(estado),
      frecuencia: [...frec.entries()]
        .map(([label, v]) => ({ label, value: v.value, count: v.count }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      // "Sin agendar" es la ficha genérica de quien no se registró: no es un cliente real.
      topClientes: [...served.values()]
        .filter((c) => c.name.trim().toLowerCase() !== NOMBRE_CLIENTE_GENERICO.toLowerCase() && !c.anonimo)
        .sort((a, b) => b.gasto - a.gasto)
        .slice(0, 5)
        .map((s) => ({ id: s.client?.id ?? null, name: s.name, visitas: s.visitas, gasto: s.gasto })),
      turnos: {
        agendados,
        cobrados: cuantos(cobrado),
        cancelados,
        noAsistieron,
        sinCerrar: cuantos(abierto),
        proximos: agendados - pasados.length,
        tasaCancelacion: tasaDe(cancelados),
        tasaNoAsistencia: tasaDe(noAsistieron),
      },
      ventasSinTurno: sinTurnoCount,
    },
  };
}
