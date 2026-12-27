// Ingresos del Asesor IA: lo EFECTIVAMENTE cobrado en el mes, en la fecha en que se pagó, sin importar cuándo se
// hizo el servicio.
//   · Venta cobrada en el momento → en la fecha de la venta (sin la parte pagada antes como seña).
//   · Venta que quedó pendiente o parcial → cada pago, en la fecha de ese pago. Lo no cobrado no suma.
//   · Seña → el día en que se aprobó; su devolución resta el día en que se devuelve.
//   · Comisiones → acompañan al cobro: la de una venta pendiente entra a medida que se habilita al cobrar.
// Funciones puras: no leen ni modifican datos.
import { saleIngreso } from "@/lib/senas-contable";
import { distributeCobroByMethod, isCountableCajaPayment, type PaymentSplitRaw } from "@/lib/caja-cierre";

export type VentaDeCobro = {
  id: string;
  status?: string | null;
  total?: number | null;
  amount?: number | null;
  method?: string | null;
  payment_method?: string | null;
  splits?: PaymentSplitRaw[] | null;
  employee_id?: string | null;
  client_id?: string | null;
  client_name?: string | null;
  service_name?: string | null;
  items?: unknown;
  promotion_name?: string | null;
  original_amount?: number | null;
  discount?: number | null;
  appointment_id?: string | null;
  branch_id?: string | null;
  created_at: string;
  payment_collections?: unknown;
};
export type CobroDelMes = {
  id: string;
  payment_id: string | null;
  amount: number | null;
  method: string | null;
  collected_at: string;
  venta?: VentaDeCobro | null;
};
export type SenaDelMes = {
  id: string;
  type: string;
  amount: number | null;
  method: string | null;
  created_at: string;
  employee_id?: string | null;
  // Turno señado: la seña es un pago adelantado de ese servicio, no un servicio aparte.
  appointment_id?: string | null;
  service_name?: string | null;
  estado?: string | null;
};
export type ComisionHabilitada = {
  amount: number | null;
  collected_at: string;
  sale_id: string | null;
  professional_id: string | null;
  liquidada?: boolean;
  sale_status?: string | null;
};
export type Ingreso = {
  tipo: "venta" | "cobro" | "sena" | "devolucion";
  fecha: string;
  monto: number;
  employee_id: string | null;
  sale_id: string | null;
  // Datos de la venta cobrada otro día (puede ser de un mes anterior).
  venta?: VentaDeCobro | null;
  // Seña: el turno y el servicio que se señó, y en qué quedó.
  sena?: { appointment_id: string | null; service_name: string | null; estado: string | null };
};

const anulada = (s: string | null | undefined) => s === "anulado" || s === "reembolsado";

/** ¿La plata de esta venta entra por sus pagos (quedó pendiente o parcial en algún momento)? */
export function entraPorCobros(p: VentaDeCobro, conCobros: ReadonlySet<string>): boolean {
  if (!isCountableCajaPayment(p.status)) return true;
  return (Array.isArray(p.payment_collections) && p.payment_collections.length > 0) || conCobros.has(p.id);
}

const medioDeSena = (m: string | null | undefined) => (m === "cuenta" ? "transfer" : m === "efectivo" || !m ? "cash" : m);

export function ingresosDelMes({
  ventas,
  cobros,
  senas,
  devoluciones,
}: {
  ventas: VentaDeCobro[];
  cobros: CobroDelMes[];
  senas: SenaDelMes[];
  devoluciones: Array<{ amount: number | null; date?: string | null; payment_method?: string | null }>;
}) {
  const conCobros = new Set(cobros.map((c) => String(c.payment_id)));
  const porId = new Map(ventas.map((v) => [v.id, v]));
  const ingresos: Ingreso[] = [];
  const metodos = new Map<string, number>();
  const sumarMetodo = (key: string, monto: number) => metodos.set(key, (metodos.get(key) ?? 0) + monto);

  for (const p of ventas) {
    if (anulada(p.status) || entraPorCobros(p, conCobros)) continue;
    ingresos.push({ tipo: "venta", fecha: p.created_at, monto: saleIngreso(p), employee_id: p.employee_id ?? null, sale_id: p.id });
    const dist = distributeCobroByMethod(Number(p.total ?? p.amount ?? 0), 0, p.method ?? p.payment_method ?? null, Array.isArray(p.splits) ? p.splits : null);
    for (const [key, v] of Object.entries(dist)) if (key !== "sena") sumarMetodo(key, v.monto);
  }
  for (const c of cobros) {
    const venta = c.venta ?? porId.get(String(c.payment_id)) ?? null;
    if (anulada(venta?.status)) continue;
    const monto = Number(c.amount ?? 0);
    ingresos.push({ tipo: "cobro", fecha: c.collected_at, monto, employee_id: venta?.employee_id ?? null, sale_id: c.payment_id, venta });
    const dist = distributeCobroByMethod(monto, 0, c.method, null);
    for (const [key, v] of Object.entries(dist)) sumarMetodo(key, v.monto);
  }
  for (const s of senas) {
    const monto = (s.type === "retiro" ? -1 : 1) * Number(s.amount ?? 0);
    ingresos.push({ tipo: s.type === "retiro" ? "devolucion" : "sena", fecha: s.created_at, monto, employee_id: s.employee_id ?? null, sale_id: null,
      sena: { appointment_id: s.appointment_id ?? null, service_name: s.service_name ?? null, estado: s.estado ?? null },
    });
    sumarMetodo(medioDeSena(s.method), monto);
  }
  for (const d of devoluciones) {
    const monto = -Number(d.amount ?? 0);
    ingresos.push({ tipo: "devolucion", fecha: `${d.date ?? ""}T12:00:00-03:00`, monto, employee_id: null, sale_id: null });
    sumarMetodo(medioDeSena(d.payment_method === "transferencia" ? "cuenta" : d.payment_method), monto);
  }
  return {
    ingresos,
    total: ingresos.reduce((s, i) => s + i.monto, 0),
    metodos: [...metodos.entries()].map(([key, monto]) => ({ key, monto })).sort((a, b) => b.monto - a.monto),
  };
}

/** Comisiones del mes con el mismo criterio que los ingresos. */
export function comisionesDelMes({
  ventas,
  cobros,
  comisiones,
  habilitadas,
}: {
  ventas: VentaDeCobro[];
  cobros: CobroDelMes[];
  comisiones: Array<{ sale_id: string | null; professional_id: string | null; amount: number | null; settlement_run_id?: string | null }>;
  habilitadas: ComisionHabilitada[];
}) {
  const conCobros = new Set(cobros.map((c) => String(c.payment_id)));
  const contado = new Set(ventas.filter((p) => !anulada(p.status) && !entraPorCobros(p, conCobros)).map((p) => p.id));
  const filas: Array<{ sale_id: string; professional_id: string; amount: number; liquidada: boolean }> = [];
  for (const c of comisiones) {
    if (!c.sale_id || !c.professional_id || !contado.has(c.sale_id)) continue;
    filas.push({ sale_id: c.sale_id, professional_id: c.professional_id, amount: Number(c.amount ?? 0), liquidada: Boolean(c.settlement_run_id) });
  }
  for (const h of habilitadas) {
    if (!h.sale_id || !h.professional_id || anulada(h.sale_status)) continue;
    filas.push({ sale_id: h.sale_id, professional_id: h.professional_id, amount: Number(h.amount ?? 0), liquidada: Boolean(h.liquidada) });
  }
  return filas;
}
