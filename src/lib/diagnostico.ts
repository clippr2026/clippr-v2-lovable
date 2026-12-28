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

export type Accion = { clave: "ocupacion" | "clientes" | "precios" | "lugar"; titulo: string; texto: string; boton: string };

export function accionesRecomendadas(datos: {
  ocupacion: OcupacionPeriodo | null;
  diasHabituales?: number[];
  score: HealthScore | null;
  sinDisponibilidad: number;
  porPrecio: number;
}): Accion[] {
  const acciones: Accion[] = [];
  const seFueron = (n: number) => `${n} ${n === 1 ? "cliente se fue" : "clientes se fueron"}`;
  const usada = datos.ocupacion?.atendida;
  if (usada != null && usada < 70) {
    const dia = diaMasFlojo(datos.ocupacion, datos.diasHabituales);
    acciones.push({
      clave: "ocupacion",
      titulo: "Aumentá la ocupación",
      texto: `Identificá los días y horarios con menor demanda.${dia ? ` El ${dia.nombre} es el día con más lugar libre (${dia.atendida}% de ocupación).` : ""}`,
      boton: "Ver ocupación",
    });
  }
  const retencion = datos.score?.indicators.find((i) => i.key === "retencion");
  if (retencion?.pts != null && retencion.pts / retencion.evaluable < 1) {
    acciones.push({ clave: "clientes", titulo: "Recuperá clientes", texto: "Contactá a los clientes en riesgo o perdidos.", boton: "Ver clientes" });
  }
  if (datos.porPrecio > 0) {
    acciones.push({ clave: "precios", titulo: "Evaluá tus precios", texto: `${seFueron(datos.porPrecio)} por el precio.`, boton: "Simular precios" });
  }
  if (datos.sinDisponibilidad > 0) {
    acciones.push({ clave: "lugar", titulo: "Sumá lugar", texto: `${seFueron(datos.sinDisponibilidad)} por falta de disponibilidad.`, boton: "Ver agenda" });
  }
  return acciones;
}
