// Programa «Recomendá y ganá» (Embajador Clippr). Una sola fuente de datos para el panel compartido
// (registro público, Configuración y Mi Panel) y para el panel Clippr. Todo pasa por funciones del servidor:
// el embajador solo ve lo suyo y, de cada negocio recomendado, nombre, sucursales y estado.
import { supabase } from "@/integrations/supabase/client";

export type EstadoRecomendado = "en_prueba" | "activa" | "sin_suscripcion";

export type PanelEmbajadorDatos = {
  codigo: string;
  nombre: string;
  telefono: string | null;
  estado: "activo" | "suspendido";
  categoria: { id: string; nombre: string };
  porcentaje: number;
  porcentaje_individual: boolean;
  desde: string;
  saldos: { pendiente: number; disponible: number; liquidado: number; en_revision?: number };
  datos_cobro: { titular: string; cuenta: string; cuit_cargado: boolean; actualizado: string } | null;
  recomendados: { nombre: string; sucursales: number; registrado: string; estado: EstadoRecomendado; prueba_hasta: string; en_revision?: boolean }[];
};

const rpc = (fn: string, args?: Record<string, unknown>) => (supabase as any).rpc(fn, args);

function mensaje(error: { message?: string } | null): string {
  return error?.message?.replace(/^.*?:\s*/, "") || "No se pudo completar. Probá de nuevo.";
}

export type ComisionEmbajador = {
  id: string;
  negocio: string;
  tipo: "comision" | "ajuste";
  fecha: string;
  bruto: number;
  iva: number;
  costo_medio: number;
  neto: number;
  porcentaje: number;
  monto: number;
  estado: "en_revision" | "retenida" | "liquidada";
  disponible_desde: string;
  en_liquidacion: boolean;
};
export type LiquidacionEmbajador = { id: string; monto: number; estado: "preparada" | "pagada"; fecha: string; pagada_at: string | null };

export async function misComisiones(): Promise<{ comisiones: ComisionEmbajador[]; liquidaciones: LiquidacionEmbajador[] } | null> {
  const { data, error } = await rpc("embajador_mis_comisiones_v1");
  if (error) throw new Error(mensaje(error));
  return data;
}

export async function miPanelEmbajador(): Promise<PanelEmbajadorDatos | null> {
  const { data, error } = await rpc("embajador_mi_panel_v1");
  if (error) throw new Error(mensaje(error));
  return (data as PanelEmbajadorDatos | null) ?? null;
}

export async function sumarmeComoEmbajador(input: { acepto: boolean; nombre?: string; telefono?: string }) {
  const { error } = await rpc("embajador_unirme_v1", { p_acepto: input.acepto, p_nombre: input.nombre ?? null, p_telefono: input.telefono ?? null });
  if (error) throw new Error(error.message || "No se pudo completar. Probá de nuevo.");
}

/** Porcentaje de la categoría predeterminada (el que recibe quien se suma). null si no se pudo leer. */
export async function porcentajePredeterminado(): Promise<number | null> {
  const { data, error } = await rpc("embajador_porcentaje_predeterminado_v1", {});
  return error || data == null ? null : Number(data);
}

/** Condiciones vigentes del programa (las configura Clippr). null si no se pudieron leer. */
export type ProgramaEmbajador = { dias_retencion: number; dia_pago: number; minimo: number; iva_pct: number; planes: Record<"individual" | "equipo" | "negocio", number> };
export async function programaEmbajador(): Promise<ProgramaEmbajador | null> {
  const { data, error } = await rpc("embajador_programa_v1");
  return error || !data ? null : (data as ProgramaEmbajador);
}

/**
 * Comisión mensual estimada: misma cuenta que el servidor (_embajador_comision_por_cobro), sobre el importe sin IVA.
 * No incluye el costo del medio de pago, que solo se conoce en cada cobro.
 */
export function comisionEstimada(negocios: number, precio: number, porcentaje: number, ivaPct: number) {
  return Math.round(((negocios * precio) / (1 + ivaPct / 100)) * porcentaje) / 100;
}

export async function guardarDatosCobro(input: { titular: string; cuenta: string; cuit?: string }) {
  const { error } = await rpc("embajador_guardar_datos_cobro_v1", { p_titular: input.titular, p_cbu_alias: input.cuenta, p_cuit: input.cuit || null });
  if (error) throw new Error(error.message || "No se pudo guardar.");
}

export type CodigoInfo = { valido: boolean; codigo?: string; nombre?: string; dias_vigencia?: number };

export async function infoCodigo(codigo: string): Promise<CodigoInfo> {
  const limpio = normalizarCodigo(codigo);
  if (!limpio) return { valido: false };
  const { data, error } = await rpc("embajador_codigo_info_v1", { p_codigo: limpio });
  if (error) return { valido: false };
  return (data as CodigoInfo) ?? { valido: false };
}

export const normalizarCodigo = (c: string) => c.trim().toUpperCase().replace(/\s+/g, "");
export const enlaceDeCodigo = (codigo: string) => `${typeof window !== "undefined" ? window.location.origin : "https://myclippr.com"}/r/${codigo}`;

// El enlace /r/CÓDIGO recuerda el código en este navegador durante los días que configura Clippr.
const CLAVE = "clippr_codigo_embajador";
export function recordarCodigo(codigo: string, dias: number) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ codigo: normalizarCodigo(codigo), vence: Date.now() + Math.max(1, dias) * 86_400_000 }));
  } catch {
    /* sin almacenamiento: se escribe a mano */
  }
}
export function codigoRecordado(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? "null") as { codigo?: string; vence?: number } | null;
    if (!v?.codigo || !v.vence || v.vence < Date.now()) return null;
    return v.codigo;
  } catch {
    return null;
  }
}
export function olvidarCodigo() {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* nada */
  }
}

// ── Panel Clippr ─────────────────────────────────────────────────────────────
export type AdminCategoria = { id: string; nombre: string; porcentaje: number; solo_admin: boolean; es_predeterminada: boolean; orden: number };
export type AdminEmbajador = {
  id: string;
  nombre: string;
  email: string | null;
  telefono: string | null;
  codigo: string;
  categoria_id: string;
  porcentaje_individual: number | null;
  porcentaje: number;
  estado: "activo" | "suspendido";
  desde: string;
  tiene_negocio: boolean;
  recomendados: number;
  datos_cobro: boolean;
};
export type AdminNegocio = { id: string; nombre: string; registrado: string; embajador_id: string | null; codigo: string | null; origen: string | null;
  /** «pendiente»: el embajador se sumó después al equipo (o es el dueño) de este negocio; Clippr la confirma o la corrige. */
  revision?: "pendiente" | "confirmada" | null; revision_desde?: string | null };
export type AdminEmbajadoresDatos = {
  config: { dias_vigencia_enlace: number; dias_prueba: number };
  categorias: AdminCategoria[];
  embajadores: AdminEmbajador[];
  negocios: AdminNegocio[];
};
export type AdminHistorial = {
  id: number;
  creado_en: string;
  accion: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  motivo: string | null;
  categoria_id: string | null;
  embajador: string | null;
  codigo: string | null;
  negocio: string | null;
  actor: string | null;
};

async function adminRpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) throw new Error(error.message || "No se pudo completar.");
  return data as T;
}

export const adminEmbajadores = () => adminRpc<AdminEmbajadoresDatos>("admin_embajadores_v1");
export const adminHistorial = () => adminRpc<AdminHistorial[]>("admin_embajador_historial_v1", { p_limite: 200 });
export const adminActualizarEmbajador = (i: { id: string; categoria: string; porcentajeIndividual: number | null; estado: string; motivo: string }) =>
  adminRpc<void>("admin_embajador_actualizar_v1", {
    p_embajador: i.id,
    p_categoria: i.categoria,
    p_porcentaje_individual: i.porcentajeIndividual,
    p_estado: i.estado,
    p_motivo: i.motivo,
  });
export const adminPorcentajeCategoria = (categoria: string, porcentaje: number, motivo: string) =>
  adminRpc<void>("admin_categoria_porcentaje_v1", { p_categoria: categoria, p_porcentaje: porcentaje, p_motivo: motivo });
export const adminConfigEmbajadores = (dias: number, motivo: string) =>
  adminRpc<void>("admin_config_embajadores_v1", { p_dias_vigencia_enlace: dias, p_motivo: motivo });
export const adminCorregirAtribucion = (negocio: string, embajador: string | null, motivo: string) =>
  adminRpc<void>("admin_atribucion_corregir_v1", { p_business: negocio, p_embajador: embajador, p_motivo: motivo });
export const adminConfirmarAtribucion = (negocio: string, motivo: string) =>
  adminRpc<void>("admin_atribucion_confirmar_v1", { p_business: negocio, p_motivo: motivo });

export const pesos = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
export const porcentajeTexto = (n: number) => `${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%`;

/**
 * Por dónde entra cada cuenta a «Recomendá y ganá» (siempre el mismo panel). No depende de ningún negocio:
 * - «configuracion»: quien puede abrir Configuración (propietario, administración general o con ese permiso);
 * - «mi_panel»: quien tiene Mi Panel propio (profesional o con perfil de barbero vinculado);
 * - «menu»: cualquier otra cuenta del equipo, desde el menú de su cuenta.
 * Mismas reglas que usan Configuración (usePermGuard) y la pestaña de Mi Panel.
 */
export type AccesoEmbajador = "configuracion" | "mi_panel" | "menu";
export function accesoEmbajador(p: { role?: string | null; employeeId?: string | null; permissions?: Partial<Record<string, boolean>> | null }): AccesoEmbajador {
  const esDueno = !p.role || p.role === "owner" || p.role === "admin_general";
  if (esDueno || p.permissions?.configuracion === true) return "configuracion";
  if (p.role === "profesional" || !!p.employeeId) return "mi_panel";
  return "menu";
}

// ── Panel Clippr: comisiones y liquidaciones (etapa 4) ──
export type AdminComisiones = {
  config: { dias_retencion: number; dia_liquidacion: number; minimo_liquidacion: number; iva_pct: number };
  embajadores: { id: string; nombre: string; codigo: string; estado: string; datos_cobro: boolean; saldos: { en_revision: number; pendiente: number; disponible: number; liquidable: number; liquidado: number } }[];
  liquidaciones: { id: string; embajador: string; codigo: string; monto: number; estado: "preparada" | "pagada" | "anulada"; fecha: string; pagada_at: string | null; referencia: string | null; anulada_motivo: string | null }[];
};
export const adminComisiones = () => adminRpc<AdminComisiones>("admin_comisiones_v1");
export const adminPrepararLiquidaciones = () => adminRpc<number>("admin_preparar_liquidaciones_v1");
export const adminPagarLiquidacion = (id: string, referencia: string) => adminRpc<void>("admin_liquidacion_pagar_v1", { p_liquidacion: id, p_referencia: referencia });
export const adminAnularLiquidacion = (id: string, motivo: string) => adminRpc<void>("admin_liquidacion_anular_v1", { p_liquidacion: id, p_motivo: motivo });
export const adminConfigComisiones = (c: { retencion: number; dia: number; minimo: number; iva: number; motivo: string }) =>
  adminRpc<void>("admin_config_comisiones_v1", { p_dias_retencion: c.retencion, p_dia_liquidacion: c.dia, p_minimo: c.minimo, p_iva_pct: c.iva, p_motivo: c.motivo });
