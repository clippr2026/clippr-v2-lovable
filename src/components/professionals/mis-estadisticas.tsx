import * as React from "react";
import { CalendarDays, ChevronDown, Info, Loader2 } from "lucide-react";
import { SelectClippr } from "@/components/ui/select-clippr";
import { DateClippr } from "@/components/ui/date-clippr";
import { cn } from "@/lib/utils";
import { isAdminGeneralBarber } from "@/lib/fichaje-cobro-gate";
import {
  DIAS_PARA_VOLVER,
  MINIMO_CASOS,
  PERIODOS,
  cargarEstadisticas,
  evolucionConDatos,
  horasOcupacion,
  indicadores,
  mesEnCurso,
  ocupacionMes,
  porcentaje,
  rangoDePeriodo,
  textoDelRango,
  type Estadisticas,
  type Periodo,
} from "@/lib/estadisticas";

// Mi Panel → Estadísticas: solo datos reales del profesional y el promedio de su sucursal.
// Sin recomendaciones ni análisis. Colores con clases cj-* (se adaptan a modo claro y oscuro).

const SIN_DATOS = "Sin datos suficientes";
const MESES_LARGOS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const VIOLETA = "#8b5cf6";
const VERDE = "#10b981";
const PISTA = "rgba(140,140,160,0.18)";

/** Explicación del ⓘ: cada concepto con su título y una descripción breve; la nota va al final. */
type InfoTarjeta = { conceptos: Array<[string, string]>; nota?: string };

function Tarjeta({
  titulo,
  info,
  children,
  className,
}: {
  titulo: string;
  info?: InfoTarjeta;
  children: React.ReactNode;
  className?: string;
}) {
  const [abierta, setAbierta] = React.useState(false);
  return (
    <section className={cn("cj-tarjeta space-y-3 rounded-2xl! p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="cj-texto text-lg font-bold">{titulo}</h3>
        {info ? (
          <button
            type="button"
            onClick={() => setAbierta((v) => !v)}
            aria-label={`Qué significa: ${titulo}`}
            aria-expanded={abierta}
            className="cj-suave -mr-1.5 grid size-8 place-items-center rounded-full"
          >
            <Info className="size-4" />
          </button>
        ) : null}
      </div>
      {abierta && info ? (
        <div className="rounded-xl px-3 py-1 ring-1 ring-current/10">
          <div className="cj-linea divide-y divide-current/10">
            {info.conceptos.map(([t, d]) => (
              <div key={t} className="py-2">
                <div className="cj-texto text-[13px] font-semibold">{t}</div>
                <div className="cj-suave mt-0.5 text-[13px] leading-snug">{d}</div>
              </div>
            ))}
            {info.nota ? (
              <div className="cj-suave flex gap-2 py-2 text-[13px] leading-snug">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                <span>{info.nota}</span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}

function Barra({
  valor,
  color,
  alto = "h-1.5",
}: {
  valor: number | null;
  color: string;
  alto?: string;
}) {
  return (
    <div className={cn("w-full overflow-hidden rounded-full", alto)} style={{ background: PISTA }}>
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.min(100, valor ?? 0)}%`, background: color }}
      />
    </div>
  );
}

/** Cuadros de números, de a dos por fila: el valor grande y el nombre debajo. */
function Mosaicos({
  items,
}: {
  items: Array<{ valor: React.ReactNode; texto: string; tono: string; fondo?: string }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(({ valor, texto, tono, fondo }) => (
        <div key={texto} className={cn("est-cuadro min-w-0 rounded-xl px-3.5 py-3", fondo)}>
          <div className={cn("text-[1.75rem] font-bold leading-none tabular-nums", tono)}>
            {valor}
          </div>
          <div className="cj-suave mt-1.5 text-[13px] leading-tight">{texto}</div>
        </div>
      ))}
    </div>
  );
}

/** Fila «dato · valor» para listas simples. */
function Fila({
  texto,
  valor,
  tono = "cj-texto",
}: {
  texto: string;
  valor: React.ReactNode;
  tono?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="cj-suave min-w-0 text-sm">{texto}</span>
      <span className={cn("shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums", tono)}>
        {valor}
      </span>
    </div>
  );
}

type DatoComparado = {
  titulo: string;
  propio: number | null;
  equipo: number | null;
  menosEsMejor?: boolean;
};

/** «Vos» y «Equipo» en columnas. En verde cuando el número propio es mejor; lo que no tiene datos va en una sola línea. */
function Comparacion({ datos }: { datos: DatoComparado[] }) {
  const conDatos = datos.filter((d) => d.propio !== null);
  const sinDatos = datos.filter((d) => d.propio === null).map((d) => d.titulo);
  return (
    <div>
      {conDatos.length > 0 ? (
        <table className="w-full">
          <thead>
            <tr className="text-[13px]">
              <th className="text-left font-medium" aria-label="Indicador" />
              <th className="cj-violeta w-16 pb-1.5 text-right font-semibold">Vos</th>
              <th className="cj-suave w-18 pb-1.5 text-right font-medium">Equipo</th>
            </tr>
          </thead>
          <tbody>
            {conDatos.map(({ titulo, propio, equipo, menosEsMejor }) => {
              const mejor = equipo !== null && (menosEsMejor ? propio! < equipo : propio! > equipo);
              return (
                <tr key={titulo} className="cj-linea border-t border-current/10">
                  <th scope="row" className="cj-texto py-2.5 pr-2 text-left text-sm font-medium">
                    {titulo}
                  </th>
                  <td
                    className={cn(
                      "whitespace-nowrap py-2.5 text-right text-base font-bold tabular-nums",
                      mejor ? "cj-verde" : "cj-texto",
                    )}
                  >
                    {propio}%
                  </td>
                  <td className="cj-suave whitespace-nowrap py-2.5 text-right text-base tabular-nums">
                    {equipo === null ? "—" : `${equipo}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      {sinDatos.length > 0 ? (
        <p className="cj-suave pt-1.5 text-[13px]">{sinDatos.join(", ")}: sin datos suficientes.</p>
      ) : null}
    </div>
  );
}

/** Frecuencia de visitas: barra dividida en tres tonos y la cantidad de clientes de cada grupo. */
function Frecuencia({ una, dos, tres }: { una: number; dos: number; tres: number }) {
  const total = una + dos + tres;
  const grupos = [
    { texto: "Una visita", n: una, color: "#c4b5fd" },
    { texto: "Dos visitas", n: dos, color: VIOLETA },
    { texto: "Tres visitas o más", n: tres, color: "#6d28d9" },
  ];
  return (
    <div className="space-y-1.5">
      <p className="cj-suave text-[13px]">Visitas totales con vos, desde siempre</p>
      {total > 0 ? (
        <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full">
          {grupos
            .filter((g) => g.n > 0)
            .map((g) => (
              <div
                key={g.texto}
                className="h-full rounded-full"
                style={{ width: `${(100 * g.n) / total}%`, background: g.color }}
              />
            ))}
        </div>
      ) : null}
      <div>
        {grupos.map((g) => (
          <div key={g.texto} className="flex items-center justify-between gap-3 py-1">
            <span className="cj-suave flex min-w-0 items-center gap-2 text-sm">
              <span className="size-2 shrink-0 rounded-full" style={{ background: g.color }} />
              {g.texto}
            </span>
            <span className="cj-texto text-sm font-semibold tabular-nums">{g.n}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type Serie = "atendidos" | "ocupacion" | "nuevos" | "retencion";
const SERIES: Array<{ id: Serie; label: string; sufijo: string }> = [
  { id: "atendidos", label: "Turnos atendidos", sufijo: "" },
  { id: "ocupacion", label: "Ocupación atendida", sufijo: "%" },
  { id: "nuevos", label: "Clientes nuevos", sufijo: "" },
  { id: "retencion", label: "Retención de clientes nuevos", sufijo: "%" },
];

function Evolucion({ meses }: { meses: Estadisticas["evolucion"] }) {
  const [serie, setSerie] = React.useState<Serie>("atendidos");
  const conf = SERIES.find((s) => s.id === serie)!;
  const puntos = meses.map((m) => ({
    mes: m.mes,
    enCurso: mesEnCurso(m.mes),
    valor:
      serie === "atendidos"
        ? m.turnos
        : serie === "nuevos"
          ? m.nuevos
          : serie === "ocupacion"
            ? ocupacionMes(m)
            : porcentaje(m.volvieron_propio, m.evaluables),
  }));
  const max = Math.max(1, ...puntos.map((p) => p.valor ?? 0));
  const enCurso = puntos.find((p) => p.enCurso);
  return (
    <div className="space-y-3">
      <SelectClippr
        opciones={SERIES}
        valor={serie}
        onChange={(id) => setSerie(id as Serie)}
        ariaLabel="Qué ver en la evolución"
        className="-mt-2"
        botonClassName="est-serie min-h-9 w-auto! justify-start!"
      />
      <div className="flex items-end gap-2">
        {puntos.map((p) => (
          <div key={p.mes} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="cj-texto text-sm font-bold tabular-nums">
              {p.valor === null ? "—" : `${p.valor}${conf.sufijo}`}
            </span>
            <div
              className="w-full max-w-12 rounded-lg"
              style={{
                height: `${p.valor === null ? 3 : Math.max(3, (p.valor / max) * 88)}px`,
                background: p.valor === null ? PISTA : p.enCurso ? "#c4b5fd" : VIOLETA,
              }}
            />
            <span className="cj-suave text-xs leading-tight">
              {MESES[Number(p.mes.slice(5, 7)) - 1]}
            </span>
          </div>
        ))}
      </div>
      {enCurso ? (
        <p className="cj-suave text-center text-[13px]">
          {MESES_LARGOS[Number(enCurso.mes.slice(5, 7)) - 1]} en curso
        </p>
      ) : null}
    </div>
  );
}

/** Mi Panel → Estadísticas: números personales del profesional y el promedio de su sucursal. Solo muestra datos. */
export function MisEstadisticas({
  empId,
  businessId,
}: {
  empId: string | null;
  businessId?: string | null;
}) {
  // Dueño, administrador general o socio: no fichan su jornada, así que no se muestran «sin fichaje» ni la puntualidad.
  const [noFicha, setNoFicha] = React.useState(false);
  React.useEffect(() => {
    if (!empId || !businessId) return;
    let vigente = true;
    isAdminGeneralBarber(businessId, empId)
      .then((v) => vigente && setNoFicha(v))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [empId, businessId]);
  const hoy = React.useMemo(() => new Date(), []);
  const [periodo, setPeriodo] = React.useState<Periodo>("este_mes");
  const inicial = rangoDePeriodo("este_mes", hoy);
  const [desdeP, setDesdeP] = React.useState(inicial.desde);
  const [hastaP, setHastaP] = React.useState(inicial.hasta);
  const rango =
    periodo === "personalizado" ? { desde: desdeP, hasta: hastaP } : rangoDePeriodo(periodo, hoy);
  const [datos, setDatos] = React.useState<Estadisticas | null>(null);
  const [cargando, setCargando] = React.useState(false);
  const [masDatos, setMasDatos] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!empId || !rango.desde || !rango.hasta || rango.hasta < rango.desde) return;
    let vigente = true;
    setCargando(true);
    setError(null);
    cargarEstadisticas(empId, rango.desde, rango.hasta)
      .then((d) => vigente && setDatos(d))
      .catch(
        (e: Error) =>
          vigente &&
          setError(
            e.message.includes("sin_acceso")
              ? "No tenés acceso a estas estadísticas."
              : "No se pudieron cargar las estadísticas.",
          ),
      )
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [empId, rango.desde, rango.hasta]);

  if (!empId)
    return (
      <p className="cj-suave px-1 text-base">Las estadísticas son para quien atiende clientes.</p>
    );

  const p = datos?.propio;
  const iguales = p ? p.volvieron_negocio === p.volvieron_propio : false;
  const ind = p ? indicadores(p) : null;
  const hs = p ? horasOcupacion(p) : null;
  const conOcupacion = Boolean(p && p.min_disponible > 0);
  const evolucion = evolucionConDatos(datos?.evolucion ?? []);
  const a = datos?.asistencia ?? null;
  const jornadasTrabajadas = a?.jornadas_trabajadas ?? null;
  const ficha = a ? (a.fichaje ?? a.jornadas !== undefined) : false;
  const jornadasFichadas = a?.jornadas_fichadas ?? a?.jornadas ?? 0;

  return (
    <div className="est-panel space-y-3 pb-6">
      <div className="space-y-2">
        <SelectClippr
          opciones={PERIODOS}
          valor={periodo}
          onChange={(id) => setPeriodo(id as Periodo)}
          ariaLabel="Período"
          icono={<CalendarDays className="cj-violeta h-5 w-5" />}
        />
        {periodo === "personalizado" ? (
          <div className="grid grid-cols-2 gap-2">
            <DateClippr value={desdeP} onChange={setDesdeP} max={hastaP} placeholder="Desde" />
            <DateClippr value={hastaP} onChange={setHastaP} placeholder="Hasta" />
          </div>
        ) : null}
        {rango.desde && rango.hasta && rango.desde <= rango.hasta ? (
          <p className="cj-suave px-1 text-[13px]">
            {textoDelRango(rango.desde, rango.hasta, hoy)}
          </p>
        ) : null}
        {periodo === "personalizado" && hastaP < desdeP ? (
          <p className="cj-rojo px-1 text-sm">
            La fecha «hasta» tiene que ser posterior a «desde».
          </p>
        ) : null}
      </div>

      {error ? <p className="cj-tarjeta cj-rojo rounded-2xl! px-4 py-3 text-sm">{error}</p> : null}
      {cargando && !datos ? (
        <div className="grid place-items-center py-16">
          <Loader2 className="cj-suave h-6 w-6 animate-spin" />
        </div>
      ) : null}

      {p && ind ? (
        <div className={cn("space-y-3 transition-opacity", cargando && "opacity-60")}>
          <Tarjeta
            titulo="Mi rendimiento"
            info={{
              conceptos: [
                ["Turnos atendidos", "Cantidad de turnos que atendiste durante el período."],
                [
                  "Clientes atendidos",
                  "Cantidad de personas que atendiste durante el período. Si un cliente vino varias veces, se cuenta una sola vez.",
                ],
                [
                  "Ocupación atendida",
                  "Duración de los servicios que cobraste sobre tus horas disponibles, incluidos los que atendiste sin reserva.",
                ],
                ["Horas sin atender", "Horas disponibles en las que no atendiste a nadie."],
                [
                  "Ocupación agendada",
                  "Tiempo reservado en tu agenda sobre tus horas disponibles. Los turnos cancelados liberan el horario.",
                ],
                ["Cancelados", "Turnos que fueron cancelados."],
                ["No asistieron", "Turnos en los que el cliente no se presentó."],
              ],
              nota: "La ocupación solo cuenta las jornadas ya terminadas en las que trabajaste, con un tope de 100% por día.",
            }}
          >
            <Mosaicos
              items={[
                { valor: p.turnos, texto: "Turnos atendidos", tono: "cj-verde" },
                { valor: p.clientes, texto: "Clientes atendidos", tono: "cj-violeta" },
                {
                  valor: conOcupacion ? `${ind.ocupacionAtendida}%` : "—",
                  texto: "Ocupación atendida",
                  tono: conOcupacion ? "cj-verde" : "cj-suave",
                },
                {
                  valor: conOcupacion ? `${hs!.sinAtender} h` : "—",
                  texto: "Horas sin atender",
                  tono: conOcupacion ? "cj-amarillo" : "cj-suave",
                },
              ]}
            />
            <Fila
              texto="Ocupación agendada"
              valor={conOcupacion ? `${ind.ocupacionAgendada}%` : SIN_DATOS}
            />
            <div className="cj-linea flex items-center justify-between gap-3 border-t border-current/10 pt-3 text-[15px] font-semibold">
              <span className="cj-amarillo">
                {p.cancelados} {p.cancelados === 1 ? "cancelado" : "cancelados"}
              </span>
              <span className="cj-rojo">
                {p.no_asistieron} {p.no_asistieron === 1 ? "no asistió" : "no asistieron"}
              </span>
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Mis clientes"
            info={{
              conceptos: [
                [
                  "Clientes nuevos",
                  "Personas que visitaron el negocio por primera vez y se atendieron con vos.",
                ],
                [
                  "Clientes recurrentes",
                  "Personas que atendiste en el período y que ya se atendieron con vos dos veces o más, incluyendo la visita actual.",
                ],
                [
                  "Ni nuevos ni recurrentes",
                  "Quienes ya eran clientes del negocio con otro profesional y se atendieron con vos por primera vez. Suman en «Clientes atendidos».",
                ],
                [
                  "Plazo de evaluación",
                  `Un cliente nuevo se evalúa cuando pasaron ${DIAS_PARA_VOLVER} días desde su primera visita.`,
                ],
                [
                  "Volvieron al negocio",
                  "Clientes nuevos que regresaron con cualquier profesional, en cualquier momento después de su primera visita.",
                ],
                [
                  "Volvieron con vos",
                  "Clientes nuevos que regresaron con vos. Si coincide con el dato anterior, se muestra uno solo.",
                ],
                [
                  "Todavía en plazo",
                  `Clientes nuevos que todavía no cumplieron los ${DIAS_PARA_VOLVER} días.`,
                ],
                [
                  "No regresaron hasta la fecha",
                  "Clientes evaluados que todavía no volvieron al negocio.",
                ],
              ],
              nota: `Un cliente nuevo que ya volvió con vos también cuenta como recurrente. Hacen falta ${MINIMO_CASOS} clientes evaluados o más para mostrar la retención.`,
            }}
          >
            <Mosaicos
              items={[
                { valor: p.nuevos, texto: "Nuevos", tono: "cj-azul", fondo: "est-azul" },
                {
                  valor: ind.recurrentesCantidad,
                  texto: "Recurrentes",
                  tono: "cj-violeta",
                  fondo: "est-violeta",
                },
              ]}
            />
            {ind.recurrentes !== null ? (
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="cj-texto text-[15px] font-semibold">Clientes recurrentes</span>
                  <span className="cj-violeta text-lg font-bold tabular-nums">
                    {ind.recurrentes}%
                  </span>
                </div>
                <Barra valor={ind.recurrentes} color={VIOLETA} alto="h-2" />
              </div>
            ) : null}
            <div className="cj-linea flex items-center justify-between gap-3 border-t border-current/10 pt-3">
              <h4 className="cj-texto text-[15px] font-semibold">Retención de nuevos</h4>
              {p.nuevos > 0 && ind.retencionNegocio === null ? (
                <span className="est-estado cj-texto shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold">
                  En evaluación
                </span>
              ) : null}
            </div>
            {p.nuevos === 0 ? (
              <p className="cj-suave text-sm">No hubo clientes nuevos en el período.</p>
            ) : ind.retencionNegocio === null ? (
              <p className="cj-suave text-sm">
                {p.recientes > 0
                  ? `${p.recientes} ${p.recientes === 1 ? "cliente" : "clientes"} todavía en plazo.`
                  : `${p.evaluables} de ${MINIMO_CASOS} clientes evaluados.`}
              </p>
            ) : (
              <div className={cn("grid gap-3", iguales ? "grid-cols-1" : "grid-cols-2")}>
                {(iguales
                  ? ([
                      ["Volvieron con vos", ind.retencionPropia, p.volvieron_propio, "cj-violeta"],
                    ] as const)
                  : ([
                      [
                        "Volvieron al negocio",
                        ind.retencionNegocio,
                        p.volvieron_negocio,
                        "cj-texto",
                      ],
                      ["Volvieron con vos", ind.retencionPropia, p.volvieron_propio, "cj-violeta"],
                    ] as const)
                ).map(([t, v, n, tono]) => (
                  <div key={t} className="min-w-0">
                    <div className={cn("text-3xl font-bold leading-none tabular-nums", tono)}>
                      {v}%
                    </div>
                    <div className="cj-texto mt-1.5 text-sm leading-tight">{t}</div>
                    <div className="cj-suave text-xs">
                      {n} de {p.evaluables} clientes
                    </div>
                  </div>
                ))}
              </div>
            )}
            {ind.retencionNegocio !== null ? (
              <div>
                <Fila
                  texto="Todavía en plazo"
                  valor={`${p.recientes} ${p.recientes === 1 ? "cliente" : "clientes"}`}
                />
                <Fila
                  texto="No regresaron hasta la fecha"
                  valor={`${Math.max(0, p.evaluables - p.volvieron_negocio)} ${p.evaluables - p.volvieron_negocio === 1 ? "cliente" : "clientes"}`}
                />
              </div>
            ) : null}
          </Tarjeta>

          <Tarjeta
            titulo="Mi evolución"
            info={{
              conceptos: [
                ["Turnos atendidos", "Turnos atendidos en cada mes."],
                ["Ocupación atendida", "La de cada mes, sobre jornadas ya terminadas."],
                ["Clientes nuevos", "Los que llegaron en cada mes."],
                [
                  "Retención",
                  `Clientes nuevos de cada mes que volvieron con vos. Con menos de ${MINIMO_CASOS} evaluados se muestra «—».`,
                ],
              ],
              nota: "Se muestran tus últimos meses con actividad hasta el mes elegido. El mes en curso va en un tono más claro.",
            }}
          >
            {evolucion.length === 0 ? (
              <p className="cj-suave text-sm">{SIN_DATOS}.</p>
            ) : (
              <Evolucion meses={evolucion} />
            )}
          </Tarjeta>

          {a ? (
            <Tarjeta
              titulo={ficha ? "Mi puntualidad" : "Mi asistencia"}
              info={
                ficha
                  ? {
                      conceptos: [
                        ["Jornadas registradas", "Días con servicios cobrados o con fichaje."],
                        ["Jornadas con fichaje", "Días en que registraste la entrada."],
                        ...(noFicha
                          ? []
                          : ([
                              [
                                "Jornadas sin fichaje",
                                "Días en que atendiste pero no registraste la entrada. No quiere decir que hayas faltado.",
                              ],
                            ] as Array<[string, string]>)),
                        ["Llegadas a horario", "Entradas fichadas dentro del horario esperado."],
                        ["Tardanzas", "Entradas fichadas después del horario esperado."],
                        ...(noFicha
                          ? []
                          : ([
                              [
                                "Puntualidad sobre fichajes",
                                "Llegadas a horario sobre el total de entradas fichadas.",
                              ],
                            ] as Array<[string, string]>)),
                      ],
                    }
                  : {
                      conceptos: [["Jornadas registradas", "Días con servicios cobrados."]],
                      nota: "No tenés fichaje obligatorio, por eso no se muestra la puntualidad.",
                    }
              }
            >
              {ficha && jornadasFichadas === 0 ? (
                <p className="cj-suave text-sm">Sin fichajes para evaluar la puntualidad.</p>
              ) : null}
              <div className="cj-linea divide-y divide-current/10">
                <Fila texto="Jornadas registradas" valor={jornadasTrabajadas ?? "—"} />
                {ficha ? (
                  <>
                    <Fila texto="Jornadas con fichaje" valor={jornadasFichadas} />
                    {jornadasTrabajadas !== null && !noFicha ? (
                      <Fila
                        texto="Jornadas sin fichaje"
                        valor={Math.max(0, jornadasTrabajadas - jornadasFichadas)}
                      />
                    ) : null}
                    {jornadasFichadas > 0 ? (
                      <>
                        <Fila texto="Llegadas a horario" valor={a.a_horario ?? 0} tono="cj-verde" />
                        <Fila
                          texto="Tardanzas"
                          valor={
                            (a.minutos_tarde ?? 0) > 0
                              ? `${a.tardanzas ?? 0} · ${a.minutos_tarde} min`
                              : (a.tardanzas ?? 0)
                          }
                          tono={(a.tardanzas ?? 0) > 0 ? "cj-rojo" : "cj-texto"}
                        />
                        {!noFicha &&
                          (() => {
                            const v = porcentaje(
                              a.a_horario ?? 0,
                              (a.a_horario ?? 0) + (a.tardanzas ?? 0),
                            );
                            return (
                              <Fila
                                texto="Puntualidad sobre fichajes"
                                valor={v === null ? SIN_DATOS : `${v}%`}
                                tono={v !== null && v >= 90 ? "cj-verde" : "cj-texto"}
                              />
                            );
                          })()}
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            </Tarjeta>
          ) : null}

          <button
            type="button"
            onClick={() => setMasDatos((v) => !v)}
            aria-expanded={masDatos}
            className="cj-violeta flex min-h-11 w-full touch-manipulation items-center justify-center gap-1.5 text-[15px] font-semibold"
          >
            {masDatos ? "Ver menos" : "Ver más datos"}
            <ChevronDown className={cn("size-4 transition-transform", masDatos && "rotate-180")} />
          </button>
          {masDatos ? (
            <>
              <Tarjeta titulo="Frecuencia de visitas">
                <Frecuencia una={p.una} dos={p.dos} tres={p.tres_mas} />
              </Tarjeta>

              <Tarjeta
                titulo="Comparación con el equipo"
                info={{
                  conceptos: [
                    [
                      "Equipo",
                      "Promedio de los profesionales de tu sucursal que atendieron en el mismo período, incluyéndote.",
                    ],
                    [
                      "Ocupación atendida",
                      "Duración de los servicios cobrados sobre las horas disponibles.",
                    ],
                    ["Retención", "Clientes nuevos que volvieron con el mismo profesional."],
                    [
                      "Clientes recurrentes",
                      "Clientes que se atendieron dos veces o más con el mismo profesional.",
                    ],
                    [
                      "Inasistencias de clientes",
                      "Turnos en que el cliente no vino. Menos es mejor.",
                    ],
                  ],
                  nota: "No se muestran nombres ni números de otras personas. Con menos de 3 profesionales no se muestra.",
                }}
              >
                {datos?.equipo ? (
                  <Comparacion
                    datos={[
                      {
                        titulo: "Ocupación atendida",
                        propio: ind.ocupacionAtendida,
                        equipo: datos.equipo.ocupacion,
                      },
                      {
                        titulo: "Clientes recurrentes",
                        propio: ind.recurrentes,
                        equipo: datos.equipo.recurrentes,
                      },
                      {
                        titulo: "Inasistencias de clientes",
                        propio: ind.inasistencias,
                        equipo: datos.equipo.inasistencias,
                        menosEsMejor: true,
                      },
                      {
                        titulo: "Retención",
                        propio: ind.retencionPropia,
                        equipo: datos.equipo.retencion_propia,
                      },
                    ]}
                  />
                ) : (
                  <p className="cj-suave text-sm">
                    {SIN_DATOS}: hacen falta al menos 3 profesionales con actividad en tu sucursal.
                  </p>
                )}
              </Tarjeta>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
