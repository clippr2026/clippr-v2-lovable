import type { PasoRecorrido } from "@/components/ui/recorrido";
import { ESTADOS_RESERVA, PUNTO_ESTADO_RESERVA, type FinanzasCalculo } from "@/lib/finanzas";

// Explicación de cada tarjeta de Finanzas con un desglose de los importes reales de quien la mira.
// Tiene que respetar las cuentas de calcularFinanzas.

const pesos = (n: number) => {
  const v = Math.round(Math.abs(n));
  return `${n < 0 && v > 0 ? "−" : ""}$${v.toLocaleString("es-AR")}`;
};
const menos = (n: number) => `−${pesos(n)}`;

export type DatosGuiaFinanzas = {
  calculo: FinanzasCalculo;
  meses: number;
};

/** Cada tarjeta tiene una sola explicación, que ayuda a entender sus números sin repetir lo que ya está en pantalla. */
export const PASOS_POR_TARJETA = {
  retirar: ["retirar"],
  fondos: ["fondos"],
  pendiente: ["pendiente"],
  reserva: ["reserva"],
  movimientos: ["movimientos"],
} as const satisfies Record<string, readonly string[]>;
export type TarjetaFinanzas = keyof typeof PASOS_POR_TARJETA;

/** El único cálculo que se muestra: cómo se llega al retiro recomendado. */
function pasoRetirar(
  c: FinanzasCalculo,
  meses: number,
): Pick<PasoRecorrido, "tituloDesglose" | "desglose" | "nota"> {
  if (c.total <= 0 || c.faltanGastosFijos) return {};
  const nota =
    c.obligaciones > c.total
      ? "Priorizá los pagos pendientes antes de retirar dinero."
      : c.disponibleRetirar > 0
        ? "Podés retirarlo sin afectar tu reserva."
        : c.faltaReserva > 0
          ? `Te faltan ${pesos(c.faltaReserva)} para completar tu objetivo.`
          : "Tu reserva está completa.";
  // Rojo: lo que hay que pagar. Violeta: lo que decidís conservar. Verde: lo que sobra para retirar.
  return {
    tituloDesglose: "Con los números de tu negocio",
    desglose: [
      { etiqueta: "Fondos del negocio", valor: pesos(c.total) },
      // Sin pagos pendientes se muestra $0, sin signo ni rojo.
      c.obligaciones > 0
        ? { etiqueta: "Pagos pendientes", valor: menos(c.obligaciones), tono: "neg" }
        : { etiqueta: "Pagos pendientes", valor: pesos(0) },
      {
        etiqueta: `Reserva objetivo (${meses} ${meses === 1 ? "mes" : "meses"})`,
        valor: menos(c.reservaObjetivo),
        tono: "reserva",
      },
      {
        etiqueta: "Retiro recomendado",
        valor: pesos(c.disponibleRetirar),
        tono: c.disponibleRetirar > 0 ? "pos" : undefined,
        fuerte: true,
        grande: true,
        separador: true,
      },
    ],
    nota,
  };
}

/** En el mismo orden en que se ven en la pantalla. */
export function pasosFinanzas(d: DatosGuiaFinanzas): PasoRecorrido[] {
  const c = d.calculo;
  return [
    {
      clave: "retirar",
      titulo: "¿Cuánto puedo retirar?",
      texto: "",
      // Si da negativo, el retiro recomendado es $0 (lo resuelve calcularFinanzas).
      formula: [
        { texto: "Fondos del negocio" },
        { texto: "− Pagos pendientes", tono: "neg" },
        { texto: "− Reserva objetivo", tono: "reserva" },
        { texto: "= Retiro recomendado" },
      ],
      ...pasoRetirar(c, d.meses),
    },
    {
      clave: "fondos",
      titulo: "Fondos del negocio",
      texto:
        "Es todo el dinero que tenés registrado en efectivo y en cuentas bancarias, incluida tu reserva.",
      nota: "Clippr no está conectado a tus cuentas bancarias. El saldo depende de los movimientos que registres.",
    },
    {
      clave: "pendiente",
      titulo: "Obligaciones pendientes",
      texto: "Es el dinero que todavía tenés que pagar.",
      lista: {
        titulo: "Incluye:",
        items: [
          "Gastos vencidos.",
          "Gastos que vencen este mes.",
          "Liquidaciones pendientes a profesionales, descontando sus adelantos.",
        ],
      },
    },
    {
      clave: "reserva",
      titulo: "Reserva acumulada",
      texto:
        "Es el dinero que conservás después de cubrir tus obligaciones pendientes, para afrontar gastos futuros e imprevistos.",
      tituloDesglose: "Niveles de cobertura",
      desglose: ESTADOS_RESERVA.map((e) => ({
        etiqueta: e.rango,
        valor: e.label,
        fuerte: !c.faltanGastosFijos && e.id === c.estadoReserva,
        punto: PUNTO_ESTADO_RESERVA[e.id],
      })),
      nota: "Clasificación orientativa de Clippr según los meses de gastos que podés cubrir.",
    },
    {
      clave: "movimientos",
      titulo: "Movimientos",
      texto: "Consultá las entradas y salidas de dinero de tu negocio.",
      nota: "Usá los filtros para encontrar movimientos específicos o ingresá en «Ver todo» para consultar el historial completo.",
    },
  ];
}
