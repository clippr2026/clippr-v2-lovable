import { supabase } from "@/integrations/supabase/client";
import { sucursalPrincipalActiva, sucursalSecundariaActiva } from "@/hooks/use-auth";

// Configuración por sucursal. La sucursal principal usa la configuración del negocio (businesses y
// business_settings, como siempre); cada sucursal secundaria tiene la suya propia, completa y separada,
// en branch_settings.schedule (arranca vacía). En una secundaria, los datos de la ficha que en la principal
// viven en businesses (nombre, fotos, contacto) se guardan dentro de schedule._branding.

type Fila = Record<string, unknown>;

// Cada lectura marca de dónde salió (negocio o sucursal) y el guardado escribe SIEMPRE en ese mismo lugar:
// si se cambia de sucursal mientras una pantalla guarda, nunca se escribe la configuración de una sucursal
// encima de la de otra. La marca nunca llega a la base.
const ORIGEN = "__origen_config";
// Si la lectura falló, lo leído queda marcado y ningún guardado lo acepta: escribirlo borraría toda la
// configuración (se guardaría «vacía» más el cambio). Tampoco llega nunca a la base.
const LECTURA_FALLIDA = "__lectura_fallida";
const marca = (sucursal: string | null) => sucursal ?? "negocio";

// Cambió la sucursal principal desde otro dispositivo mientras esta pestaña seguía abierta: lo que se leyó es de otra
// sucursal. Se vuelve a cargar la app (una sola vez por minuto) y, mientras tanto, no se usa ni se guarda nada.
export function principalCambiada(schedule: unknown, principalConocida: string | null): boolean {
  const marcada = (schedule as Fila | null | undefined)?._sucursalPrincipal;
  return typeof marcada === "string" && !!principalConocida && marcada !== principalConocida;
}
function recargarPorCambioDePrincipal() {
  try {
    const clave = "clippr:recarga-principal";
    if (Date.now() - Number(sessionStorage.getItem(clave) ?? 0) < 60_000) return;
    sessionStorage.setItem(clave, String(Date.now()));
    window.location.reload();
  } catch {
    // Sin almacenamiento no se recarga sola: igual no se guarda nada.
  }
}

/** La sucursal secundaria elegida (null = la principal o el negocio sin sucursales). */
export function sucursalSecundaria(
  branches: Array<{ id: string; is_principal: boolean }>,
  activeBranchId: string | null,
): string | null {
  const b = branches.find((x) => x.id === activeBranchId);
  return b && !b.is_principal ? b.id : null;
}

/** schedule de la configuración (negocio o sucursal secundaria). */
export async function leerConfig(businessId: string, sucursal: string | null): Promise<{ schedule: Fila; error: { message: string } | null }> {
  const r = sucursal
    ? await (supabase.from("branch_settings" as any) as any).select("schedule").eq("business_id", businessId).eq("branch_id", sucursal).maybeSingle()
    : await supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle();
  const schedule: Fila = { ...(((r.data as { schedule?: Fila } | null)?.schedule ?? {}) as Fila), [ORIGEN]: marca(sucursal) };
  if (!r.error && principalCambiada(schedule, sucursalPrincipalActiva())) {
    recargarPorCambioDePrincipal();
    schedule[LECTURA_FALLIDA] = true;
    return { schedule, error: { message: "Cambió la sucursal principal. Actualizando Clippr…" } };
  }
  if (r.error) schedule[LECTURA_FALLIDA] = true;
  return { schedule, error: r.error ? { message: r.error.message } : null };
}

export async function guardarConfig(businessId: string, sucursalPedida: string | null, scheduleMarcado: Fila): Promise<{ error: { message: string } | null }> {
  const { [ORIGEN]: origen, [LECTURA_FALLIDA]: fallida, ...schedule } = scheduleMarcado;
  if (fallida) {
    return { error: { message: "No se pudo leer la configuración guardada. No se guardó nada: probá de nuevo." } };
  }
  // Se guarda donde se leyó. Si alguien pide guardar en otro lugar, no se escribe nada.
  if (typeof origen === "string" && origen !== marca(sucursalPedida)) {
    return { error: { message: "Cambiaste de sucursal mientras se guardaba. Volvé a intentarlo." } };
  }
  const sucursal = sucursalPedida;
  const r = sucursal
    ? await (supabase.from("branch_settings" as any) as any).upsert({ business_id: businessId, branch_id: sucursal, schedule }, { onConflict: "business_id,branch_id" })
    : await supabase.from("business_settings").upsert({ business_id: businessId, schedule } as never, { onConflict: "business_id" });
  return { error: r.error ? { message: r.error.message } : null };
}

/** Lee y cambia una parte del schedule sin pisar el resto. */
export async function cambiarConfig(
  businessId: string,
  sucursal: string | null,
  cambio: (schedule: Fila) => Fila,
): Promise<{ error: { message: string } | null }> {
  const { schedule, error } = await leerConfig(businessId, sucursal);
  if (error) return { error };
  return guardarConfig(businessId, sucursal, cambio(schedule));
}

export const CAMPOS_FICHA = ["name", "slug", "address", "phone", "email", "instagram", "avatar_url", "cover_url", "business_start_date"] as const;
export type Ficha = Partial<Record<(typeof CAMPOS_FICHA)[number], string | null>>;

/** Ficha pública: en la principal, la fila de businesses; en una secundaria, su _branding y su enlace. */
export async function leerFicha(businessId: string, sucursal: string | null): Promise<{ data: Ficha | null; error: { message: string } | null }> {
  if (!sucursal) {
    const r = await supabase.from("businesses").select(CAMPOS_FICHA.join(",")).eq("id", businessId).maybeSingle();
    return { data: (r.data as Ficha | null) ?? null, error: r.error ? { message: r.error.message } : null };
  }
  const [cfg, br] = await Promise.all([
    leerConfig(businessId, sucursal),
    (supabase.from("branches" as any) as any).select("slug").eq("id", sucursal).maybeSingle(),
  ]);
  const b = (cfg.schedule._branding ?? {}) as Fila;
  const ficha: Ficha = {};
  for (const k of CAMPOS_FICHA) ficha[k] = typeof b[k] === "string" ? (b[k] as string) : null;
  ficha.slug = ((br.data as { slug?: string } | null)?.slug ?? null) as string | null;
  return { data: ficha, error: cfg.error ?? (br.error ? { message: br.error.message } : null) };
}

/** Guarda la ficha pública. En una secundaria, el enlace va a la sucursal y el resto a su _branding. */
export async function guardarFicha(businessId: string, sucursal: string | null, campos: Ficha): Promise<{ ok: boolean; error: { message: string } | null }> {
  if (!sucursal) {
    const r = await supabase.from("businesses").update(campos as never).eq("id", businessId).select("id").maybeSingle();
    return { ok: !!r.data, error: r.error ? { message: r.error.message } : null };
  }
  const { slug, ...resto } = campos;
  if (slug !== undefined && slug) {
    const r = await (supabase.from("branches" as any) as any).update({ slug }).eq("id", sucursal).select("id").maybeSingle();
    if (r.error) return { ok: false, error: { message: r.error.message } };
  }
  const r = await cambiarConfig(businessId, sucursal, (s) => ({ ...s, _branding: { ...((s._branding ?? {}) as Fila), ...resto } }));
  return { ok: !r.error, error: r.error };
}

/** Igual que un select de business_settings, para la configuración de la sucursal elegida ahora. */
export async function leerConfigActual(businessId: string): Promise<{ data: { schedule: Fila } | null; error: { message: string } | null }> {
  const r = await leerConfig(businessId, sucursalSecundariaActiva());
  return { data: { schedule: r.schedule }, error: r.error };
}
/** Guarda en el mismo lugar del que se leyó (la marca de la lectura manda sobre la sucursal elegida ahora). */
export const guardarConfigActual = (businessId: string, schedule: Fila) => {
  const origen = schedule[ORIGEN];
  const destino = typeof origen === "string" ? (origen === "negocio" ? null : origen) : sucursalSecundariaActiva();
  return guardarConfig(businessId, destino, schedule);
};

/**
 * Configuración pública de una sucursal secundaria: la suya propia, más lo que Equipo guarda por profesional en la
 * del negocio (horarios, fechas especiales, roles y si está online de cada profesional, claves «_employee…» y
 * _publicVisibility.employees), porque esos datos son de cada persona y no del local.
 */
// Datos por profesional que SÍ pueden ser propios de cada sucursal (precio y comisión de cada servicio).
// Todo otro `_employee*` (horarios, fechas especiales, permisos de agenda, aprobación…) se guarda solo en el
// negocio y se lee solo de ahí: una copia en branch_settings (por ejemplo, la que queda en una sucursal que fue
// principal) nunca le gana. Mismo criterio en el servidor (_reserva_fuera_de_horario, get_scheduled_professionals_for_date).
export const EMPLEADO_POR_SUCURSAL = new Set(["_employeeCommissions", "_employeeServiceOverrides"]);

export function fusionarConfigSucursal(negocio: unknown, sucursal: unknown): Record<string, unknown> {
  const n = (negocio && typeof negocio === "object" ? negocio : {}) as Record<string, any>;
  const s = (sucursal && typeof sucursal === "object" ? sucursal : {}) as Record<string, any>;
  const out: Record<string, unknown> = { ...s };
  for (const k of Object.keys(s)) {
    if (k.startsWith("_employee") && !EMPLEADO_POR_SUCURSAL.has(k)) delete out[k];
  }
  for (const k of Object.keys(n)) {
    if (k.startsWith("_employee")) out[k] = EMPLEADO_POR_SUCURSAL.has(k) ? { ...(n[k] ?? {}), ...(s[k] ?? {}) } : n[k];
  }
  const vn = (n._publicVisibility ?? {}) as Record<string, any>;
  const vs = (s._publicVisibility ?? {}) as Record<string, any>;
  if (vn.employees || vs.employees) out._publicVisibility = { ...vs, employees: { ...(vn.employees ?? {}), ...(vs.employees ?? {}) } };
  return out;
}

// ── Identidad comercial de cada sucursal ──────────────────────────────────────────────────────────────
// Cada sucursal secundaria tiene su propio nombre comercial y logo (_branding.name / _branding.avatar_url),
// copiados del negocio principal al crearla y editables por separado. Si todavía no tiene los suyos, se ven
// los del principal. La portada es siempre propia.
export type Identidad = { nombre: string; logo: string | null; portada: string | null };
type FichaPrincipal = { name?: string | null; avatar_url?: string | null; logo_url?: string | null; cover_url?: string | null };

export function identidadSucursal(principal: FichaPrincipal | null, brandingSucursal: Record<string, unknown> | null, esSecundaria: boolean): Identidad {
  const nombreP = (principal?.name ?? "").trim() || "Mi negocio";
  const logoP = principal?.avatar_url || principal?.logo_url || null;
  if (!esSecundaria) return { nombre: nombreP, logo: logoP, portada: principal?.cover_url || null };
  const b = brandingSucursal ?? {};
  const txt = (k: string) => (typeof b[k] === "string" && (b[k] as string).trim()) || null;
  return { nombre: txt("name") || nombreP, logo: txt("avatar_url") || txt("logo_url") || logoP, portada: txt("cover_url") };
}

export const EVENTO_IDENTIDAD = "clippr:identidad-actualizada";
export const avisarIdentidad = () => window.dispatchEvent(new Event(EVENTO_IDENTIDAD));

// ── Señas por sucursal ────────────────────────────────────────────────────────────────────────────────
// La principal usa business_settings.senas_config; cada secundaria, la suya en branch_settings.senas_config
// (vacía = señas apagadas). Devuelve la misma forma que un select de business_settings.
export async function leerSenasConfig(
  businessId: string,
  sucursal: string | null = sucursalSecundariaActiva(),
): Promise<{ data: { senas_config: Record<string, any> | null } | null; error: { message: string } | null }> {
  const r = sucursal
    ? await (supabase.from("branch_settings" as any) as any).select("senas_config").eq("business_id", businessId).eq("branch_id", sucursal).maybeSingle()
    : await supabase.from("business_settings").select("senas_config").eq("business_id", businessId).maybeSingle();
  const cfg = ((r.data as { senas_config?: Record<string, any> | null } | null)?.senas_config ?? null) as Record<string, any> | null;
  return { data: { senas_config: cfg }, error: r.error ? { message: r.error.message } : null };
}

export async function guardarSenasConfig(businessId: string, sucursal: string | null, senas: Record<string, unknown>): Promise<{ error: { message: string } | null }> {
  if (sucursal) {
    const r = await (supabase.from("branch_settings" as any) as any).upsert(
      { business_id: businessId, branch_id: sucursal, senas_config: senas },
      { onConflict: "business_id,branch_id" },
    );
    return { error: r.error ? { message: r.error.message } : null };
  }
  const table = supabase.from("business_settings") as any;
  const { data: existing } = await table.select("business_id").eq("business_id", businessId).maybeSingle();
  const r = existing
    ? await table.update({ senas_config: senas }).eq("business_id", businessId)
    : await table.insert({ business_id: businessId, senas_config: senas });
  return { error: r.error ? { message: r.error.message } : null };
}

/**
 * Acuerdos de cada profesional (comisiones por servicio/producto y precios propios): son de la sucursal donde trabaja.
 * Equipo los guarda en la configuración del negocio (compatibilidad con Monserrat); si el profesional es de una sucursal
 * secundaria, además se guardan en la configuración de ESA sucursal, que es la que lee Caja, Liquidaciones y el servidor.
 */
export async function guardarAcuerdosProfesional(
  businessId: string,
  employeeId: string,
  acuerdos: { comisiones?: unknown; precios?: unknown },
): Promise<{ error: { message: string } | null }> {
  const { data: emp } = await supabase.from("employees").select("branch_id").eq("id", employeeId).maybeSingle();
  const branchId = (emp as { branch_id?: string | null } | null)?.branch_id ?? null;
  if (!branchId) return { error: null };
  const { data: br } = await (supabase.from("branches" as any) as any).select("is_principal").eq("id", branchId).maybeSingle();
  if (!br || br.is_principal) return { error: null };
  return cambiarConfig(businessId, branchId, (s) => {
    const next: Fila = { ...s };
    if (acuerdos.comisiones !== undefined) next._employeeCommissions = { ...((s._employeeCommissions ?? {}) as Record<string, unknown>), [employeeId]: acuerdos.comisiones };
    if (acuerdos.precios !== undefined) next._employeeServiceOverrides = { ...((s._employeeServiceOverrides ?? {}) as Record<string, unknown>), [employeeId]: acuerdos.precios };
    return next;
  });
}

/** Acuerdos por profesional ya guardados en las sucursales secundarias (el de la sucursal manda sobre el del negocio). */
export async function leerAcuerdosDeSucursales(businessId: string): Promise<{ comisiones: Record<string, unknown>; precios: Record<string, unknown> }> {
  const { data } = await (supabase.from("branch_settings" as any) as any).select("schedule").eq("business_id", businessId);
  const comisiones: Record<string, unknown> = {};
  const precios: Record<string, unknown> = {};
  for (const fila of (data ?? []) as Array<{ schedule?: Fila }>) {
    for (const [id, v] of Object.entries((fila.schedule?._employeeCommissions ?? {}) as Record<string, unknown>)) if (id !== "*") comisiones[id] = v;
    for (const [id, v] of Object.entries((fila.schedule?._employeeServiceOverrides ?? {}) as Record<string, unknown>)) if (id !== "*") precios[id] = v;
  }
  return { comisiones, precios };
}
