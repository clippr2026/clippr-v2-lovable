import { leerConfigActual } from "@/lib/config-sucursal";
import { sucursalSecundariaActiva } from "@/hooks/use-auth";
import * as React from "react";
import { DEFAULT_COMMISSION_RULE, normalizeCommissionRule, type CommissionRule } from "@/lib/commission-rule";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { loadCajaSession } from "@/components/cash-register/session-actions";
import {
  type EmployeeServiceOverrideMap,
  type EmployeeCommissionMap,
  type Promotion,
  backfillPromotionVigencia,
} from "@/lib/service-pricing";
import { applyCatalogOrder, extractCatalogOrderMap } from "@/lib/catalog-order";
import { cajaOpenRangeStartDate, cajaDateKey, cajaDateKeyBA, filterToDayBA, type PendingCierre } from "@/lib/caja-cierre";
import { fetchAllRows, type PageResult } from "@/lib/supabase-paginate";

const MANUAL_PENDING_KEY = "clippr_pending_manual_charges";

// Envuelve fetchAllRows con la MISMA forma que produce Promise.allSettled
// para el resto del batch de runLoad ({status:"fulfilled", value:{data,
// error}}) — así payRes/expRes se siguen leyendo con el mismo patrón
// `.status === "fulfilled" && !X.value.error` que ya usa el resto del
// código de abajo, sin tener que tocar ningún consumidor downstream.
// Nunca "rechaza": un error de paginación se refleja en `value.error`,
// igual que un error de Supabase en cualquier otra query del batch.
async function pagedSettled<T>(
  queryPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ status: "fulfilled"; value: { data: T[] | null; error: { message: string } | null } }> {
  try {
    const data = await fetchAllRows(queryPage);
    return { status: "fulfilled", value: { data, error: null } };
  } catch (e) {
    return { status: "fulfilled", value: { data: null, error: { message: (e as Error).message } } };
  }
}

// Aviso instantáneo entre pestañas/ventanas del MISMO navegador (no
// reemplaza al canal realtime de Supabase, que es el que cruza entre
// dispositivos distintos — este es un refuerzo que no depende de la red ni
// de que la tabla tenga Realtime habilitado en el proyecto de Supabase).
// Se llama después de enviar/cobrar/rechazar un pendiente para que
// cualquier otra pestaña de Caja abierta en la misma máquina se actualice
// al instante, sin esperar el round-trip de Supabase Realtime.
const CAJA_BROADCAST_CHANNEL = "clippr-caja-pendientes";
// Instancia única a nivel de módulo, nunca cerrada explícitamente — crear
// un BroadcastChannel y llamar postMessage() + close() en el mismo tick
// (como hacía la versión anterior) corre el riesgo real de cerrar el canal
// antes de que el mensaje llegue a otras pestañas, según el navegador.
let cajaBroadcastChannel: BroadcastChannel | null = null;
function getCajaBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!cajaBroadcastChannel) {
    try {
      cajaBroadcastChannel = new BroadcastChannel(CAJA_BROADCAST_CHANNEL);
    } catch {
      return null;
    }
  }
  return cajaBroadcastChannel;
}
export function notifyCajaPendientesChanged() {
  try {
    getCajaBroadcastChannel()?.postMessage("changed");
  } catch {
    // Safari en modo privado, etc. — el canal realtime sigue cubriendo esto.
  }
}

export type ClientLiteResult = {
  id: string;
  name: string;
  phone: string | null;
  email?: string | null;
  birth_date?: string | null;
  /** Últimos 4 números del teléfono (para mostrar «••••0131» a quien no puede ver el WhatsApp). */
  telefonoFin?: string | null;
};

/**
 * Server-side client search for the Caja cobro picker. Replaces loading every
 * client up front: searches by name/phone/email with ILIKE (accelerated by the
 * pg_trgm indexes) and returns only the top matches.
 */
export async function searchClientsLite(
  businessId: string,
  query: string,
  limit = 8,
): Promise<ClientLiteResult[]> {
  const s = query.trim().replace(/[%,()]/g, " ").trim();
  if (!s) return [];
  // El servidor aplica los permisos de cada rol: solo clientes de las sucursales propias (o, para el profesional, los
  // suyos y sin contacto), más la ficha de otra sucursal cuyo teléfono se escribió completo (así no se duplica).
  const { data, error } = await supabase.rpc("clientes_buscar_v1" as never, {
    p_business: businessId,
    p_texto: s,
    p_limite: limit,
  } as never);
  if (error) return [];
  return ((data ?? []) as Array<{ id: string; full_name: string | null; phone: string | null; email: string | null; birth_date: string | null }>).map((r) => ({
    id: r.id,
    name: (r as { full_name?: string | null }).full_name ?? "Sin nombre",
    phone: r.phone,
    email: r.email,
    birth_date: r.birth_date,
    telefonoFin: (r as { telefono_fin?: string | null }).telefono_fin ?? null,
  }));
}

type LocalManualPendingCharge = {
  id: string;
  business_id: string;
  employee_id: string | null;
  client_name: string | null;
  service_name: string | null;
  service_price: number | null;
  starts_at: string;
  notes?: string | null;
  status?: string | null;
};

function readLocalManualPendingCharges(businessId: string): LocalManualPendingCharge[] {
  if (typeof window === "undefined") return [];
  try {
    const rows = JSON.parse(window.localStorage.getItem(MANUAL_PENDING_KEY) || "[]") as LocalManualPendingCharge[];
    return rows.filter((item) => item.business_id === businessId);
  } catch {
    return [];
  }
}

export type Service = {
  id: string;
  name: string;
  price: number;
  duration?: number | null;
  category?: string | null;
  is_active?: boolean;
  stock?: number | null;
  is_catalog?: boolean;
  image?: string | null;
  image_position?: string | null;
  // % de descuento por pago en efectivo (Configuración → Servicios →
  // "Precio en efectivo") — mismo criterio que resolveServicePricing.
  cash_discount?: number | null;
  // Precio en efectivo ya resuelto (resolveServicePricing.effectivePrice,
  // con el override del profesional si corresponde) — null = no tiene
  // precio en efectivo configurado. No lo completa este hook: cada
  // NuevaVentaTab lo calcula localmente (necesita el profesional elegido
  // en el carrito, que es estado propio de esa pantalla, no de la carga
  // de datos general de Caja).
  cashPrice?: number | null;
  // Tope de la base de comisión (resolveServicePricing.commissionCapPrice)
  // — a diferencia de cashPrice, nunca null solo porque el profesional
  // desactivó su "Precio en efectivo" público sin cargar un valor propio.
  // Tampoco lo completa este hook, mismo motivo que cashPrice.
  commissionCap?: number | null;
};

export type Employee = {
  id: string;
  name: string;
  commission_pct: number | null;
  commission_fixed: number | null;
  avatar_url?: string | null;
  // Toggle explícito por profesional (Equipo → [profesional] → Comisiones)
  // — un profesional con esto en false nunca genera comisión por sus
  // ventas, sin importar commission_pct/commission_fixed/overrides por
  // servicio (ver registerPayment en register-payment.ts, que es quien
  // realmente lo aplica). Default true si la columna no vino en el select
  // (no debería pasar, employees.commission_enabled es NOT NULL).
  commission_enabled: boolean;
};

export type ClientLite = {
  id: string;
  name: string;
  phone: string | null;
  email?: string | null;
  birth_date?: string | null;
};

export type HistorialEvento = { time: string; user: string; action: string; ts?: string };

export type Payment = {
  id: string;
  business_id?: string | null;
  total: number | null;
  amount: number | null;
  method: string | null;
  payment_method?: string | null;
  client_name: string | null;
  service_name: string | null;
  created_at: string;
  employee_id: string | null;
  employee_name?: string | null;
  appointment_id: string | null;
  charged_by?: string | null;
  charge_type?: "auto" | "manual" | "caja" | string | null;
  status?: string | null;
  // Cuánto de total/amount se cobró efectivamente hasta ahora (ver
  // 20261023010000_pending_payments_schema.sql) — == total cuando
  // status=cobrado; < total cuando status en (pendiente, parcial). El
  // saldo pendiente es total - collected_amount.
  collected_amount?: number | null;
  // Con fecha: el saldo se canceló y ya no se cobra.
  debt_cancelled_at?: string | null;
  observations?: string | null;
  // Descuento aplicado ($) y precio de lista previo, mismas columnas que
  // escribe registerPayment (register-payment.ts) — discount, no
  // discount_amount (esa columna no existe en payments). Propina: nunca
  // sumada dentro de total/amount, columna aparte.
  discount?: number | null;
  original_amount?: number | null;
  tip_amount?: number | null;
  // Pago múltiple — un cobro con splits se reparte proporcionalmente entre
  // sus medios reales (ver distributeCobroByMethod en caja-cierre.ts) en
  // vez de caer entero en `method`, que en un pago múltiple puede no
  // reflejar ningún medio real usado. receipt_path: comprobante de ESE
  // componente puntual (ver attachReceiptToPaymentSplit, payment-
  // receipts.ts) — null/ausente hasta que se adjunta uno, nunca para el
  // componente en efectivo.
  splits?: Array<{ method?: string | null; amount?: number | null; receipt_path?: string | null }> | null;
  // Ítems de la venta (registerPayment los guarda siempre) — id/nombre/
  // monto YA multiplicado por cantidad/qty/is_catalog. Detalle de venta
  // lo usa para un retiro de stock pagado (producto/cantidad/precio
  // unitario/total), sin depender de parsear service_name como texto.
  items?: Array<{
    id: string | null;
    name: string;
    amount: number;
    qty: number;
    is_catalog: boolean;
  }> | null;
  // Historial completo ("Envió a caja"/"Cobró"/"Rechazó", con el usuario
  // real de cada acción) — para turnos sale de appointments.cobro_events
  // (traído acá con una consulta aparte, ver load()); para ventas de
  // mostrador sin turno, del marcador [[HIST]] en observations. Resuelto
  // acá, en la capa de datos compartida, para que ningún consumidor tenga
  // que reconstruirlo por su cuenta desde un cache local que puede no
  // tener el evento (ej. "Envió a caja" escrito desde el dispositivo del
  // profesional, nunca sincronizado en el dispositivo de Caja).
  cobro_events?: HistorialEvento[];
  // Instante ISO real de "Envió a caja" si existe, si no `created_at` —
  // para ordenar por cuándo se originó la venta, no por cuándo se cobró
  // (cobrar un pendiente no debe correrlo de lugar en las listas).
  sort_ts?: string;
};

// Un renglón de payment_collections (ver 20261023010000_pending_payments_schema.sql)
// — un cobro de un pago pendiente/parcial, fechado por collected_at (la
// fecha REAL del cobro, nunca la de la venta original). amount puede ser
// negativo (reversión, ver reverse_payment_collection). Definido acá (no en
// use-caja-summary.ts, que es quien realmente lo carga) para que
// useCajaData pueda declarar el campo en su propio tipo de retorno sin un
// import circular — use-caja-summary.ts ya importa Payment/Expense/
// HistorialEvento desde este archivo, nunca al revés.
export type PaymentCollectionRow = {
  id: string;
  payment_id: string;
  amount: number;
  // Comisión del medio de pago de este cobro (negativa en una reversión).
  fee_amount?: number;
  method: string | null;
  branch_id: string | null;
  collected_at: string;
  collected_by_name?: string | null;
  // 'externo': cobro que no pasó por la caja (no suma al efectivo ni al dinero en cuenta).
  funds_source?: string | null;
  // Snapshot de la venta original (embed vía FK) — incluye total/
  // collected_amount/status para poder armar la fila agrupada "venta +
  // cobros de hoy" sin una segunda consulta, aunque la venta sea de un día
  // anterior (no está en paymentsToday).
  payments?: {
    client_name: string | null;
    service_name: string | null;
    employee_id: string | null;
    total: number | null;
    amount: number | null;
    collected_amount: number | null;
    status: string | null;
    created_at: string;
  } | null;
};

export type PendingCharge = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  service_price: number | null;
  employee_id: string | null;
  starts_at: string;
  notes?: string | null;
  status?: string | null;
  // Quién y cuándo lo envió a caja ("Alan → Envió a caja") — viene ya
  // resuelto acá (de appointments.cobro_events para turnos, o del propio
  // registro para ventas de mostrador sin turno) para no depender de un
  // historial local por dispositivo que puede no tener el evento.
  events?: { time: string; user: string; action: string }[];
  // Timestamp real de cuándo se envió (ISO) — para ordenar Pendientes por
  // más reciente primero, no por nombre/cliente ni por la fecha del turno.
  sentAt?: string;
  // Promoción PREVISTA al agendar (Agenda/Mi Agenda) — solo para
  // preseleccionar en el cobro; Caja decide si se mantiene, cambia o quita.
  promotion_id?: string | null;
  promotion_snapshot?: { name: string; discountType: string; discountValue: string } | null;
};

export type Expense = {
  id: string;
  name?: string | null;
  amount: number | null;
  type?: string | null;
  category: string | null;
  payment_method: string | null;
  // 'caja' | 'otros' | null (histórico = Caja del día). Ver lib/expense-origin.ts.
  funds_source?: string | null;
  date?: string | null;
  note?: string | null;
  created_at?: string | null;
  user_id?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  created_by?: string | null;
};

export type ApprovalMode = "auto" | "manual";
export type PaymentMethodsConfig = {
  efectivo: boolean;
  transferencia: boolean;
  tarjeta: boolean;
  mp: boolean;
  cuentaDni: boolean;
};

/** Estado posible de la jornada de caja */
export type CajaStatus =
  | "open"         // sesión abierta → operar normalmente
  | "closed_today" // cerrada manualmente el mismo día, antes de las 00:00 → mostrar "Reabrir caja"
  | "closed"       // cerrada y ya pasó la medianoche → mostrar "Abrir caja"
  | "no_session";  // nunca se abrió hoy → mostrar "Abrir caja"

function computeCajaStatus(params: {
  sessionId: string | null;
  sessionStatus: string | null;   // "open" | "closed"
  closedAt: string | null;        // ISO string when closed
}): CajaStatus {
  const { sessionId, sessionStatus, closedAt } = params;

  if (!sessionId || sessionStatus !== "closed") {
    if (!sessionId) return "no_session";
    return "open";
  }

  // Session is closed — was it closed today?
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const closedDate = closedAt ? closedAt.slice(0, 10) : null;

  if (closedDate === todayStr) {
    return "closed_today"; // same calendar day → can reopen
  }
  return "closed"; // different day
}

// Cache en memoria, a nivel de módulo (no useState/useRef: tiene que
// sobrevivir a que este hook se desmonte y vuelva a montar, ej. salir de
// Caja y volver) — el último snapshot completo de datos por negocio.
// Al volver a montar, si hay un snapshot de ESTE MISMO negocio, se
// hidrata sincrónicamente antes de lanzar la carga real (ver load() más
// abajo), así la pantalla muestra los últimos valores conocidos al
// instante en vez de otra vez $0/loading — la carga real sigue
// corriendo de fondo y termina reemplazando estos valores sin parpadeo
// (mismo mecanismo que ya usa hasLoadedRef para los refrescos silenciosos
// dentro de un mismo montaje). Nunca se sirve el cache de OTRO negocio —
// el chequeo `cached.businessId === businessId` de abajo lo garantiza.
type CajaDataCache = {
  businessId: string;
  // Multi-sucursal (fundación): el cache tiene que distinguir sucursal,
  // no solo negocio — si no, cambiar de sucursal mostraría por un
  // instante los datos de la OTRA sucursal (cache hit por businessId)
  // antes de que la carga real (ya filtrada por branch_id) los reemplace.
  branchId: string | null;
  services: Service[];
  employees: Employee[];
  promotions: Promotion[];
  paymentsToday: Payment[];
  expensesToday: Expense[];
  pendingCierre: PendingCierre | null;
  cashSessionId: string | null;
  cajaStatus: CajaStatus;
  pendingCount: number;
  pendingAmount: number;
  pendingCharges: PendingCharge[];
  pendingCountPrevious: number;
  pendingAmountPrevious: number;
  pendingChargesPrevious: PendingCharge[];
  employeeServiceOverrides: EmployeeServiceOverrideMap;
  employeeCommissions: EmployeeCommissionMap;
  commissionRule: CommissionRule;
  approvalMode: ApprovalMode;
  approvalModeEnabled: boolean;
  paymentMethods: PaymentMethodsConfig;
};
let cajaDataCache: CajaDataCache | null = null;

export function useCajaData() {
  const { businessId, profile, activeBranchId, branchesLoading } = useAuth();
  // "Última key conocida" — se reescribe en CADA render, sincrónicamente
  // (no en un efecto): así runLoad() siempre puede leer el businessId/
  // activeBranchId más actual al entrar, sin importar con qué closure vieja
  // haya quedado atrapada la llamada que la disparó (ver requestReload).
  const liveKeyRef = React.useRef<{ businessId: string | null; activeBranchId: string | null }>({
    businessId,
    activeBranchId,
  });
  liveKeyRef.current = { businessId, activeBranchId };

  const [loading, setLoading] = React.useState(true);
  const [approvalMode, setApprovalModeState] = React.useState<ApprovalMode>("auto");
  const [approvalModeEnabled, setApprovalModeEnabled] = React.useState(false);
  const [paymentMethods, setPaymentMethods] = React.useState<PaymentMethodsConfig>({
    efectivo: true, transferencia: true, tarjeta: true, mp: true, cuentaDni: false,
  });
  const [services, setServices] = React.useState<Service[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  // Promociones de la sucursal — misma fuente/criterio que Agenda, el editor
  // (Configuración → Promociones) y la Página Pública (branch_settings.
  // schedule._promotions, NUNCA business_settings, que es un espejo viejo
  // sin actualizar). El checkout de Caja decide qué mostrar según servicio/
  // profesional según isPromotionCurrentlyValid + isPromotionApplicable,
  // nunca filtrado acá.
  const [promotions, setPromotions] = React.useState<Promotion[]>([]);
  const [paymentsToday, setPaymentsToday] = React.useState<Payment[]>([]);
  const [expensesToday, setExpensesToday] = React.useState<Expense[]>([]);
  // Caja vencida (ver cajaOpenRangeStartDate) — paymentsToday/expensesToday ya
  // vienen filtrados desde SU fecha de apertura cuando esto no es null, no
  // desde "hoy". Expuesto acá para que cualquier pantalla que use este
  // hook pueda, si quiere, mostrar de dónde vienen realmente estos totales.
  const [pendingCierre, setPendingCierre] = React.useState<PendingCierre | null>(null);
  const [cashSessionId, setCashSessionId] = React.useState<string | null>(null);
  const [cajaStatus, setCajaStatus] = React.useState<CajaStatus>("no_session");
  const [pendingCount, setPendingCount] = React.useState(0);
  const [pendingAmount, setPendingAmount] = React.useState(0);
  const [pendingCharges, setPendingCharges] = React.useState<PendingCharge[]>([]);
  // Pendientes que ya existían ANTES del último cierre de caja — se separan
  // de pendingCharges para que un pendiente de un día anterior no se mezcle
  // con los de hoy en la vista principal (pedido explícito), pero sin
  // perderlo: sigue siendo cobrable/rechazable desde acá.
  const [pendingCountPrevious, setPendingCountPrevious] = React.useState(0);
  const [pendingAmountPrevious, setPendingAmountPrevious] = React.useState(0);
  const [pendingChargesPrevious, setPendingChargesPrevious] = React.useState<PendingCharge[]>([]);
  // Precio personalizado por profesional-servicio (Equipo → Editar
  // profesional → Comisiones). Único mapa que consume el resolver
  // compartido `resolveServicePricing` — ver src/lib/service-pricing.ts.
  const [employeeServiceOverrides, setEmployeeServiceOverrides] =
    React.useState<EmployeeServiceOverrideMap>({});
  // Comisión por servicio (Equipo → [profesional] → Servicios → "%
  // comisión"/"Monto fijo" por cada uno) — mapa SEPARADO del de arriba (ese
  // es precio/duración, este es comisión). Ya se guardaba pero nada lo leía
  // al cobrar: registerPayment() solo miraba employees.commission_pct/
  // commission_fixed (general), así que un profesional con comisión
  // configurada por servicio nunca generaba fila en commission_records.
  const [employeeCommissions, setEmployeeCommissions] =
    React.useState<EmployeeCommissionMap>({});
  const [commissionRule, setCommissionRule] = React.useState<CommissionRule>(DEFAULT_COMMISSION_RULE);
  // Single-flight + 1 recarga pendiente — reemplaza el viejo esquema de
  // "numerar cada load() y descartar el que llegue desordenado". Con 5
  // disparadores independientes (mount, cambio de sucursal, realtime en 2
  // tablas, BroadcastChannel, 2 CustomEvent) ese esquema podía invalidar
  // TODAS las respuestas antes de que alguna llegara a comitear, dejando
  // Caja permanentemente en $0/[] (ninguna llamada ganaba la carrera nunca).
  // Ahora solo puede haber UN runLoad() en vuelo: mientras hay uno corriendo,
  // cualquier otro disparo solo prende reloadRequestedRef — no arranca un
  // fetch paralelo. Al terminar el que está en vuelo, si quedó algo
  // pendiente, se ejecuta UNA sola recarga más (nunca una por cada evento
  // encolado) y listo. Ver requestReload() más abajo.
  const inFlightRef = React.useRef(false);
  const reloadRequestedRef = React.useRef(false);
  const reloadReasonRef = React.useRef("");
  const chainRef = React.useRef<Promise<void>>(Promise.resolve());
  // Revalidación silenciosa: "loading" (que dispara las pantallas
  // "Cargando…") solo se prende para la carga inicial. Los refrescos
  // posteriores — realtime, BroadcastChannel, o el refresh() manual tras
  // enviar/cobrar/rechazar — mantienen los datos anteriores visibles hasta
  // que los nuevos están listos, sin parpadeo.
  const hasLoadedRef = React.useRef(false);
  const loadedBusinessIdRef = React.useRef<string | null>(null);

  // TEMPORAL — logging para encontrar qué dispara cada load() en
  // producción (pedido explícito: identificar la causa exacta antes de
  // tocar nada más). Sacar una vez confirmado cuál es el disparador real.
  //
  // runLoad NO depende de [businessId, activeBranchId] — a propósito. Si
  // dependiera de ellos, cada cambio de sucursal recrearía esta función y
  // el useEffect de montaje volvería a dispararla en cadena (exactamente el
  // patrón que alimentaba el storm de loads concurrentes). En vez de cerrar
  // sobre esos valores, lee liveKeyRef.current AL ENTRAR — así, aunque esta
  // ejecución haya sido encolada por requestReload() y arranque más tarde,
  // siempre toma el negocio/sucursal más actual, nunca uno viejo atrapado
  // en un closure. De acá en adelante, dentro de esta función, `businessId`
  // y `activeBranchId` son constantes LOCALES (shadow) con ese valor fijo
  // para toda la duración de esta llamada — el resto del cuerpo (sin
  // cambios) sigue usándolas igual que antes.
  const runLoad = React.useCallback(async (reason: string = "unknown") => {
    const { businessId, activeBranchId } = liveKeyRef.current;
    // eslint-disable-next-line no-console
    console.log(`[Caja refresh] ${reason} @ ${new Date().toISOString()}`);
    if (!businessId) { setLoading(false); return; }
    // ¿Sigue vigente esta key (negocio+sucursal) en este instante? Si
    // cambió mientras esta llamada esperaba un await, se descarta sin
    // comitear nada — el efecto que reacciona a [businessId, activeBranchId]
    // ya se encargó de pedir una recarga para la key nueva.
    const keyMatches = () =>
      liveKeyRef.current.businessId === businessId && liveKeyRef.current.activeBranchId === activeBranchId;
    if (loadedBusinessIdRef.current !== businessId) {
      loadedBusinessIdRef.current = businessId;
      hasLoadedRef.current = false;
      // Volver a Caja (o el primer montaje de este componente en la
      // sesión) con un cache de ESTE negocio Y ESTA sucursal disponible:
      // hidratar todo de una — nunca el de otro negocio/sucursal, evita
      // mostrar datos viejos ajenos aunque sea por un instante.
      if (cajaDataCache && cajaDataCache.businessId === businessId && cajaDataCache.branchId === activeBranchId) {
        const cached = cajaDataCache;
        setServices(cached.services);
        setEmployees(cached.employees);
        setPromotions(cached.promotions);
        setPaymentsToday(cached.paymentsToday);
        setExpensesToday(cached.expensesToday);
        setPendingCierre(cached.pendingCierre);
        setCashSessionId(cached.cashSessionId);
        setCajaStatus(cached.cajaStatus);
        setPendingCount(cached.pendingCount);
        setPendingAmount(cached.pendingAmount);
        setPendingCharges(cached.pendingCharges);
        setPendingCountPrevious(cached.pendingCountPrevious);
        setPendingAmountPrevious(cached.pendingAmountPrevious);
        setPendingChargesPrevious(cached.pendingChargesPrevious);
        setEmployeeServiceOverrides(cached.employeeServiceOverrides);
        setEmployeeCommissions(cached.employeeCommissions);
        setCommissionRule(cached.commissionRule ?? DEFAULT_COMMISSION_RULE);
        setApprovalModeState(cached.approvalMode);
        setApprovalModeEnabled(cached.approvalModeEnabled);
        setPaymentMethods(cached.paymentMethods);
        hasLoadedRef.current = true;
      }
    }
    if (!hasLoadedRef.current) setLoading(true);

    // Período vigente — única fuente: cash_sessions (sesión abierta
    // explícita) o, en su ausencia, el backlog implícito de un día anterior
    // sin cerrar ("caja vencida") o simplemente hoy. `startAt` es el
    // instante EXACTO desde el que cuentan los pagos — si hubo una
    // reapertura hoy mismo, arranca en ese instante, no a medianoche (si
    // no, se recontarían pagos ya incluidos en el cierre anterior). Ver
    // cajaOpenRangeStartDate en caja-cierre.ts.
    //
    // Arranca YA, SIN esperarlo todavía (periodPromise, no period) — antes
    // esto se hacía `await` antes de construir cualquier otra query, así
    // que el scan de hasta 30 días que hace internamente
    // (findAllPendingCierres) bloqueaba servicios/empleados/
    // business_settings/pendientes/últimos cierres/branch_settings sin
    // necesidad: ninguna de esas 6 depende de su resultado. Solo
    // payQuery/expQuery sí lo necesitan — se arman recién cuando `period`
    // resuelve, más abajo, pero para entonces ya viene corriendo en
    // paralelo con el resto desde este mismo punto.
    const periodPromise = cajaOpenRangeStartDate(businessId, activeBranchId).catch(
      () => ({ startAt: new Date(`${cajaDateKey()}T00:00:00`), rangeStartDate: cajaDateKey(), pendingCierre: null, openSessionId: null }),
    );

    // Arranca ya, en paralelo — no depende de period ni del batch de abajo.
    const sessionPromise = loadCajaSession(businessId, activeBranchId);

    // Multi-sucursal (fundación): branch_id es un filtro de aplicación, se
    // suma al .eq("business_id", ...) de siempre — nunca lo reemplaza.
    // Con activeBranchId en null (negocio recién migrado, sin sucursal
    // resuelta todavía) el filtro simplemente no se aplica, mismo
    // comportamiento que antes de esta migración.
    //
    // IMPORTANTE: nunca excluye branch_id NULL (.or(...) en vez de
    // .eq(...)). activeBranchId arranca null al hidratar y se resuelve
    // async — un cobro registrado en esa ventana (o cualquier fila vieja,
    // de antes de esta fundación) quedaba con branch_id null para siempre
    // e invisible acá con un .eq puro, aunque el cobro fuera real (Caja
    // mostraba $0 / "Sin cobros" con ventas ya hechas en la base).
    const branchFilter = activeBranchId ? `branch_id.eq.${activeBranchId},branch_id.is.null` : null;

    let svcQuery = supabase
      .from("price_catalog")
      .select(
        "id,name,price,duration_min,category,active,stock,stock_min,cash_discount,staff_price_mode,staff_discount_percent,staff_fixed_price",
      )
      .eq("business_id", businessId)
      .eq("active", true);
    if (branchFilter) svcQuery = svcQuery.or(branchFilter);

    // Sin .eq("is_active", true): esa columna nunca se edita desde ningún
    // lugar de la app (Equipo no tiene un toggle para ella — ver el
    // comentario de toggleOnline en equipo-section.tsx; "Acepta reservas
    // en línea" es un campo totalmente distinto, guardado en
    // business_settings). Filtrar por acá dejaba afuera de "Nueva venta"
    // a cualquier profesional cuyo is_active fuera false/null por algún
    // motivo ajeno al negocio, aunque apareciera normal en Equipo/Agenda
    // — ninguna otra consulta de employees del proyecto filtra por esto.
    let empQuery = supabase
      .from("employees")
      .select("id,full_name,avatar_url,is_active,commission_pct,commission_fixed,commission_enabled")
      .eq("business_id", businessId);
    if (branchFilter) empQuery = empQuery.or(branchFilter);

    // "pending_payment" NUNCA es un valor válido de appointments.status —
    // la restricción "appointments_status_check" de Supabase no lo admite
    // (solo pending/confirmed/completed/cancelled/no_show/charged/blocked),
    // así que filtrar por ese status acá dejaba esta consulta en cero
    // filas SIEMPRE: ningún turno "enviado a caja" podía llegar a existir
    // con ese status. El marcador "[PENDIENTE_CAJA]" en las notas es la
    // única señal real de "enviado, todavía no cobrado".
    let pendingQuery = supabase
      .from("appointments")
      .select("id,client_name,service_name,service_price,employee_id,starts_at,notes,status,cobro_events,promotion_id,promotion_snapshot")
      .eq("business_id", businessId);
    if (branchFilter) pendingQuery = pendingQuery.or(branchFilter);
    pendingQuery = pendingQuery
      .ilike("notes", "%[PENDIENTE_CAJA]%")
      .not("status", "in", "(charged,cancelled,blocked)")
      .order("starts_at", { ascending: true });

    // Las 6 que NO dependen de `period` arrancan YA — no esperan al scan
    // de cajaOpenRangeStartDate (periodPromise, arriba). Antes las 10
    // vivían en un solo Promise.allSettled armado DESPUÉS de esperar
    // `period`, así que estas 6 pagaban ese costo sin necesitarlo.
    const independentBatchPromise = Promise.allSettled([
      svcQuery.order("category").order("name"),
      empQuery.order("full_name", { ascending: true }),
      // Session loaded via loadCajaSession (handles both cash_sessions table and fallback)
      Promise.resolve({ data: null, error: null }),
      // approval_mode es del negocio; el resto de la configuración de caja es de la sucursal elegida.
      (async () => {
        const [neg, cfg] = await Promise.all([
          supabase.from("business_settings").select("approval_mode").eq("business_id", businessId).maybeSingle(),
          leerConfigActual(businessId),
        ]);
        return { data: { approval_mode: (neg.data as any)?.approval_mode ?? null, schedule: cfg.data?.schedule ?? {} }, error: neg.error ?? cfg.error } as any;
      })(),
      // Clients are searched on demand in the cobro picker (server-side ILIKE),
      // so we no longer load every client here.
      Promise.resolve({ data: null, error: null }),
      pendingQuery,
      // Últimos cierres — para saber desde cuándo son los Pendientes "de
      // hoy" (ver lastCierreAt más abajo). Trae varias filas, no solo la
      // última, porque una fila de caja_cierres es por día pero puede tener
      // más de un evento "cierre" adentro (cerrar/reabrir/cerrar de nuevo).
      supabase
        .from("caja_cierres" as any)
        .select("fecha,eventos")
        .eq("business_id", businessId)
        .order("fecha", { ascending: false })
        .limit(5),
      // Promociones (`_promotions`): viven en branch_settings, misma fuente
      // que Configuración → Promociones y la reserva pública — nunca
      // business_settings, que es un espejo viejo sin actualizar desde la
      // migración a sucursales (ver mismo fix en use-agenda-data.ts).
      activeBranchId
        ? supabase
            .from("branch_settings" as any)
            .select("schedule")
            .eq("business_id", businessId)
            .eq("branch_id", activeBranchId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null } as any),
    ]);

    // Recién acá se espera `period` — para entonces ya viene corriendo en
    // paralelo con el batch de arriba desde hace un instante, así que esto
    // normalmente no agrega demora extra por sí solo.
    const period = await periodPromise;
    if (!keyMatches()) return;
    const pending = period.pendingCierre;
    const rangeStartDate = period.rangeStartDate;
    const today = period.startAt;
    const todayEnd = new Date(); // hasta ahora, nunca un fin de "hoy" fijo
    const dateStr = cajaDateKey(); // extremo superior para expenses.date (solo fecha, sin hora)

    let payQuery = supabase
      .from("payments")
      // business_id: hace falta acá (no solo el .eq de abajo) para poder
      // eliminar el cobro desde el detalle sin otra consulta. discount/
      // original_amount/tip_amount: el modal de detalle ("Últimos
      // ingresos" → tocar una fila) los necesita para mostrar el
      // desglose Servicio/Descuento/Propina/Total cobrado — antes no se
      // pedían acá, así que esas filas quedaban siempre en null aunque
      // el pago sí los tuviera guardados en la base. items: el detalle
      // de "Retirar stock → Pagar ahora" lo necesita para separar
      // cantidad/precio unitario/total sin parsear service_name (que
      // puede traer "Cepita x2" como texto).
      // splits: el detalle de un pago múltiple (DetailModal → "Cómo se
      // cobró") necesita el receipt_path de CADA componente no efectivo
      // (ver attachReceiptToPaymentSplit, payment-receipts.ts) — sin esto
      // acá, esas filas llegaban sin splits y el comprobante de cada
      // medio quedaba invisible en el detalle.
      .select("id,business_id,total,amount,method,payment_method,client_name,service_name,created_at,employee_id,appointment_id,charged_by,charge_type,status,collected_amount,debt_cancelled_at,charged_at,observations,discount,original_amount,tip_amount,fee_amount,fee_pct,net_amount,settlement_status,items,receipt_path,splits,payment_collections(id)")
      .eq("business_id", businessId)
      .gte("created_at", today.toISOString())
      .lte("created_at", todayEnd.toISOString());
    if (branchFilter) payQuery = payQuery.or(branchFilter);
    // order("id") desempata created_at iguales — paginación determinística
    // (fetchAllRows/pagedSettled, ver abajo), sin cambiar el orden visible
    // (created_at desc sigue siendo el criterio principal).
    payQuery = payQuery.order("created_at", { ascending: false }).order("id", { ascending: true });

    // expenses.date es solo fecha (sin hora) — con una caja vencida que
    // viene de un día anterior, el rango cubre todos los días intermedios
    // hasta hoy, no solo "hoy" exacto.
    let expQuery = supabase
      .from("expenses")
      .select("id,name,amount,type,category,payment_method,funds_source,date,note,created_at,user_id,user_name,user_email,created_by")
      .eq("business_id", businessId)
      .gte("date", rangeStartDate)
      .lte("date", dateStr);
    if (branchFilter) expQuery = expQuery.or(branchFilter);
    expQuery = expQuery.order("created_at", { ascending: false }).order("id", { ascending: true });

    // payQuery/expQuery paginadas (fetchAllRows, mismo helper que ya
    // protege Liquidaciones) — un negocio con backlog largo + mucho
    // volumen no pierde filas en silencio por el límite default de
    // PostgREST (1000). Arrancan YA (no son `await` todavía) — expResultPromise
    // y independentBatchPromise siguen en vuelo mientras se espera payRes
    // solo, más abajo, para poder lanzar el lookup de cobro_events
    // apenas se conocen los appointment_id de hoy, sin esperar a nada más.
    const payResultPromise = pagedSettled<any>((from, to) => payQuery.range(from, to));
    const expResultPromise = pagedSettled<any>((from, to) => expQuery.range(from, to));

    const payRes = await payResultPromise;
    if (!keyMatches()) return;
    const paymentsRawEarly = payRes.status === "fulfilled" && !payRes.value.error ? ((payRes.value.data ?? []) as Payment[]) : [];

    // `payments` no tiene cobro_events (esa columna vive en `appointments`),
    // así que se trae acá aparte, solo para los appointment_id presentes
    // hoy — sin esto, "Últimos ingresos"/"Historial completo" mostraban
    // solo "Cobró" (con el nombre genérico "Recepción") porque reconstruían
    // el historial desde un cache local por dispositivo que podía no tener
    // el "Envió a caja" que escribió el profesional en otro aparato.
    // Se dispara apenas se conoce payRes — en paralelo con expResultPromise/
    // independentBatchPromise, que ya vienen en vuelo desde antes — nunca
    // como una cola serial después de esperar TODO lo demás.
    const paymentApptIds = Array.from(
      new Set(paymentsRawEarly.map((p) => p.appointment_id).filter((id): id is string => !!id)),
    );
    const apptHistPromise = paymentApptIds.length > 0
      ? supabase.from("appointments").select("id,cobro_events").eq("business_id", businessId).in("id", paymentApptIds)
      : Promise.resolve({ data: [] as Array<{ id: string; cobro_events: unknown }> });

    const [[svcRes, empRes, sessRes, bsRes, cliRes, pendingChargeRes, cierresRes, brsRes], expRes, apptHistResult] = await Promise.all([
      independentBatchPromise,
      expResultPromise,
      apptHistPromise,
    ]);

    // Con single-flight ya no puede haber OTRO runLoad() corriendo en
    // paralelo — lo único que puede volver obsoleta a esta respuesta es que
    // cambie el negocio/sucursal activo mientras este batch estaba en
    // vuelo. Chequeo defensivo: evita construir el resto del commit (y la
    // query extra de abajo) para un resultado que de todos modos no se va a
    // usar.
    if (!keyMatches()) return;

    // Services
    const svcRawUnordered = svcRes.status === "fulfilled" && !svcRes.value.error ? (svcRes.value.data ?? []) : [];
    // Orden manual (drag&drop) definido en Configuración → Servicios/Catálogo:
    // se aplica acá para que "Nueva venta" liste los ítems en el mismo orden.
    const svcRaw = (() => {
      const bsData = bsRes.status === "fulfilled" && !bsRes.value.error ? bsRes.value.data : null;
      const schedule = (bsData?.schedule ?? {}) as Record<string, unknown>;
      const serviceOrder = extractCatalogOrderMap(schedule, "service");
      const catalogOrder = extractCatalogOrderMap(schedule, "catalog");
      const rows = svcRawUnordered as Array<{ id: string; category: string | null; duration_min: number | null }>;
      const services = rows.filter((r) => r.duration_min != null);
      const products = rows.filter((r) => r.duration_min == null);
      return [
        ...applyCatalogOrder(services, serviceOrder, "Servicios"),
        ...applyCatalogOrder(products, catalogOrder, "Productos"),
      ];
    })();
    // Fotos y posiciones: de la sucursal secundaria si es la activa (ahí se guardan al cargarlas en Catálogo); si no, del negocio.
    const scheduleFotos: Record<string, unknown> = (() => {
      if (sucursalSecundariaActiva() && brsRes.status === "fulfilled" && !(brsRes.value as any).error && (brsRes.value as any).data) {
        return (((brsRes.value as any).data.schedule ?? {}) as Record<string, unknown>);
      }
      const bsData = bsRes.status === "fulfilled" && !bsRes.value.error ? bsRes.value.data : null;
      return (bsData?.schedule ?? {}) as Record<string, unknown>;
    })();
    // Imagen del ítem (servicios y catálogo comparten el mismo mapa) desde business_settings.schedule._catalogImages
    const catalogImages: Record<string, string> = (() => {
      const schedule = scheduleFotos;
      const imgs = (schedule._catalogImages ?? {}) as Record<string, unknown>;
      const map: Record<string, string> = {};
      for (const [k, v] of Object.entries(imgs)) {
        if (k.trim() && typeof v === "string" && v) map[k] = v;
      }
      return map;
    })();
    // Posición de recorte guardada para cada imagen (servicios y catálogo comparten el mismo mapa)
    const catalogImagePositions: Record<string, string> = (() => {
      const schedule = scheduleFotos;
      const positions = (schedule._catalogImagePositions ?? {}) as Record<string, unknown>;
      const map: Record<string, string> = {};
      for (const [k, v] of Object.entries(positions)) {
        if (k.trim() && typeof v === "string" && v.trim()) map[k] = v;
      }
      return map;
    })();
    // Services/employees: se calculan en variables locales — el commit real
    // de estado (setServices/setEmployees) pasa a un único bloque al final
    // de load(), después del último chequeo de vigencia (ver más abajo).
    const servicesList = (svcRaw as Array<{
      id: string;
      name: string;
      price: number;
      duration_min: number | null;
      category: string | null;
      active: boolean | null;
      stock: number | null;
      cash_discount: number | null;
      staff_price_mode: string | null;
      staff_discount_percent: number | null;
      staff_fixed_price: number | null;
    }>)
      .map((r) => ({
        id: r.id,
        name: r.name,
        price: Number(r.price ?? 0),
        duration: r.duration_min,
        category: r.category,
        is_active: r.active !== false,
        stock: r.stock,
        is_catalog: r.duration_min == null,
        image: catalogImages[r.id] ?? null,
        image_position: catalogImagePositions[r.id] ?? null,
        cash_discount: r.cash_discount,
        // Precio para colaboradores (Inventario > Retirar stock, ver
        // resolveStaffUnitPrice en cash-register.tsx) — el SELECT de
        // svcQuery ya los traía, pero este mapper los descartaba antes de
        // que llegaran a data.services/item, así que el modal siempre caía
        // al precio normal aunque el producto tuviera un precio
        // colaborador guardado.
        staff_price_mode: r.staff_price_mode,
        staff_discount_percent: r.staff_discount_percent,
        staff_fixed_price: r.staff_fixed_price,
      }));

    const employeesList =
      empRes.status === "fulfilled" && !empRes.value.error
        ? ((empRes.value.data ?? []) as Array<{ id: string; full_name: string | null; avatar_url?: string | null; commission_pct: number | null; commission_fixed: number | null; commission_enabled?: boolean | null }>)
            .map((r) => ({ id: r.id, name: r.full_name ?? "Sin nombre", commission_pct: r.commission_pct ?? null, commission_fixed: r.commission_fixed ?? null, avatar_url: r.avatar_url ?? null, commission_enabled: r.commission_enabled !== false }))
        : [];

    // Session status — se lanzó en paralelo con el batch de arriba (ver
    // sessionPromise), acá solo se espera a que termine.
    const sessionData = await sessionPromise;
    // Revalidar vigencia después de este await — mismo motivo que arriba.
    if (!keyMatches()) return;
    const sessionId = sessionData.sessionId;
    const sessionStatus = sessionData.status;
    const closedAt = sessionData.closedAt;

    const status = computeCajaStatus({
      sessionId,
      sessionStatus: sessionStatus === "no_session" ? null : sessionStatus,
      closedAt,
    });

    // Payments — se completa cobro_events/sort_ts abajo (ver enrichPayments).
    // paymentsRaw/paymentApptIds/apptHistPromise ya se resolvieron arriba,
    // apenas estuvo listo payRes — acá solo se vuelca apptHistResult (ya
    // esperado junto con el resto) a un mapa.
    const paymentsRaw = paymentsRawEarly;
    const apptHistMap: Record<string, HistorialEvento[]> = {};
    for (const row of apptHistResult.data ?? []) {
      const events = (Array.isArray(row.cobro_events) ? row.cobro_events : []) as HistorialEvento[];
      if (events.length) apptHistMap[row.id as string] = events;
    }
    const PAY_HIST_MARKER = "[[HIST]]";
    const paymentsEnriched: Payment[] = paymentsRaw.map((p) => {
      let events: HistorialEvento[] = [];
      const rawObs = String(p.observations ?? "");
      if (rawObs.startsWith(PAY_HIST_MARKER)) {
        try { events = JSON.parse(rawObs.slice(PAY_HIST_MARKER.length)); } catch { events = []; }
      } else if (p.appointment_id && apptHistMap[p.appointment_id]) {
        events = apptHistMap[p.appointment_id];
      }
      const sendEvent = events.find((e) => e.action === "Envió a caja");
      return { ...p, cobro_events: events, sort_ts: sendEvent?.ts ?? p.created_at };
    });
    // Orden por sort_ts (momento real de envío/creación) — nunca por cuándo
    // se cobró: cobrar o rechazar un pendiente no debe correrlo de lugar.
    paymentsEnriched.sort((a, b) => (b.sort_ts ?? "").localeCompare(a.sort_ts ?? ""));
    const expensesList = expRes.status === "fulfilled" && !expRes.value.error ? ((expRes.value.data ?? []) as Expense[]) : [];

    // Pending charges — el query ya filtra por el marcador en notas; este
    // segundo chequeo es solo defensivo (por si algún día se relaja el
    // .ilike/.not de la consulta). "events"/"sentAt" salen acá de
    // appointments.cobro_events (no de un historial local por dispositivo,
    // que puede no tener el evento si Caja está en otro aparato) para poder
    // mostrar "Alan → Envió a caja" y ordenar por fecha real de envío.
    const pendingFromDb: PendingCharge[] = (
      pendingChargeRes.status === "fulfilled" && !pendingChargeRes.value.error
        ? ((pendingChargeRes.value.data ?? []) as Array<PendingCharge & { cobro_events?: unknown }>)
        : []
    )
      .filter((a) => String(a.notes ?? "").includes("[PENDIENTE_CAJA]"))
      .map((a) => {
        const allEvents = (Array.isArray(a.cobro_events) ? a.cobro_events : []) as { time: string; user: string; action: string; ts?: string }[];
        // El turno puede haber sido enviado, rechazado y reenviado — puede
        // haber más de un "Envió a caja" en el historial. Sin este .reduce
        // (por ts, más reciente gana) un .find() se quedaba con el PRIMERO
        // (el más viejo), mostrando y ordenando por un envío que ya no es
        // el vigente.
        const sendEvents = allEvents.filter((e) => e.action === "Envió a caja");
        const sendEvent = sendEvents.reduce<typeof sendEvents[number] | undefined>(
          (latest, e) => (!latest || (e.ts ?? "") > (latest.ts ?? "") ? e : latest),
          undefined,
        );
        return {
          ...a,
          events: sendEvent ? [sendEvent] : [],
          sentAt: sendEvent?.ts ?? a.starts_at,
        };
      });

    const pendingFromLocal = readLocalManualPendingCharges(businessId).map((item) => ({
      id: item.id,
      client_name: item.client_name,
      service_name: item.service_name,
      service_price: item.service_price,
      employee_id: item.employee_id,
      starts_at: item.starts_at,
      notes: item.notes,
      status: "pending_payment",
      sentAt: item.starts_at,
    }));

    // Settings (schedule se parsea acá arriba porque también trae las
    // ventas de mostrador enviadas sin turno — ver pendingFromWalkIn).
    const bsSchedule: Record<string, unknown> =
      bsRes.status === "fulfilled" && !bsRes.value.error && bsRes.value.data
        ? ((bsRes.value.data.schedule ?? {}) as Record<string, unknown>)
        : {};
    const branchSchedule: Record<string, unknown> =
      brsRes.status === "fulfilled" && !(brsRes.value as any).error && (brsRes.value as any).data
        ? (((brsRes.value as any).data.schedule ?? {}) as Record<string, unknown>)
        : {};
    const promotionsList = Array.isArray(branchSchedule._promotions)
      ? (branchSchedule._promotions as Promotion[]).map(backfillPromotionVigencia)
      : [];

    // Venta de mostrador enviada a Caja en modo "Enviar" sin partir de un
    // turno: no existe un appointment de por medio (no debe ocuparse un
    // horario en la agenda), así que se guarda acá, en el mismo JSONB de
    // settings que ya usan _employeeServiceOverrides/_catalogImages. Las
    // rechazadas se quedan visibles en Pendientes (status:"rechazado", con
    // su evento "Rechazó") como registro histórico pendiente de revisión —
    // pedido explícito: no deben desaparecer solas, sin acción disponible.
    const pendingFromWalkIn: PendingCharge[] = (
      Array.isArray(bsSchedule._pendingWalkInSales) ? (bsSchedule._pendingWalkInSales as Array<Record<string, unknown>>) : []
    )
      .map((w) => ({
        id: String(w.id ?? ""),
        client_name: (w.client_name as string | null) ?? null,
        service_name: (w.service_name as string | null) ?? null,
        service_price: (w.service_price as number | null) ?? null,
        employee_id: (w.employee_id as string | null) ?? null,
        starts_at: String(w.starts_at ?? new Date().toISOString()),
        notes: null,
        status: (w.status as string | undefined) ?? "pending",
        events: (Array.isArray(w.events) ? w.events : []) as { time: string; user: string; action: string }[],
        sentAt: String(w.starts_at ?? new Date().toISOString()),
      })).filter((w) => w.id);

    const pendingMap = new Map<string, PendingCharge>();
    [...pendingFromLocal, ...pendingFromDb, ...pendingFromWalkIn].forEach((item) => pendingMap.set(item.id, item));
    // Más nuevo primero — por el timestamp real de envío a caja, no por
    // nombre/cliente ni por la fecha original del turno.
    const allPending = Array.from(pendingMap.values()).sort(
      (a, b) => new Date(b.sentAt ?? b.starts_at).getTime() - new Date(a.sentAt ?? a.starts_at).getTime(),
    );

    // Último cierre real — el más reciente evento "tipo:cierre" dentro de
    // las últimas filas de caja_cierres (una fila es por día, pero puede
    // tener más de un evento de cierre si se reabrió y se volvió a cerrar).
    // Los pendientes enviados DESPUÉS de ese momento son "de hoy"; los de
    // antes son "de días anteriores" — separados en pendingChargesPrevious,
    // sin perderlos ni sacarlos de la cola de cobro/rechazo.
    const lastCierreAt = ((): number => {
      const rows = cierresRes.status === "fulfilled" && !cierresRes.value.error ? ((cierresRes.value.data ?? []) as Array<{ eventos: unknown }>) : [];
      let latest = 0;
      for (const row of rows) {
        const eventos = Array.isArray(row.eventos) ? (row.eventos as Array<{ tipo?: string; fecha_hora?: string }>) : [];
        for (const ev of eventos) {
          if (ev.tipo !== "cierre" || !ev.fecha_hora) continue;
          const t = new Date(ev.fecha_hora).getTime();
          if (t > latest) latest = t;
        }
      }
      return latest;
    })();

    const pendingToday = lastCierreAt
      ? allPending.filter((p) => new Date(p.sentAt ?? p.starts_at).getTime() > lastCierreAt)
      : allPending;
    const pendingPrevious = lastCierreAt
      ? allPending.filter((p) => new Date(p.sentAt ?? p.starts_at).getTime() <= lastCierreAt)
      : [];

    const pendingAmountTotal = pendingToday.reduce((s, a) => s + Number(a.service_price ?? 0), 0);
    const pendingAmountPreviousTotal = pendingPrevious.reduce((s, a) => s + Number(a.service_price ?? 0), 0);

    // Settings — se calcula en una variable local (null si bsRes falló, para
    // no tocar approvalMode/paymentMethods/etc. cuando no hay nada nuevo que
    // aplicar, igual que el `if` original).
    let settingsUpdate: {
      approvalMode: ApprovalMode;
      approvalModeEnabled: boolean;
      employeeServiceOverrides: EmployeeServiceOverrideMap;
      employeeCommissions: EmployeeCommissionMap;
      commissionRule: CommissionRule;
      paymentMethods: PaymentMethodsConfig | null;
    } | null = null;
    if (bsRes.status === "fulfilled" && !bsRes.value.error && bsRes.value.data) {
      const row = bsRes.value.data;
      const mode = row.approval_mode;
      const caja = (bsSchedule._caja ?? {}) as Record<string, unknown>;
      // "¿Hay al menos un profesional con 'Exigir aprobación de ventas'
      // activado?" — NO es business_settings.schedule._caja.approvalModeEnabled
      // (ese flag es de la época del switch global viejo, ver equipo-section.tsx;
      // nada lo escribe desde que el modo de aprobación pasó a ser por
      // profesional, así que siempre quedaba en false). La fuente real
      // hoy son estos dos mapas por empleado — "puede cobrar" +
      // "modo manual" — exactamente los mismos que ya usa Equipo/Mi Agenda,
      // ninguno nuevo.
      const employeeApprovalEnabledMap = (bsSchedule._employeeApprovalEnabled ?? {}) as Record<string, boolean>;
      const employeeApprovalModeMap = (bsSchedule._employeeApprovalMode ?? {}) as Record<string, "auto" | "manual">;
      const activeEmployeeIds =
        empRes.status === "fulfilled" && !empRes.value.error
          ? ((empRes.value.data ?? []) as Array<{ id: string }>).map((e) => e.id)
          : [];
      settingsUpdate = {
        approvalMode: mode === "manual" ? "manual" : "auto",
        approvalModeEnabled: activeEmployeeIds.some(
          (id) => employeeApprovalEnabledMap[id] === true && employeeApprovalModeMap[id] === "manual",
        ),
        employeeServiceOverrides: (bsSchedule._employeeServiceOverrides as EmployeeServiceOverrideMap) ?? {},
        employeeCommissions: (bsSchedule._employeeCommissions as EmployeeCommissionMap) ?? {},
        commissionRule: normalizeCommissionRule(bsSchedule._commissionRule),
        paymentMethods:
          caja.methods && typeof caja.methods === "object"
            ? (() => {
                const m = caja.methods as Record<string, boolean>;
                return {
                  efectivo: m.efectivo !== false,
                  transferencia: m.transferencia !== false,
                  tarjeta: m.tarjeta !== false,
                  mp: m.mp !== false,
                  cuentaDni: m.cuentaDni === true,
                };
              })()
            : null,
      };
    }

    // Último chequeo de vigencia, OBLIGATORIO justo antes del commit final de
    // estado — ninguna de las variables locales calculadas arriba (en
    // cualquier punto, por más awaits que haya de por medio) llega a tocar
    // React state si el negocio/sucursal activo cambió mientras esta llamada
    // estaba en vuelo. A partir de acá todos los setState se disparan
    // juntos, de una sola vez, nunca parcialmente. Si este chequeo falla,
    // NO hace falta pedir una recarga a mano: el efecto que reacciona a
    // [businessId, activeBranchId] ya la encoló para la key nueva en cuanto
    // cambió (ver requestReload), y esta llamada simplemente se pierde sin
    // dejar rastro — nunca deja paymentsToday/expensesToday en blanco,
    // porque nunca llega a tocarlos.
    if (!keyMatches()) return;

    setServices(servicesList);
    setEmployees(employeesList);
    setCashSessionId(sessionId);
    setCajaStatus(status);
    setPaymentsToday(paymentsEnriched);
    setExpensesToday(expensesList);
    setPendingCierre(pending);
    setPromotions(promotionsList);
    setPendingCharges(pendingToday);
    setPendingCount(pendingToday.length);
    setPendingAmount(pendingAmountTotal);
    setPendingChargesPrevious(pendingPrevious);
    setPendingCountPrevious(pendingPrevious.length);
    setPendingAmountPrevious(pendingAmountPreviousTotal);
    if (settingsUpdate) {
      setApprovalModeState(settingsUpdate.approvalMode);
      setApprovalModeEnabled(settingsUpdate.approvalModeEnabled);
      setEmployeeServiceOverrides(settingsUpdate.employeeServiceOverrides);
      setEmployeeCommissions(settingsUpdate.employeeCommissions);
      setCommissionRule(settingsUpdate.commissionRule);
      if (settingsUpdate.paymentMethods) setPaymentMethods(settingsUpdate.paymentMethods);
    }

    hasLoadedRef.current = true;
    setLoading(false);
    // Deps vacías a propósito — runLoad lee liveKeyRef.current al entrar
    // (ver más arriba), nunca cierra sobre businessId/activeBranchId. Que
    // esta identidad sea estable es justamente lo que permite que
    // requestReload() encadene la "recarga pendiente" sin arrastrar un
    // closure viejo.
  }, []);

  // Single-flight: agrupa cualquier cantidad de disparos simultáneos
  // (mount, cambio de sucursal, realtime, BroadcastChannel, CustomEvent) en
  // como máximo "1 carga en vuelo + 1 recarga pendiente", nunca más. Si ya
  // hay un runLoad() corriendo, esta llamada NO arranca un fetch paralelo:
  // solo prende reloadRequestedRef y devuelve la promesa de la cadena en
  // curso (que, al terminar, va a ver esa bandera prendida y va a encadenar
  // automáticamente una única recarga más antes de resolver). Así, 10
  // eventos mientras hay una carga en vuelo producen a lo sumo 2 fetches
  // reales, nunca 10 compitiendo entre sí.
  const requestReload = React.useCallback(
    (reason: string): Promise<void> => {
      if (inFlightRef.current) {
        reloadRequestedRef.current = true;
        reloadReasonRef.current = reason;
        return chainRef.current;
      }
      inFlightRef.current = true;
      const run: Promise<void> = runLoad(reason)
        .catch((e) => {
          console.error("[Caja refresh] runLoad error:", (e as Error)?.message ?? e);
        })
        .then((): Promise<void> | void => {
          inFlightRef.current = false;
          if (reloadRequestedRef.current) {
            reloadRequestedRef.current = false;
            const nextReason = reloadReasonRef.current;
            reloadReasonRef.current = "";
            return requestReload(`queued: ${nextReason}`);
          }
        });
      chainRef.current = run;
      return run;
    },
    [runLoad],
  );

  // Montaje inicial / cambio real de negocio o sucursal. Espera
  // explícitamente a que `branchesLoading` esté resuelto (useAuth ya lo
  // expone) antes de pedir la primera carga — activeBranchId arranca en
  // `null` mientras se resuelve la sucursal real, y null NO significa
  // "sin sucursal" ni "sucursal principal" en ese momento transitorio, solo
  // significa "todavía no sé". Sin esta espera, salía un fetch con
  // branchId=null que después competía (aunque fuera en orden, gracias al
  // single-flight) con el de la sucursal real — innecesario.
  React.useEffect(() => {
    if (!businessId) return;
    if (branchesLoading) return;
    void requestReload("component mount / businessId o sucursal cambió");
  }, [businessId, activeBranchId, branchesLoading, requestReload]);

  // Mantiene cajaDataCache al día con el estado actual — cualquier cambio
  // (carga real terminada, realtime, refresh() manual) queda disponible
  // para la próxima vez que este hook se monte con el mismo negocio. Solo
  // después del primer load real (hasLoadedRef): nunca cachea el estado
  // default/vacío de antes de la primera carga.
  React.useEffect(() => {
    if (!businessId || !hasLoadedRef.current) return;
    cajaDataCache = {
      businessId,
      branchId: activeBranchId,
      services, employees, promotions, paymentsToday, expensesToday, pendingCierre,
      cashSessionId, cajaStatus,
      pendingCount, pendingAmount, pendingCharges,
      pendingCountPrevious, pendingAmountPrevious, pendingChargesPrevious,
      employeeServiceOverrides, employeeCommissions, commissionRule,
      approvalMode, approvalModeEnabled, paymentMethods,
    };
  }, [
    businessId, activeBranchId, services, employees, promotions, paymentsToday, expensesToday, pendingCierre,
    cashSessionId, cajaStatus,
    pendingCount, pendingAmount, pendingCharges,
    pendingCountPrevious, pendingAmountPrevious, pendingChargesPrevious,
    employeeServiceOverrides, employeeCommissions, commissionRule,
    approvalMode, approvalModeEnabled, paymentMethods,
  ]);

  React.useEffect(() => {
    const onManualPending = () => void requestReload("custom event: clippr:manual-pending-updated");
    const onStorage = () => void requestReload("custom event: storage");
    window.addEventListener("clippr:manual-pending-updated", onManualPending);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("clippr:manual-pending-updated", onManualPending);
      window.removeEventListener("storage", onStorage);
    };
  }, [requestReload]);

  React.useEffect(() => {
    const refresh = () => void requestReload("custom event: clippr:caja-settings-updated");
    window.addEventListener("clippr:caja-settings-updated", refresh);
    return () => window.removeEventListener("clippr:caja-settings-updated", refresh);
  }, [requestReload]);

  // Ver notifyCajaPendientesChanged() más arriba — refresco instantáneo
  // entre pestañas del mismo navegador, sin depender de la red.
  React.useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(CAJA_BROADCAST_CHANNEL);
    bc.onmessage = () => void requestReload("BroadcastChannel (otra pestaña)");
    return () => bc.close();
  }, [requestReload]);

  // Realtime: la cola de Pendientes depende de otro dispositivo (el
  // profesional envía desde su celular, Caja mira desde otro aparato) — sin
  // esto, Caja solo se enteraba de un envío nuevo si recargaba la página a
  // mano, porque el resto de los listeners de acá arriba son solo
  // same-tab/same-browser (CustomEvent, storage). requestReload es estable
  // (no depende de activeBranchId), así que este canal ya no se
  // desuscribe/resuscribe en cada cambio de sucursal como pasaba antes.
  React.useEffect(() => {
    if (!businessId) return;
    const channel = supabase
      .channel(`caja-pendientes-${businessId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "appointments", filter: `business_id=eq.${businessId}` },
        (payload) => void requestReload(`realtime appointments ${payload.eventType} id=${(payload.new as { id?: string } | null)?.id ?? (payload.old as { id?: string } | null)?.id ?? "?"}`),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "business_settings", filter: `business_id=eq.${businessId}` },
        (payload) => void requestReload(`realtime business_settings ${payload.eventType}`),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "branch_settings", filter: `business_id=eq.${businessId}` },
        (payload) => void requestReload(`realtime branch_settings ${payload.eventType}`),
      )
      // Stock cambiado desde Catálogo u otra computadora: Inventario de Caja se pone al día sin recargar.
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "price_catalog", filter: `business_id=eq.${businessId}` },
        (payload) => void requestReload(`realtime price_catalog ${payload.eventType}`),
      )
      .subscribe((status) => {
        // eslint-disable-next-line no-console
        console.log(`[Caja refresh] canal realtime status: ${status}`);
      });
    return () => { supabase.removeChannel(channel); };
  }, [businessId, requestReload]);

  const setApprovalMode = React.useCallback(async (m: ApprovalMode) => {
    setApprovalModeState(m);
    if (!businessId) return;
    try {
      const { error } = await supabase.from("business_settings")
        .upsert({ business_id: businessId, approval_mode: m } as never, { onConflict: "business_id" });

      if (error) throw error;
      window.dispatchEvent(new CustomEvent("clippr:caja-settings-updated"));
    } catch (e) {
      console.warn("[caja] setApprovalMode failed:", (e as Error).message);
    }
  }, [businessId]);

  // "Ingresos"/"Gastos" son una métrica DIARIA (hoy, huso Buenos Aires) —
  // nunca el acumulado desde el último cierre, aunque paymentsToday/
  // expensesToday (usados tal cual más abajo, sin filtrar, por cualquier
  // flujo de cierre) sí incluyan backlog de días anteriores sin cerrar.
  const todayKeyBA = cajaDateKeyBA();
  const paymentsStrictlyToday = filterToDayBA(paymentsToday, (p) => p.created_at, todayKeyBA);
  const expensesStrictlyToday = expensesToday.filter((e) => e.date === todayKeyBA);
  const revHoy = paymentsStrictlyToday.reduce((s, p) => s + Number(p.total ?? p.amount ?? 0), 0);
  const cobros = paymentsStrictlyToday.length;
  const ticket = cobros > 0 ? Math.round(revHoy / cobros) : 0;
  const totalGastos = expensesStrictlyToday.reduce((s, e) => s + Number(e.amount ?? 0), 0);

  return {
    loading, businessId, activeBranchId, profileId: profile?.id ?? null,
    approvalMode, setApprovalMode, approvalModeEnabled,
    paymentMethods,
    services, employees, promotions,
    paymentsToday, expensesToday, cashSessionId,
    // Siempre vacío acá — este hook no consulta payment_collections. Solo
    // existe para que el campo esté tipado en ReturnType<typeof useCajaData>
    // (varios componentes usan ese tipo para su prop `data`); el valor real
    // sale de useCajaSummary y sobreescribe esto en el `data` fusionado de
    // cash-register.tsx (mismo patrón que paymentsToday/revHoy de abajo).
    collectionsToday: [] as PaymentCollectionRow[],
    collectionsForPeriod: [] as PaymentCollectionRow[],
    pendingCierre,
    cajaStatus,
    revHoy, cobros, ticket, totalGastos,
    pendingCount, pendingAmount, pendingCharges,
    pendingCountPrevious, pendingAmountPrevious, pendingChargesPrevious,
    employeeServiceOverrides,
    employeeCommissions,
    commissionRule,
    refresh: (reason?: string) => requestReload(reason ?? "manual refresh() call"),
  };
}
