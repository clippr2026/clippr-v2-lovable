import { supabase } from "@/integrations/supabase/client";
import { sucursalActiva } from "@/hooks/use-auth";

// Fidelización: la base suma y anula los sellos sola a partir de los cobros (ver la migración
// 20261203070000_fidelizacion). Acá solo se leen y se piden acciones puntuales (activar, canjear, enviar).
// La tarjeta tiene N visitas y una o más recompensas; la de la visita k se habilita con k-1 sellos.

export type Modalidad = "nuevos" | "todos" | "seleccionados";
export type TipoRecompensa = "porcentaje" | "monto" | "servicio" | "producto" | "otro";
export type ModoCorreo = "cada_sello" | "hitos" | "nunca";
export type Diseno = { color?: string; fondo?: "oscuro" | "claro"; logo?: boolean; nombre?: string; lema?: string };
/** Recompensa configurada en una visita de la tarjeta. La de la visita N (la última) es la final. */
export type RecompensaConfig = { visita: number; tipo: TipoRecompensa; valor: number | null; descripcion: string; /** «Servicio gratis»: cuál (vacío = el más caro del cobro). */ servicio_id?: string | null };

export type Programa = {
  activo: boolean;
  visitas: number;
  recompensas: RecompensaConfig[];
  /** Descripción de la recompensa final (la calcula la base). */
  recompensa: string;
  servicios: string[];
  /** «mismo»: la tarjeta solo suma con el profesional de su primera visita. */
  profesional_tarjeta?: "cualquiera" | "mismo";
  modalidad: Modalidad;
  correo: ModoCorreo;
  diseno: Diseno;
  activado_at: string | null;
};

export type Recompensa = { id: string; descripcion: string; ganada_at: string; tipo: TipoRecompensa; valor: number | null; posicion: number; final: boolean; servicio_id?: string | null };
export type Movimiento = { tipo: "sello" | "sello_anulado" | "recompensa" | "canje" | "recompensa_revocada" | "activada" | "cancelada" | "reactivada"; fecha: string; dia?: string; detalle?: string };
export type Tarjeta = {
  id: string;
  token: string;
  activada_at: string;
  origen: "automatica" | "manual" | "qr";
  ciclo: number;
  /** Con «mismo profesional»: quién atiende esta tarjeta. */
  profesional?: string | null;
  usadas: number[];
  sellos: number;
  disponibles: Recompensa[];
  canjeadas: number;
  total_sellos: number;
  /** Cancelada: no suma, no se canjea ni manda correos; se puede reactivar con todo lo que tenía. */
  cancelada_at?: string | null;
  cancelada_por?: string | null;
  /** Recompensas sin usar que se recuperan al reactivarla. */
  guardadas?: number;
  historial: Movimiento[] | null;
};
/** `sucursal`: nombre de la sucursal de la tarjeta (solo si el negocio tiene más de una). */
export type Negocio = { nombre: string; slug: string | null; logo: string | null; branding?: Record<string, unknown>; sucursal?: string | null };
export type FichaFidelizacion = {
  programa: Programa | null;
  tarjeta: Tarjeta | null;
  generico: boolean;
  /** Dueño, socios y administradores generales. */
  puede_cancelar?: boolean;
  email: string | null;
  acepta_correos: boolean;
  slug: string | null;
  negocio: Negocio | null;
};

export const PROGRAMA_INICIAL: Programa = {
  activo: false,
  visitas: 10,
  recompensas: [
    { visita: 5, tipo: "porcentaje", valor: 50, descripcion: "" },
    { visita: 10, tipo: "servicio", valor: null, descripcion: "" },
  ],
  recompensa: "Servicio gratis",
  servicios: [],
  profesional_tarjeta: "cualquiera",
  modalidad: "nuevos",
  correo: "hitos",
  diseno: { color: "#a78bfa", fondo: "oscuro", logo: true },
  activado_at: null,
};

export const MODALIDADES: Array<{ id: Modalidad; label: string; detalle: string }> = [
  { id: "todos", label: "Todos los clientes", detalle: "Cualquier cliente empieza a sumar sellos desde su próxima visita." },
  { id: "nuevos", label: "Solo clientes nuevos", detalle: "La tarjeta se activa sola cuando un cliente nuevo completa su primera visita." },
  { id: "seleccionados", label: "Clientes seleccionados", detalle: "Activás la tarjeta a mano desde la ficha de cada cliente." },
];
export const TIPOS_RECOMPENSA: Array<{ id: TipoRecompensa; label: string }> = [
  { id: "porcentaje", label: "Descuento (%)" },
  { id: "monto", label: "Descuento ($)" },
  { id: "servicio", label: "Servicio gratis" },
  { id: "producto", label: "Producto de regalo" },
  { id: "otro", label: "Beneficio personalizado" },
];
export const MODOS_CORREO: Array<{ id: ModoCorreo; label: string }> = [
  { id: "cada_sello", label: "Después de cada sello" },
  { id: "hitos", label: "Solo al recibir la tarjeta y desbloquear recompensas" },
  { id: "nunca", label: "No enviar notificaciones" },
];
export const COLORES_TARJETA = ["#7c3aed", "#2563eb", "#0d9488", "#16a34a", "#d97706", "#dc2626", "#db2777", "#0f172a"];

const ORIGEN = typeof window !== "undefined" ? window.location.origin : "https://myclippr.com";
export const enlacePrograma = (slug: string) => `${ORIGEN}/fidelizacion/${encodeURIComponent(slug)}`;
export const enlaceTarjeta = (token: string) => `${ORIGEN}/tarjeta/${encodeURIComponent(token)}`;

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

/** Texto de la recompensa (el que se escribió o uno armado según el tipo). */
export function descripcionRecompensa(r: Pick<RecompensaConfig, "tipo" | "valor" | "descripcion">): string {
  if (r.descripcion?.trim()) return r.descripcion.trim();
  if (r.tipo === "porcentaje") return `${r.valor ?? 0}% de descuento`;
  if (r.tipo === "monto") return `${pesos(r.valor ?? 0)} de descuento`;
  if (r.tipo === "servicio") return "Servicio gratis";
  if (r.tipo === "producto") return "Producto de regalo";
  return "Beneficio especial";
}

/** Nombre de la recompensa según lo elegido; solo el beneficio personalizado se escribe a mano. */
export function nombreRecompensa(r: Pick<RecompensaConfig, "tipo" | "valor" | "descripcion">, servicio?: string | null): string {
  if (r.tipo === "otro") return r.descripcion;
  if (r.tipo === "servicio" && servicio) return `${servicio} gratis`.slice(0, 80);
  return descripcionRecompensa({ ...r, descripcion: "" });
}

/** Etiqueta corta para la casilla de la tarjeta. */
export function etiquetaCorta(r: Pick<RecompensaConfig, "tipo" | "valor">): string {
  if (r.tipo === "porcentaje") return `${r.valor ?? 0}%`;
  if (r.tipo === "monto") return (r.valor ?? 0) >= 1000 ? `$${Math.round((r.valor ?? 0) / 1000)}K` : pesos(r.valor ?? 0);
  if (r.tipo === "servicio") return "GRATIS";
  return "PREMIO";
}

export const ordinal = (n: number) => `${n}.ª visita`;

/** Revisa la configuración antes de guardar; devuelve el problema o null. */
export function problemaRecompensas(visitas: number, lista: RecompensaConfig[]): string | null {
  if (!lista.some((r) => r.visita === visitas)) return "Falta la recompensa final.";
  const vistas = new Set<number>();
  for (const r of lista) {
    if (r.visita < 2 || r.visita > visitas) return `La visita ${r.visita} está fuera de la tarjeta.`;
    if (vistas.has(r.visita)) return `Hay dos recompensas en la visita ${r.visita}.`;
    vistas.add(r.visita);
    if (r.tipo === "porcentaje" && !((r.valor ?? 0) > 0 && (r.valor ?? 0) <= 100)) return "El porcentaje tiene que estar entre 1 y 100.";
    if (r.tipo === "monto" && !((r.valor ?? 0) > 0)) return "Escribí el monto del descuento.";
    if (r.tipo === "otro" && !r.descripcion.trim()) return "Describí el beneficio personalizado.";
  }
  return null;
}

/** ¿Cuánto cuesta una tarjeta completa? Todas las visitas al mismo precio (productos y beneficios personalizados no se valoran). */
export function costoTarjeta(visitas: number, lista: RecompensaConfig[], precio: number) {
  const lineas = lista
    .filter((r) => r.visita <= visitas && (r.tipo === "porcentaje" || r.tipo === "monto" || r.tipo === "servicio"))
    .sort((a, b) => a.visita - b.visita)
    .map((r) => ({
      visita: r.visita,
      texto: r.tipo === "servicio" ? "Gratis" : descripcionRecompensa({ ...r, descripcion: "" }),
      monto: Math.round(r.tipo === "servicio" ? precio : r.tipo === "monto" ? Math.min(precio, r.valor ?? 0) : (precio * (r.valor ?? 0)) / 100),
    }));
  const deLista = Math.round(precio * visitas);
  const valor = lineas.reduce((a, l) => a + l.monto, 0);
  return { deLista, lineas, valor, facturado: deLista - valor, descuento: deLista > 0 ? Math.round((1000 * valor) / deLista) / 10 : 0 };
}

/** Próxima recompensa a habilitar y cuántas visitas faltan (la de la visita k se habilita con k-1 sellos). */
export function proximaRecompensa(sellos: number, visitas: number, lista: RecompensaConfig[]) {
  const r = [...lista].sort((a, b) => a.visita - b.visita).find((x) => x.visita - 1 > sellos);
  if (!r) return null;
  return { recompensa: r, faltan: r.visita - 1 - sellos, final: r.visita === visitas };
}

/**
 * Cómo se dibuja la tarjeta: con la recompensa final recién habilitada la tarjeta nueva está vacía,
 * así que se muestra la anterior completa (N-1 sellos y la final lista para usar).
 */
export function vistaTarjeta(sellos: number, visitas: number, disponibles: Array<Pick<Recompensa, "posicion" | "final">>, usadas: number[]) {
  const finalLista = disponibles.some((d) => d.final);
  if (finalLista && sellos === 0) return { marcados: visitas - 1, listas: [visitas], usadas: [] as number[] };
  return { marcados: Math.max(0, Math.min(visitas, sellos)), listas: disponibles.filter((d) => !d.final).map((d) => d.posicion), usadas };
}

/** Línea de estado de la tarjeta, para el equipo o para el cliente. */
export function textoProgreso(sellos: number, visitas: number, lista: RecompensaConfig[], disponibles: Array<Pick<Recompensa, "descripcion">>, persona: "cliente" | "equipo" = "equipo"): string {
  if (disponibles.length) {
    const d = disponibles[0];
    return persona === "cliente" ? `¡Ya podés usar: ${d.descripcion}!` : `Recompensa disponible: ${d.descripcion}`;
  }
  const p = proximaRecompensa(sellos, visitas, lista);
  if (!p) return "";
  const n = p.faltan === 1 ? "1 visita" : `${p.faltan} visitas`;
  return persona === "cliente"
    ? `Te ${p.faltan === 1 ? "falta" : "faltan"} ${n} para: ${descripcionRecompensa(p.recompensa)}.`
    : `${p.faltan === 1 ? "Falta" : "Faltan"} ${n} para: ${descripcionRecompensa(p.recompensa)}.`;
}

export function textoMovimiento(m: Movimiento): string {
  switch (m.tipo) {
    case "sello":
      return "Sumó un sello";
    case "sello_anulado":
      return "Sello anulado";
    case "recompensa":
      return "Habilitó una recompensa";
    case "canje":
      return "Canjeó una recompensa";
    case "recompensa_revocada":
      return "Recompensa revocada (se anuló una visita)";
    case "cancelada":
      return "Tarjeta cancelada";
    case "reactivada":
      return "Tarjeta reactivada";
    case "activada":
      return m.detalle === "manual" ? "Tarjeta activada desde la ficha" : m.detalle === "qr" ? "Se inscribió con el QR" : "Tarjeta activada con su primera visita";
  }
}

/**
 * Descuento en $ que corresponde aplicar en Caja por una recompensa, sobre el servicio más caro del carrito.
 * Producto de regalo y beneficio personalizado no tienen descuento automático (se aplican a mano).
 */
export function descuentoEnCaja(r: Pick<Recompensa, "tipo" | "valor">, precioServicio: number): number | null {
  if (!(precioServicio > 0)) return null;
  if (r.tipo === "porcentaje") return Math.round((precioServicio * (r.valor ?? 0)) / 100);
  if (r.tipo === "monto") return Math.min(precioServicio, Math.round(r.valor ?? 0));
  if (r.tipo === "servicio") return Math.round(precioServicio);
  return null;
}
export const motivoRecompensa = (r: Pick<Recompensa, "descripcion">) => `Fidelización · ${r.descripcion}`;

const ERRORES: Record<string, string> = {
  sin_acceso: "No tenés permiso para esto.",
  programa_inactivo: "El programa de fidelización está pausado.",
  ficha_generica: "Esta ficha no es de un cliente puntual.",
  recompensa_no_disponible: "Esa recompensa ya no está disponible.",
  tarjeta_cancelada: "La tarjeta está cancelada.",
  sin_tarjeta: "El cliente todavía no tiene tarjeta.",
  sin_correo: "El cliente no tiene correo registrado.",
  falta_recompensa_final: "Falta la recompensa final.",
  recompensas_invalidas: "Revisá las recompensas configuradas.",
};
export const mensajeError = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  return ERRORES[Object.keys(ERRORES).find((k) => m.includes(k)) ?? ""] ?? "No se pudo completar. Probá de nuevo.";
};

const rpc = supabase.rpc.bind(supabase) as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
async function llamar<T>(f: string, a: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(f, a);
  if (error) throw new Error(error.message);
  return data as T;
}

// Cada sucursal tiene su propio programa y sus tarjetas. Sin sucursal indicada, la elegida ahora (null = la principal).
export const cargarPrograma = (business: string, rama: string | null = sucursalActiva()) =>
  llamar<{ programa: Programa | null; puede_configurar: boolean; slug: string | null; negocio: Negocio | null }>("fidelizacion_programa", { p_business: business, p_branch: rama });
export const guardarPrograma = (business: string, p: Programa, rama: string | null = sucursalActiva()) =>
  llamar<Programa>("fidelizacion_programa_guardar", { p_business: business, p_datos: p, p_branch: rama });
export const cargarFicha = (cliente: string, rama: string | null = sucursalActiva()) =>
  llamar<FichaFidelizacion>("fidelizacion_cliente", { p_client: cliente, p_branch: rama });
export const activarTarjeta = (cliente: string, rama: string | null = sucursalActiva()) =>
  llamar<FichaFidelizacion>("fidelizacion_activar", { p_client: cliente, p_branch: rama });
export const cancelarTarjeta = (cliente: string, cancelar: boolean, rama: string | null = sucursalActiva()) =>
  llamar<FichaFidelizacion>("fidelizacion_cancelar", { p_client: cliente, p_branch: rama, p_cancelar: cancelar });
/** Qué pasa al cancelar; avisa si el cliente pierde recompensas sin usar. */
export function avisoCancelar(t: Pick<Tarjeta, "disponibles">): string {
  const sinUsar = t.disponibles.map((r) => r.descripcion);
  const aviso = sinUsar.length ? `Tiene sin usar: ${sinUsar.join(" y ")}. No va a poder usarlo. ` : "";
  return `${aviso}El cliente deja de sumar sellos y de recibir correos. Podés reactivarla cuando quieras, con los sellos que tenía.`;
}
export const canjearRecompensa = (recompensa: string, pago?: string | null) =>
  llamar<FichaFidelizacion>("fidelizacion_canjear", { p_recompensa: recompensa, p_payment: pago ?? null });
export const cambiarCorreos = (cliente: string, acepta: boolean) => llamar<null>("fidelizacion_correos_cliente", { p_client: cliente, p_acepta: acepta });

export type Panel = {
  participantes: number;
  sellos: number;
  disponibles: number;
  canjeadas: number;
  visitas: number | null;
  clientes: Array<{ client_id: string; nombre: string; telefono: string | null; sellos: number; disponibles: number; /** Visitas de su tarjeta (las que había cuando la empezó). */ visitas?: number; activada_at: string }>;
};
export const cargarPanel = (business: string, buscar?: string, rama: string | null = sucursalActiva()) =>
  llamar<Panel>("fidelizacion_panel", { p_business: business, p_buscar: buscar ?? null, p_branch: rama });

/** Manda la tarjeta por correo (pedido del negocio) y despacha la cola enseguida. */
export async function enviarTarjeta(cliente: string, rama: string | null = sucursalActiva()): Promise<boolean> {
  const encolado = await llamar<boolean>("fidelizacion_enviar", { p_client: cliente, p_branch: rama });
  despacharCorreos();
  return encolado;
}

/** Los correos pendientes salen enseguida (si falla, salen en la próxima corrida automática). */
export function despacharCorreos() {
  void supabase.functions.invoke("fidelizacion", { body: { accion: "enviar" } }).catch(() => undefined);
}

export type UltimoSello = {
  nombre: string;
  visitas: number;
  recompensa: string;
  recompensas: RecompensaConfig[];
  usadas: number[];
  diseno: Diseno;
  negocio: Negocio | null;
  correo: ModoCorreo;
  sellos: number;
  disponibles: Recompensa[];
  completo: boolean;
  email: string | null;
  acepta_correos: boolean;
};
export const ultimoSello = (cliente: string) => llamar<UltimoSello | null>("fidelizacion_ultimo_sello", { p_client: cliente });

// ── Aviso después del cobro ──
// Caja avisa que terminó un cobro; el aviso (montado una sola vez en la app) consulta si sumó un sello.
export const EVENTO_COBRO = "clippr:cobro-terminado";
export function avisarCobroTerminado(clientId: string | null | undefined) {
  if (!clientId || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENTO_COBRO, { detail: { clientId } }));
}
