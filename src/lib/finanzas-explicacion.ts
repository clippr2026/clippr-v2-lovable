import type { FilaDesglose, PasoRecorrido } from "@/components/ui/recorrido";
import {
  ESTADOS_RESERVA,
  RESERVA_RECOMENDADA,
  textoMeses,
  type FinanzasCalculo,
} from "@/lib/finanzas";

// Explicación de cada tarjeta de Finanzas con un desglose de los importes reales de quien la mira.
// Tiene que respetar las cuentas de calcularFinanzas.

const pesos = (n: number) => {
  const v = Math.round(Math.abs(n));
  return `${n < 0 && v > 0 ? "−" : ""}$${v.toLocaleString("es-AR")}`;
};
const menos = (n: number) => `−${pesos(n)}`;
const deMeses = (n: number) => `${n} ${n === 1 ? "mes" : "meses"}`;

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

function pasoRetirar(
  c: FinanzasCalculo,
  meses: number,
): Pick<PasoRecorrido, "desglose" | "resultado"> {
  if (c.total <= 0 || c.faltanGastosFijos) return {};
  const resultado = (nota: string) => ({
    etiqueta: "Retiro recomendado",
    valor: pesos(c.disponibleRetirar),
    nota,
  });
  const base: FilaDesglose[] = [
    { etiqueta: "Fondos del negocio", valor: pesos(c.total) },
    { etiqueta: "Pagos pendientes", valor: menos(c.obligaciones), tono: "neg" },
  ];
  if (c.obligaciones > c.total) {
    return {
      desglose: base,
      resultado: resultado(
        "Los fondos no alcanzan para cubrir los pagos pendientes. Te recomendamos priorizar esos pagos.",
      ),
    };
  }
  if (c.disponibleRetirar > 0) {
    return {
      desglose: [
        ...base,
        { etiqueta: `Reserva (${deMeses(meses)})`, valor: menos(c.reservaObjetivo), tono: "neg" },
      ],
      resultado: resultado(
        "Ya cubriste los pagos pendientes y tu reserva. Podés retirar este importe sin afectarla.",
      ),
    };
  }
  return {
    desglose: [
      ...base,
      { etiqueta: "Reserva acumulada", valor: pesos(c.reservaAcumulada), separador: true },
      { etiqueta: `Objetivo de reserva (${deMeses(meses)})`, valor: pesos(c.reservaObjetivo) },
      {
        etiqueta: "Faltan para completar tu reserva",
        valor: pesos(c.faltaReserva),
        tono: "aviso",
        separador: true,
      },
    ],
    resultado: resultado(
      "Todavía no completaste tu reserva. Por eso, te recomendamos conservar el dinero en el negocio.",
    ),
  };
}

function desglosePendiente(d: DatosGuiaFinanzas): FilaDesglose[] | undefined {
  const otros = d.calculo.obligaciones - d.profesionales - d.gastos;
  const filas: FilaDesglose[] = [
    d.gastos > 0 ? { etiqueta: "Gastos fijos", valor: pesos(d.gastos) } : null,
    d.profesionales > 0 ? { etiqueta: "Profesionales", valor: pesos(d.profesionales) } : null,
    otros >= 1 ? { etiqueta: "Otros gastos", valor: pesos(otros) } : null,
  ].filter((f): f is FilaDesglose => f !== null);
  if (!filas.length) return undefined;
  return [
    ...filas,
    {
      etiqueta: "Total pendiente",
      valor: pesos(d.calculo.obligaciones),
      fuerte: true,
      separador: true,
    },
  ];
}

/** En el mismo orden en que se ven en la pantalla. */
export function pasosFinanzas(d: DatosGuiaFinanzas): PasoRecorrido[] {
  const c = d.calculo;
  const estado = ESTADOS_RESERVA.find((e) => e.id === c.estadoReserva);
  const conReserva = !c.faltanGastosFijos && c.total > 0;
  const m = d.ultimoMovimiento;
  return [
    {
      clave: "retirar",
      titulo: "Disponible para retirar",
      texto:
        "Es el dinero que podés retirar sin comprometer los gastos pendientes ni la reserva de tu negocio.",
      ...pasoRetirar(c, d.meses),
    },
    {
      clave: "fondos",
      titulo: "Fondos del negocio",
      texto:
        "Todo el dinero del negocio, incluida la reserva. Sale de lo que registrás en Clippr, no de una conexión con tu banco.",
      desglose: [
        { etiqueta: "Efectivo", valor: pesos(c.efectivo) },
        { etiqueta: "Fondos bancarios", valor: pesos(c.banco) },
        { etiqueta: "Fondos del negocio", valor: pesos(c.total), fuerte: true, separador: true },
      ],
    },
    {
      clave: "pendiente",
      titulo: "Obligaciones pendientes",
      texto:
        "Lo que falta pagar: lo vencido, lo que vence hasta fin de mes y lo que se les debe a los profesionales, ya descontados sus adelantos.",
      desglose: desglosePendiente(d),
    },
    {
      clave: "gasto",
      titulo: "Pagar un gasto",
      texto:
        "Usá «Pagar»: descuenta el dinero y lo saca de lo pendiente. No lo cargues también como gasto en Caja, porque se descontaría dos veces.",
      desglose: d.primerGasto?.vencido
        ? [
            {
              etiqueta: `${d.primerGasto.nombre} (vencido)`,
              valor: pesos(d.primerGasto.importe),
              tono: "neg",
            },
          ]
        : undefined,
      ejemplo: d.primerGasto?.vencido
        ? "si ya lo cargaste en Caja, no uses «Pagar»: tocá el gasto y cambiá su próximo vencimiento."
        : null,
    },
    {
      clave: "reserva",
      titulo: "Reserva acumulada",
      texto:
        "Lo que te queda después de cubrir lo pendiente, hasta llegar a tu objetivo. Lo que sobra pasa a estar disponible para retirar.",
      desglose: conReserva
        ? [
            { etiqueta: "Fondos del negocio", valor: pesos(c.total) },
            { etiqueta: "Obligaciones pendientes", valor: menos(c.obligaciones), tono: "neg" },
            { etiqueta: "Te queda libre", valor: pesos(c.libre), separador: true },
            ...(c.disponibleRetirar > 0
              ? [
                  {
                    etiqueta: "Pasa a disponible para retirar",
                    valor: menos(c.disponibleRetirar),
                    tono: "neg" as const,
                  },
                ]
              : []),
            {
              etiqueta: "Reserva acumulada",
              valor: pesos(c.reservaAcumulada),
              fuerte: true,
              separador: true,
            },
          ]
        : undefined,
    },
    {
      clave: "cobertura",
      titulo: "Cobertura y estado",
      texto:
        "Para cuántos meses de gastos te alcanza todo lo que queda libre. El estado depende de esos meses, no de tu objetivo.",
      desglose:
        estado && c.mesesCubiertos != null
          ? [
              { etiqueta: "Te queda libre", valor: pesos(c.libre) },
              { etiqueta: "Gastos mensuales", valor: pesos(c.gastosFijosMensuales) },
              {
                etiqueta: "Cobertura",
                valor: textoMeses(c.mesesCubiertos),
                fuerte: true,
                separador: true,
              },
              { etiqueta: "Estado", valor: estado.label, fuerte: true },
            ]
          : undefined,
    },
    {
      clave: "objetivo",
      titulo: "Tu objetivo",
      texto: `Vos elegís cuántos meses de gastos guardar. Recomendamos entre ${RESERVA_RECOMENDADA.desde} y ${RESERVA_RECOMENDADA.hasta} meses.`,
      desglose: c.faltanGastosFijos
        ? undefined
        : [
            { etiqueta: "Gastos mensuales", valor: pesos(c.gastosFijosMensuales) },
            { etiqueta: "Meses elegidos", valor: `× ${d.meses}` },
            {
              etiqueta: "Objetivo de reserva",
              valor: pesos(c.reservaObjetivo),
              fuerte: true,
              separador: true,
            },
            { etiqueta: "Reserva acumulada", valor: pesos(c.reservaAcumulada) },
            c.faltaReserva > 0
              ? {
                  etiqueta: "Faltan para completar tu reserva",
                  valor: pesos(c.faltaReserva),
                  tono: "aviso",
                  fuerte: true,
                  separador: true,
                }
              : {
                  etiqueta: "Objetivo",
                  valor: "Alcanzado",
                  tono: "pos",
                  fuerte: true,
                  separador: true,
                },
          ],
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
      desglose: m
        ? [
            { etiqueta: "Último movimiento", valor: m.titulo },
            {
              etiqueta: "Importe",
              valor: m.importe,
              tono: m.importe.startsWith("−")
                ? "neg"
                : m.importe.startsWith("+")
                  ? "pos"
                  : undefined,
            },
            ...(m.quien ? [{ etiqueta: "Registrado por", valor: m.quien }] : []),
          ]
        : undefined,
    },
  ];
}
