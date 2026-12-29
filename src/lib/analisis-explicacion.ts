import type { PasoRecorrido } from "@/components/ui/recorrido";
import type { RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { DIAS_PLAZO, DIAS_REGRESO } from "@/lib/estadisticas";
import type { MonthlyPerformance } from "@/lib/monthly-performance";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

// Explicación del ícono de información de cada tarjeta de Análisis, con los números reales de la sucursal y el mes.
// Cada texto tiene que respetar cómo se calcula (computeMonthlyPerformance, ingresosDelMes y ocupacionDelPeriodo).

export type TarjetaAnalisis =
  | "ganancia" | "facturacion" | "gastos" | "comisiones" | "ventas" | "ticket" | "clientes" | "ocupacion" | "retorno";

const pesos = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-AR")}`;
const n = (v: number) => v.toLocaleString("es-AR");
const horas = (min: number) => n(Math.round(min / 60));

export function pasoTarjeta(
  tarjeta: TarjetaAnalisis,
  { perf, ocupacion, regreso, comparado }: {
    perf: MonthlyPerformance;
    ocupacion?: OcupacionPeriodo | null;
    regreso?: RegresoNuevos | null;
    /** Con qué se compara la flecha («los mismos días del mes anterior»); null si no hay comparación. */
    comparado: string | null;
  },
): PasoRecorrido {
  const flecha = comparado ? `La flecha compara con ${comparado}.` : undefined;
  const base = { clave: "tarjeta", nota: flecha };
  switch (tarjeta) {
    case "ganancia":
      return {
        ...base,
        titulo: "Ganancia del mes",
        texto: "Lo que le queda al local de lo cobrado, después de pagar los gastos y las comisiones del equipo.",
        desglose: [
          { etiqueta: "Facturación cobrada", valor: pesos(perf.facturacion) },
          ...(perf.comisionesMedios > 0 ? [{ etiqueta: "Medios de pago", valor: pesos(-perf.comisionesMedios), tono: "neg" as const }] : []),
          { etiqueta: "Gastos", valor: pesos(-perf.gastosTotal), tono: "neg" },
          { etiqueta: "Comisiones netas", valor: pesos(-perf.pagoProfesionales), tono: "neg" },
          { etiqueta: "Ganancia", valor: pesos(perf.ganancia), tono: perf.ganancia >= 0 ? "pos" : "neg", fuerte: true, separador: true },
        ],
      };
    case "facturacion":
      return {
        ...base,
        titulo: "Facturación cobrada",
        texto: "Toda la plata que entró en el mes: ventas, señas y saldos que se cobraron. Cuenta el día en que se cobró. Lo pendiente no suma hasta que lo paguen.",
      };
    case "gastos":
      return {
        ...base,
        titulo: "Gastos",
        texto: "Los gastos cargados con fecha de este mes, salgan o no de la caja. Las comisiones del equipo van aparte.",
        nota: [flecha, comparado && "En rojo si gastaste más."].filter(Boolean).join(" ") || undefined,
      };
    case "comisiones":
      return {
        ...base,
        titulo: "Comisiones netas",
        texto: "Lo que generó el equipo con lo cobrado en el mes, menos los descuentos por tardanzas y ausencias.",
        ejemplo: perf.facturacion > 0 && perf.pagoProfesionales > 0
          ? `de cada $100 cobrados, ${pesos((100 * perf.pagoProfesionales) / perf.facturacion)} fueron para el equipo.`
          : null,
      };
    case "ventas":
      return {
        ...base,
        titulo: "Ventas",
        texto: "Cuántas ventas se registraron en el mes, de servicios o de productos. Las anuladas no cuentan; las pendientes de cobro, sí.",
      };
    case "ticket":
      return {
        ...base,
        titulo: "Ticket promedio",
        texto: "Cuánto deja cada venta en promedio: todo lo vendido en el mes dividido la cantidad de ventas.",
        ejemplo: perf.ventas > 0 ? `${n(perf.ventas)} ${perf.ventas === 1 ? "venta" : "ventas"}, a ${pesos(perf.ticket)} en promedio.` : null,
      };
    case "clientes":
      return {
        ...base,
        titulo: "Clientes atendidos",
        texto: "Personas distintas que compraron en el mes. Si alguien vino varias veces, cuenta una sola. Las ventas sin nombre cuentan como una persona cada una.",
        ejemplo: perf.clientes > 0 ? `${n(perf.ventas)} ${perf.ventas === 1 ? "venta" : "ventas"} a ${n(perf.clientes)} ${perf.clientes === 1 ? "persona" : "personas"}.` : null,
      };
    case "ocupacion":
      return {
        ...base,
        titulo: "Ocupación real",
        texto: "Qué parte de las horas disponibles del equipo se usó para atender, con turno o por orden de llegada. Solo cuenta los días trabajados que ya terminaron.",
        ejemplo: ocupacion?.atendida != null ? `de ${horas(ocupacion.disponible)} horas disponibles, se usaron ${horas(ocupacion.minutosAtendidos)}.` : null,
      };
    case "retorno":
      return {
        clave: "tarjeta",
        titulo: "Retorno de clientes nuevos",
        texto: `De los que vinieron por primera vez en los últimos ${DIAS_REGRESO} días, cuántos volvieron dentro de los ${DIAS_PLAZO} días. Solo se evalúa a quienes ya tuvieron ese plazo completo.`,
        ejemplo: regreso?.evaluables ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)} ${regreso.volvieron === 1 ? "volvió" : "volvieron"}.` : null,
        nota: "No cambia con el mes elegido.",
      };
  }
}

/** Segundo paso de la tarjeta de ganancia. */
export function pasoMargen(margen: number, comparado: string | null): PasoRecorrido {
  const importe = `$${Math.abs(margen).toFixed(2).replace(".", ",")}`;
  return {
    clave: "margen",
    titulo: "Margen de ganancia",
    texto: `Por cada $100 que cobrás, ${margen >= 0 ? `te quedan ${importe} de ganancia` : `perdés ${importe}`} después de descontar los gastos y las comisiones.`,
    nota: comparado ? `Los puntos muestran cuánto cambió contra ${comparado}.` : undefined,
  };
}

export const PASO_RECOMENDACIONES: PasoRecorrido = {
  clave: "tarjeta",
  titulo: "Recomendaciones destacadas",
  texto: "Clippr revisa los números de esta sucursal y te marca lo que más conviene mirar, empezando por lo más importante.",
  nota: "Cambian solas cuando cambian tus números. Con pocos datos, no opina.",
};

export const pasoPendiente = (total: number): PasoRecorrido => ({
  clave: "tarjeta",
  titulo: "Pendiente de cobro",
  texto: "Lo que todavía te deben los clientes, de cualquier mes. No suma en la ganancia hasta que lo cobres.",
  resultado: { etiqueta: "Te deben", valor: pesos(total) },
});
