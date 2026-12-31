import { diaAR } from "@/lib/fecha-ar";
import { precisarGrupo } from "@/lib/clientes-ritmo";
import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { plegarAjustes } from "@/lib/ventas-ajustes";
import { estadoDeCobro, textoHace, ventaVigente, pagosDeDeuda, type PagoDeDeuda } from "@/lib/clientes-vista";
import { claveTelefono, emailValido, errorTelefono, telefonoValido } from "@/lib/contacto-valido";
import { supabase } from "@/integrations/supabase/client";
import { clientePorTelefono, registrarCliente } from "@/lib/clientes-registro";
import { sucursalActiva, useAuth } from "@/hooks/use-auth";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { gruposDeClientes } from "@/lib/clientes-grupos-datos";

/**
 * Clientes reales desde Supabase.
 * Las métricas salen de payments: visitas, gasto, última visita, rating e historial.
 */

export type ClientPayment = {
  id: string;
  date: string;
  /** Turno al que pertenece el cobro; null = venta sin turno (servicio o producto). */
  appointmentId?: string | null;
  /** Venta de solo productos del catálogo (todos los ítems son productos). */
  esProducto?: boolean;
  /** Productos del catálogo incluidos en una venta con servicio (ej. "Cepita"): se muestran bajo el servicio. */
  productos?: string[];
  service: string;
  amount: number;
  employeeName?: string | null;
  method?: string | null;
  promotionName?: string | null;
  discountType?: string | null;
  discountValue?: string | null;
  reference?: string | null;
  /** Estado del cobro: cobrado, parcial, pendiente, anulado o reembolsado. */
  estado?: string | null;
  /** Pagos con los que se fue saldando una venta con deuda, del más viejo al más nuevo. */
  cobros?: PagoDeDeuda[];
};

export type ClientAppointmentPayment = {
  method: string | null;
  amount: number;
  promotionName: string | null;
  discountType: string | null;
  discountValue: string | null;
  reference: string | null;
  paidAt: string;
  estado?: string | null;
};

export type ClientAppointment = {
  id: string;
  date: string;
  service: string;
  status: string;
  employeeName?: string | null;
  /** Zona aproximada desde donde se reservó online (pista, no dato exacto). */
  zona?: string | null;
  price?: number | null;
  promotionName?: string | null;
  discountType?: string | null;
  discountValue?: string | null;
  // Detalle del pago real vinculado a este turno (por payments.appointment_id)
  // — solo presente cuando el turno ya se cobró Y existe un pago con ese
  // appointment_id. La ficha lo muestra al expandir la reserva, en vez de en
  // una pestaña "Pagos" separada (evita duplicar el mismo turno dos veces).
  payment?: ClientAppointmentPayment | null;
};

export type ClientFavoriteService = {
  service: string;
  count: number;
  amount: number;
};

export type ClientVipTag = "vip" | "ex_vip" | null;

export type Client = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  /** Quién cargó la ficha: el cliente al reservar online, o la barbería (agenda, caja, Clientes). */
  origen?: "online" | "manual" | null;
  birth_date?: string | null;
  created_at: string;
  visits: number;
  spent: number;
  spentLast12Months: number;
  /** Fecha de la primera visita y de la primera visita en otro día (para medir cuántos nuevos vuelven). */
  firstVisitAt?: string | null;
  secondVisitAt?: string | null;
  favoriteServices: ClientFavoriteService[];
  nextAppointment?: ClientAppointment | null;
  lastVisit?: string | null;
  lastVisitDays?: number | null;
  status: ClientStatus;
  /** Grupo de Clientes (semanal, nuevo, una_visita, perdido…): la misma base de las tarjetas de la pantalla Clientes. */
  grupo?: string | null;
  vipTag: ClientVipTag;
  rating: number;
  history: ClientPayment[];
  // Historial COMPLETO de turnos (todos los estados, más reciente primero) —
  // para la pestaña "Reservas" de la ficha. Solo se carga en el detalle
  // puntual (loadClientDetail); loadClients (listado masivo) no la completa.
  reservations: ClientAppointment[];
  acquisitionSource?: string | null;
  acquisitionSourceCustom?: string | null;
  acquisitionCapturedAt?: string | null;
};

export type ClientStatus = "vip" | "nuevo" | "activo" | "inactivo" | "perdido";

// Nuevo/Activo/Inactivo/Perdido/VIP se calculan en una única lógica central
// en la base de datos (RPC `clippr_clients_list`, ver supabase/migrations).
// El frontend nunca vuelve a inferir el status a partir de lastVisit/visits/
// created_at — solo lee lo que devuelve esa función. Ver fetchStatusRows.

function computeRating(visits: number, spent: number, lastVisitDays: number | null): number {
  let score = 0;

  if (visits >= 1) score += 1;
  if (visits >= 3) score += 1;
  if (visits >= 6) score += 1;
  if (spent >= 50000) score += 1;
  if (spent >= 120000 || (lastVisitDays !== null && lastVisitDays <= 30 && visits >= 3)) score += 1;

  return Math.max(0, Math.min(5, score));
}

function formatLastVisit(date: string | null): { label: string | null; days: number | null } {
  if (!date) return { label: null, days: null };

  const diffMs = Date.now() - new Date(date).getTime();
  const days = Math.max(0, Math.floor(diffMs / 86_400_000));

  return { label: textoHace(days), days };
}

/**
 * Trae el status/vip_tag/visits/spent ya resueltos por `clippr_clients_list`
 * (la única lógica de clasificación) para poder mapearlos por id, en vez de
 * volver a inferirlos acá. `search` se usa para acotar la consulta cuando
 * solo hace falta un cliente puntual (ficha de detalle).
 */
/** La lista de Clientes entera, de a 1.000: la base no devuelve más por pedido. */
async function todasLasFilas(businessId: string, sort: ClientSort): Promise<RpcClientRow[]> {
  const filas = await fetchAllRows<RpcClientRow>((from, to) =>
    supabase.rpc("clippr_clients_list", {
      p_business_id: businessId,
      p_branch_id: sucursalActiva(),
      p_search: "",
      p_sort: sort,
      p_status: null,
      p_limit: to - from + 1,
      p_offset: from,
    }) as any,
  );
  // El orden puede empatar entre dos pedidos: nunca la misma ficha dos veces.
  return [...new Map(filas.map((f) => [f.id, f])).values()];
}

async function fetchStatusRows(
  businessId: string,
  opts: { search?: string; limit: number },
): Promise<Map<string, RpcClientRow>> {
  const { data, error } = await supabase.rpc("clippr_clients_list", {
    p_business_id: businessId,
    p_branch_id: sucursalActiva(),
    p_search: opts.search?.trim().replace(/[%\\]/g, "") ?? "",
    p_sort: "nombre",
    p_status: null,
    p_limit: opts.limit,
    p_offset: 0,
  });
  if (error) throw new Error("Error cargando estado de clientes: " + error.message);
  const map = new Map<string, RpcClientRow>();
  ((data ?? []) as RpcClientRow[]).forEach((r) => map.set(r.id, r));
  return map;
}

async function loadClients(businessId: string): Promise<Client[]> {
  // Paginado: sin esto la base corta en 1.000 fichas y las últimas del abecedario figuraban como «sin ficha».
  const rawClients = await fetchAllRows<any>((from, to) =>
    supabase
    .from("clients")
    .select(
      "id,full_name,phone,email,notes,birth_date,created_at,acquisition_source,acquisition_source_custom,acquisition_captured_at",
    )
    .eq("business_id", businessId)
    // La ficha genérica ("Sin agendar") junta ventas de personas que no se agendaron: no es un cliente (ni en Cómo nos
    // conocieron ni en el Asesor).
    .eq("es_generico" as never, false as never)
    .order("full_name")
    .order("id")
    .range(from, to) as any,
  ).catch((e: Error) => {
    throw new Error("Error cargando clientes: " + e.message);
  });
  if (!rawClients.length) return [];

  const [
    { data: payments, error: paymentsError },
    { data: appointments, error: appointmentsError },
    statusRows,
    grupoRows,
  ] = await Promise.all([
    // Paginado: sin .range() la base corta en 1.000 filas y se perdían los cobros más viejos (visitas y gasto de cada cliente).
    fetchAllRows<any>((from, to) =>
      supabase
        .from("payments")
        .select("id,client_id,client_name,service_name,total,amount,created_at,branch_id,adjustment_of_payment_id")
        .eq("business_id", businessId)
        .not("status", "in", "(anulado,reembolsado)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to) as any,
    ).then(
      (data) => ({ data, error: null as { message: string } | null }),
      (error: Error) => ({ data: null as any[] | null, error: { message: error.message } }),
    ),
    supabase
      .from("appointments")
      .select("id,client_id,client_name,service_name,starts_at,status")
      .eq("business_id", businessId)
      .gte("starts_at", new Date().toISOString())
      .neq("status", "cancelled")
      .order("starts_at", { ascending: true }),
    todasLasFilas(businessId, "nombre").then((filas) => new Map(filas.map((f) => [f.id, f]))),
    // Grupo de cada cliente (la misma base de las tarjetas de Clientes). Si falla, el resto de la ficha sigue igual.
    gruposDeClientes(businessId, sucursalActiva()).then(
      (data) => new Map(data.map((g) => [g.client_id, precisarGrupo(g.grupo, g.cada_dias)])),
      () => new Map<string, string>(),
    ),
  ]);

  if (paymentsError)
    throw new Error("Error cargando historial de clientes: " + paymentsError.message);
  // Con una sucursal elegida: solo sus clientes y sus cobros (la lista de grupos ya viene filtrada por la base).
  const sucursal = sucursalActiva();
  if (sucursal) {
    for (let i = rawClients.length - 1; i >= 0; i--) if (!grupoRows.has(rawClients[i].id)) rawClients.splice(i, 1);
    if (payments) for (let i = payments.length - 1; i >= 0; i--) if (payments[i].branch_id !== sucursal) payments.splice(i, 1);
  }
  if (appointmentsError)
    throw new Error("Error cargando próximos turnos de clientes: " + appointmentsError.message);

  // client_id es la relación principal (pagos nuevos siempre lo tienen); el
  // nombre normalizado es solo el fallback para pagos legacy sin cliente
  // asociado — mismo criterio que clippr_clients_list.
  const paymentsByClientId = new Map<string, ClientPayment[]>();
  const paymentsByName = new Map<string, ClientPayment[]>();

  plegarAjustes(payments ?? []).forEach((p) => {
    const entry: ClientPayment = {
      id: p.id,
      date: p.created_at,
      service: p.service_name || "Servicio",
      amount: Number(p.total ?? p.amount ?? 0),
    };
    if (p.client_id) {
      if (!paymentsByClientId.has(p.client_id)) paymentsByClientId.set(p.client_id, []);
      paymentsByClientId.get(p.client_id)!.push(entry);
      return;
    }
    const key = (p.client_name ?? "").trim().toLowerCase();
    if (!key) return;
    if (!paymentsByName.has(key)) paymentsByName.set(key, []);
    paymentsByName.get(key)!.push(entry);
  });

  const appointmentsByClientId = new Map<string, ClientAppointment>();
  const appointmentsByName = new Map<string, ClientAppointment>();

  (appointments ?? []).forEach((a) => {
    const item: ClientAppointment = {
      id: a.id,
      date: a.starts_at,
      service: a.service_name || "Servicio",
      status: a.status || "pending",
    };
    if (a.client_id && !appointmentsByClientId.has(a.client_id)) {
      appointmentsByClientId.set(a.client_id, item);
    }
    const key = (a.client_name ?? "").trim().toLowerCase();
    if (key && !appointmentsByName.has(key)) {
      appointmentsByName.set(key, item);
    }
  });

  return rawClients.map((c) => {
    const name = c.full_name ?? "Sin nombre";
    const history = paymentsByClientId.get(c.id) ?? paymentsByName.get(name.trim().toLowerCase()) ?? [];
    const visits = history.length;
    const spent = history.reduce((sum, p) => sum + p.amount, 0);
    const last12Cutoff = new Date();
    last12Cutoff.setMonth(last12Cutoff.getMonth() - 12);
    const spentLast12Months = history
      .filter((p) => new Date(p.date).getTime() >= last12Cutoff.getTime())
      .reduce((sum, p) => sum + p.amount, 0);

    const favoriteServiceMap = new Map<string, { count: number; amount: number }>();
    history.forEach((p) => {
      const service = p.service || "Servicio";
      const current = favoriteServiceMap.get(service) ?? { count: 0, amount: 0 };
      favoriteServiceMap.set(service, {
        count: current.count + 1,
        amount: current.amount + p.amount,
      });
    });
    const favoriteServices = Array.from(favoriteServiceMap.entries())
      .map(([service, values]) => ({ service, ...values }))
      .sort((a, b) => b.count - a.count || b.amount - a.amount)
      .slice(0, 3);

    // Primera visita y primera vuelta (en otro día: dos cobros seguidos del mismo día son una sola visita).
    const ascendentes = [...history].sort((a, b) => a.date.localeCompare(b.date));
    const diaBA = diaAR;
    const firstVisitAt = ascendentes[0]?.date ?? null;
    const secondVisitAt = firstVisitAt ? ascendentes.find((p) => diaBA(p.date) > diaBA(firstVisitAt))?.date ?? null : null;

    const nextAppointment =
      appointmentsByClientId.get(c.id) ?? appointmentsByName.get(name.trim().toLowerCase()) ?? null;
    const last = history[0]?.date ?? null;

    // status/vip_tag/visits/spent: fuente única = clippr_clients_list. Si por
    // algún motivo el RPC no trajo fila para este cliente (no debería pasar,
    // ya que se pide con el mismo límite que la cantidad de clientes), se cae
    // a un valor mínimo por visitas en vez de reinventar la clasificación acá.
    const statusRow = statusRows.get(c.id);
    const lastVisit = formatLastVisit(statusRow?.last_visit ?? last);
    const visitsFinal = statusRow ? Number(statusRow.visits ?? 0) : visits;
    const spentFinal = statusRow ? Number(statusRow.spent ?? 0) : spent;
    const vipTag: ClientVipTag = statusRow?.vip_tag ?? null;
    const status: ClientStatus = statusRow?.status ?? (visits === 0 ? "nuevo" : "activo");

    return {
      id: c.id,
      name,
      phone: c.phone,
      email: c.email,
      notes: c.notes,
      birth_date: c.birth_date,
      created_at: c.created_at,
      visits: visitsFinal,
      spent: spentFinal,
      spentLast12Months,
      firstVisitAt,
      secondVisitAt,
      favoriteServices,
      nextAppointment,
      lastVisit: lastVisit.label,
      lastVisitDays: lastVisit.days,
      vipTag,
      status,
      grupo: grupoRows.get(c.id) ?? null,
      rating: computeRating(visitsFinal, spentFinal, lastVisit.days),
      history,
      // Listado masivo: no carga el historial completo de turnos (sería
      // traer todos los appointments de todos los clientes de una sola vez).
      // Ver loadClientDetail para la ficha puntual, que sí la completa.
      reservations: [],
      acquisitionSource: c.acquisition_source,
      acquisitionSourceCustom: c.acquisition_source_custom,
      acquisitionCapturedAt: c.acquisition_captured_at,
    };
  });
}

// staleTime: por defecto 0 (Clientes siempre pide datos frescos). El Asesor IA lo usa en varios lugares a la vez y
// trae TODO el historial de cobros, así que pasa un staleTime corto para no repetir la carga completa en cada montaje.
export function useClientsData(businessId: string | null, opts?: { staleTime?: number }) {
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: ["clients", businessId, activeBranchId],
    queryFn: () => loadClients(businessId!),
    enabled: !!businessId,
    staleTime: opts?.staleTime ?? 0,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Paginated + server-side searched list (uses the trigram indexes via ILIKE).
// Only the requested page of clients is enriched, so we never load every client
// (and their full payment history) just to open the module.
// ─────────────────────────────────────────────────────────────────────────────

export type ClientListRow = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  created_at: string;
  visits: number;
  spent: number;
  lastVisit: string | null;
  lastVisitDays: number | null;
  status: ClientStatus;
  vipTag: ClientVipTag;
};

export type ClientsPage = { rows: ClientListRow[]; total: number };
export type ClientSort = "nombre" | "recientes" | "gasto";

const PAGE_SIZE = 30;

type RpcClientRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
  visits: number | string;
  spent: number | string;
  last_visit: string | null;
  last_visit_days: number | null;
  status: ClientStatus;
  vip_tag: ClientVipTag;
  total_count: number | string;
};

function rpcToListRow(r: RpcClientRow): ClientListRow {
  return {
    id: r.id,
    name: r.full_name ?? "Sin nombre",
    phone: r.phone,
    email: r.email,
    created_at: r.created_at,
    visits: Number(r.visits ?? 0),
    spent: Number(r.spent ?? 0),
    lastVisit: formatLastVisit(r.last_visit).label,
    lastVisitDays: r.last_visit_days ?? null,
    status: r.status,
    vipTag: r.vip_tag ?? null,
  };
}

async function loadClientsPage(
  businessId: string,
  opts: { search: string; pageParam: number; sort: ClientSort; status?: ClientStatus | null },
): Promise<ClientsPage> {
  // Si el pedido no responde en 20 s se corta y se muestra el error con «Reintentar»,
  // en vez de dejar el logo de carga para siempre.
  const corte = new AbortController();
  const timer = setTimeout(() => corte.abort(), 20_000);
  let res;
  try {
    res = await supabase
      .rpc("clippr_clients_list", {
        p_business_id: businessId,
        p_branch_id: sucursalActiva(),
        p_search: opts.search.trim().replace(/[%\\]/g, ""),
        p_sort: opts.sort,
        p_status: opts.status ?? null,
        p_limit: PAGE_SIZE,
        p_offset: opts.pageParam * PAGE_SIZE,
      })
      .abortSignal(corte.signal);
  } catch (e) {
    throw new Error(corte.signal.aborted ? "La conexión tardó demasiado (más de 20 segundos)." : `Error cargando clientes: ${(e as Error)?.message ?? e}`);
  } finally {
    clearTimeout(timer);
  }
  const { data, error } = res;
  if (error) throw new Error(corte.signal.aborted ? "La conexión tardó demasiado (más de 20 segundos)." : "Error cargando clientes: " + error.message);
  const rows = (data ?? []) as RpcClientRow[];
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return { rows: rows.map(rpcToListRow), total };
}

export function useClientsPage(
  businessId: string | null,
  search: string,
  sort: ClientSort,
) {
  const { activeBranchId } = useAuth();
  return useInfiniteQuery({
    queryKey: ["clients-page", businessId, search, sort, activeBranchId],
    enabled: !!businessId,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => loadClientsPage(businessId!, { search, pageParam: pageParam as number, sort }),
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0);
      return loaded < lastPage.total ? pages.length : undefined;
    },
    staleTime: 30_000,
    retry: 1,
    // Al cambiar el orden (o la búsqueda), la query key cambia entera y
    // dispara una carga "desde cero" — sin esto, la lista se vaciaba y
    // aparecía el loader de pantalla completa mientras llegaba la primera
    // página del nuevo orden. Con placeholderData, el listado anterior se
    // sigue mostrando tal cual hasta que la nueva página está lista, y
    // recién ahí se reemplaza (isFetching indica ese refetch de fondo).
    placeholderData: keepPreviousData,
  });
}

/** One-shot fetch of clients in a given segment (for the "ver todos" modal). */
export async function fetchClientsByStatus(
  businessId: string,
  status: ClientStatus,
  limit = 200,
): Promise<ClientListRow[]> {
  const { data, error } = await supabase.rpc("clippr_clients_list", {
    p_business_id: businessId,
    p_branch_id: sucursalActiva(),
    p_search: "",
    p_sort: "gasto",
    p_status: status,
    p_limit: limit,
    p_offset: 0,
  });
  if (error) throw new Error("Error cargando clientes: " + error.message);
  return ((data ?? []) as RpcClientRow[]).map(rpcToListRow);
}

/** One-shot fetch of every client (sin filtrar por status) — la pantalla los reparte por grupo de frecuencia. */
export async function fetchAllClientRows(businessId: string): Promise<ClientListRow[]> {
  const filas = await todasLasFilas(businessId, "gasto").catch((e: Error) => {
    throw new Error("Error cargando clientes: " + e.message);
  });
  return filas.map(rpcToListRow);
}

// ─────────────────────────────────────────────────────────────────────────────
// Segment counts (VIP/Nuevo/Activo/Inactivo/Perdido) computed server-side by the
// clippr_clients_segment_counts RPC. No longer reads every client on the client.
// ─────────────────────────────────────────────────────────────────────────────

export type SegmentSummary = { counts: Record<ClientStatus, number> };

async function loadSegmentSummary(businessId: string): Promise<SegmentSummary> {
  const { data, error } = await supabase.rpc("clippr_clients_segment_counts", {
    p_business_id: businessId,
    p_branch_id: sucursalActiva(),
  });
  if (error) throw new Error("Error cargando resumen de clientes: " + error.message);
  const counts: Record<ClientStatus, number> = { vip: 0, nuevo: 0, activo: 0, inactivo: 0, perdido: 0 };
  ((data ?? []) as Array<{ status: ClientStatus; count: number | string }>).forEach((r) => {
    if (r.status in counts) counts[r.status] = Number(r.count);
  });
  return { counts };
}

export function useClientSegmentSummary(businessId: string | null) {
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: ["clients-summary", businessId, activeBranchId],
    queryFn: () => loadSegmentSummary(businessId!),
    enabled: !!businessId,
    staleTime: 30_000,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// On-demand full enrichment for the selected client (detail panel).
// ─────────────────────────────────────────────────────────────────────────────

const PAYMENT_COLUMNS =
  "id,client_id,client_name,service_name,employee_id,appointment_id,total,amount,method,payment_method,promotion_name,discount_type,discount_value,reference,created_at,items,status,debt_cancelled_at,adjustment_of_payment_id,payment_collections(amount,method,collected_at,reverses_id,reversed_at)" as "*";

/** Una venta es "solo producto" si todos sus ítems son del catálogo de productos (is_catalog = true). */
function esVentaDeProducto(items: unknown): boolean {
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.every((it) => Boolean((it as { is_catalog?: boolean } | null)?.is_catalog))
  );
}

/** Nombres de los productos del catálogo de una venta que además tiene servicio ([] si es solo producto o no hay detalle). */
function nombresProductos(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const lista = items as Array<{ name?: string; is_catalog?: boolean } | null>;
  if (!lista.some((it) => it && it.is_catalog === false)) return [];
  return lista.filter((it) => it && it.is_catalog === true && it.name).map((it) => String(it!.name).trim());
}

/** Nombre de la venta sin los productos del catálogo ("Corte / Cepita" → "Corte"); null si no hay detalle por ítem. */
function nombreSoloServicios(items: unknown): string | null {
  if (!Array.isArray(items)) return null;
  const nombres = (items as Array<{ name?: string; is_catalog?: boolean } | null>)
    .filter((it) => it && it.is_catalog === false && it.name)
    .map((it) => String(it!.name).trim());
  return nombres.length > 0 ? nombres.join(" / ") : null;
}

async function loadClientDetail(businessId: string, clientId: string): Promise<Client | null> {
  // Velocidad: todo lo que no depende del nombre del cliente se pide junto (antes iba uno detrás de otro).
  const [{ data: fila, error }, { data: paymentsById }, { data: appointments }, { data: employees }] = await Promise.all([
    supabase
      .from("clients")
      .select(
        "id,full_name,phone,email,notes,birth_date,created_at,acquisition_source,acquisition_source_custom,acquisition_captured_at,origen",
      )
      .eq("business_id", businessId)
      .eq("id", clientId)
      .maybeSingle(),
    // Pagos: client_id es la relación principal (migración 20260925010000_payments_client_id).
    // splits queda afuera: columna agregada por separado, no siempre presente.
    supabase
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("business_id", businessId)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false }),
    // Turnos: TODOS los estados y fechas, para la pestaña "Historial".
    supabase
      .from("appointments")
      .select("id,service_name,employee_id,starts_at,status,service_price,promotion_snapshot,zona_reserva" as "*")
      .eq("business_id", businessId)
      .eq("client_id", clientId)
      .order("starts_at", { ascending: false }),
    supabase.from("employees").select("id,full_name").eq("business_id", businessId),
  ]);
  if (error) throw new Error("Error cargando cliente: " + error.message);
  let c = fila;
  if (!c) {
    // Profesional: no lee la tabla de clientes; su ficha llega del servidor, sin teléfono ni correo.
    const { data: ficha } = await supabase.rpc("clientes_ficha_v1" as never, { p_client: clientId } as never);
    const f = ((ficha ?? []) as Array<Record<string, unknown>>)[0];
    if (!f) return null;
    c = { ...f, phone: null, email: null } as unknown as NonNullable<typeof fila>;
  }

  const name = c.full_name ?? "Sin nombre";
  // Cobros de los turnos de este cliente: su vínculo real, aunque el nombre escrito en la venta sea otro.
  const apptIds = new Set((appointments ?? []).map((a) => a.id));
  const [statusRows, { data: paymentsByName }, { data: paymentsByAppt }] = await Promise.all([
    fetchStatusRows(businessId, { search: name, limit: 50 }),
    // La mayoría de los cobros guardan solo el nombre (client_id vacío): la lista de Clientes ya los une por nombre.
    supabase
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("business_id", businessId)
      .ilike("client_name", name.trim().replace(/[\\%_]/g, "\\$&"))
      .order("created_at", { ascending: false }),
    apptIds.size
      ? supabase.from("payments").select(PAYMENT_COLUMNS).eq("business_id", businessId).in("appointment_id", Array.from(apptIds))
      : Promise.resolve({ data: [] as typeof paymentsById }),
  ]);
  // Un cobro pertenece a este cliente si lo tiene como cliente (directo o por su turno); si no tiene cliente, por el nombre.
  // Los que coinciden por nombre pero pertenecen a otro cliente (otro id o turno de otra ficha) se descartan.
  const payments = plegarAjustes(Array.from(
    new Map(
      [...(paymentsById ?? []), ...(paymentsByAppt ?? []), ...(paymentsByName ?? [])]
        .filter(
          (p) =>
            p.client_id === clientId ||
            (p.appointment_id ? apptIds.has(p.appointment_id) : !p.client_id),
        )
        .map((p) => [p.id, p] as const),
    ).values(),
  )).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  const employeeNameById = new Map<string, string>();
  (employees ?? []).forEach((e) => {
    if (e.full_name) employeeNameById.set(e.id, e.full_name);
  });

  const history: ClientPayment[] = payments.map((p) => ({
    id: p.id,
    date: p.created_at,
    appointmentId: p.appointment_id ?? null,
    esProducto: esVentaDeProducto(p.items),
    productos: nombresProductos(p.items),
    service: nombreSoloServicios(p.items) ?? (p.service_name || "Servicio"),
    amount: Number(p.total ?? p.amount ?? 0),
    employeeName: p.employee_id ? employeeNameById.get(p.employee_id) ?? null : null,
    method: p.method ?? p.payment_method ?? null,
    promotionName: p.promotion_name ?? null,
    discountType: p.discount_type ?? null,
    discountValue: p.discount_value != null ? String(p.discount_value) : null,
    reference: p.reference ?? null,
    estado: estadoDeCobro(p as { status?: string | null; debt_cancelled_at?: string | null }),
    cobros: pagosDeDeuda((p as { payment_collections?: unknown }).payment_collections),
  }));
  // Las anuladas siguen en el historial (marcadas), pero no suman visitas, gasto ni favoritos.
  const vigentes = history.filter((h) => ventaVigente({ status: h.estado }));
  const visits = vigentes.length;
  const spent = vigentes.reduce((s, p) => s + p.amount, 0);
  const last12Cutoff = new Date(); last12Cutoff.setMonth(last12Cutoff.getMonth() - 12);
  const spentLast12Months = vigentes.filter((p) => new Date(p.date).getTime() >= last12Cutoff.getTime()).reduce((s, p) => s + p.amount, 0);
  const favMap = new Map<string, { count: number; amount: number }>();
  // Servicios favoritos: solo servicios. Los productos del catálogo (ej. una gaseosa) no cuentan, tampoco cuando van en la
  // misma venta que el servicio ("Corte / Cepita" cuenta como "Corte").
  payments.forEach((p, idx) => {
    const h = history[idx];
    if (h.esProducto || !ventaVigente({ status: h.estado })) return;
    const items = Array.isArray(p.items) ? (p.items as Array<{ name?: string; amount?: number; is_catalog?: boolean }>) : [];
    const servicios = items.filter((it) => it && typeof it.is_catalog === "boolean" && !it.is_catalog && it.name);
    const lineas =
      servicios.length > 0
        ? servicios.map((it) => ({ service: String(it.name).trim(), amount: Number(it.amount ?? 0) }))
        : [{ service: h.service, amount: h.amount }];
    lineas.forEach((l) => {
      const cur = favMap.get(l.service) ?? { count: 0, amount: 0 };
      favMap.set(l.service, { count: cur.count + 1, amount: cur.amount + l.amount });
    });
  });
  const favoriteServices = Array.from(favMap.entries()).map(([service, v]) => ({ service, ...v }))
    .sort((a, b) => b.count - a.count || b.amount - a.amount).slice(0, 3);

  // Pago real vinculado a un turno puntual (por payments.appointment_id) —
  // la ficha lo muestra al expandir la reserva cobrada, en vez de en una
  // pestaña "Pagos" separada que repetiría el mismo turno dos veces.
  const paymentByAppointmentId = new Map<string, ClientAppointmentPayment>();
  payments.forEach((p) => {
    if (!p.appointment_id) return;
    paymentByAppointmentId.set(p.appointment_id, {
      method: p.method ?? p.payment_method ?? null,
      amount: Number(p.total ?? p.amount ?? 0),
      promotionName: p.promotion_name ?? null,
      discountType: p.discount_type ?? null,
      discountValue: p.discount_value != null ? String(p.discount_value) : null,
      reference: p.reference ?? null,
      paidAt: p.created_at,
      estado: estadoDeCobro(p as { status?: string | null; debt_cancelled_at?: string | null }),
    });
  });

  const reservations: ClientAppointment[] = (appointments ?? []).map((a) => {
    const promo = a.promotion_snapshot as { name?: string; discountType?: string; discountValue?: string } | null;
    return {
      id: a.id,
      date: a.starts_at,
      service: a.service_name || "Servicio",
      status: a.status || "pending",
      employeeName: a.employee_id ? employeeNameById.get(a.employee_id) ?? null : null,
      zona: (a as { zona_reserva?: string | null }).zona_reserva ?? null,
      price: a.service_price != null ? Number(a.service_price) : null,
      promotionName: promo?.name ?? null,
      discountType: promo?.discountType ?? null,
      discountValue: promo?.discountValue ?? null,
      payment: paymentByAppointmentId.get(a.id) ?? null,
    };
  });
  // El próximo turno se deriva del mismo historial completo (no una query
  // aparte): el más cercano a hoy entre los no cancelados y todavía no
  // pasados. `reservations` está ordenado por fecha descendente, así que no
  // alcanza con tomar el primero — hay que buscar el mínimo entre los futuros.
  const now = Date.now();
  const upcoming = reservations.filter((r) => r.status !== "cancelled" && new Date(r.date).getTime() >= now);
  const nextAppointment = upcoming.length
    ? upcoming.reduce((soonest, r) => (new Date(r.date) < new Date(soonest.date) ? r : soonest))
    : null;
  const lastDate = vigentes[0]?.date ?? null;

  // status/vip_tag/visits/spent: misma fuente única que el listado (RPC
  // clippr_clients_list), nunca recalculados acá.
  const statusRow = statusRows.get(clientId);
  const lastVisit = formatLastVisit(statusRow?.last_visit ?? lastDate);
  const visitsFinal = statusRow ? Number(statusRow.visits ?? 0) : visits;
  // El gasto sale de los cobros ya unidos al cliente (por cliente, por turno o por nombre), no solo por nombre escrito.
  const spentFinal = history.length > 0 ? spent : statusRow ? Number(statusRow.spent ?? 0) : spent;
  const vipTag: ClientVipTag = statusRow?.vip_tag ?? null;
  const status: ClientStatus = statusRow?.status ?? (visits === 0 ? "nuevo" : "activo");

  return {
    id: c.id, name, phone: c.phone, email: c.email, notes: c.notes, birth_date: c.birth_date, created_at: c.created_at,
    origen: ((c as { origen?: string | null }).origen as "online" | "manual" | null | undefined) ?? null,
    visits: visitsFinal, spent: spentFinal, spentLast12Months, favoriteServices, nextAppointment,
    lastVisit: lastVisit.label, lastVisitDays: lastVisit.days, vipTag,
    status,
    rating: computeRating(visitsFinal, spentFinal, lastVisit.days), history, reservations,
    acquisitionSource: c.acquisition_source,
    acquisitionSourceCustom: c.acquisition_source_custom,
    acquisitionCapturedAt: c.acquisition_captured_at,
  };
}

export function useClientDetail(businessId: string | null, clientId: string | null) {
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: ["client-detail", businessId, clientId, activeBranchId],
    queryFn: () => loadClientDetail(businessId!, clientId!),
    enabled: !!businessId && !!clientId,
    staleTime: 15_000,
  });
}

export type NewClientInput = {
  firstName: string;
  lastName: string;
  phone: string;
};

// Flujo interno de creación manual (Clientes → Nuevo cliente): el teléfono
// es el dato principal y el identificador real, mismo criterio que ya usa
// Agenda y create_public_booking_public_v4 — se compara por dígitos (sin
// espacios/signos/código de país) para no crear un cliente duplicado. Nunca
// se piden ni se guardan mail ni "cómo nos conoció" acá (quedan null; eso
// sigue siendo exclusivo de la reserva pública, sin tocar).
async function saveClient(businessId: string, branchId: string | null, input: NewClientInput): Promise<void> {
  const phone = input.phone.trim();
  const fullName = `${input.firstName.trim()} ${input.lastName.trim()}`.trim();
  if (errorTelefono(phone)) throw new Error(errorTelefono(phone));
  // Si ya hay una ficha del negocio con ese teléfono (aunque sea de otra sucursal), no se crea otra.
  try {
    await registrarCliente({ businessId, branchId, nombre: fullName, telefono: phone || null });
  } catch (e) {
    throw new Error("Error al guardar cliente: " + (e as Error).message);
  }
}

export function useSaveClient(businessId: string | null) {
  const qc = useQueryClient();
  const { activeBranchId } = useAuth();
  return useMutation({
    mutationFn: (input: NewClientInput) => {
      if (!businessId) throw new Error("Sin negocio asignado");
      return saveClient(businessId, activeBranchId, input);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-page", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-summary", businessId] });
      qc.invalidateQueries({ queryKey: ["client-detail", businessId] });
    },
  });
}

async function deleteClient(businessId: string, clientId: string): Promise<void> {
  const { error } = await supabase
    .from("clients")
    .delete()
    .eq("business_id", businessId)
    .eq("id", clientId);
  if (error) throw new Error("Error al eliminar cliente: " + error.message);
}

export function useDeleteClient(businessId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (clientId: string) => {
      if (!businessId) throw new Error("Sin negocio asignado");
      return deleteClient(businessId, clientId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-page", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-summary", businessId] });
      qc.invalidateQueries({ queryKey: ["client-detail", businessId] });
    },
  });
}

async function updateClientNotes(
  businessId: string,
  clientId: string,
  notes: string,
): Promise<void> {
  const { error } = await supabase
    .from("clients")
    .update({ notes: notes.trim() || null })
    .eq("business_id", businessId)
    .eq("id", clientId);
  if (error) throw new Error("Error al guardar nota: " + error.message);
}

export type ClientDataInput = { clientId: string; name: string; phone: string; email: string };

// Corrige nombre, teléfono y correo de una ficha. El historial queda unido por la ficha (no por el
// nombre escrito). No deja usar un teléfono que ya tiene otra ficha del negocio, para no duplicar clientes.
async function updateClientData(businessId: string, input: ClientDataInput): Promise<void> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const phone = input.phone.trim();
  const email = input.email.trim().toLowerCase();
  if (name.length < 2) throw new Error("Escribí el nombre del cliente.");
  if (phone && errorTelefono(phone)) throw new Error(errorTelefono(phone));
  if (email && !emailValido(email)) throw new Error("Revisá el correo: tiene que ser como nombre@dominio.com.");

  if (claveTelefono(phone).length >= 6) {
    // Se revisa en todo el negocio (también fichas de otra sucursal), en el servidor.
    let otro: { id: string; full_name: string | null } | null = null;
    try {
      otro = await clientePorTelefono(businessId, phone, input.clientId);
    } catch {
      throw new Error("No se pudo revisar el teléfono. Probá de nuevo.");
    }
    if (otro) throw new Error(`Ese teléfono ya es de otra ficha${otro.full_name ? ` (${otro.full_name})` : ""}.`);
  }

  const { error } = await supabase
    .from("clients")
    .update({ full_name: name, phone: phone || null, email: email || null })
    .eq("business_id", businessId)
    .eq("id", input.clientId);
  if (error) throw new Error("No se pudieron guardar los datos. Probá de nuevo.");
}

export function useUpdateClientData(businessId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ClientDataInput) => {
      if (!businessId) throw new Error("Sin negocio asignado");
      return updateClientData(businessId, input);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-page", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-summary", businessId] });
      qc.invalidateQueries({ queryKey: ["client-detail", businessId] });
    },
  });
}

export function useUpdateClientNotes(businessId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, notes }: { clientId: string; notes: string }) => {
      if (!businessId) throw new Error("Sin negocio asignado");
      return updateClientNotes(businessId, clientId, notes);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clients", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-page", businessId] });
      qc.invalidateQueries({ queryKey: ["clients-summary", businessId] });
      qc.invalidateQueries({ queryKey: ["client-detail", businessId] });
    },
  });
}
