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
  /** Qué está pasando, con el número que lo respalda. */
  dato: string;
  /** Qué hacer, en una frase. */
  consejo: string;
  /** El dato en una línea, para el resumen de Análisis. */
  corto: string;
  /** Pantalla a la que lleva. */
  destino: "ocupacion" | "clientes" | "precios" | "agenda" | "gastos" | "comisiones" | "productos";
};

export type VentasDelMes = {
  total: number;
  conProducto: number;
  /** Ventas de solo servicios y ventas que sumaron algún producto al servicio. */
  soloServicios?: { ventas: number; ticket: number };
  conProductos?: { ventas: number; ticket: number };
  conTurno: { ventas: number; ticket: number };
  sinTurno: { ventas: number; ticket: number };
};

/** `ocasionales`: la parte de los gastos cargada como «Ocasional» (una compra o un arreglo que no se repite). */
export type Resultado = { facturacion: number; ganancia: number; gastos: number; comisiones: number; ocasionales?: number };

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
  /** Ventas de cada tipo para comparar su ticket (la misma cantidad desde la que Ticket deja de decir «Datos limitados»). */
  ventasParaTicket: 10,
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
/** Sin los gastos ocasionales, para no alarmar por una compra única. Si son la mayoría, están mal clasificados: cuentan. */
function habitual(x: Resultado): Resultado {
  const extra = x.ocasionales ?? 0;
  return extra > 0 && extra <= x.gastos / 2 ? { ...x, gastos: x.gastos - extra, ganancia: x.ganancia + extra } : x;
}
const plural = (dia: string) => (dia.endsWith("o") ? `${dia}s` : dia);

/**
 * Motor de reglas del Diagnóstico: cada recomendación cruza al menos dos datos de la sucursal, exige una cantidad mínima
 * y muestra los números que la justifican. Sin evidencia no hay recomendación, y ninguna contradice a otra.
 */
export function accionesRecomendadas(datos: DatosRecomendacion): Accion[] {
  const U = UMBRALES;
  const { ocupacion, nuevos, ventas, resultado, sinDisponibilidad, porPrecio } = datos;
  // Para ordenar dentro de cada prioridad: primero la plata que ya se perdió en el mes; después lo que se podría ganar,
  // según cuánta plata mueve y cuántos casos lo respaldan (`certeza`, de 0 a 1). No se muestra: es una referencia.
  const acciones: Array<Accion & { perdido: boolean; impacto: number }> = [];
  const ticket = resultado && ventas && ventas.total > 0 ? resultado.facturacion / ventas.total : 0;
  const certeza = (casos: number, suficientes: number) => Math.min(1, casos / suficientes);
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
        titulo: "Fidelizá a tus nuevos clientes",
        dato: `${mil(noVolvieron)} de ${mil(nuevos.elegibles)} clientes nuevos no volvieron dentro de los primeros 45 días.`,
        consejo: "Contactá a quienes todavía no regresaron e invitalos a volver.",
        corto: `${mil(noVolvieron)} no volvieron dentro de los primeros 45 días.`,
        destino: "clientes",
        perdido: false,
        impacto: noVolvieron * ticket * certeza(nuevos.elegibles, U.nuevosParaAlta),
      });
    }
  }

  // Todo lo demás mira el mes: con pocos días trabajados todavía no se concluye nada.
  const conHistoria = (ocupacion?.diasTrabajados ?? 0) >= U.diasMinimos;
  if (conHistoria) {
    const margen = datos.margenRepresentativo && cobrosCompletos && resultado && resultado.facturacion > 0 ? (100 * resultado.ganancia) / resultado.facturacion : null;
    // Si el margen es bajo solo por un gasto ocasional, no es un problema del negocio.
    const normal = resultado ? habitual(resultado) : null;
    const margenBajo = margen != null && margen < U.margenBajo && (100 * normal!.ganancia) / normal!.facturacion < U.margenBajo;

    // Rentabilidad × ocupación: con la agenda llena el problema está en precios y costos; si no, en gastos y comisiones.
    if (resultado && margenBajo) {
      const perdida = margen! < 0;
      const masComisiones = resultado.comisiones > resultado.gastos;
      acciones.push({
        clave: "rentabilidad",
        prioridad: perdida ? "alta" : "media",
        titulo: agendaLlena ? "Revisá precios y costos" : "Revisá gastos y comisiones",
        dato: perdida
          ? `Los gastos y las comisiones superan lo cobrado por ${pesos(-resultado.ganancia)}.`
          : `De cada $100 cobrados te quedan ${pesos(margen!)}.`,
        consejo: agendaLlena
          ? `Tu agenda está al ${usada}%: probá primero con los precios.`
          : `Lo que más pesa son ${masComisiones ? "las comisiones" : "los gastos"}: empezá por ahí.`,
        corto: perdida ? `Se gastó ${pesos(-resultado.ganancia)} más de lo cobrado.` : `El margen es del ${pct(margen!)}.`,
        destino: agendaLlena ? "precios" : masComisiones ? "comisiones" : "gastos",
        perdido: true,
        impacto: ((U.margenBajo - margen!) / 100) * resultado.facturacion,
      });
    }

    // Margen contra los mismos días del mes anterior × qué parte de lo cobrado creció más. Con margen bajo ya se avisó.
    const comp = datos.comparacion;
    if (comp && cobrosCompletos && !margenBajo && comp.actual.facturacion > 0 && comp.anterior.facturacion > 0) {
      const parte = (x: Resultado, k: "ganancia" | "gastos" | "comisiones") => (100 * x[k]) / x.facturacion;
      const antes = parte(comp.anterior, "ganancia");
      const ahora = parte(comp.actual, "ganancia");
      // La causa y la decisión de avisar salen de los gastos habituales; los números, del total que se ve en Análisis.
      const [actual, anterior] = [habitual(comp.actual), habitual(comp.anterior)];
      const sube = (k: "gastos" | "comisiones") => parte(actual, k) - parte(anterior, k);
      const causa = sube("comisiones") >= sube("gastos") ? "comisiones" : "gastos";
      const creible = parte(actual, causa) <= U.crecimientoCreible * parte(anterior, causa);
      const caidaHabitual = parte(anterior, "ganancia") - parte(actual, "ganancia");
      if (antes - ahora >= U.caidaMargen && caidaHabitual >= U.caidaMargen && creible) {
        const cual = causa === "comisiones" ? "las comisiones" : "los gastos";
        // Si no subieron en pesos, no se dice que aumentaron: pesan más porque se cobró menos.
        const aumento = actual[causa] > anterior[causa];
        acciones.push({
          clave: "margen",
          prioridad: "media",
          titulo: "Mejorá tu rentabilidad",
          dato: `Tu margen bajó del ${pct(antes)} al ${pct(ahora)}, ${aumento ? `principalmente por el aumento de ${cual}` : `porque se cobró menos y ${cual} pesan más`}.`,
          consejo:
            causa === "comisiones"
              ? "Revisá si hubo días o servicios con una comisión más alta que la habitual."
              : aumento
                ? "Revisá qué gastos aumentaron y si fueron excepcionales."
                : "Revisá qué gastos podés ajustar a lo que estás cobrando.",
          corto: `Bajó ${pct(antes - ahora).replace("%", "")} puntos, sobre todo por ${cual}.`,
          destino: causa,
          perdido: true,
          impacto: ((antes - ahora) / 100) * comp.actual.facturacion,
        });
      }
    }

    // Ocupación × clientes que no encontraron lugar. Sumar capacidad solo con la agenda llena.
    if (agendaLlena && sinDisponibilidad >= U.rechazosMinimos) {
      acciones.push({
        clave: "lugar",
        prioridad: "alta",
        titulo: "Te está faltando lugar",
        dato: `Tu agenda está al ${usada}% y ${seFueron(sinDisponibilidad)} por falta de lugar.`,
        consejo: "Evaluá sumar horarios o profesionales.",
        corto: `${seFueron(sinDisponibilidad)} por falta de lugar.`,
        destino: "agenda",
        perdido: false,
        impacto: sinDisponibilidad * ticket,
      });
    } else if (usada != null && cobrosCompletos && usada < U.ocupacionBaja && ocupacion && ocupacion.disponible > 0) {
      // Un solo consejo: el dato más concreto que haya.
      const sinDescuentos = margenBajo ? ", sin descuentos que achiquen tu margen" : "";
      let consejo = `Incentivá las reservas en los días y horarios con menor demanda${sinDescuentos}.`;
      const dias = ocupacion.porDia.filter(
        (d) => (ocupacion.diasPorSemana?.[d.dow] ?? 0) >= U.fechasPorDia && (!datos.diasHabituales?.length || datos.diasHabituales.includes(d.dow)),
      );
      if (dias.length >= 2) {
        const flojo = dias.reduce((a, b) => (b.atendida < a.atendida ? b : a));
        const fuerte = dias.reduce((a, b) => (b.atendida > a.atendida ? b : a));
        if (fuerte.atendida - flojo.atendida >= U.diferenciaEntreDias) {
          consejo = `Incentivá las reservas de los ${plural(DIAS[flojo.dow])}, tu día más flojo (${flojo.atendida}% de ocupación)${sinDescuentos}.`;
        }
      }
      // Demanda sin atender repetida en un mismo horario, aunque en el mes sobre lugar.
      const pico = [...(datos.rechazosPorHora ?? [])].sort((a, b) => b.n - a.n)[0];
      if (pico && pico.n >= U.rechazosMinimos) consejo = `${seFueron(pico.n)} de ${pico.nombre} por falta de lugar: reforzá ese horario.`;
      else if (sinDisponibilidad >= U.rechazosMinimos) consejo = `${seFueron(sinDisponibilidad)} por falta de lugar en ese momento: ofrecé otro horario.`;
      acciones.push({
        clave: "capacidad",
        prioridad: usada < U.ocupacionAlta ? "alta" : usada < U.ocupacionMedia ? "media" : "oportunidad",
        titulo: "Aumentá tu ocupación",
        dato: `Tenés un ${100 - usada}% de capacidad sin aprovechar.`,
        consejo,
        corto: `Tenés un ${100 - usada}% de capacidad sin aprovechar.`,
        destino: "ocupacion",
        perdido: false,
        // Lo que entraría si la agenda llegara a la ocupación que ya no se considera baja (como mucho, duplicar lo cobrado).
        impacto: (resultado?.facturacion ?? 0) * Math.min(1, (U.ocupacionBaja - usada) / Math.max(usada, 1)),
      });
    }

    // Ventas con producto × stock. Sin productos vendidos o sin stock no se recomienda.
    if (datos.hayStock && ventas && ventas.total >= U.ventasMinimas && ventas.conProducto > 0) {
      const parte = (100 * ventas.conProducto) / ventas.total;
      if (parte < U.productosBajo) {
        // Cuánto más promedia una venta con servicio y producto. Con pocas ventas de alguno de los dos, no se dice.
        const [solo, mas] = [ventas.soloServicios, ventas.conProductos];
        const comparable = !!solo && !!mas && Math.min(solo.ventas, mas.ventas) >= U.ventasParaTicket;
        const suma = comparable ? Math.max(0, mas.ticket - solo.ticket) : null;
        acciones.push({
          clave: "productos",
          prioridad: "oportunidad",
          titulo: "Vendé más productos",
          dato: `Solo el ${pct(parte)} de tus ventas incluye productos y tenés stock disponible.${suma ? ` Las que suman uno al servicio promedian un ${pct((100 * suma) / solo!.ticket)} más.` : ""}`,
          consejo: "Recomendá productos según las necesidades de cada cliente.",
          corto: `Solo el ${pct(parte)} de las ventas incluye productos.`,
          destino: "productos",
          perdido: false,
          impacto: ((U.productosBajo - parte) / 100) * ventas.total * (suma ?? ticket) * certeza(ventas.total, 10 * U.ventasMinimas),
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
        dato: `El ${parte} de las atenciones fueron sin turno previo.`,
        consejo: "Ofrecé reservar la próxima visita antes de que el cliente se vaya.",
        corto: `El ${parte} de las atenciones fue sin turno.`,
        destino: "agenda",
        perdido: false,
        // Orientativo: que una de cada diez de esas atenciones vuelva una vez más.
        impacto: 0.1 * sin.ventas * ticket,
      });
    }

    // Rechazos por precio × volumen de ventas: unos pocos casos no son un problema.
    if (ventas && porPrecio >= U.rechazosMinimos && porPrecio / (ventas.total + porPrecio) >= U.partePorPrecio) {
      acciones.push({
        clave: "precios",
        prioridad: "media",
        titulo: "Evaluá tus precios",
        dato: `${seFueron(porPrecio)} por el precio.`,
        consejo: "Simulá el efecto de un cambio antes de tocar los precios.",
        corto: `${seFueron(porPrecio)} por el precio.`,
        destino: "precios",
        perdido: false,
        impacto: porPrecio * ticket,
      });
    }
  }

  return acciones
    .sort((a, b) => ORDEN[a.prioridad] - ORDEN[b.prioridad] || Number(b.perdido) - Number(a.perdido) || b.impacto - a.impacto)
    .slice(0, U.maximo)
    .map(({ perdido: _perdido, impacto: _impacto, ...a }) => a);
}
