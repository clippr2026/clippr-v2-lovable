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
  resumenEnFrases,
  textoDelRango,
  type Estadisticas,
  type Periodo,
} from "@/lib/estadisticas";

// Mi Panel → Estadísticas: solo datos reales del profesional y el promedio de su sucursal.
// Sin recomendaciones ni análisis. Colores con clases cj-* (se adaptan a modo claro y oscuro).

const SIN_DATOS = "Sin datos suficientes";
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

/** Una frase, su porcentaje y la barra. Sin casos suficientes queda solo la frase. */
function Avance({
  texto,
  valor,
  color,
  tono,
}: {
  texto: string;
  valor: number | null;
  color: string;
  tono: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="cj-texto text-[15px]">{texto}</span>
        {valor !== null ? (
          <span className={cn("text-lg font-bold tabular-nums", tono)}>{valor}%</span>
        ) : null}
      </div>
      {valor !== null ? <Barra valor={valor} color={color} alto="h-2" /> : null}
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
  { id: "atendidos", label: "Turnos", sufijo: "" },
  { id: "ocupacion", label: "Ocupación", sufijo: "%" },
  { id: "nuevos", label: "Clientes nuevos", sufijo: "" },
  { id: "retencion", label: "Nuevos que volvieron", sufijo: "%" },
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
      <div className="-mt-2 flex items-center justify-between gap-2">
        <SelectClippr
          opciones={SERIES}
          valor={serie}
          onChange={(id) => setSerie(id as Serie)}
          ariaLabel="Qué ver en la evolución"
          botonClassName="est-serie min-h-9 w-auto! justify-start!"
        />
        {enCurso ? (
          <span className="cj-suave shrink-0 text-[13px]">
            {MESES[Number(enCurso.mes.slice(5, 7)) - 1]} en curso
          </span>
        ) : null}
      </div>
      <div className="flex items-end gap-2">
        {puntos.map((p) => (
          <div key={p.mes} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="cj-texto text-sm font-bold tabular-nums">
              {p.valor === null ? "—" : `${p.valor}${conf.sufijo}`}
            </span>
            <div
              className="w-full max-w-12 rounded-lg"
              style={{
                height: `${p.valor === null ? 3 : Math.max(3, (p.valor / max) * 60)}px`,
                background: p.valor === null ? PISTA : p.enCurso ? "#c4b5fd" : VIOLETA,
              }}
            />
            <span className="cj-suave text-xs leading-tight">
              {MESES[Number(p.mes.slice(5, 7)) - 1]}
            </span>
          </div>
        ))}
      </div>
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
  // El período elegido muestra sus fechas en el mismo renglón: «Este mes · 1 al 20 dic».
  const opcionesPeriodo = PERIODOS.map((o) =>
    o.id === periodo && o.id !== "personalizado"
      ? { ...o, label: `${o.label} · ${textoDelRango(rango.desde, rango.hasta, hoy)}` }
      : o,
  );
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
  const ind = p ? indicadores(p) : null;
  const hs = p ? horasOcupacion(p) : null;
  const conOcupacion = Boolean(p && p.min_disponible > 0);
  const evolucion = evolucionConDatos(datos?.evolucion ?? []);
  const a = datos?.asistencia ?? null;
  const diasTrabajados = a?.jornadas_trabajadas ?? null;
  const resumen = p ? resumenEnFrases(p, diasTrabajados, datos?.equipo ?? null) : [];
  const conVisitas = p ? p.una + p.dos + p.tres_mas : 0;
  const ficha = a ? (a.fichaje ?? a.jornadas !== undefined) : false;
  const jornadasFichadas = a?.jornadas_fichadas ?? a?.jornadas ?? 0;
  const sinFichar = noFicha ? 0 : Math.max(0, (diasTrabajados ?? 0) - jornadasFichadas);

  return (
    <div className="est-panel space-y-3 pb-6">
      <div className="space-y-2">
        <SelectClippr
          opciones={opcionesPeriodo}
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
          {resumen.length > 0 ? (
            <Tarjeta titulo="En resumen">
              <div className="cj-texto space-y-1.5 text-[15px] leading-snug">
                {resumen.map((frase) => (
                  <p key={frase}>{frase}</p>
                ))}
              </div>
            </Tarjeta>
          ) : null}

          <Tarjeta
            titulo="Mi trabajo"
            info={{
              conceptos: [
                ["Turnos", "Los que atendiste en el período."],
                ["Clientes", "Personas distintas. Quien vino varias veces cuenta una sola vez."],
                ["Días", "Días en que atendiste o fichaste."],
                [
                  "Ocupación",
                  "Horas que pasaste atendiendo sobre tus horas disponibles, con o sin reserva. Solo cuentan los días ya terminados.",
                ],
              ],
            }}
          >
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  [p.turnos, p.turnos === 1 ? "turno" : "turnos", "cj-verde"],
                  [p.clientes, p.clientes === 1 ? "cliente" : "clientes", "cj-violeta"],
                  [diasTrabajados ?? "—", diasTrabajados === 1 ? "día" : "días", "cj-texto"],
                ] as const
              ).map(([valor, texto, tono]) => (
                <div key={texto} className="est-cuadro min-w-0 rounded-xl py-2.5 text-center">
                  <div className={cn("text-2xl font-bold leading-none tabular-nums", tono)}>
                    {valor}
                  </div>
                  <div className="cj-suave mt-1 text-[13px] leading-tight">{texto}</div>
                </div>
              ))}
            </div>
            {conOcupacion ? (
              <Avance
                texto={`Atendiste ${hs!.atendidas} de tus ${hs!.disponibles} horas`}
                valor={ind.ocupacionAtendida ?? 0}
                color={VERDE}
                tono="cj-verde"
              />
            ) : null}
            <p className="text-sm font-medium">
              <span className="cj-amarillo">
                {p.cancelados} {p.cancelados === 1 ? "cancelado" : "cancelados"}
              </span>
              <span className="cj-suave"> · </span>
              <span className="cj-rojo">
                {p.no_asistieron} {p.no_asistieron === 1 ? "no vino" : "no vinieron"}
              </span>
            </p>
          </Tarjeta>

          <Tarjeta
            titulo="Mis clientes"
            info={{
              conceptos: [
                [
                  "Volvieron con vos",
                  "De los que atendiste en el período, los que ya se atendieron con vos dos veces o más, contando las visitas de antes.",
                ],
                ["Nuevos", "Vinieron al negocio por primera vez y se atendieron con vos."],
                [
                  "Nuevos que volvieron",
                  `Se calcula cuando pasaron ${DIAS_PARA_VOLVER} días desde su primera visita y con ${MINIMO_CASOS} clientes o más.`,
                ],
              ],
            }}
          >
            {p.clientes > 0 ? (
              <Avance
                texto={`${ind.recurrentesCantidad} de ${conVisitas} volvieron con vos`}
                valor={ind.recurrentes}
                color={VIOLETA}
                tono="cj-violeta"
              />
            ) : (
              <p className="cj-suave text-sm">Todavía no atendiste clientes en el período.</p>
            )}
            <div className="cj-linea divide-y divide-current/10">
              <Fila texto="Nuevos" valor={p.nuevos} tono="cj-azul" />
              {p.nuevos > 0 ? (
                <Fila
                  texto="Nuevos que volvieron"
                  valor={
                    ind.retencionPropia === null
                      ? p.recientes > 0
                        ? "Todavía es pronto"
                        : "Pocos datos"
                      : `${p.volvieron_propio} de ${p.evaluables} · ${ind.retencionPropia}%`
                  }
                  tono={ind.retencionPropia === null ? "cj-suave" : "cj-violeta"}
                />
              ) : null}
            </div>
          </Tarjeta>

          {evolucion.length > 0 ? (
            <Tarjeta titulo="Mes a mes">
              <Evolucion meses={evolucion} />
            </Tarjeta>
          ) : null}

          {a && ficha && (jornadasFichadas > 0 || !noFicha) ? (
            <Tarjeta titulo="Mi puntualidad">
              {jornadasFichadas > 0 ? (
                <p className="text-sm font-medium">
                  <span className="cj-verde">{a.a_horario ?? 0} a horario</span>
                  <span className="cj-suave"> · </span>
                  <span className={(a.tardanzas ?? 0) > 0 ? "cj-rojo" : "cj-suave"}>
                    {a.tardanzas ?? 0} tarde
                    {(a.minutos_tarde ?? 0) > 0 ? ` (${a.minutos_tarde} min)` : ""}
                  </span>
                  {sinFichar > 0 ? (
                    <span className="cj-suave"> · {sinFichar} sin fichar</span>
                  ) : null}
                </p>
              ) : (
                <p className="cj-suave text-sm">Todavía no fichaste en el período.</p>
              )}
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
              {conOcupacion ? (
                <Tarjeta titulo="Mi agenda">
                  <div className="cj-linea divide-y divide-current/10">
                    <Fila texto="Horas sin atender" valor={`${hs!.sinAtender} h`} />
                    <Fila texto="Agenda reservada" valor={`${ind.ocupacionAgendada}%`} />
                  </div>
                </Tarjeta>
              ) : null}

              <Tarjeta titulo="Cuántas veces vinieron">
                <Frecuencia una={p.una} dos={p.dos} tres={p.tres_mas} />
              </Tarjeta>

              {/* Antes de cumplir el plazo no se muestra: serían ceros engañosos. */}
              {p.evaluables > 0 ? (
                <Tarjeta titulo="Clientes nuevos">
                  <div className="cj-linea divide-y divide-current/10">
                    <Fila texto={`Hace menos de ${DIAS_PARA_VOLVER} días`} valor={p.recientes} />
                    <Fila texto="Volvieron con vos" valor={p.volvieron_propio} />
                    <Fila texto="Volvieron al negocio" valor={p.volvieron_negocio} />
                    <Fila
                      texto="Todavía no volvieron"
                      valor={Math.max(0, p.evaluables - p.volvieron_negocio)}
                    />
                  </div>
                </Tarjeta>
              ) : null}

              <Tarjeta
                titulo="Vos y el equipo"
                info={{
                  conceptos: [
                    [
                      "Equipo",
                      "Promedio de los profesionales de tu sucursal que atendieron en el período, incluyéndote. No se muestran nombres.",
                    ],
                    ["En verde", "Estás mejor que el promedio."],
                  ],
                }}
              >
                {datos?.equipo ? (
                  <Comparacion
                    datos={[
                      {
                        titulo: "Ocupación",
                        propio: ind.ocupacionAtendida,
                        equipo: datos.equipo.ocupacion,
                      },
                      {
                        titulo: "Clientes que volvieron",
                        propio: ind.recurrentes,
                        equipo: datos.equipo.recurrentes,
                      },
                      {
                        titulo: "Clientes que no vinieron",
                        propio: ind.inasistencias,
                        equipo: datos.equipo.inasistencias,
                        menosEsMejor: true,
                      },
                      {
                        titulo: "Nuevos que volvieron",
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
