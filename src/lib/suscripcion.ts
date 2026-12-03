// Suscripción a Clippr: una sola fuente para precio, estado y prorrateo.
// Hoy no hay proveedor de pagos conectado: no existen pagos, medio de pago ni renovaciones guardadas. El estado sale de la
// fecha de alta del negocio (30 días de prueba). Cuando haya suscripciones pagas, se pasan en `pagada` y aparecen los
// estados «activa» y «cancelada» con su renovación real; nunca se inventan fechas, tarjetas ni pagos.

export const DIAS_PRUEBA = 30;
export const PRECIO_BASE = 10000;
export const PROFESIONALES_INCLUIDOS = 1;
export const SUCURSALES_INCLUIDAS = 1;
export const PRECIO_PROFESIONAL_EXTRA = 3500;
export const PRECIO_SUCURSAL_EXTRA = 8000;
const DIA = 86_400_000;

export type SuscripcionPagada = {
  profesionales: number;
  sucursales: number;
  renovacion: Date;
  /** true si el propietario canceló la renovación: sigue activa hasta `renovacion`. */
  cancelada: boolean;
};

export type EstadoSuscripcion =
  | { tipo: "prueba"; vence: Date; diasRestantes: number }
  | { tipo: "prueba_vencida"; vence: Date }
  | { tipo: "activa"; renovacion: Date; profesionales: number; sucursales: number }
  | { tipo: "cancelada"; hasta: Date; profesionales: number; sucursales: number };

export function estadoSuscripcion(creado: Date, ahora: Date, pagada?: SuscripcionPagada | null): EstadoSuscripcion {
  if (pagada) {
    const base = { profesionales: pagada.profesionales, sucursales: pagada.sucursales };
    return pagada.cancelada ? { tipo: "cancelada", hasta: pagada.renovacion, ...base } : { tipo: "activa", renovacion: pagada.renovacion, ...base };
  }
  const vence = new Date(creado.getTime() + DIAS_PRUEBA * DIA);
  const diasRestantes = Math.ceil((vence.getTime() - ahora.getTime()) / DIA);
  return diasRestantes > 0 ? { tipo: "prueba", vence, diasRestantes } : { tipo: "prueba_vencida", vence };
}

export function importeMensual(profesionales: number, sucursales: number) {
  const extraProfesionales = Math.max(0, profesionales - PROFESIONALES_INCLUIDOS);
  const extraSucursales = Math.max(0, sucursales - SUCURSALES_INCLUIDAS);
  const profesionalesTotal = extraProfesionales * PRECIO_PROFESIONAL_EXTRA;
  const sucursalesTotal = extraSucursales * PRECIO_SUCURSAL_EXTRA;
  return { extraProfesionales, extraSucursales, profesionalesTotal, sucursalesTotal, total: PRECIO_BASE + profesionalesTotal + sucursalesTotal };
}

/**
 * Diferencia a pagar hoy al ampliar una suscripción activa: proporcional a los días que faltan para la renovación
 * (período de 30 días). Reducir no genera cobro ni devolución: el nuevo importe rige desde la próxima renovación.
 */
export function prorrateo(actual: { profesionales: number; sucursales: number }, nuevo: { profesionales: number; sucursales: number }, renovacion: Date, ahora: Date) {
  const dias = Math.max(0, Math.min(DIAS_PRUEBA, Math.ceil((renovacion.getTime() - ahora.getTime()) / DIA)));
  const diferencia = importeMensual(nuevo.profesionales, nuevo.sucursales).total - importeMensual(actual.profesionales, actual.sucursales).total;
  return { dias, hoy: diferencia > 0 ? Math.round((diferencia * dias) / DIAS_PRUEBA) : 0 };
}

export const pesos = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
