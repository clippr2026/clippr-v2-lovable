// Suscripciones (etapa 2): estado calculado en la base (_suscripcion_estado) y acciones del Panel Clippr.
// El frontend nunca calcula precios ni vencimientos: solo muestra lo que devuelve el servidor.
import { supabase } from "@/integrations/supabase/client";

export type EstadoSus = "sin_cargo" | "prueba" | "activa" | "gracia" | "solo_lectura" | "suspendida";

export type Suscripcion = {
  estado: EstadoSus;
  hoy: string;
  sucursales: number;
  detalle: SucursalPlan[];
  precio_especial: number | null;
  planes: Record<PlanClave, { precio: number; max: number | null }>;
  cupos: Record<PlanClave, number>;
  bruto: number;
  descuento: number;
  /** Descuento vigente (porcentaje o monto fijo) y hasta cuándo dura; null si no tiene o no vence. */
  descuento_pct?: number | null;
  descuento_monto?: number | null;
  descuento_hasta?: string | null;
  /** Hasta cuándo dura la bonificación del 100% (null = sin fecha). */
  bonificada_hasta?: string | null;
  monto_mensual: number;
  prueba_hasta: string;
  pagado_hasta: string | null;
  vence: string;
  gracia_hasta: string;
  dias_restantes: number;
  dias_prueba: number;
  dias_gracia: number;
  ultimo_cobro: { fecha: string; monto: number; medio: string; hasta: string } | null;
};

export type PlanClave = "individual" | "equipo" | "negocio";
export const PLANES: Record<PlanClave, string> = { individual: "Individual", equipo: "Equipo", negocio: "Negocio" };
/** Plan de cada sucursal (elegido por el negocio) y lugares reservados (planes contratados de más, sin sucursal todavía). */
export type SucursalPlan = { id: string | null; nombre: string; principal: boolean; integrantes: number; invitados?: number; plan: PlanClave; precio: number; nueva: boolean; reservado?: boolean; excede?: boolean };
export const textoIntegrantes = (plan: PlanClave, planes: Suscripcion["planes"]) =>
  plan === "individual" ? `${planes.individual.max} integrante` : plan === "equipo" ? `Hasta ${planes.equipo.max} integrantes` : "Integrantes ilimitados";

export type ConfigComercial = {
  dias_prueba: number; dias_gracia: number; vigente_desde: string;
  precio_individual: number; precio_equipo: number; precio_negocio: number; max_individual: number; max_equipo: number;
};

export type NegocioAdmin = {
  id: string;
  nombre: string;
  slug: string | null;
  registrado: string;
  dueno_email: string | null;
  integrantes: number;
  suscripcion: Suscripcion;
};

export type TipoCondicion = "sin_cargo" | "extension_prueba" | "descuento_pct" | "descuento_monto" | "precio_especial" | "suspension";

export type Condicion = {
  id: string;
  tipo: TipoCondicion;
  valor: number | null;
  desde: string;
  hasta: string | null;
  motivo: string;
  created_at: string;
  baja_at: string | null;
  baja_motivo: string | null;
};

export type CobroSus = {
  id: string;
  periodo_desde: string;
  periodo_hasta: string;
  meses: number;
  sucursales: number;
  monto: number;
  medio: string;
  referencia: string | null;
  notas: string | null;
  estado: "aprobado" | "anulado";
  anulado_motivo: string | null;
  created_at: string;
};

export type HistorialSus = { id: string; accion: string; detalle: Record<string, unknown>; motivo: string | null; created_at: string };

export type DetalleNegocio = {
  suscripcion: Suscripcion;
  sucursales: { id: string; nombre: string; activa: boolean; principal: boolean; desde: string }[];
  condiciones: Condicion[];
  cobros: CobroSus[];
  historial: HistorialSus[];
};

export const ESTADO_SUS: Record<EstadoSus, { texto: string; clase: string }> = {
  sin_cargo: { texto: "Bonificada", clase: "bg-sky-400/15 text-sky-200 ring-sky-300/30" },
  prueba: { texto: "En prueba", clase: "bg-violet-400/15 text-violet-200 ring-violet-300/30" },
  activa: { texto: "Al día", clase: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/30" },
  gracia: { texto: "Vencida (gracia)", clase: "bg-amber-400/15 text-amber-200 ring-amber-300/30" },
  solo_lectura: { texto: "Suspensión del servicio", clase: "bg-rose-400/15 text-rose-200 ring-rose-300/30" },
  suspendida: { texto: "Suspendida", clase: "bg-zinc-400/15 text-zinc-200 ring-zinc-300/30" },
};

export const TIPO_CONDICION: Record<TipoCondicion, string> = {
  sin_cargo: "Bonificada (100%)",
  extension_prueba: "Extensión de prueba",
  descuento_pct: "Descuento %",
  descuento_monto: "Descuento fijo",
  precio_especial: "Precio especial por sucursal",
  suspension: "Suspensión",
};

export const MEDIOS = [
  { valor: "transferencia", texto: "Transferencia" },
  { valor: "efectivo", texto: "Efectivo" },
  { valor: "mercadopago", texto: "Mercado Pago" },
  { valor: "otro", texto: "Otro" },
] as const;

const ERRORES: Record<string, string> = {
  sin_permiso: "No tenés permiso.",
  motivo_obligatorio: "Escribí el motivo.",
  dias_invalidos: "Los días tienen que ser entre 1 y 365.",
  porcentaje_invalido: "El porcentaje tiene que ser entre 1 y 100.",
  monto_invalido: "Revisá el monto.",
  meses_invalidos: "Los meses tienen que ser entre 1 y 24.",
  negocio_inexistente: "El negocio no existe.",
  condicion_inexistente: "La condición ya fue dada de baja.",
  cobro_inexistente: "El cobro ya fue anulado.",
  config_invalida: "Revisá los precios y los límites de integrantes.",
  aviso_pendiente: "Ya avisaste un pago: Clippr lo está confirmando.",
  aviso_inexistente: "El aviso ya fue resuelto.",
  comprobante_obligatorio: "Adjuntá el comprobante de la transferencia.",
  comprobante_repetido: "Ese comprobante ya fue enviado antes.",
};
export const textoError = (e: unknown) => {
  const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  const clave = Object.keys(ERRORES).find((k) => m.includes(k));
  return clave ? ERRORES[clave] : "No se pudo guardar. Probá de nuevo.";
};

const rpc = async <T>(nombre: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (supabase as any).rpc(nombre, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
};

/** Guarda cuántos planes contrata el negocio y el plan de cada sucursal; devuelve el nuevo estado. */
export async function guardarPlanes(negocio: string, cupos: Record<PlanClave, number>, asignacion: Record<string, PlanClave>) {
  const { data, error } = await (supabase as any).rpc("suscripcion_guardar_planes_v1", { p_business: negocio, p_cupos: cupos, p_asignacion: asignacion });
  if (!error) return data as Suscripcion;
  const m = String(error.message ?? "");
  if (m.includes("faltan_planes")) throw new Error("No podés tener menos planes que sucursales activas. Primero deshabilitá una sucursal desde Configuración → Sucursales.");
  if (m.includes("plan_chico")) throw new Error(String(error.details ?? "El plan elegido no alcanza para los integrantes de esa sucursal."));
  if (m.includes("sin_permiso")) throw new Error("Solo el dueño del negocio puede cambiar los planes.");
  throw new Error("No se pudo guardar. Probá de nuevo.");
}

export const adminNegocios = () => rpc<{ config: ConfigComercial; negocios: NegocioAdmin[] }>("admin_negocios_v1");
export const adminNegocioDetalle = (id: string) => rpc<DetalleNegocio>("admin_negocio_detalle_v1", { p_business: id });
export const adminAgregarCondicion = (p: { negocio: string; tipo: TipoCondicion; valor?: number | null; desde?: string | null; hasta?: string | null; motivo: string }) =>
  rpc<string>("admin_negocio_condicion_v1", { p_business: p.negocio, p_tipo: p.tipo, p_valor: p.valor ?? null, p_desde: p.desde || null, p_hasta: p.hasta || null, p_motivo: p.motivo });
export const adminBajaCondicion = (id: string, motivo: string) => rpc<void>("admin_negocio_condicion_baja_v1", { p_condicion: id, p_motivo: motivo });
export const adminRegistrarCobro = (p: { negocio: string; meses: number; monto: number; medio: string; referencia?: string; notas?: string }) =>
  rpc<string>("admin_registrar_cobro_v1", { p_business: p.negocio, p_meses: p.meses, p_monto: p.monto, p_medio: p.medio, p_referencia: p.referencia ?? null, p_notas: p.notas ?? null });
export const adminAnularCobro = (id: string, motivo: string) => rpc<void>("admin_anular_cobro_v1", { p_cobro: id, p_motivo: motivo });
export const adminConfigPlanes = (p: { individual: number; equipo: number; negocio: number; maxIndividual: number; maxEquipo: number; prueba: number; gracia: number; desde: string; motivo: string }) =>
  rpc<string>("admin_config_planes_v1", {
    p_individual: p.individual, p_equipo: p.equipo, p_negocio: p.negocio, p_max_individual: p.maxIndividual, p_max_equipo: p.maxEquipo,
    p_dias_prueba: p.prueba, p_dias_gracia: p.gracia, p_vigente_desde: p.desde, p_motivo: p.motivo,
  });
export const miSuscripcion = (negocio: string) => rpc<Suscripcion | null>("mi_suscripcion_v1", { p_business: negocio });

export const fechaCorta = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

// ── Pago por transferencia con aviso «Ya transferí» ──
export type DatosTransferencia = { titular: string | null; cuit: string | null; banco: string | null; cbu: string | null; alias: string | null; instrucciones: string | null };
export type AvisoPago = {
  id: string; business_id: string; negocio: string; monto: number; meses: number; referencia: string | null; nota: string | null; fecha: string;
  comprobante_path: string | null;
  detalle: { sucursales: SucursalPlan[]; descuento: number; vence: string } | null;
};
export type PagoNegocio = {
  transferencia: (DatosTransferencia & { cargados: boolean }) | null;
  aviso: { id: string; monto: number; meses: number; referencia: string | null; fecha: string } | null;
  rechazo: { fecha: string; motivo: string; monto: number } | null;
  pagos: PagoHistorial[];
};
export type PagoHistorial = {
  id: string;
  fecha: string;
  monto: number;
  meses: number;
  medio: string;
  estado: "aprobado" | "anulado" | "en_revision" | "rechazado";
  desde: string | null;
  hasta: string | null;
  motivo: string | null;
  comprobante: string | null;
};
export const miSuscripcionPago = (negocio: string) => rpc<PagoNegocio>("mi_suscripcion_pago_v1", { p_business: negocio });
export const avisarPago = (p: { negocio: string; monto: number; meses: number; referencia?: string }) =>
  rpc<string>("suscripcion_avisar_pago_v1", { p_business: p.negocio, p_monto: p.monto, p_meses: p.meses, p_referencia: p.referencia ?? null, p_nota: null });
export const adminAvisosPago = () => rpc<{ transferencia: DatosTransferencia; avisos: AvisoPago[] }>("admin_avisos_pago_v1");
export const adminRegistrarAviso = (id: string, meses: number, monto: number) => rpc<string>("admin_aviso_registrar_v1", { p_aviso: id, p_meses: meses, p_monto: monto, p_medio: "transferencia" });
export const adminDescartarAviso = (id: string, motivo: string) => rpc<void>("admin_aviso_descartar_v1", { p_aviso: id, p_motivo: motivo });
export const adminDatosTransferencia = (d: DatosTransferencia) =>
  rpc<void>("admin_datos_transferencia_v1", { p_titular: d.titular, p_cuit: d.cuit, p_banco: d.banco, p_cbu: d.cbu, p_alias: d.alias, p_instrucciones: d.instrucciones });

/** Sube el comprobante (carpeta del negocio, bucket privado) y crea la solicitud; el servidor calcula el importe. */
export async function enviarComprobante(p: { negocio: string; archivo: File; referencia?: string }) {
  const buf = await p.archivo.arrayBuffer();
  const dig = await crypto.subtle.digest("SHA-256", buf);
  const hash = Array.from(new Uint8Array(dig), (b) => b.toString(16).padStart(2, "0")).join("");
  const ext = (p.archivo.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  const path = `${p.negocio}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("comprobantes-suscripcion").upload(path, p.archivo, { contentType: p.archivo.type || undefined });
  if (error) throw new Error("No se pudo subir el comprobante. Probá con una imagen o PDF de hasta 10 MB.");
  return rpc<string>("suscripcion_enviar_comprobante_v1", { p_business: p.negocio, p_path: path, p_hash: hash, p_referencia: p.referencia || null });
}

/** Link temporal para ver un comprobante (solo Clippr o el negocio dueño). */
export async function urlComprobante(path: string) {
  const { data, error } = await supabase.storage.from("comprobantes-suscripcion").createSignedUrl(path, 300);
  if (error || !data) throw new Error("No se pudo abrir el comprobante.");
  return data.signedUrl;
}
