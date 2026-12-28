// Diagnóstico del Asesor IA en palabras. Son reglas sobre los mismos puntos y datos que se muestran en pantalla:
// no inventa ni estima nada, y si no hay datos no dice nada.
import type { HealthScore } from "@/lib/health-score";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const NOMBRE = { rentabilidad: "la rentabilidad", retencion: "la retención de clientes", ocupacion: "la ocupación" } as const;
const MEJORA = { rentabilidad: "mejorar el margen de ganancia", retencion: "lograr que más clientes vuelvan", ocupacion: "aumentar la ocupación" } as const;
/** Desde este porcentaje de sus puntos, un indicador se considera fuerte (mismo corte que el color verde). */
const FUERTE = 0.7;

const unir = (partes: string[]) => (partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : (partes[0] ?? ""));

export function interpretarSalud(score: HealthScore | null): string | null {
  const medidos = (score?.indicators ?? []).filter((i) => i.pts != null && i.evaluable > 0).map((i) => ({ key: i.key, ratio: i.pts! / i.evaluable }));
  if (medidos.length === 0) return null;
  const fuertes = medidos.filter((i) => i.ratio >= FUERTE);
  const flojos = medidos.filter((i) => i.ratio < FUERTE).sort((a, b) => a.ratio - b.ratio);
  const bien = fuertes.length ? `Tu negocio está bien en ${unir(fuertes.map((i) => NOMBRE[i.key]))}.` : "";
  if (!flojos.length) return `${bien} El desafío es sostenerlo.`;
  const oportunidad = `La principal oportunidad está en ${unir(flojos.map((i) => MEJORA[i.key]))}.`;
  return bien ? `${bien} ${oportunidad}` : oportunidad;
}

/**
 * El día de la semana con menos ocupación atendida, solo entre los días del horario habitual de la sucursal: abrir un
 * domingo de forma puntual no lo convierte en un día para recomendar. Con menos de dos días no hay con qué comparar.
 */
export function diaMasFlojo(ocupacion: OcupacionPeriodo | null, diasHabituales: number[] = []): { nombre: string; atendida: number } | null {
  const dias = (ocupacion?.porDia ?? []).filter((d) => diasHabituales.length === 0 || diasHabituales.includes(d.dow));
  if (dias.length < 2) return null;
  const d = dias.reduce((a, b) => (b.atendida < a.atendida ? b : a));
  return { nombre: DIAS[d.dow], atendida: d.atendida };
}

export type Accion = {
  clave: "clientes" | "capacidad" | "lugar" | "productos" | "reserva" | "precios";
  prioridad: "alta" | "oportunidad";
  titulo: string;
  texto: string;
  /** La misma idea en una línea, para el resumen de Análisis. */
  corto: string;
  /** Pantalla a la que lleva; sin destino no hay botón. */
  destino: "ocupacion" | "clientes" | "precios" | "agenda" | null;
};

export type VentasDelMes = {
  total: number;
  conProducto: number;
  conTurno: { ventas: number; ticket: number };
  sinTurno: { ventas: number; ticket: number };
};

export const MAXIMO_ACCIONES = 5;

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const pct = (n: number) => `${n.toFixed(1).replace(".", ",").replace(",0", "")}%`;
const mil = (n: number) => Math.round(n).toLocaleString("es-AR");
const plural = (dia: string) => (dia.endsWith("o") ? `${dia}s` : dia);

/**
 * Recomendaciones que salen de cruzar los datos de la sucursal en el mes. Cada una muestra los números que la
 * justifican y solo aparece si hay base suficiente; sin evidencia no se recomienda nada. No se contradicen: sumar lugar
 * solo se propone con la agenda llena.
 */
export function accionesRecomendadas(datos: {
  ocupacion: OcupacionPeriodo | null;
  diasHabituales?: number[];
  nuevos: { elegibles: number; volvieron: number } | null;
  ventas: VentasDelMes | null;
  sinDisponibilidad: number;
  porPrecio: number;
}): Accion[] {
  const { ocupacion, nuevos, ventas, sinDisponibilidad, porPrecio } = datos;
  const acciones: Accion[] = [];
  const seFueron = (n: number) => `${n} ${n === 1 ? "cliente se fue" : "clientes se fueron"}`;
  const usada = ocupacion?.atendida ?? null;
  const agendaLlena = usada != null && usada >= 70;

  if (nuevos && nuevos.elegibles >= 10) {
    const noVolvieron = nuevos.elegibles - nuevos.volvieron;
    if (noVolvieron / nuevos.elegibles >= 0.35) {
      acciones.push({
        clave: "clientes",
        prioridad: "alta",
        titulo: "Convertí clientes nuevos en recurrentes",
        texto: `De ${mil(nuevos.elegibles)} clientes nuevos con 45 días cumplidos, ${mil(noVolvieron)} no volvieron en ese plazo. Hacé un seguimiento después de la primera visita.`,
        corto: `${mil(noVolvieron)} no volvieron dentro de los primeros 45 días.`,
        destino: "clientes",
      });
    }
  }

  if (agendaLlena && sinDisponibilidad >= 2) {
    acciones.push({
      clave: "lugar",
      prioridad: "alta",
      titulo: "Te está faltando lugar",
      texto: `La ocupación es del ${usada}% y ${seFueron(sinDisponibilidad)} por falta de disponibilidad. Evaluá sumar horarios o profesionales.`,
      corto: `${seFueron(sinDisponibilidad)} por falta de lugar.`,
      destino: "agenda",
    });
  } else if (usada != null && usada < 70 && ocupacion && ocupacion.disponible > 0) {
    // Una sola recomendación para todo lo que es lugar libre: horas sin usar, días flojos y quienes no encontraron turno.
    const horas = (ocupacion.disponible - ocupacion.minutosAtendidos) / 60;
    const partes = [`Quedaron ${mil(horas)} horas sin usar (${100 - usada}% de la capacidad).`];
    const dias = (ocupacion.porDia ?? []).filter((d) => !datos.diasHabituales?.length || datos.diasHabituales.includes(d.dow));
    const flojo = diaMasFlojo(ocupacion, datos.diasHabituales);
    if (flojo && dias.length >= 2) {
      const fuerte = dias.reduce((a, b) => (b.atendida > a.atendida ? b : a));
      if (fuerte.atendida - flojo.atendida >= 10) {
        partes.push(`Los ${plural(flojo.nombre)} tenés ${flojo.atendida}% de ocupación, contra ${fuerte.atendida}% los ${plural(DIAS[fuerte.dow])}: incentivá las reservas en los días más flojos.`);
      }
    }
    if (sinDisponibilidad >= 2) partes.push(`${seFueron(sinDisponibilidad)} porque no había lugar en ese momento: ofreceles otro horario.`);
    partes.push("Generá demanda antes de sumar profesionales u horarios.");
    acciones.push({
      clave: "capacidad",
      prioridad: usada < 60 ? "alta" : "oportunidad",
      titulo: "Aprovechá tu capacidad disponible",
      texto: partes.join(" "),
      corto: `Tenés un ${100 - usada}% de capacidad sin aprovechar.`,
      destino: "ocupacion",
    });
  }

  if (ventas && ventas.total >= 30 && ventas.conProducto > 0) {
    const parte = (100 * ventas.conProducto) / ventas.total;
    if (parte < 15) {
      acciones.push({
        clave: "productos",
        prioridad: "oportunidad",
        titulo: "Potenciá la venta de productos",
        texto: `Solo ${mil(ventas.conProducto)} de ${mil(ventas.total)} ventas incluyeron productos (${pct(parte)}). Pedile al equipo que recomiende el producto adecuado a cada cliente.`,
        corto: `Solo el ${pct(parte)} de las ventas incluye productos.`,
        destino: null,
      });
    }
  }

  const con = ventas?.conTurno;
  const sin = ventas?.sinTurno;
  if (con && sin && con.ventas >= 20 && sin.ventas >= 20 && sin.ticket > 0 && con.ticket / sin.ticket >= 1.05) {
    acciones.push({
      clave: "reserva",
      prioridad: "oportunidad",
      titulo: "Incentivá la próxima reserva",
      texto: `Con turno agendado el ticket promedio es ${pct((con.ticket / sin.ticket - 1) * 100)} mayor que por orden de llegada (${pesos(con.ticket)} contra ${pesos(sin.ticket)}). Ofrecé dejar reservada la próxima visita.`,
      corto: `Con turno, el ticket es ${pct((con.ticket / sin.ticket - 1) * 100)} mayor.`,
      destino: "agenda",
    });
  }

  if (porPrecio >= 2) {
    acciones.push({
      clave: "precios",
      prioridad: "oportunidad",
      titulo: "Evaluá tus precios",
      texto: `${seFueron(porPrecio)} por el precio. Probá el efecto antes de cambiarlo.`,
      corto: `${seFueron(porPrecio)} por el precio.`,
      destino: "precios",
    });
  }

  return acciones.sort((a, b) => Number(b.prioridad === "alta") - Number(a.prioridad === "alta")).slice(0, MAXIMO_ACCIONES);
}
