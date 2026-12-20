import type { PasoRecorrido } from "@/components/ui/recorrido";
import {
  ESTADOS_RESERVA,
  RESERVA_RECOMENDADA,
  textoMeses,
  type FinanzasCalculo,
} from "@/lib/finanzas";

// Explicación paso a paso de Finanzas, con los números de quien la mira. Tiene que respetar las cuentas de calcularFinanzas.

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

export type DatosGuiaFinanzas = {
  calculo: FinanzasCalculo;
  meses: number;
  profesionales: number;
  gastos: number;
  /** El gasto que se ve primero en la lista. */
  primerGasto: { nombre: string; importe: number; vencido: boolean } | null;
  /** El primero de la lista de movimientos, como se ve en pantalla. */
  ultimoMovimiento?: { titulo: string; importe: string; quien: string | null } | null;
};

/** Cada tarjeta explica solo lo suyo. */
export const PASOS_POR_TARJETA = {
  retirar: ["retirar"],
  fondos: ["fondos"],
  pendiente: ["pendiente", "gasto"],
  reserva: ["reserva", "cobertura", "objetivo"],
  movimientos: ["movimientos-filtro", "movimientos"],
} as const satisfies Record<string, readonly string[]>;
export type TarjetaFinanzas = keyof typeof PASOS_POR_TARJETA;

function ejemploRetiro(c: FinanzasCalculo): string | null {
  if (c.total <= 0 || c.faltanGastosFijos) return null;
  if (c.obligaciones > c.total)
    return `tenés ${pesos(c.total)} y debés ${pesos(c.obligaciones)}. Por ahora no hay para retirar.`;
  const libre = `${pesos(c.total)} menos ${pesos(c.obligaciones)} pendientes son ${pesos(c.libre)}`;
  return c.disponibleRetirar > 0
    ? `${libre}. Se guardan ${pesos(c.reservaObjetivo)} de reserva y podés retirar ${pesos(c.disponibleRetirar)}.`
    : `${libre}. Tu reserva necesita ${pesos(c.reservaObjetivo)}, así que por ahora no hay para retirar.`;
}

function ejemploPendiente(d: DatosGuiaFinanzas): string | null {
  const otros = d.calculo.obligaciones - d.profesionales - d.gastos;
  const partes = [
    d.gastos > 0 ? `${pesos(d.gastos)} de gastos fijos` : null,
    d.profesionales > 0 ? `${pesos(d.profesionales)} de profesionales` : null,
    otros >= 1 ? `${pesos(otros)} de otros gastos` : null,
  ].filter(Boolean) as string[];
  if (!partes.length) return null;
  const lista =
    partes.length > 1
      ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`
      : partes[0];
  return partes.length > 1
    ? `debés ${lista}. En total, ${pesos(d.calculo.obligaciones)}.`
    : `debés ${lista}.`;
}

/** En el mismo orden en que se ven en la pantalla. */
export function pasosFinanzas(d: DatosGuiaFinanzas): PasoRecorrido[] {
  const c = d.calculo;
  const estado = ESTADOS_RESERVA.find((e) => e.id === c.estadoReserva);
  const cuantos = `${d.meses} ${d.meses === 1 ? "mes" : "meses"}`;
  return [
    {
      clave: "retirar",
      titulo: "Disponible para retirar",
      texto: "Lo que sobra después de cubrir lo pendiente y completar tu reserva.",
      ejemplo: ejemploRetiro(c),
    },
    {
      clave: "fondos",
      titulo: "Fondos del negocio",
      texto:
        "Todo el dinero del negocio, incluida la reserva. Sale de lo que registrás en Clippr, no de una conexión con tu banco.",
      ejemplo:
        `${pesos(c.efectivo)} en efectivo más ${pesos(c.banco)} en el banco son ${pesos(c.total)}.`.replace(
          /\$-/g,
          "−$",
        ),
    },
    {
      clave: "pendiente",
      titulo: "Obligaciones pendientes",
      texto:
        "Lo que falta pagar: lo vencido, lo que vence hasta fin de mes y lo que se les debe a los profesionales, ya descontados sus adelantos.",
      ejemplo: ejemploPendiente(d),
    },
    {
      clave: "gasto",
      titulo: "Pagar un gasto",
      texto:
        "Usá «Pagar»: descuenta el dinero y lo saca de lo pendiente. No lo cargues también como gasto en Caja, porque se descontaría dos veces.",
      ejemplo: d.primerGasto?.vencido
        ? `${d.primerGasto.nombre} figura vencido por ${pesos(d.primerGasto.importe)}. Si ya lo cargaste en Caja, no uses «Pagar»: tocá el gasto y cambiá su próximo vencimiento.`
        : null,
    },
    {
      clave: "reserva",
      titulo: "Reserva acumulada",
      texto:
        "Lo que te queda después de cubrir lo pendiente, hasta llegar a tu objetivo. Lo que sobra pasa a estar disponible para retirar.",
      ejemplo:
        c.faltanGastosFijos || c.total <= 0
          ? null
          : `te quedan ${pesos(c.libre)} libres y tu reserva es de ${pesos(c.reservaAcumulada)}.`,
    },
    {
      clave: "cobertura",
      titulo: "Cobertura y estado",
      texto:
        "Para cuántos meses de gastos te alcanza todo lo que queda libre. El estado depende de esos meses, no de tu objetivo.",
      ejemplo:
        estado && c.mesesCubiertos != null
          ? `tus gastos son ${pesos(c.gastosFijosMensuales)} por mes y te alcanza para ${textoMeses(c.mesesCubiertos)}: ${estado.label}.`
          : null,
    },
    {
      clave: "objetivo",
      titulo: "Tu objetivo",
      texto: `Vos elegís cuántos meses de gastos guardar. Recomendamos entre ${RESERVA_RECOMENDADA.desde} y ${RESERVA_RECOMENDADA.hasta} meses.`,
      ejemplo: c.faltanGastosFijos
        ? null
        : c.faltaReserva > 0
          ? `tu objetivo es ${cuantos}, ${pesos(c.reservaObjetivo)}. Te faltan ${pesos(c.faltaReserva)}.`
          : `tu objetivo es ${cuantos}, ${pesos(c.reservaObjetivo)}. Ya lo alcanzaste.`,
    },
    {
      clave: "movimientos-filtro",
      titulo: "Qué movimientos ver",
      texto:
        "Elegí ingresos, retiros, gastos o pagos a profesionales. «Ver todo» abre el historial completo, con filtros por período, cuenta y socio.",
    },
    {
      clave: "movimientos",
      titulo: "Últimos movimientos",
      texto:
        "Cada entrada o salida de los fondos, con quién la registró. Tocá uno para ver de qué cuenta salió y cómo quedaron los fondos.",
      ejemplo: d.ultimoMovimiento
        ? `el último es «${d.ultimoMovimiento.titulo}» por ${d.ultimoMovimiento.importe}${d.ultimoMovimiento.quien ? `, registrado por ${d.ultimoMovimiento.quien}` : ""}.`
        : null,
    },
  ];
}
