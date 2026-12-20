import {
  DIAS_PARA_VOLVER,
  MINIMO_CASOS,
  horasOcupacion,
  indicadores,
  type Estadisticas,
  type MetricasPropias,
} from "@/lib/estadisticas";

// Explicaciones del ícono de información de Estadísticas, con los números reales del profesional como ejemplo.
// Cada texto tiene que respetar cómo lo calcula el servidor (_est_metricas).

type Paso = { clave: string; titulo: string; texto: string; ejemplo?: string | null };
const n = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;

export function pasosRendimiento(p: MetricasPropias, dias: number | null): Paso[] {
  const ind = indicadores(p);
  const hs = horasOcupacion(p);
  return [
    {
      clave: "turnos",
      titulo: "Turnos atendidos",
      texto: "Todos los turnos que atendiste durante el período.",
      ejemplo: `atendiste ${n(p.turnos, "turno", "turnos")}.`,
    },
    {
      clave: "clientes",
      titulo: "Clientes atendidos",
      texto:
        "Las personas distintas que atendiste. Si alguien vino varias veces, se cuenta una sola vez.",
      ejemplo: `atendiste ${n(p.turnos, "turno", "turnos")} y ${n(p.clientes, "persona distinta", "personas distintas")}.`,
    },
    {
      clave: "jornadas",
      titulo: "Jornadas registradas",
      texto: "Los días en que atendiste a alguien o fichaste tu entrada.",
      ejemplo: dias === null ? null : `trabajaste ${n(dias, "día", "días")}.`,
    },
    {
      clave: "ocupacion",
      titulo: "Ocupación atendida",
      texto:
        "Qué parte de tus horas disponibles pasaste atendiendo, según la duración de cada servicio. Solo cuentan los días ya terminados.",
      ejemplo:
        ind.ocupacionAtendida === null
          ? null
          : `de unas ${hs.disponibles} horas disponibles, atendiste unas ${hs.atendidas}. Eso representa un ${ind.ocupacionAtendida}%.`,
    },
    {
      clave: "cancelaciones",
      titulo: "Cancelaciones",
      texto: "Los turnos del período que se cancelaron, aunque la fecha todavía no haya llegado.",
      ejemplo: `${p.cancelados === 1 ? "se canceló" : "se cancelaron"} ${n(p.cancelados, "turno", "turnos")}.`,
    },
    {
      clave: "inasistencias",
      titulo: "Inasistencias",
      texto: "Los turnos en los que el cliente no se presentó.",
      ejemplo:
        p.no_asistieron === 0
          ? "no tuviste ninguna."
          : `en ${n(p.no_asistieron, "turno", "turnos")} el cliente no se presentó.`,
    },
  ];
}

export function pasosClientes(
  p: MetricasPropias,
  medible: { midenNuevos: boolean; desdeNuevos: string | null },
): Paso[] {
  const ind = indicadores(p);
  const base = p.una + p.dos + p.tres_mas;
  const { midenNuevos, desdeNuevos } = medible;
  return [
    {
      clave: "nuevos",
      titulo: "Clientes nuevos",
      texto: `Vinieron al negocio por primera vez y se atendieron con vos. Si antes se atendieron con otro profesional del negocio, no son nuevos.${
        desdeNuevos
          ? ` Se cuentan desde el ${desdeNuevos}: antes, la sucursal recién empezaba a usar Clippr y no se puede saber quién ya era cliente.`
          : ""
      }`,
      ejemplo:
        !midenNuevos || p.clientes === 0
          ? null
          : `de ${n(p.clientes, "cliente que atendiste", "clientes que atendiste")}, ${p.nuevos} ${
              p.nuevos === 1 ? "vino" : "vinieron"
            } por primera vez.`,
    },
    {
      clave: "recurrentes",
      titulo: "Clientes recurrentes",
      texto:
        "Son los clientes que atendiste durante este período y que ya se habían atendido con vos anteriormente.",
      ejemplo:
        base === 0
          ? null
          : `de ${n(base, "cliente que atendiste", "clientes que atendiste")}, ${ind.recurrentesCantidad} ya ${
              ind.recurrentesCantidad === 1 ? "había" : "habían"
            } venido con vos.${ind.recurrentes === null ? "" : ` Eso representa un ${ind.recurrentes}%.`}`,
    },
    {
      clave: "retencion",
      titulo: "Retención de nuevos",
      texto: `Cuántos de tus clientes nuevos volvieron con vos después de su primera visita. Cada uno se evalúa cuando pasaron ${DIAS_PARA_VOLVER} días.`,
      ejemplo: !midenNuevos || p.nuevos === 0 ? null : ejemploRetencion(p, ind.retencionPropia),
    },
  ];
}

function ejemploRetencion(p: MetricasPropias, pct: number | null): string {
  if (p.evaluables === 0) {
    return `${p.recientes === 1 ? "tu cliente nuevo todavía está" : `tus ${p.recientes} clientes nuevos todavía están`} dentro de los ${DIAS_PARA_VOLVER} días. Por eso dice «En evaluación».`;
  }
  const cumplidos = `${n(p.evaluables, "cliente nuevo ya cumplió", "clientes nuevos ya cumplieron")} los ${DIAS_PARA_VOLVER} días y ${
    p.volvieron_propio === 0 ? "ninguno volvió" : n(p.volvieron_propio, "volvió", "volvieron")
  } con vos.`;
  const cierre =
    pct === null
      ? ` El porcentaje se calcula a partir de ${MINIMO_CASOS}.`
      : ` Eso representa un ${pct}%.`;
  const enPlazo =
    p.recientes > 0
      ? ` Otros ${p.recientes} todavía están en plazo.`.replace(
          "Otros 1 todavía están",
          "Otro todavía está",
        )
      : "";
  return cumplidos + cierre + enPlazo;
}

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export function pasosEvolucion(meses: Estadisticas["evolucion"]): Paso[] {
  const [previo, ultimo] = meses.slice(-2);
  const nombre = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
  return [
    {
      clave: "serie",
      titulo: "Qué dato ver",
      texto: "Tocá acá para cambiar el gráfico: turnos, ocupación, clientes nuevos o retención.",
    },
    {
      clave: "meses",
      titulo: "Mes a mes",
      texto:
        "Tus últimos meses. El mes en curso va más claro porque todavía no terminó. «—» es que faltan datos.",
      ejemplo: ultimo
        ? `en ${nombre(previo.mes)} atendiste ${n(previo.turnos, "turno", "turnos")} y en ${nombre(ultimo.mes)}, ${ultimo.turnos}.`
        : null,
    },
  ];
}

export function pasosEquipo(
  p: MetricasPropias,
  equipo: NonNullable<Estadisticas["equipo"]>,
): Paso[] {
  const ind = indicadores(p);
  return [
    {
      clave: "vos",
      titulo: "Vos",
      texto: "Tus números del período. Se ven en verde cuando superan el promedio del equipo.",
      ejemplo:
        ind.ocupacionAtendida === null ? null : `tu ocupación es del ${ind.ocupacionAtendida}%.`,
    },
    {
      clave: "equipo",
      titulo: "Equipo",
      texto:
        "El promedio de los profesionales de tu sucursal que atendieron en el período, incluyéndote. No se muestran nombres.",
      ejemplo:
        equipo.ocupacion === null
          ? null
          : `entre ${equipo.profesionales} profesionales, la ocupación promedio es del ${equipo.ocupacion}%.`,
    },
  ];
}
