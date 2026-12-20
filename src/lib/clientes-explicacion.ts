import type { ClientGrupo } from "@/components/clientes/grupo-cliente";

// Explicación paso a paso de los grupos de Clientes. Tiene que respetar las reglas de la base (clippr_clientes_grupos_v1):
// la frecuencia sale de las últimas 3 visitas; en riesgo desde 1,5 veces esa frecuencia y perdido desde 2 veces.

type Paso = { clave: ClientGrupo; titulo: string; texto: string; uno: string; varios: string };

/** En el mismo orden en que se ven en la pantalla. */
const PASOS: Paso[] = [
  {
    clave: "semanal",
    titulo: "Semanal",
    texto: "Vuelven cada 10 días o menos. La frecuencia se calcula con sus últimas 3 visitas.",
    uno: "viene",
    varios: "vienen",
  },
  {
    clave: "nuevo",
    titulo: "Nuevos",
    texto: "Vinieron una sola vez, hace menos de 21 días, o tienen reservado su primer turno.",
    uno: "es nuevo",
    varios: "son nuevos",
  },
  {
    clave: "una_visita",
    titulo: "Una visita",
    texto:
      "Vinieron una sola vez y hace entre 21 y 44 días que no vuelven. Es un buen momento para escribirles.",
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
    clave: "dos_meses",
    titulo: "+30 días",
    texto: "Vuelven, pero dejan pasar 31 días o más entre una visita y otra.",
    uno: "viene",
    varios: "vienen",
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

const RITMO: Partial<Record<ClientGrupo, string>> = {
  semanal: "con ese ritmo",
  quincenal: "con ese ritmo",
  tres_semanas: "con ese ritmo",
  mensual: "con ese ritmo",
  dos_meses: "con ese ritmo",
};

/** `registrados` es null mientras carga: los grupos se explican igual, sin ejemplo con números. */
export function pasosClasificacion(registrados: number | null, counts: Record<string, number>) {
  return PASOS.map(({ clave, titulo, texto, uno, varios }) => ({
    clave: clave as string,
    titulo,
    texto,
    ejemplo: ejemploDe(clave, uno, varios, registrados, counts[clave] ?? 0),
  }));
}

function ejemploDe(
  clave: ClientGrupo,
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
