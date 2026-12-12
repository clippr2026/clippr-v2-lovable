import { leerConfig, fusionarConfigSucursal } from "@/lib/config-sucursal";
import { sucursalSecundariaActiva } from "@/hooks/use-auth";
import { fichaConUsuario } from "@/lib/puestos";
import { getSinFichaje } from "@/lib/fichaje-opcional";
import { supabase } from "@/integrations/supabase/client";
import {
  DAY_KEYS,
  normalizeDaySchedule,
  normalizeEmployeeSchedule,
  normalizeSchedule,
  parseTimeStrict,
  resolveDaySchedule,
  type EmployeeSpecialDateMap,
  type ScheduleMap,
  type SpecialDateMap,
} from "@/lib/availability";
import { getJornadaHorarios, getJornadaRecepcionMap, horarioDeHoy, jornadaEmailKey } from "@/lib/jornada-recepcion";

// Fichaje de jornada — kiosco QR/código por sucursal, entrada/salida desde
// el panel del propio profesional, descuento por tardanza configurable.

export type LatenessRule = {
  id: string;
  branch_id: string;
  min_minutes: number;
  max_minutes: number | null;
  discount_type: "percent" | "fixed";
  discount_value: number;
};

export type WorkSession = {
  id: string;
  business_id: string;
  branch_id: string;
  employee_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  expected_start_at: string | null;
  late_minutes: number;
  source: string;
  created_at: string;
  edited_by: string | null;
  edited_at: string | null;
  edit_reason: string | null;
  original_clock_in_at: string | null;
  original_clock_out_at: string | null;
  // Evidencia del fichaje (selfie + QR/ubicación) — null en jornadas anteriores
  // a esa función o cargadas por un administrador.
  clock_in_method?: "qr" | "location" | "admin" | null;
  clock_out_method?: "qr" | "location" | "admin" | null;
  clock_in_selfie_path?: string | null;
  clock_out_selfie_path?: string | null;
  clock_in_lat?: number | null;
  clock_in_lng?: number | null;
  clock_out_lat?: number | null;
  clock_out_lng?: number | null;
};

function todayKey(date = new Date()) {
  return date.toLocaleDateString("sv-SE");
}

// Código del día para una sucursal — se crea solo la primera vez que el
// kiosco (o cualquier otra pantalla) lo necesita ese día. 6 caracteres,
// mayúsculas+dígitos, sin ambigüedad visual (sin 0/O, 1/I).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateCode(length = 6) {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

// El código es único por sucursal Y por día a nivel de TODO el negocio
// (índice (date, code) además del (branch_id, date) — ver migración
// 20260930070000): "Ingresar código" en el panel del profesional solo
// conoce el código, no la sucursal, y necesita poder resolverla sin
// ambigüedad buscando nada más que (fecha, código).
export async function getOrCreateDailyCode(businessId: string, branchId: string): Promise<string> {
  const date = todayKey();
  const { data: existing } = await supabase
    .from("branch_checkin_codes" as any)
    .select("code")
    .eq("branch_id", branchId)
    .eq("date", date)
    .maybeSingle();
  if ((existing as any)?.code) return (existing as any).code as string;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const { data: inserted, error } = await supabase
      .from("branch_checkin_codes" as any)
      .insert({ business_id: businessId, branch_id: branchId, date, code })
      .select("code")
      .maybeSingle();
    if (!error) return ((inserted as any)?.code as string) ?? code;

    // 23505 = unique_violation. Puede ser (a) otro dispositivo ya creó el
    // código de ESTA sucursal (carrera) — leer y listo; o (b) el código
    // random eligió uno que otra sucursal ya usa hoy — generar otro y
    // reintentar.
    const { data: existingNow } = await supabase
      .from("branch_checkin_codes" as any)
      .select("code")
      .eq("branch_id", branchId)
      .eq("date", date)
      .maybeSingle();
    if ((existingNow as any)?.code) return (existingNow as any).code as string;
    if (attempt === 4) throw new Error(error.message);
  }
  throw new Error("No se pudo generar el código de fichaje.");
}

export async function validateDailyCode(branchId: string, code: string): Promise<boolean> {
  const { data } = await supabase
    .from("branch_checkin_codes" as any)
    .select("code")
    .eq("branch_id", branchId)
    .eq("date", todayKey())
    .maybeSingle();
  return Boolean(data && String((data as any).code).toUpperCase() === code.toUpperCase());
}

// "Ingresar código" (panel del profesional) — resuelve la sucursal a
// partir del código solo, sin que el profesional la haya elegido antes.
export async function resolveBranchFromCode(
  code: string,
): Promise<{ branchId: string; businessId: string } | null> {
  const { data } = await supabase
    .from("branch_checkin_codes" as any)
    .select("branch_id,business_id")
    .eq("date", todayKey())
    .ilike("code", code.trim())
    .maybeSingle();
  if (!data) return null;
  return { branchId: (data as any).branch_id as string, businessId: (data as any).business_id as string };
}

// Una fila por profesional que ya fichó hoy — entrada/salida reales
// (clock_in_at/clock_out_at) y la hora esperada (expected_start_at), las 3
// ya calculadas y guardadas por clockIn() — acá solo se leen, nunca se
// recalculan. clockOutAt null = todavía en curso.
export type FichajeHoyPersona = {
  id: string;
  name: string;
  clockInAt: string;
  clockOutAt: string | null;
  expectedStartAt: string | null;
  // Evidencia del fichaje (selfie + método) — null si lo cargó un administrador
  // o es anterior a esa función.
  inMethod?: "qr" | "location" | "admin" | null;
  outMethod?: "qr" | "location" | "admin" | null;
  inSelfiePath?: string | null;
  outSelfiePath?: string | null;
};

export type FichajeHoySummary = {
  code: string;
  fichados: number;
  pendientes: number;
  fichadosDetalle: FichajeHoyPersona[];
  pendientesNames: string[];
  // Quienes todavía no ficharon, con su hora de entrada de hoy ("HH:MM") si se conoce.
  pendientesDetalle: Array<{ id: string; name: string; inicio: string | null }>;
  // Personas con jornada hoy (más quien haya fichado sin tenerla): base del "N de M ficharon" y del listado del día.
  total: number;
  roster: Array<{ id: string; name: string; session: FichajeHoyPersona | null }>;
};

// Fichas del dueño o del administrador general que además atienden como barberos: no fichan su jornada, así que no
// figuran en el fichaje. Mismo criterio que el bloqueo de cobro (fichaje-cobro-gate): team_members y, para la propia
// cuenta, profiles. Si una consulta falla no se excluye a nadie.
// Propietario, administrador general y socio: no fichan su jornada (aunque atiendan clientes).
export const ROLES_SIN_FICHAJE = ["admin_general", "owner", "socio"] as const;

export async function getFichasDeAdministradores(businessId: string): Promise<Set<string>> {
  const [tm, prof, propios] = await Promise.all([
    supabase.from("team_members").select("professional_id,auth_user_id").eq("business_id", businessId).in("role", [...ROLES_SIN_FICHAJE]),
    supabase.from("profiles").select("id,employee_id").eq("business_id", businessId).in("role", [...ROLES_SIN_FICHAJE]),
    supabase.from("employees").select("id,user_id").eq("business_id", businessId).not("user_id", "is", null),
  ]);
  const ids = new Set<string>();
  const cuentas = new Set<string>();
  for (const r of (tm.data ?? []) as { professional_id: string | null; auth_user_id: string | null }[]) {
    if (r.professional_id) ids.add(r.professional_id);
    if (r.auth_user_id) cuentas.add(r.auth_user_id);
  }
  for (const r of (prof.data ?? []) as { id: string; employee_id: string | null }[]) {
    if (r.employee_id) ids.add(r.employee_id);
    cuentas.add(r.id);
  }
  // Perfiles adicionales de la misma persona (uno por sucursal): también quedan fuera del fichaje.
  for (const r of (propios.data ?? []) as { id: string; user_id: string | null }[]) if (r.user_id && cuentas.has(r.user_id)) ids.add(r.id);
  return ids;
}

// IDs de profesionales que HOY no tienen jornada (día libre propio, excepción puntual o negocio cerrado). Mismo
// criterio que Agenda (resolveDaySchedule); si no hay ningún horario configurado, se los considera con jornada.
// También devuelve la hora de entrada de hoy ("HH:MM") de quien tiene jornada (para avisar si no fichó a horario).
async function profesionalesSinJornadaHoy(businessId: string, ids: string[]): Promise<Set<string> & { inicio?: Map<string, string> }> {
  const { data } = await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  // Horario de la sucursal activa (la secundaria tiene el suyo); lo de cada profesional sigue siendo del negocio.
  const sec = sucursalSecundariaActiva();
  const rama = sec ? await leerConfig(businessId, sec) : null;
  const raw = ((rama && !rama.error ? fusionarConfigSucursal(data?.schedule, rama.schedule) : (data?.schedule ?? {})) as Record<string, any>) || {};
  const biz = normalizeSchedule(raw);
  const empSchedules: Record<string, ScheduleMap> = {};
  for (const [id, value] of Object.entries((raw._employeeSchedules ?? {}) as Record<string, unknown>)) {
    const n = normalizeEmployeeSchedule(value);
    if (n) empSchedules[id] = n;
  }
  const bizSpecial: SpecialDateMap = {};
  for (const [k, v] of Object.entries((raw._specialDates ?? {}) as Record<string, unknown>)) {
    const n = normalizeDaySchedule(v);
    if (n) bizSpecial[k] = n;
  }
  const empSpecial: EmployeeSpecialDateMap = {};
  for (const [id, byDate] of Object.entries((raw._employeeSpecialDates ?? {}) as Record<string, Record<string, unknown>>)) {
    if (!byDate || typeof byDate !== "object") continue;
    const map: SpecialDateMap = {};
    for (const [k, v] of Object.entries(byDate)) {
      const n = normalizeDaySchedule(v);
      if (n) map[k] = n;
    }
    empSpecial[id] = map;
  }
  const now = new Date();
  const off: Set<string> & { inicio?: Map<string, string> } = new Set<string>();
  off.inicio = new Map();
  for (const id of ids) {
    const day = resolveDaySchedule(biz, empSchedules, bizSpecial, empSpecial, id, now);
    if (day && day.enabled === false) off.add(id);
    else if (day?.start) off.inicio.set(id, day.start);
  }
  return off;
}

// Resumen para la tarjeta "Fichaje de jornada" de Inicio — cuántos
// profesionales de esta sucursal ya ficharon hoy vs cuántos todavía no
// (sobre el total de profesionales activos de la sucursal), con el detalle
// de entrada/salida de cada uno para que Inicio pueda mostrarlo sin volver
// a pedirle nada al kiosco/panel del profesional.
export async function getTodayFichajeSummary(
  businessId: string,
  branchId: string,
): Promise<FichajeHoySummary> {
  const code = await getOrCreateDailyCode(businessId, branchId);
  const dayStart = new Date(`${todayKey()}T00:00:00`).toISOString();

  const [{ data: sessions }, { data: employees }, jornadaMap, { data: members }] = await Promise.all([
    supabase
      .from("work_sessions" as any)
      .select("*")
      .eq("business_id", businessId)
      .eq("branch_id", branchId)
      .gte("clock_in_at", dayStart)
      .order("clock_in_at", { ascending: true }),
    supabase
      .from("employees")
      .select("id,full_name")
      .eq("business_id", businessId)
      .eq("branch_id", branchId),
    // Sin filtrar por is_active: ese campo es «Acepta reservas en línea». Todo profesional ficha,
    // reciba o no reservas online (solo se exceptúa a quien tenga «Fichaje obligatorio» apagado).
    getJornadaRecepcionMap(businessId),
    // Recepción: ficha con su usuario (no tiene ficha de empleado). Se filtra por puesto más abajo.
    supabase
      .from("team_members")
      .select("*")
      .eq("business_id", businessId),
  ]);

  // Última sesión de hoy por profesional — si fichó entrada/salida más de
  // una vez en el día, la que importa mostrar es la más reciente (el array
  // ya viene ordenado por clock_in_at ascendente, así que el último .set
  // para cada employee_id es siempre el más nuevo).
  type SessionRow = {
    employee_id: string;
    clock_in_at: string;
    clock_out_at: string | null;
    expected_start_at: string | null;
    clock_in_method?: "qr" | "location" | "admin" | null;
    clock_out_method?: "qr" | "location" | "admin" | null;
    clock_in_selfie_path?: string | null;
    clock_out_selfie_path?: string | null;
  };
  const latestByEmployee = new Map<string, SessionRow>();
  for (const s of (sessions ?? []) as SessionRow[]) {
    latestByEmployee.set(s.employee_id, s);
  }

  const activos = (employees ?? []) as { id: string; full_name: string | null }[];
  // Encargados y recepcionistas con "Registrar su jornada" encendido (Equipo → Accesos):
  // aparecen entre los que ficharon o los pendientes, igual que el equipo.
  const recepcion = ((members ?? []) as { role?: string | null; job_title?: string | null }[]).filter(
    (x) => fichaConUsuario(x),
  );
  // Quien tiene días y horarios cargados y hoy no trabaja no figura entre los pendientes.
  const horariosJornada = await getJornadaHorarios(businessId).catch(() => ({}) as Awaited<ReturnType<typeof getJornadaHorarios>>);
  for (const m of recepcion as unknown as {
    auth_user_id: string | null;
    full_name: string | null;
    email: string | null;
    status: string | null;
    branch_id: string | null;
  }[]) {
    if (!m.auth_user_id || ["deleted", "removed", "suspended"].includes(String(m.status ?? "").toLowerCase())) continue;
    if (jornadaMap[jornadaEmailKey(m.email)] !== true) continue;
    const hoyJornada = horarioDeHoy(horariosJornada[jornadaEmailKey(m.email)]);
    if (hoyJornada && !hoyJornada.trabaja) continue;
    if (m.branch_id && m.branch_id !== branchId) continue;
    activos.push({ id: m.auth_user_id, full_name: m.full_name || "Equipo" });
  }
  const [sinJornada, administradores, sinFichaje] = await Promise.all([
    profesionalesSinJornadaHoy(
      businessId,
      ((employees ?? []) as { id: string }[]).map((e) => e.id),
    ),
    getFichasDeAdministradores(businessId),
    getSinFichaje(businessId),
  ]);
  const fichadosDetalle: FichajeHoyPersona[] = [];
  const pendientesNames: string[] = [];
  const pendientesDetalle: FichajeHoySummary["pendientesDetalle"] = [];
  const roster: FichajeHoySummary["roster"] = [];

  for (const e of activos) {
    if (administradores.has(e.id)) continue;
    const s = latestByEmployee.get(e.id);
    // Sin jornada hoy y sin fichar: no cuenta ni como pendiente.
    if (!s && sinJornada.has(e.id)) continue;
    // No tiene fichaje obligatorio: si no fichó, no figura como pendiente ni como tardanza.
    if (!s && sinFichaje.has(e.id)) continue;
    if (s) {
      fichadosDetalle.push({
        id: e.id,
        name: e.full_name ?? "Profesional",
        clockInAt: s.clock_in_at,
        clockOutAt: s.clock_out_at,
        expectedStartAt: s.expected_start_at,
        inMethod: s.clock_in_method ?? null,
        outMethod: s.clock_out_method ?? null,
        inSelfiePath: s.clock_in_selfie_path ?? null,
        outSelfiePath: s.clock_out_selfie_path ?? null,
      });
      roster.push({ id: e.id, name: e.full_name ?? "Profesional", session: fichadosDetalle[fichadosDetalle.length - 1] });
    } else {
      pendientesNames.push(e.full_name ?? "Profesional");
      pendientesDetalle.push({ id: e.id, name: e.full_name ?? "Profesional", inicio: sinJornada.inicio?.get(e.id) ?? null });
      roster.push({ id: e.id, name: e.full_name ?? "Profesional", session: null });
    }
  }

  // En curso primero (más accionable), después los que ya terminaron —
  // dentro de cada grupo, orden de llegada.
  fichadosDetalle.sort((a, b) => {
    const aOpen = a.clockOutAt === null;
    const bOpen = b.clockOutAt === null;
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    return new Date(a.clockInAt).getTime() - new Date(b.clockInAt).getTime();
  });

  return {
    code,
    fichados: fichadosDetalle.length,
    pendientes: pendientesNames.length,
    fichadosDetalle,
    pendientesNames,
    pendientesDetalle,
    total: roster.length,
    roster,
  };
}

// Fichajes de UNA fecha (YYYY-MM-DD) de una sucursal — para revisar el día al hacer el cierre de caja.
// Una fila por persona (la más reciente de ese día), con la evidencia (selfie y método) de entrada y salida.
export async function getFichajesDeFecha(
  businessId: string,
  branchId: string,
  dateKey: string,
): Promise<FichajeHoyPersona[]> {
  const dayStart = new Date(`${dateKey}T00:00:00`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const [{ data: sessions }, { data: employees }, { data: members }] = await Promise.all([
    supabase
      .from("work_sessions" as any)
      .select("*")
      .eq("business_id", businessId)
      .eq("branch_id", branchId)
      .gte("clock_in_at", dayStart.toISOString())
      .lt("clock_in_at", dayEnd.toISOString())
      .order("clock_in_at", { ascending: true }),
    supabase.from("employees").select("id,full_name").eq("business_id", businessId).eq("branch_id", branchId),
    supabase.from("team_members").select("auth_user_id,full_name,email").eq("business_id", businessId),
  ]);
  const names = new Map<string, string>();
  for (const e of (employees ?? []) as { id: string; full_name: string | null }[]) names.set(e.id, e.full_name ?? "Profesional");
  for (const m of (members ?? []) as { auth_user_id: string | null; full_name: string | null; email: string | null }[]) {
    if (m.auth_user_id && !names.has(m.auth_user_id)) names.set(m.auth_user_id, m.full_name || m.email || "Recepción");
  }
  const latest = new Map<string, any>();
  for (const row of (sessions ?? []) as any[]) latest.set(row.employee_id, row);
  return Array.from(latest.entries()).map(([id, row]) => ({
    id,
    name: names.get(id) ?? "Profesional",
    clockInAt: row.clock_in_at,
    clockOutAt: row.clock_out_at,
    expectedStartAt: row.expected_start_at,
    inMethod: row.clock_in_method ?? null,
    outMethod: row.clock_out_method ?? null,
    inSelfiePath: row.clock_in_selfie_path ?? null,
    outSelfiePath: row.clock_out_selfie_path ?? null,
  }));
}

export async function getOpenWorkSession(employeeId: string): Promise<WorkSession | null> {
  const dayStart = new Date(`${todayKey()}T00:00:00`).toISOString();
  const { data } = await supabase
    .from("work_sessions" as any)
    .select("*")
    .eq("employee_id", employeeId)
    .is("clock_out_at", null)
    .gte("clock_in_at", dayStart)
    .order("clock_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as WorkSession | null) ?? null;
}

// Jornada de hoy de un profesional, abierta o ya cerrada — a diferencia de
// getOpenWorkSession (solo abiertas), esta es la que usa la vista
// admin/dueño en Profesionales para mostrar el resumen de solo lectura
// ("Sin fichar" / "Entrada" / "Entrada · Salida").
export async function getTodaySessionForEmployee(employeeId: string): Promise<WorkSession | null> {
  const dayStart = new Date(`${todayKey()}T00:00:00`).toISOString();
  const { data } = await supabase
    .from("work_sessions" as any)
    .select("*")
    .eq("employee_id", employeeId)
    .gte("clock_in_at", dayStart)
    .order("clock_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as WorkSession | null) ?? null;
}

// Horario esperado de ESTE profesional para hoy, desde
// business_settings.schedule._employeeSchedules (mismo origen que usa
// Agenda) — null si no tiene horario configurado para hoy (no bloquea el
// fichaje, solo no calcula tardanza).
async function resolveExpectedStartToday(businessId: string, employeeId: string): Promise<Date | null> {
  const { data } = await supabase
    .from("business_settings")
    .select("schedule")
    .eq("business_id", businessId)
    .maybeSingle();
  const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
  const rawEmpScheds = (schedule._employeeSchedules ?? {}) as Record<string, unknown>;
  const normalized = normalizeEmployeeSchedule(rawEmpScheds[employeeId]);
  if (!normalized) return null;

  const now = new Date();
  const dayKey = DAY_KEYS[now.getDay()];
  const day = normalized[dayKey];
  if (!day?.enabled) return null;
  const startMin = parseTimeStrict(day.start);
  if (startMin == null) return null;

  const expected = new Date(now);
  expected.setHours(Math.floor(startMin / 60), startMin % 60, 0, 0);
  return expected;
}

// Sin tolerancia: 11:00 en punto es "A tiempo"; 11:01 ya es "Tarde" (y
// dispara la regla "desde 1 minuto" si existe). Antes había 5 minutos de
// gracia hardcodeados acá, que contradecían directamente ese criterio —
// cualquier llegada entre 11:00 y 11:05 quedaba como 0 minutos tarde, sin
// aplicar ninguna regla aunque hubiera una configurada "desde 1 minuto".
export async function clockIn({
  businessId,
  branchId,
  employeeId,
}: {
  businessId: string;
  branchId: string;
  employeeId: string;
}): Promise<WorkSession> {
  const now = new Date();
  const expected = await resolveExpectedStartToday(businessId, employeeId);
  const lateMinutes = expected ? Math.max(0, Math.round((now.getTime() - expected.getTime()) / 60000)) : 0;

  const { data, error } = await supabase
    .from("work_sessions" as any)
    .insert({
      business_id: businessId,
      branch_id: branchId,
      employee_id: employeeId,
      clock_in_at: now.toISOString(),
      expected_start_at: expected ? expected.toISOString() : null,
      late_minutes: lateMinutes,
      source: "kiosk",
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  // El descuento de tardanza YA NO se calcula acá: a esta hora casi
  // siempre no hay ninguna comisión de servicios generada todavía ese día
  // (recién está llegando), así que calcularlo ahora lo congelaba contra
  // $0 para siempre. Ahora se calcula en el momento de la confirmación
  // administrativa de presentismo (confirm_attendance, RPC), recalculado
  // contra las comisiones de servicios reales acumuladas ese día — ver
  // Configuración → Reglas de tardanza y el panel de revisión de
  // presentismo en Caja → Cierre de caja.
  return data as WorkSession;
}

export async function clockOut(sessionId: string): Promise<void> {
  const { error } = await supabase
    .from("work_sessions" as any)
    .update({ clock_out_at: new Date().toISOString() })
    .eq("id", sessionId)
    .is("clock_out_at", null);
  if (error) throw new Error(error.message);
}

// Regla vigente para una tardanza puntual: la de min_minutes más alto ya
// alcanzado (nunca un rango [min,max] — "desde 15 minutos: 10%" aplica
// igual a 15, 20 o 40 minutos tarde, no solo dentro de un tramo cerrado).
// max_minutes queda sin usar acá a propósito; se mantiene en la tabla por
// compatibilidad con filas viejas. Exportada: la usa también
// confirm_attendance de forma equivalente en SQL (ver migración de
// presentismo) — este es el único lugar en TS donde hace falta.
export function findMatchingRule(rules: LatenessRule[], lateMinutes: number): LatenessRule | null {
  const applicable = rules.filter((r) => lateMinutes >= r.min_minutes);
  if (applicable.length === 0) return null;
  return applicable.reduce((best, r) => (r.min_minutes > best.min_minutes ? r : best));
}

// ── Fichaje con selfie + (QR o ubicación) ────────────────────────────────────

export type FichajeMethod = "qr" | "location";

export type FichajeCoords = { lat: number; lng: number; accuracyM: number };

// Distancia en metros entre dos puntos (haversine) — misma fórmula que valida
// el servidor en fichar_con_evidencia; acá solo sirve para avisar al instante.
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const h =
    Math.sin(toRad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Ubicación actual del celular, alta precisión. Rechaza con un mensaje claro
// (permiso negado, sin señal, tiempo agotado).
export class LocationDeniedError extends Error {
  constructor() {
    super("La ubicación está bloqueada en tu celular. Habilitala en los ajustes del navegador o fichá con el QR.");
    this.name = "LocationDeniedError";
  }
}

export function getCurrentCoords(): Promise<FichajeCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Tu navegador no permite leer la ubicación."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy }),
      (err) => {
        reject(
          err.code === err.PERMISSION_DENIED
            ? new LocationDeniedError()
            : new Error("No se pudo leer tu ubicación. Probá de nuevo o usá el QR."),
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

// Sube la selfie al bucket privado y devuelve la ruta que guarda el fichaje.
export async function uploadFichajeSelfie(args: {
  businessId: string;
  employeeId: string;
  kind: "in" | "out";
  blob: Blob;
}): Promise<string> {
  const path = `${args.businessId}/${args.employeeId}/${Date.now()}-${args.kind}.jpg`;
  const { error } = await supabase.storage
    .from("fichaje-selfies")
    .upload(path, args.blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("No se pudo subir la selfie. Probá de nuevo.");
  return path;
}

// URL temporal para ver una selfie (solo la pueden pedir los no-profesionales).
export async function getFichajeSelfieUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("fichaje-selfies").createSignedUrl(path, 60 * 10);
  if (error) return null;
  return data?.signedUrl ?? null;
}

// Entrada o salida con evidencia: el servidor valida el QR del día o la
// distancia a la sucursal y recién ahí guarda la jornada con la selfie.
export async function ficharConEvidencia(args: {
  action: "in" | "out";
  businessId: string;
  branchId: string;
  employeeId: string;
  method: FichajeMethod;
  code?: string | null;
  coords?: FichajeCoords | null;
  selfiePath: string;
}): Promise<string> {
  let expected: Date | null = null;
  let lateMinutes = 0;
  if (args.action === "in") {
    expected = await resolveExpectedStartToday(args.businessId, args.employeeId);
    lateMinutes = expected ? Math.max(0, Math.round((Date.now() - expected.getTime()) / 60000)) : 0;
  }
  const { data, error } = await supabase.rpc("fichar_con_evidencia" as any, {
    p_action: args.action,
    p_branch_id: args.branchId,
    p_employee_id: args.employeeId,
    p_method: args.method,
    p_code: args.code ?? null,
    p_lat: args.coords?.lat ?? null,
    p_lng: args.coords?.lng ?? null,
    p_accuracy_m: args.coords?.accuracyM ?? null,
    p_selfie_path: args.selfiePath,
    p_expected_start_at: expected ? expected.toISOString() : null,
    p_late_minutes: lateMinutes,
  });
  if (error) throw new Error(error.message);
  return data as string;
}
