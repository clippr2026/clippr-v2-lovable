// Rendimiento mensual del negocio — Asesor IA → Rendimiento.
//
// Los resultados económicos cuentan lo EFECTIVAMENTE cobrado en el mes, en la fecha de cada pago (ver
// ingresos-cobrados.ts): lo pendiente no suma ni resta comisión hasta que se cobra. Las ventas, el ticket y los
// clientes atendidos siguen contando por la fecha del servicio. Los gastos cuentan TODOS (descontados de caja o no).
// Lo que se les paga a los profesionales (comisiones de lo cobrado, neto de puntualidad) se descuenta de la ganancia.
// Los productos que un profesional retira del inventario "a cuenta" (adelanto con nota "Retiro de stock: …") son un
// ingreso del mes en que se retiran.
import { diaAR } from "@/lib/fecha-ar";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import {
  dayBoundsBA,
  distributeCobroByMethod,
  isCountableCajaPayment,
  type PaymentSplitRaw,
} from "@/lib/caja-cierre";
import {
  comisionesDelMes,
  ingresosDelMes,
  type CobroDelMes,
  type ComisionHabilitada,
  type Ingreso,
  type SenaDelMes,
} from "@/lib/ingresos-cobrados";

export type MonthlyPaymentRow = {
  id: string;
  total: number | null;
  amount: number | null;
  tip_amount: number | null;
  // Costo financiero del medio de pago (débito/crédito/QR) de la venta.
  fee_amount?: number | null;
  status: string | null;
  method: string | null;
  payment_method: string | null;
  splits: PaymentSplitRaw[] | null;
  employee_id: string | null;
  client_id: string | null;
  client_name: string | null;
  created_at: string;
  // Corrección de un cobro de un día cerrado (registro de ajuste): suma su importe, pero no es otra venta ni otra atención.
  adjustment_of_payment_id?: string | null;
  payment_collections?: unknown;
  // Con fecha: el saldo se canceló y ya no se espera cobrarlo.
  debt_cancelled_at?: string | null;
};
export type MonthlyCollectionRow = {
  id: string;
  payment_id: string | null;
  amount: number | null;
  method: string | null;
  fee_amount?: number | null;
};
export type MonthlyExpenseRow = {
  id: string;
  amount: number | null;
  type: string | null;
  funds_source: string | null;
  date?: string | null;
  // Si el gasto es la devolución de una seña (el ingreso original de esa seña nunca fue una venta del mes).
  deposit_id?: string | null;
  payment_method?: string | null;
};
export type MonthlyConsumoRow = {
  id: string;
  amount: number | null;
  professional_id: string | null;
  advanced_at?: string | null;
  // null = todavía no se le descontó al profesional en una liquidación.
  settlement_run_id?: string | null;
};
export type MonthlyCommissionRow = { sale_id: string | null; professional_id: string | null; amount: number | null; settlement_run_id?: string | null };
export type MonthlyAttendanceRow = {
  employee_id: string | null;
  status: string | null;
  discount_amount_applied: number | null;
  date?: string | null;
};

export type MonthlyRawData = {
  payments: MonthlyPaymentRow[];
  // Cobros (payment_collections) de las ventas pendientes/parcial DEL MES, se hayan
  // cobrado cuando se hayan cobrado.
  collections: MonthlyCollectionRow[];
  // Pagos cobrados EN el mes (por su fecha), de ventas de este mes o de anteriores.
  collectionsMes?: CobroDelMes[];
  // Comisiones habilitadas EN el mes por cobros de ventas que habían quedado pendientes.
  commissionEvents?: ComisionHabilitada[];
  // Señas aprobadas (y devueltas) en el mes.
  senas?: SenaDelMes[];
  expenses: MonthlyExpenseRow[];
  commissions: MonthlyCommissionRow[];
  attendance: MonthlyAttendanceRow[];
  // Productos retirados del inventario por un profesional, anotados como adelanto.
  consumos: MonthlyConsumoRow[];
  // Fecha (hora de Argentina) de la primera venta del negocio: sirve para saber qué mes fue
  // el de arranque. null si todavía no hay ventas o no se pudo leer.
  startDate?: string | null;
  employees: { id: string; full_name: string | null }[];
};

export type MonthlyProfessional = {
  id: string;
  name: string;
  facturacion: number;
  ventas: number;
  comision: number;
  tardes: number;
  ausencias: number;
  descuentoPuntualidad: number;
};

export type MonthlyPerformance = {
  monthKey: string;
  // Facturación cobrada = lo que entró en el mes (ventas cobradas, pagos de deudas, señas) + los productos
  // que los profesionales retiraron a cuenta y ya se les descontaron al liquidar. Las propinas NO entran (son plata del cliente para el profesional).
  facturacion: number;
  // La facturación cobrada sin los consumos.
  cobrado: number;
  ingresos: Ingreso[];
  comisionesDetalle: Array<{ sale_id: string; professional_id: string; amount: number; liquidada: boolean }>;
  ventas: number;
  ticket: number;
  clientes: number;
  propinas: number;
  // Costos financieros: lo que descuentan los medios de pago (no es un gasto cargado: sale de cada cobro).
  comisionesMedios: number;
  // Facturación cobrada − costos financieros.
  ingresosNetos: number;
  gastosTotal: number;
  gastosCaja: number;
  gastosExternos: number;
  // Devoluciones de señas: no se cuentan como gasto (la seña devuelta nunca entró como venta); se informan aparte.
  devolucionesSena: number;
  gastosPorTipo: { tipo: string; total: number }[];
  // Productos que los profesionales retiraron "a cuenta" y ya se les descontaron al liquidar.
  consumosProfesionales: number;
  // Los que todavía no se descontaron: no están cobrados, no suman en la facturación.
  consumosSinDescontar: number;
  consumosCount: number;
  // Ganancia = facturación cobrada − gastos − pago a profesionales.
  ganancia: number;
  margen: number | null;
  comisiones: number;
  // Descuento de puntualidad aplicado (positivo = se le descontó; negativo = ajuste a favor).
  descuentoPuntualidad: number;
  // ¿Estaba activada la puntualidad ese mes? (hay asistencia registrada o descuentos en el mes).
  puntualidadActiva: boolean;
  // Lo que se le paga a los profesionales por el mes: comisiones − descuento de puntualidad.
  pagoProfesionales: number;
  metodos: { key: string; monto: number }[];
  profesionales: MonthlyProfessional[];
  pendienteDeCobro: number;
  // ¿Sirve de base para comparar el mes siguiente? Solo deja de servir un mes de arranque
  // (ver partialStart): cuando el negocio ya estaba en marcha, un mes con pocas ventas igual
  // se compara.
  representative: boolean;
  // Mes de arranque: el negocio empezó a usar la app pasado el comienzo de ese mes (por
  // ejemplo, la primera venta fue el 12). Se muestra normal, pero no sirve de base de
  // comparación para el mes siguiente.
  partialStart: boolean;
  startDate: string | null;
  hasData: boolean;
};

// Carga + cálculo de UN mes. La usan el Rendimiento mensual y el resto del Asesor IA
// (Salud del negocio, informes mensuales), así todos muestran los mismos números.
//
// `uptoDay` (opcional): solo cuenta hasta ese día del mes (inclusive). Sirve para comparar
// el mes en curso contra el MISMO período del mes anterior (del 1 al 3 contra del 1 al 3),
// en vez de contra el mes completo.
export async function loadMonthlyPerformance(
  businessId: string,
  branchId: string | null,
  monthKey: string,
  uptoDay?: number,
): Promise<MonthlyPerformance> {
  const raw = await fetchMonthlyRawDataCached(businessId, branchId, monthKey);
  const perf = computeMonthlyPerformance(monthKey, uptoDay ? truncateRawToDay(raw, uptoDay) : raw);
  if (uptoDay) {
    // Si se recorta el mes (mismo período), "tuvo actividad todo el mes" se evalúa igual
    // sobre el mes completo, no sobre los pocos días recortados.
    const full = computeMonthlyPerformance(monthKey, raw);
    return {
      ...perf,
      representative: full.representative,
      partialStart: full.partialStart,
      startDate: full.startDate,
    };
  }
  return perf;
}

const AR_TZ = "America/Argentina/Buenos_Aires";
const dayOfIso = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const dia = diaAR(iso);
  return dia ? Number(dia.slice(8, 10)) : null;
};
const dayOfDate = (date: string | null | undefined): number | null =>
  date && /^\d{4}-\d{2}-\d{2}/.test(date) ? Number(date.slice(8, 10)) : null;

// Recorta los datos crudos de un mes a los días 1..day (hora de Argentina).
export function truncateRawToDay(raw: MonthlyRawData, day: number): MonthlyRawData {
  const payments = raw.payments.filter((p) => (dayOfIso(p.created_at) ?? 99) <= day);
  const ids = new Set(payments.map((p) => p.id));
  return {
    ...raw,
    payments,
    collections: raw.collections.filter((c) => c.payment_id && ids.has(c.payment_id)),
    expenses: raw.expenses.filter((e) => (dayOfDate(e.date) ?? 99) <= day),
    commissions: raw.commissions.filter((c) => c.sale_id && ids.has(c.sale_id)),
    attendance: raw.attendance.filter((a) => (dayOfDate(a.date) ?? 99) <= day),
    consumos: raw.consumos.filter((c) => (dayOfIso(c.advanced_at) ?? 99) <= day),
    collectionsMes: (raw.collectionsMes ?? []).filter((c) => (dayOfIso(c.collected_at) ?? 99) <= day),
    commissionEvents: (raw.commissionEvents ?? []).filter((c) => (dayOfIso(c.collected_at) ?? 99) <= day),
    senas: (raw.senas ?? []).filter((c) => (dayOfIso(c.created_at) ?? 99) <= day),
  };
}

// Fecha de la primera venta de la sucursal (o del negocio, sin sucursal elegida), hora de Argentina. Una sucursal nueva
// tiene su propio mes de arranque aunque el negocio lleve años. Se pide una sola vez por un rato.
const startCache = new Map<string, { at: number; promise: Promise<string | null> }>();
function fetchStartDateCached(businessId: string, branchId: string | null): Promise<string | null> {
  const clave = `${businessId}|${branchId ?? ""}`;
  const hit = startCache.get(clave);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.promise;
  const promise = (async () => {
    try {
      let q = supabase
        .from("payments")
        .select("created_at")
        .eq("business_id", businessId)
        .not("status", "in", "(anulado,reembolsado)");
      if (branchId) q = q.eq("branch_id", branchId);
      const { data } = await q.order("created_at", { ascending: true }).limit(1);
      const iso = (data as any[] | null)?.[0]?.created_at as string | undefined;
      return iso ? arDay(iso) : null;
    } catch {
      return null;
    }
  })();
  startCache.set(clave, { at: Date.now(), promise });
  return promise;
}

// Caché corta de los datos crudos por mes: el mes anterior se pide dos veces (completo y
// recortado al mismo día) y no hace falta bajar los cobros dos veces.
const rawCache = new Map<string, { at: number; promise: Promise<MonthlyRawData> }>();
/** Después de registrar un cobro: lo próximo que se pida sale de la base, no de lo guardado hace unos segundos. */
export const olvidarMesesGuardados = () => rawCache.clear();
function fetchMonthlyRawDataCached(businessId: string, branchId: string | null, monthKey: string) {
  const key = `${businessId}|${branchId ?? ""}|${monthKey}`;
  const hit = rawCache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.promise;
  const promise = fetchMonthlyRawData(businessId, branchId, monthKey);
  rawCache.set(key, { at: Date.now(), promise });
  promise.catch(() => rawCache.delete(key));
  return promise;
}

export function monthBounds(monthKey: string): { start: Date; end: Date; firstDay: string; lastDay: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDayNum = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstDay = `${monthKey}-01`;
  const lastDay = `${monthKey}-${String(lastDayNum).padStart(2, "0")}`;
  return { start: dayBoundsBA(firstDay).start, end: dayBoundsBA(lastDay).end, firstDay, lastDay };
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("es-AR", { month: "long", timeZone: "UTC" });
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${y}`;
}

const EXPENSE_TYPE_LABEL: Record<string, string> = {
  fijo: "Fijo",
  variable: "Variable",
  ocasional: "Ocasional",
};

export function computeMonthlyPerformance(monthKey: string, raw: MonthlyRawData): MonthlyPerformance {
  // Todas las ventas del mes salvo las anuladas/reembolsadas.
  const ventasMes = raw.payments.filter((p) => p.status !== "anulado" && p.status !== "reembolsado");
  const paymentTotal = (p: MonthlyPaymentRow) => Number(p.total ?? p.amount ?? 0);
  const ventasTotal = ventasMes.reduce((s, p) => s + paymentTotal(p), 0);
  const cobrosMes = raw.collectionsMes ?? [];
  const idsConCobros = new Set(cobrosMes.map((c) => String(c.payment_id)));
  // Lo que falta cobrar de las ventas de este mes (informativo: no suma en ningún resultado).
  const sinCobrar = ventasMes
    .filter((p) => !isCountableCajaPayment(p.status) && !p.debt_cancelled_at)
    .reduce((s, p) => {
      const cobros = [...raw.collections.filter((c) => c.payment_id === p.id), ...cobrosMes.filter((c) => c.payment_id === p.id)];
      const unicos = new Map(cobros.map((c) => [c.id, Number(c.amount ?? 0)]));
      return s + Math.max(0, paymentTotal(p) - [...unicos.values()].reduce((a, b) => a + b, 0));
    }, 0);
  const countable = ventasMes.filter((p) => isCountableCajaPayment(p.status));
  const ventas = ventasMes.filter((p) => !p.adjustment_of_payment_id).length;
  const ticket = ventas > 0 ? Math.round(ventasTotal / ventas) : 0;
  const propinas = countable.reduce((s, p) => s + Number(p.tip_amount ?? 0), 0);

  // Clientes atendidos: personas identificadas una sola vez (por id o por nombre); una venta
  // "sin turno" o sin nombre es una visita anónima y cuenta aparte, nunca se junta con otras.
  const clientesSet = new Set<string>();
  for (const p of ventasMes) {
    if (p.adjustment_of_payment_id) continue;
    const name = p.client_name?.trim().toLowerCase() ?? "";
    const anonimo = !p.client_id && (name === "" || name === "sin turno");
    clientesSet.add(anonimo ? `anonimo:${p.id}` : String(p.client_id || name));
  }

  // Gastos: todos suman; se separa cuánto salió de la caja y cuánto de Fondos externos.
  let gastosTotal = 0;
  let gastosExternos = 0;
  const porTipo = new Map<string, number>();
  let devolucionesSena = 0;
  const devoluciones: MonthlyExpenseRow[] = [];
  for (const e of raw.expenses) {
    const amount = Number(e.amount ?? 0);
    if (e.deposit_id) {
      devoluciones.push(e);
      devolucionesSena += amount;
      continue;
    }
    gastosTotal += amount;
    if (e.funds_source === "otros") gastosExternos += amount;
    const tipo = EXPENSE_TYPE_LABEL[String(e.type ?? "")] ?? "Sin clasificar";
    porTipo.set(tipo, (porTipo.get(tipo) ?? 0) + amount);
  }
  const gastosCaja = gastosTotal - gastosExternos;

  const entradas = ingresosDelMes({ ventas: raw.payments, cobros: cobrosMes, senas: raw.senas ?? [], devoluciones });

  // Por profesional.
  const nombre = new Map(raw.employees.map((e) => [e.id, e.full_name || "Profesional"]));
  const pro = new Map<string, MonthlyProfessional>();
  const proOf = (id: string): MonthlyProfessional => {
    let row = pro.get(id);
    if (!row) {
      row = {
        id,
        name: nombre.get(id) ?? "Profesional",
        facturacion: 0,
        ventas: 0,
        comision: 0,
        tardes: 0,
        ausencias: 0,
        descuentoPuntualidad: 0,
      };
      pro.set(id, row);
    }
    return row;
  };
  for (const p of ventasMes) {
    if (p.employee_id && !p.adjustment_of_payment_id) proOf(p.employee_id).ventas += 1;
  }
  for (const i of entradas.ingresos) {
    if (i.employee_id) proOf(i.employee_id).facturacion += i.monto;
  }

  const comisionesDetalle = comisionesDelMes({
    ventas: raw.payments,
    cobros: cobrosMes,
    comisiones: raw.commissions,
    habilitadas: raw.commissionEvents ?? [],
  });
  let comisiones = 0;
  for (const c of comisionesDetalle) {
    comisiones += c.amount;
    proOf(c.professional_id).comision += c.amount;
  }
  for (const a of raw.attendance) {
    if (!a.employee_id) continue;
    const r = proOf(a.employee_id);
    if (a.status === "tarde") r.tardes += 1;
    if (a.status === "ausente") r.ausencias += 1;
    r.descuentoPuntualidad += Number(a.discount_amount_applied ?? 0);
  }

  const descuentoPuntualidad = raw.attendance.reduce((s, a) => s + Number(a.discount_amount_applied ?? 0), 0);
  const pagoProfesionales = comisiones - descuentoPuntualidad;
  const sumaConsumos = (lista: MonthlyConsumoRow[]) => lista.reduce((s, c) => s + Number(c.amount ?? 0), 0);
  const consumosSinDescontar = sumaConsumos(raw.consumos.filter((c) => c.settlement_run_id === null));
  const consumosProfesionales = sumaConsumos(raw.consumos) - consumosSinDescontar;
  const facturacion = entradas.total + consumosProfesionales;
  const cobrado = entradas.total;
  // Comisión del cobro inicial de cada venta del mes + la de los cobros posteriores de saldos hechos en el mes.
  const comisionesMedios =
    Math.round(
      (ventasMes.reduce((a, p) => a + (Number(p.total ?? 0) < 0 ? Number(p.fee_amount ?? 0) || 0 : Math.max(0, Number(p.fee_amount ?? 0))), 0) +
        cobrosMes.reduce((a, c) => a + Number((c as { fee_amount?: unknown }).fee_amount ?? 0), 0)) *
        100,
    ) / 100;
  const ingresosNetos = facturacion - comisionesMedios;
  const ganancia = facturacion - comisionesMedios - gastosTotal - pagoProfesionales;
  const margen = facturacion > 0 ? (ganancia / facturacion) * 100 : null;

  const pendienteDeCobro = sinCobrar;

  const partialStart = isStartMonth(monthKey, raw.startDate ?? null);

  return {
    monthKey,
    facturacion,
    cobrado,
    ingresos: entradas.ingresos,
    comisionesDetalle,
    ventas,
    ticket,
    clientes: clientesSet.size,
    propinas,
    comisionesMedios,
    ingresosNetos,
    gastosTotal,
    gastosCaja,
    gastosExternos,
    devolucionesSena,
    gastosPorTipo: [...porTipo.entries()].map(([tipo, total]) => ({ tipo, total })).sort((a, b) => b.total - a.total),
    ganancia,
    margen,
    comisiones,
    descuentoPuntualidad,
    puntualidadActiva: raw.attendance.length > 0 || descuentoPuntualidad !== 0,
    pagoProfesionales,
    consumosProfesionales,
    consumosSinDescontar,
    consumosCount: raw.consumos.length,
    metodos: entradas.metodos,
    profesionales: [...pro.values()].sort((a, b) => b.facturacion - a.facturacion),
    pendienteDeCobro,
    representative: !partialStart,
    partialStart,
    startDate: raw.startDate ?? null,
    hasData: ventas > 0 || gastosTotal > 0 || consumosProfesionales > 0 || entradas.ingresos.length > 0,
  };
}

const arDay = diaAR;

// Si la primera venta del negocio cae pasados los primeros días de un mes, ese mes es de arranque
// y el mes siguiente no se compara contra él. Regla general para todos los negocios: hasta el
// día 5 inclusive se considera un mes completo; desde el día 6, mes de arranque.
export const START_MONTH_GRACE_DAYS = 5;
export function isStartMonth(monthKey: string, startDate: string | null): boolean {
  if (!startDate || startDate.slice(0, 7) !== monthKey) return false;
  return Number(startDate.slice(8, 10)) > START_MONTH_GRACE_DAYS;
}


// Comparaciones del mes en curso: se hacen con DÍAS COMPLETOS (hasta ayer) en ambos meses. Comparar "hasta hoy" con el
// día de hoy a medias contra el mismo día entero del mes anterior exageraba las caídas. null si todavía no terminó ningún día.
export function comparableUptoDay(todayDay: number): number | null {
  return todayDay > 1 ? todayDay - 1 : null;
}

// Variación porcentual contra el mes anterior (null si no hay base para comparar).
export function variationPct(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

const IN_CHUNK = 150;

export async function fetchMonthlyRawData(
  businessId: string,
  branchId: string | null,
  monthKey: string,
): Promise<MonthlyRawData> {
  const { start, end, firstDay, lastDay } = monthBounds(monthKey);
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  // branch_id = null nunca se excluye (mismo criterio que Caja).
  const branchFilter = branchId ? `branch_id.eq.${branchId},branch_id.is.null` : null;

  const payments = await fetchAllRows<MonthlyPaymentRow>((from, to) => {
    let q = supabase
      .from("payments")
      .select("id,total,amount,tip_amount,fee_amount,status,method,payment_method,splits,employee_id,client_id,client_name,created_at,adjustment_of_payment_id,debt_cancelled_at,payment_collections(id)")
      .eq("business_id", businessId)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .not("status", "in", "(anulado,reembolsado)")
      .order("id", { ascending: true });
    if (branchFilter) q = q.or(branchFilter);
    return q.range(from, to) as any;
  });

  // Todo lo que depende de los cobros del mes se pide EN PARALELO (antes eran ocho pedidos uno detrás de otro, y en el
  // celular con datos cada ida y vuelta suma).
  const pendientesIds = payments.filter((p) => p.status === "pendiente" || p.status === "parcial").map((p) => p.id);
  const ventaIds = payments.map((p) => p.id);

  const pedirPorLotes = async <T,>(ids: string[], pedir: (lote: string[]) => PromiseLike<{ data: unknown }>): Promise<T[]> => {
    const lotes: string[][] = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) lotes.push(ids.slice(i, i + IN_CHUNK));
    const respuestas = await Promise.all(lotes.map((l) => pedir(l)));
    return respuestas.flatMap((r) => ((r.data ?? []) as T[]));
  };

  const delMes = Promise.all([
    // Pagos cobrados en el mes, con su venta (que puede ser de un mes anterior).
    fetchAllRows<any>((from, to) => {
      let q = supabase
        .from("payment_collections")
        .select(
          "id,payment_id,amount,fee_amount,method,collected_at,payments(id,status,total,amount,method,payment_method,employee_id,client_id,client_name,service_name,items,promotion_name,original_amount,discount,appointment_id,created_at)",
        )
        .eq("business_id", businessId)
        .gte("collected_at", startIso)
        .lte("collected_at", endIso)
        .order("id", { ascending: true });
      if (branchFilter) q = q.or(branchFilter);
      return q.range(from, to) as any;
    }),
    // Comisiones habilitadas por esos cobros.
    fetchAllRows<any>((from, to) =>
      supabase
        .from("commission_collection_events" as any)
        .select("id,amount,collected_at,commission_records(sale_id,professional_id,settlement_run_id,payments(status,branch_id))")
        .eq("business_id", businessId)
        .gte("collected_at", startIso)
        .lte("collected_at", endIso)
        .order("id", { ascending: true })
        .range(from, to) as any,
    ),
    // Señas: cuentan el día en que se aprueban (y restan el día en que se devuelven).
    fetchAllRows<any>((from, to) => {
      let q = supabase
        .from("cash_movements" as any)
        .select("id,type,amount,method,created_at,deposit_id")
        .eq("business_id", businessId)
        .not("deposit_id", "is", null)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .order("id", { ascending: true });
      if (branchFilter) q = q.or(branchFilter);
      return q.range(from, to) as any;
    }),
  ]).then(async ([cobros, eventos, movimientos]) => {
    // De qué profesional es cada seña (el del turno señado). Si no se puede leer, queda sin profesional.
    const profPorDeposito = new Map<string, string>();
    const turnoPorDeposito = new Map<string, { appointment_id: string | null; service_name: string | null; estado: string | null }>();
    try {
      const ids = Array.from(new Set(movimientos.map((m: any) => m.deposit_id as string)));
      const depositos = await pedirPorLotes<{ id: string; appointment_id: string | null; status: string | null }>(ids, (lote) =>
        supabase.from("appointment_deposits" as any).select("id,appointment_id,status").in("id", lote) as any,
      );
      const turnos = await pedirPorLotes<{ id: string; employee_id: string | null; service_name: string | null }>(
        depositos.map((d) => d.appointment_id).filter(Boolean) as string[],
        (lote) => supabase.from("appointments").select("id,employee_id,service_name").in("id", lote),
      );
      const porTurno = new Map(turnos.map((t) => [t.id, t]));
      for (const d of depositos) {
        const t = d.appointment_id ? porTurno.get(d.appointment_id) : null;
        const e = t?.employee_id;
        turnoPorDeposito.set(d.id, { appointment_id: d.appointment_id, service_name: t?.service_name ?? null, estado: d.status });
        if (e) profPorDeposito.set(d.id, e);
      }
    } catch {
      profPorDeposito.clear();
      turnoPorDeposito.clear();
    }
    const uno = (x: any) => (Array.isArray(x) ? x[0] : x) ?? null;
    return {
      collectionsMes: cobros.map((c: any) => ({ ...c, venta: uno(c.payments) })) as CobroDelMes[],
      commissionEvents: eventos
        .map((e: any) => {
          const r = uno(e.commission_records);
          const venta = uno(r?.payments);
          return {
            amount: e.amount,
            collected_at: e.collected_at,
            sale_id: r?.sale_id ?? null,
            professional_id: r?.professional_id ?? null,
            liquidada: Boolean(r?.settlement_run_id),
            sale_status: venta?.status ?? null,
            branch_id: venta?.branch_id ?? null,
          };
        })
        .filter((e: any) => !branchId || !e.branch_id || e.branch_id === branchId) as ComisionHabilitada[],
      senas: movimientos.map((m: any) => ({ ...m, ...turnoPorDeposito.get(m.deposit_id), employee_id: profPorDeposito.get(m.deposit_id) ?? null })) as SenaDelMes[],
    };
  });

  const [collections, expenses, commissions, attendance, consumos, employeesRes, startDate] = await Promise.all([
    // Cobros de las ventas pendientes/parcial de ESTE mes, se hayan cobrado cuando se hayan cobrado.
    pedirPorLotes<MonthlyCollectionRow>(pendientesIds, (lote) =>
      supabase.from("payment_collections").select("id,payment_id,amount,method").eq("business_id", businessId).in("payment_id", lote),
    ),
    fetchAllRows<MonthlyExpenseRow>((from, to) => {
      let q = supabase
        .from("expenses")
        .select("id,amount,type,funds_source,date,deposit_id,payment_method")
        .eq("business_id", businessId)
        .gte("date", firstDay)
        .lte("date", lastDay)
        .order("id", { ascending: true });
      if (branchFilter) q = q.or(branchFilter);
      return q.range(from, to) as any;
    }),
    // Comisiones de las ventas del mes.
    pedirPorLotes<MonthlyCommissionRow>(ventaIds, (lote) =>
      supabase.from("commission_records" as any).select("sale_id,professional_id,amount,settlement_run_id").eq("business_id", businessId).in("sale_id", lote) as any,
    ),
    // Puntualidad y retiros de stock: si estas tablas no existen/fallan, el resto igual se muestra.
    fetchAllRows<MonthlyAttendanceRow>((from, to) =>
      supabase
        .from("attendance_confirmations" as any)
        .select("employee_id,status,discount_amount_applied,date")
        .eq("business_id", businessId)
        .gte("date", firstDay)
        .lte("date", lastDay)
        .order("id", { ascending: true })
        .range(from, to) as any,
    ).catch(() => [] as MonthlyAttendanceRow[]),
    fetchAllRows<MonthlyConsumoRow>((from, to) =>
      supabase
        .from("professional_advances" as any)
        .select("id,amount,professional_id,advanced_at,settlement_run_id")
        .eq("business_id", businessId)
        .gte("advanced_at", startIso)
        .lte("advanced_at", endIso)
        .ilike("note", "Retiro de stock:%")
        .order("id", { ascending: true })
        .range(from, to) as any,
    ).catch(() => [] as MonthlyConsumoRow[]),
    supabase.from("employees").select("id,full_name,branch_id").eq("business_id", businessId),
    fetchStartDateCached(businessId, branchId),
  ]);
  const employees = employeesRes.data;
  const { collectionsMes, commissionEvents: eventosCobro, senas } = await delMes;
  // Baja de comisión por la corrección de un cobro de un día cerrado: queda como descuento para la próxima
  // liquidación (no como registro de comisión) y cuenta, en negativo, el día de la corrección — mismo criterio
  // que una comisión habilitada en el mes. Si la venta se anula después, no cuenta (como su comisión).
  let bajasCorreccion: ComisionHabilitada[] = [];
  try {
    const { data: bajas } = await (supabase
      .from("commission_adjustment_queue" as any)
      .select("sale_id,professional_id,commission_amount,created_at,applied_settlement_run_id")
      .eq("business_id", businessId)
      .eq("origen", "correccion")
      .eq("concepto", "comision")
      .eq("kind", "deduccion")
      .gte("created_at", startIso)
      .lte("created_at", endIso) as any);
    const filas = (bajas ?? []) as Array<{ sale_id: string; professional_id: string; commission_amount: number; created_at: string; applied_settlement_run_id: string | null }>;
    const ventas = await pedirPorLotes<{ id: string; status: string | null; branch_id: string | null }>(
      Array.from(new Set(filas.map((f) => f.sale_id))),
      (lote) => supabase.from("payments").select("id,status,branch_id").in("id", lote) as any,
    );
    const porId = new Map(ventas.map((v) => [v.id, v]));
    bajasCorreccion = filas
      .filter((f) => !branchId || !porId.get(f.sale_id)?.branch_id || porId.get(f.sale_id)?.branch_id === branchId)
      .map((f) => ({
        amount: -Number(f.commission_amount ?? 0),
        collected_at: f.created_at,
        sale_id: f.sale_id,
        professional_id: f.professional_id,
        liquidada: Boolean(f.applied_settlement_run_id),
        sale_status: porId.get(f.sale_id)?.status ?? null,
      }));
  } catch {
    bajasCorreccion = [];
  }
  const commissionEvents = [...(eventosCobro ?? []), ...bajasCorreccion];

  // Con una sucursal elegida, la puntualidad y los retiros de stock son solo de sus profesionales
  // (esas tablas no guardan la sucursal): una sucursal nueva arranca en 0.
  const deLaSucursal = branchId
    ? new Set(((employees ?? []) as any[]).filter((e) => e.branch_id === branchId).map((e) => e.id as string))
    : null;
  const enSucursal = (id: string | null | undefined) => !deLaSucursal || (!!id && deLaSucursal.has(id));

  return {
    payments,
    collections,
    collectionsMes,
    commissionEvents,
    senas,
    expenses,
    commissions,
    attendance: deLaSucursal ? attendance.filter((a: any) => enSucursal(a.employee_id)) : attendance,
    consumos: deLaSucursal ? consumos.filter((c: any) => enSucursal(c.professional_id)) : consumos,
    startDate,
    employees: (employees ?? []) as any[],
  };
}
