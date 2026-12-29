// Recomendaciones del Diagnóstico del Asesor IA. Son reglas fijas sobre los datos de la sucursal: no inventan ni
// estiman nada, y sin datos suficientes no dicen nada.
import type { OcupacionPeriodo } from "@/lib/ocupacion";

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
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

export type Prioridad = "alta" | "media" | "oportunidad";

export type Accion = {
  clave: "rentabilidad" | "margen" | "clientes" | "capacidad" | "lugar" | "productos" | "reserva" | "precios";
  prioridad: Prioridad;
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

export type Resultado = { facturacion: number; ganancia: number; gastos: number; comisiones: number };

export type DatosRecomendacion = {
  ocupacion: OcupacionPeriodo | null;
  diasHabituales?: number[];
  nuevos: { elegibles: number; volvieron: number } | null;
  ventas: VentasDelMes | null;
  resultado: Resultado | null;
  /**
   * El margen del mes representa al negocio: no es el mes de apertura ni recién empieza. El alquiler y los demás gastos
   * fijos son de un mes entero; contra pocos días de ventas, cualquier local parece poco rentable.
   */
  margenRepresentativo: boolean;
  /** Lo cobrado y lo que se llevó cada parte, en los mismos días de este mes y del anterior. */
  comparacion?: { actual: Resultado; anterior: Resultado } | null;
  /** Hay algún producto activo con unidades para vender en la sucursal. */
  hayStock: boolean;
  sinDisponibilidad: number;
  porPrecio: number;
  /** Los rechazos agrupados por hora, para ver si la falta de lugar se repite en un horario. */
  rechazosPorHora?: Array<{ nombre: string; n: number }>;
};

/** Condiciones de cada recomendación. Son las únicas cifras que las activan: cambiarlas acá cambia el comportamiento. */
export const UMBRALES = {
  maximo: 5,
  /** Días trabajados en el mes antes de sacar conclusiones sobre ese mes. */
  diasMinimos: 14,
  /** Cuántas fechas de un mismo día de la semana hacen falta para compararlo. */
  fechasPorDia: 3,
  nuevosMinimos: 20,
  noVuelvenMedia: 0.35,
  noVuelvenAlta: 0.45,
  /** Con menos casos, uno o dos clientes cambian mucho el porcentaje: no pasa de prioridad media. */
  nuevosParaAlta: 50,
  ocupacionBaja: 70,
  ocupacionMedia: 60,
  ocupacionAlta: 40,
  margenBajo: 15,
  /** Día del mes en curso desde el que el margen se puede mirar solo. */
  diaParaMargen: 25,
  /** Puntos que tiene que caer el margen contra los mismos días del mes anterior. */
  caidaMargen: 3,
  /** Si una parte creció más de esta cantidad de veces, lo más probable es que el mes anterior no se cargara. */
  crecimientoCreible: 3,
  /** Puntos entre lo agendado y lo cobrado a partir de los cuales faltan cobros: la plata y la ocupación no son confiables. */
  agendadoSinCobrar: 20,
  rechazosMinimos: 5,
  /** Parte de las consultas (ventas + rechazos) perdidas por precio para considerarlo un problema. */
  partePorPrecio: 0.01,
  ventasMinimas: 30,
  productosBajo: 15,
  ventasPorModalidad: 20,
  /** Parte de las ventas por orden de llegada para sugerir que reserven, y de turnos para saber que el local los usa. */
  parteSinTurno: 25,
  parteConTurno: 25,
  diferenciaEntreDias: 10,
};

const ORDEN: Record<Prioridad, number> = { alta: 0, media: 1, oportunidad: 2 };

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const pct = (n: number) => `${n.toFixed(1).replace(".", ",").replace(",0", "")}%`;
const mil = (n: number) => Math.round(n).toLocaleString("es-AR");
const plural = (dia: string) => (dia.endsWith("o") ? `${dia}s` : dia);

/**
 * Motor de reglas del Diagnóstico: cada recomendación cruza al menos dos datos de la sucursal, exige una cantidad mínima
 * y muestra los números que la justifican. Sin evidencia no hay recomendación, y ninguna contradice a otra.
 */
export function accionesRecomendadas(datos: DatosRecomendacion): Accion[] {
  const U = UMBRALES;
  const { ocupacion, nuevos, ventas, resultado, sinDisponibilidad, porPrecio } = datos;
  const acciones: Accion[] = [];
  const seFueron = (n: number) => `${n} ${n === 1 ? "cliente se fue" : "clientes se fueron"}`;
  const usada = ocupacion?.atendida ?? null;
  const cobrosCompletos = usada == null || (ocupacion?.agendada ?? usada) - usada < U.agendadoSinCobrar;
  const agendaLlena = usada != null && usada >= U.ocupacionBaja;

  // Clientes nuevos × tiempo que tuvieron para volver. No depende del mes: cada uno ya cumplió sus 45 días.
  if (nuevos && nuevos.elegibles >= U.nuevosMinimos) {
    const noVolvieron = nuevos.elegibles - nuevos.volvieron;
    const parte = noVolvieron / nuevos.elegibles;
    if (parte >= U.noVuelvenMedia) {
      acciones.push({
        clave: "clientes",
        prioridad: parte >= U.noVuelvenAlta && nuevos.elegibles >= U.nuevosParaAlta ? "alta" : "media",
        titulo: "Convertí clientes nuevos en recurrentes",
        texto: `De ${mil(nuevos.elegibles)} clientes nuevos con 45 días cumplidos, ${mil(noVolvieron)} no volvieron en ese plazo. Hacé un seguimiento después de la primera visita.`,
        corto: `${mil(noVolvieron)} no volvieron dentro de los primeros 45 días.`,
        destino: "clientes",
      });
    }
  }

  // Todo lo demás mira el mes: con pocos días trabajados todavía no se concluye nada.
  const conHistoria = (ocupacion?.diasTrabajados ?? 0) >= U.diasMinimos;
  if (conHistoria) {
    const margen = datos.margenRepresentativo && cobrosCompletos && resultado && resultado.facturacion > 0 ? (100 * resultado.ganancia) / resultado.facturacion : null;
    const margenBajo = margen != null && margen < U.margenBajo;

    // Rentabilidad × ocupación: con la agenda llena el problema está en precios y costos; si no, en gastos y comisiones.
    if (resultado && margenBajo) {
      const perdida = margen! < 0;
      const situacion = perdida ? `En el mes, los gastos y las comisiones superan lo cobrado por ${pesos(-resultado.ganancia)}` : `El margen es del ${pct(margen!)}`;
      const reparto = `Sobre ${pesos(resultado.facturacion)} cobrados, ${pesos(resultado.gastos)} son gastos y ${pesos(resultado.comisiones)} comisiones.`;
      acciones.push({
        clave: "rentabilidad",
        prioridad: perdida ? "alta" : "media",
        titulo: agendaLlena ? "Revisá precios y costos" : "Revisá gastos y comisiones",
        texto: agendaLlena
          ? `${situacion} con la agenda al ${usada}%: con esa demanda, conviene mirar primero los precios y los costos. ${reparto}`
          : `${situacion}. ${reparto}`,
        corto: perdida ? `Se gastó ${pesos(-resultado.ganancia)} más de lo cobrado.` : `El margen es del ${pct(margen!)}.`,
        destino: agendaLlena ? "precios" : null,
      });
    }

    // Margen contra los mismos días del mes anterior × qué parte de lo cobrado creció más. Con margen bajo ya se avisó.
    const comp = datos.comparacion;
    if (comp && cobrosCompletos && !margenBajo && comp.actual.facturacion > 0 && comp.anterior.facturacion > 0) {
      const parte = (x: Resultado, k: "ganancia" | "gastos" | "comisiones") => (100 * x[k]) / x.facturacion;
      const antes = parte(comp.anterior, "ganancia");
      const ahora = parte(comp.actual, "ganancia");
      const sube = (k: "gastos" | "comisiones") => parte(comp.actual, k) - parte(comp.anterior, k);
      const causa = sube("comisiones") >= sube("gastos") ? "comisiones" : "gastos";
      const creible = parte(comp.actual, causa) <= U.crecimientoCreible * parte(comp.anterior, causa);
      if (antes - ahora >= U.caidaMargen && creible) {
        acciones.push({
          clave: "margen",
          prioridad: "media",
          titulo: "Cuidá tu margen de ganancia",
          texto: `En los mismos días, el margen pasó del ${pct(antes)} al ${pct(ahora)}. Lo que más pesó fueron ${causa === "comisiones" ? "las comisiones" : "los gastos"}: pasaron del ${pct(parte(comp.anterior, causa))} al ${pct(parte(comp.actual, causa))} de lo cobrado. ${causa === "comisiones" ? "Revisá si hubo días o servicios con una comisión más alta que la habitual." : "Fijate si hay gastos nuevos o pagos que el mes anterior cayeron en otra fecha."}`,
          corto: `Bajó ${pct(antes - ahora).replace("%", "")} puntos, sobre todo por ${causa === "comisiones" ? "las comisiones" : "los gastos"}.`,
          destino: null,
        });
      }
    }

    // Ocupación × clientes que no encontraron lugar. Sumar capacidad solo con la agenda llena.
    if (agendaLlena && sinDisponibilidad >= U.rechazosMinimos) {
      acciones.push({
        clave: "lugar",
        prioridad: "alta",
        titulo: "Te está faltando lugar",
        texto: `La ocupación es del ${usada}% y ${seFueron(sinDisponibilidad)} por falta de disponibilidad. Evaluá sumar horarios o profesionales.`,
        corto: `${seFueron(sinDisponibilidad)} por falta de lugar.`,
        destino: "agenda",
      });
    } else if (usada != null && cobrosCompletos && usada < U.ocupacionBaja && ocupacion && ocupacion.disponible > 0) {
      const horas = (ocupacion.disponible - ocupacion.minutosAtendidos) / 60;
      const partes = [`Quedaron ${mil(horas)} horas sin usar (${100 - usada}% de la capacidad).`];
      const dias = ocupacion.porDia.filter(
        (d) => (ocupacion.diasPorSemana?.[d.dow] ?? 0) >= U.fechasPorDia && (!datos.diasHabituales?.length || datos.diasHabituales.includes(d.dow)),
      );
      if (dias.length >= 2) {
        const flojo = dias.reduce((a, b) => (b.atendida < a.atendida ? b : a));
        const fuerte = dias.reduce((a, b) => (b.atendida > a.atendida ? b : a));
        if (fuerte.atendida - flojo.atendida >= U.diferenciaEntreDias) {
          partes.push(`Los ${plural(DIAS[flojo.dow])} tenés ${flojo.atendida}% de ocupación, contra ${fuerte.atendida}% los ${plural(DIAS[fuerte.dow])}: enfocate en los días más flojos.`);
        }
      }
      // Demanda sin atender repetida en un mismo horario, aunque en el mes sobre lugar.
      const pico = [...(datos.rechazosPorHora ?? [])].sort((a, b) => b.n - a.n)[0];
      if (pico && pico.n >= U.rechazosMinimos) partes.push(`${seFueron(pico.n)} de ${pico.nombre} por falta de lugar: evaluá reforzar ese horario.`);
      else if (sinDisponibilidad >= U.rechazosMinimos) partes.push(`${seFueron(sinDisponibilidad)} porque no había lugar en ese momento: ofreceles otro horario.`);
      partes.push(margenBajo ? "Generá demanda sin descuentos que achiquen más el margen." : "Generá demanda antes de sumar profesionales u horarios.");
      acciones.push({
        clave: "capacidad",
        prioridad: usada < U.ocupacionAlta ? "alta" : usada < U.ocupacionMedia ? "media" : "oportunidad",
        titulo: "Aprovechá tu capacidad disponible",
        texto: partes.join(" "),
        corto: `Tenés un ${100 - usada}% de capacidad sin aprovechar.`,
        destino: "ocupacion",
      });
    }

    // Ventas con producto × stock. Sin productos vendidos o sin stock no se recomienda.
    if (datos.hayStock && ventas && ventas.total >= U.ventasMinimas && ventas.conProducto > 0) {
      const parte = (100 * ventas.conProducto) / ventas.total;
      if (parte < U.productosBajo) {
        acciones.push({
          clave: "productos",
          prioridad: "oportunidad",
          titulo: "Potenciá la venta de productos",
          texto: `Solo ${mil(ventas.conProducto)} de ${mil(ventas.total)} ventas incluyeron productos (${pct(parte)}) y tenés stock. Pedile al equipo que recomiende el producto adecuado a cada cliente.`,
          corto: `Solo el ${pct(parte)} de las ventas incluye productos.`,
          destino: null,
        });
      }
    }

    // Ventas con turno × por orden de llegada: solo si el local ya usa turnos y una parte importante llega sin reservar.
    const con = ventas?.conTurno;
    const sin = ventas?.sinTurno;
    const atenciones = (con?.ventas ?? 0) + (sin?.ventas ?? 0);
    if (con && sin && con.ventas >= U.ventasPorModalidad && sin.ventas >= U.ventasPorModalidad && 100 * sin.ventas >= U.parteSinTurno * atenciones && 100 * con.ventas >= U.parteConTurno * atenciones) {
      const parte = pct((100 * sin.ventas) / atenciones);
      acciones.push({
        clave: "reserva",
        prioridad: "oportunidad",
        titulo: "Incentivá la próxima reserva",
        texto: `${mil(sin.ventas)} de ${mil(atenciones)} atenciones (${parte}) fueron por orden de llegada. Ofreceles dejar reservada la próxima visita, así ya se van con fecha para volver.`,
        corto: `El ${parte} de las atenciones fue sin turno.`,
        destino: "agenda",
      });
    }

    // Rechazos por precio × volumen de ventas: unos pocos casos no son un problema.
    if (ventas && porPrecio >= U.rechazosMinimos && porPrecio / (ventas.total + porPrecio) >= U.partePorPrecio) {
      acciones.push({
        clave: "precios",
        prioridad: "media",
        titulo: "Evaluá tus precios",
        texto: `${seFueron(porPrecio)} por el precio, contra ${mil(ventas.total)} ventas. Simulá el efecto antes de cambiar nada.`,
        corto: `${seFueron(porPrecio)} por el precio.`,
        destino: "precios",
      });
    }
  }

  return acciones.sort((a, b) => ORDEN[a.prioridad] - ORDEN[b.prioridad]).slice(0, U.maximo);
}
