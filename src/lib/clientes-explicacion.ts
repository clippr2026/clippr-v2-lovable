import type { ListaClientes, RegresoNuevos } from "@/components/clientes/grupo-cliente";

// Explicación paso a paso de los grupos de Clientes. Tiene que respetar las reglas de la base (clippr_clientes_grupos_v1):
// la frecuencia sale de las últimas 3 visitas; en riesgo desde 1,5 veces esa frecuencia y perdido desde 2 veces.

/** «Nuevos que volvieron» mira este tramo, de hoy para atrás (clippr_clientes_regreso_v1). */
const DIAS_REGRESO = 90;
/** Los que vinieron por primera vez en estos últimos días y no volvieron todavía no cuentan; si vuelven, suman. */
const DIAS_RECIENTES = 21;

type Paso = { clave: ListaClientes; titulo: string; texto: string; uno: string; varios: string };

/** En el mismo orden en que se ven en la pantalla. */
const PASOS: Paso[] = [
  {
    clave: "nuevo",
    titulo: "Nuevos",
    texto: "Vinieron una sola vez, hace menos de 30 días, o tienen reservado su primer turno.",
    uno: "es nuevo",
    varios: "son nuevos",
  },
  {
    clave: "una_visita",
    titulo: "Una visita",
    texto:
      "Vinieron una sola vez y hace entre 30 y 44 días que no vuelven. Es un buen momento para escribirles.",
    uno: "está en esa situación",
    varios: "están en esa situación",
  },
  {
    clave: "sin_visitas",
    titulo: "Sin visitas",
    texto: "Están registrados, pero todavía no vinieron ni tienen un turno reservado.",
    uno: "no vino ni tiene turno",
    varios: "no vinieron ni tienen turno",
  },
  {
    clave: "semanal",
    titulo: "Semanal",
    texto: "Vuelven cada 10 días o menos. La frecuencia se calcula con sus últimas 3 visitas.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "quincenal",
    titulo: "2 semanas",
    texto: "Vuelven cada 11 a 17 días.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "tres_semanas",
    titulo: "3 semanas",
    texto: "Vuelven cada 18 a 24 días.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "mensual",
    titulo: "Mensual",
    texto: "Vuelven cada 25 a 30 días.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "mas_un_mes",
    titulo: "+1 mes",
    texto: "Vuelven cada 31 a 60 días.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "dos_meses",
    titulo: "+2 meses",
    texto: "Vuelven, pero dejan pasar 61 días o más entre una visita y otra.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "fidelizados",
    titulo: "Total fidelizados",
    texto: "Es la suma de Semanal, 2 semanas, 3 semanas, Mensual, +1 mes y +2 meses. No incluye a los que están en riesgo ni a los perdidos.",
    uno: "está fidelizado",
    varios: "están fidelizados",
  },
  {
    clave: "en_riesgo",
    titulo: "Clientes en riesgo",
    texto:
      "Están tardando más de lo habitual en volver y no tienen turno reservado. Tocá la tarjeta para ver quiénes son y contactarlos.",
    uno: "",
    varios: "",
  },
  {
    clave: "perdido",
    titulo: "Clientes perdidos",
    texto:
      "Pasó el doble de su tiempo habitual, o vinieron una sola vez hace 45 días o más. Si reservan un turno, salen de este grupo.",
    uno: "",
    varios: "",
  },
];

const RITMO: Partial<Record<ListaClientes, string>> = {
  semanal: "con ese ritmo",
  quincenal: "con ese ritmo",
  tres_semanas: "con ese ritmo",
  mensual: "con ese ritmo",
  mas_un_mes: "con ese ritmo",
  dos_meses: "con ese ritmo",
};

/** `registrados` es null mientras carga: los grupos se explican igual, sin ejemplo con números. */
export function pasosClasificacion(registrados: number | null, counts: Record<string, number>, regreso?: RegresoNuevos | null) {
  const pasos = PASOS.map(({ clave, titulo, texto, uno, varios }) => ({
    clave: clave as string,
    titulo,
    texto,
    ejemplo: ejemploDe(clave, uno, varios, registrados, counts[clave] ?? 0),
  }));
  const pasoRegreso = {
    clave: "regreso",
    titulo: "Nuevos que volvieron",
    texto:
      `De los clientes que vinieron por primera vez en los últimos ${DIAS_REGRESO} días, cuántos ya volvieron. El que vuelve suma en el momento. Los que vinieron por primera vez en los últimos ${DIAS_RECIENTES} días y no volvieron todavía no cuentan, porque están a tiempo. No se cuentan los primeros 60 días de uso de Clippr en la sucursal, porque ahí no se sabe quién ya era cliente.`,
    ejemplo: regreso?.evaluables
      ? `${regreso.volvieron.toLocaleString("es-AR")} de ${regreso.evaluables.toLocaleString("es-AR")} ${regreso.volvieron === 1 ? "volvió" : "volvieron"}.`
      : null,
  };
  // En el orden de la pantalla: después de las frecuencias y antes de los que están en riesgo.
  const i = pasos.findIndex((p) => p.clave === "en_riesgo");
  return [...pasos.slice(0, i), pasoRegreso, ...pasos.slice(i)];
}

/** Lo que muestra la tarjeta «Nuevos que volvieron». Con menos de 5 casos un porcentaje no dice nada. */
export function textoRegreso(r: RegresoNuevos, hoy: string): { valor: string; detalle: string } {
  const n = (v: number) => v.toLocaleString("es-AR");
  const [a, m, d] = (r.desde ?? "").split("-");
  if (r.desde && r.desde > hoy) return { valor: "—", detalle: `Se empieza a medir el ${d}/${m}/${a}` };
  const recientes = r.en_plazo > 0 ? ` · ${n(r.en_plazo)} de los últimos ${DIAS_RECIENTES} días todavía no ${r.en_plazo === 1 ? "cuenta" : "cuentan"}` : "";
  if (r.evaluables < 5) return { valor: "—", detalle: "Todavía hay pocos clientes nuevos para medir" };
  return { valor: `${Math.round((r.volvieron / r.evaluables) * 100)}%`, detalle: `${n(r.volvieron)} de ${n(r.evaluables)} nuevos en ${DIAS_REGRESO} días${recientes}` };
}

function ejemploDe(
  clave: ListaClientes,
  uno: string,
  varios: string,
  registrados: number | null,
  cantidad: number,
): string | null {
  if (clave === "en_riesgo")
    return "si alguien viene cada 20 días, pasa a estar en riesgo cuando lleva 30 sin venir.";
  if (clave === "perdido")
    return "si alguien viene cada 20 días, se considera perdido cuando lleva 40 sin venir.";
  if (!registrados || !cantidad) return null;
  const total = `${registrados.toLocaleString("es-AR")} ${registrados === 1 ? "cliente registrado" : "clientes registrados"}`;
  const ritmo = RITMO[clave] ? ` ${RITMO[clave]}` : "";
  return `de ${total}, ${cantidad.toLocaleString("es-AR")} ${cantidad === 1 ? uno : varios}${ritmo}.`;
}
