import * as React from "react";
import { CalendarDays, Info, Loader2 } from "lucide-react";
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
  horas,
  indicadores,
  mesEnCurso,
  ocupacionMes,
  porcentaje,
  rangoDePeriodo,
  type Estadisticas,
  type Periodo,
} from "@/lib/estadisticas";

// Mi Panel → Estadísticas: solo datos reales del profesional y el promedio de su sucursal.
// Sin recomendaciones ni análisis. Colores con clases cj-* (se adaptan a modo claro y oscuro).

const SIN_DATOS = "Sin datos suficientes";
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const VIOLETA = "#8b5cf6";
const VERDE = "#10b981";
const GRIS = "rgba(140,140,160,0.55)";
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
    <section className={cn("cj-tarjeta space-y-2.5 rounded-2xl! px-3.5 py-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="cj-texto text-base font-semibold">{titulo}</h3>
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

/** Cuadros de números de Actividad: siempre de a 3 por fila, con el texto debajo (puede ocupar dos líneas). */
function Mosaicos({
  items,
}: {
  items: Array<{ valor: React.ReactNode; texto: string; tono: string }>;
}) {
  return (
    <div className="grid grid-cols-6 gap-1.5">
      {items.map(({ valor, texto, tono }, i) => (
        <div
          key={texto}
          className={cn(
            "min-w-0 rounded-xl px-2.5 py-2 ring-1 ring-current/10",
            // con una última fila de dos, ocupan el ancho completo
            items.length % 3 === 2 && i >= items.length - 2 ? "col-span-3" : "col-span-2",
          )}
        >
          <div className={cn("text-2xl font-bold leading-none tabular-nums", tono)}>{valor}</div>
          <div className="cj-suave mt-1.5 text-xs leading-tight">{texto}</div>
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

function Comparacion({
  titulo,
  propio,
  equipo,
  menosEsMejor = false,
}: {
  titulo: string;
  propio: number | null;
  equipo: number | null;
  menosEsMejor?: boolean;
}) {
  const mejorQueEquipo = menosEsMejor && propio !== null && equipo !== null && propio < equipo;
  if (propio === null && equipo === null) {
    return (
      <div className="flex items-baseline justify-between gap-3 py-2">
        <span className="cj-texto text-sm font-medium">{titulo}</span>
        <span className="cj-suave text-xs">{SIN_DATOS}</span>
      </div>
    );
  }
  const linea = (v: number | null, color: string, tono: string) => (
    <div className="flex items-center gap-2.5">
      <div className="min-w-0 flex-1">
        <Barra valor={v} color={color} alto="h-1" />
      </div>
      <span
        className={cn(
          "w-10 shrink-0 whitespace-nowrap text-right text-sm font-semibold tabular-nums",
          tono,
        )}
      >
        {v === null ? "—" : `${v}%`}
      </span>
    </div>
  );
  return (
    <div className="space-y-1 py-2">
      <div className="cj-texto text-sm font-medium">
        {titulo}
        {menosEsMejor ? (
          <span className="cj-suave text-xs font-normal"> (menos es mejor)</span>
        ) : null}
      </div>
      {linea(propio, mejorQueEquipo ? VERDE : VIOLETA, mejorQueEquipo ? "cj-verde" : "cj-violeta")}
      {linea(equipo, GRIS, "cj-suave")}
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
      <div className="cj-texto text-sm font-semibold">Frecuencia de visitas</div>
      {total > 0 ? (
        <div className="flex h-1.5 w-full gap-1 overflow-hidden rounded-full">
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
  { id: "atendidos", label: "Atendidos", sufijo: "" },
  { id: "ocupacion", label: "Ocupación", sufijo: "%" },
  { id: "nuevos", label: "Nuevos", sufijo: "" },
  { id: "retencion", label: "Retención", sufijo: "%" },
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
  return (
    <div className="space-y-3">
      <div className="cj-menu grid grid-cols-4 gap-1 rounded-full p-1">
        {SERIES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={serie === s.id}
            onClick={() => setSerie(s.id)}
            className="cj-chip min-h-9 px-1! text-[0.78rem]!"
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="flex h-32 items-end gap-1.5">
        {puntos.map((p) => (
          <div key={p.mes} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="cj-texto text-xs font-semibold tabular-nums">
              {p.valor === null ? "—" : `${p.valor}${conf.sufijo}`}
            </span>
            <div
              className="w-full max-w-9 rounded-md"
              style={{
                height: `${p.valor === null ? 3 : Math.max(3, (p.valor / max) * 80)}px`,
                background:
                  p.valor === null ? PISTA : p.enCurso ? "rgba(139,92,246,0.45)" : VIOLETA,
                border: p.enCurso && p.valor !== null ? `1px dashed ${VIOLETA}` : undefined,
              }}
            />
            <span className="cj-suave text-[11px] leading-tight">
              {MESES[Number(p.mes.slice(5, 7)) - 1]}
            </span>
            <span
              className={cn("text-[10px] leading-none", p.enCurso ? "cj-violeta" : "invisible")}
            >
              En curso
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
  const [datos, setDatos] = React.useState<Estadisticas | null>(null);
  const [cargando, setCargando] = React.useState(false);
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
  const evolucion = evolucionConDatos(datos?.evolucion ?? []);
  const a = datos?.asistencia ?? null;
  const jornadasTrabajadas = a?.jornadas_trabajadas ?? null;
  const ficha = a ? (a.fichaje ?? a.jornadas !== undefined) : false;
  const jornadasFichadas = a?.jornadas_fichadas ?? a?.jornadas ?? 0;

  return (
    <div className="space-y-3 pb-24">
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
            titulo="Actividad"
            info={{
              conceptos: [
                [
                  "Turnos atendidos",
                  "Cantidad de turnos que atendiste durante el período.",
                ],
                [
                  "Clientes totales",
                  "Cantidad de personas que atendiste durante el período. Si un cliente vino varias veces, se cuenta una sola vez.",
                ],
                [
                  "Clientes nuevos",
                  "Personas que visitaron el negocio por primera vez y se atendieron con vos.",
                ],
                [
                  "Clientes recurrentes",
                  "Personas que atendiste durante el período y que ya se atendieron con vos dos veces o más, incluyendo la visita actual.",
                ],
                ["Turnos cancelados", "Cantidad de turnos que fueron cancelados."],
                ["No asistieron", "Turnos en los que el cliente no se presentó."],
              ],
              nota: "Un cliente nuevo también puede convertirse en recurrente dentro del mismo período.",
            }}
          >
            <Mosaicos
              items={[
                { valor: p.turnos, texto: "Turnos atendidos", tono: "cj-verde" },
                { valor: p.clientes, texto: "Clientes totales", tono: "cj-violeta" },
                { valor: p.nuevos, texto: "Clientes nuevos", tono: "cj-azul" },
                {
                  valor: ind.recurrentesCantidad,
                  texto: "Clientes recurrentes",
                  tono: "cj-violeta",
                },
                { valor: p.cancelados, texto: "Turnos cancelados", tono: "cj-amarillo" },
                { valor: p.no_asistieron, texto: "No asistieron", tono: "cj-rojo" },
              ]}
            />
          </Tarjeta>

          <Tarjeta
            titulo="Ocupación"
            info={{
              conceptos: [
                [
                  "Agendada",
                  "Tiempo reservado en tu agenda. Los turnos cancelados liberan el horario.",
                ],
                [
                  "Atendida",
                  "Duración de los servicios que cobraste, incluidos los que atendiste sin reserva.",
                ],
                [
                  "Horas disponibles",
                  "Tus horarios de trabajo, descontando descansos, horarios especiales y bloqueos.",
                ],
                ["Horas sin atender", "Horas disponibles en las que no atendiste a nadie."],
              ],
              nota: "Solo cuentan las jornadas ya terminadas en las que trabajaste, con un tope de 100% por día. La atendida puede ser mayor que la agendada por los clientes sin reserva.",
            }}
          >
            {p.min_disponible > 0 ? (
              <>
                {(
                  [
                    ["Agendada", ind.ocupacionAgendada, VIOLETA],
                    ["Atendida", ind.ocupacionAtendida, VERDE],
                  ] as const
                ).map(([t, v, color]) => (
                  <div key={t} className="space-y-1">
                    <div className="flex items-baseline justify-between">
                      <span className="cj-texto text-sm">{t}</span>
                      <span className="cj-texto text-base font-bold tabular-nums">{v}%</span>
                    </div>
                    <Barra valor={v} color={color} />
                  </div>
                ))}
                <div className="cj-linea mt-1 border-t border-current/10 pt-1">
                  <Fila texto="Horas disponibles" valor={horas(p.min_disponible)} />
                  <Fila texto="Horas atendidas" valor={horas(p.min_atendido)} />
                  <Fila
                    texto="Horas sin atender"
                    valor={horas(
                      Math.max(0, p.min_disponible - Math.min(p.min_atendido, p.min_disponible)),
                    )}
                  />
                </div>
              </>
            ) : (
              <p className="cj-suave text-sm">
                {SIN_DATOS}: todavía no hay jornadas terminadas en el período.
              </p>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Fidelización de clientes"
            info={{
              conceptos: [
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
                [
                  "Frecuencia de visitas",
                  "Clientes que atendiste en el período, según cuántas veces se atendieron con vos en total.",
                ],
              ],
              nota: `Hacen falta ${MINIMO_CASOS} clientes evaluados o más para mostrar el porcentaje.`,
            }}
          >
            {p.nuevos > 0 ? (
              <p className="cj-suave text-sm">
                De los {p.nuevos} clientes nuevos, {p.evaluables} ya{" "}
                {p.evaluables === 1 ? "cumple" : "cumplen"} el plazo de evaluación.
              </p>
            ) : null}
            {ind.retencionNegocio === null ? (
              <p className="cj-suave text-sm">
                {SIN_DATOS}: {p.evaluables} de {MINIMO_CASOS} clientes evaluados.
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
                      {iguales && n > 0 ? " · todos los que volvieron, volvieron con vos" : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {p.nuevos > 0 ? (
              <div className="cj-linea border-t border-current/10 pt-1">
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
            <div className="cj-linea border-t border-current/10 pt-2.5">
              <Frecuencia una={p.una} dos={p.dos} tres={p.tres_mas} />
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Evolución mensual"
            info={{
              conceptos: [
                ["Atendidos", "Turnos atendidos en cada mes."],
                ["Ocupación", "Ocupación atendida de cada mes, sobre jornadas ya terminadas."],
                ["Nuevos", "Clientes nuevos de cada mes."],
                [
                  "Retención",
                  `Clientes nuevos de cada mes que volvieron con vos. Con menos de ${MINIMO_CASOS} evaluados se muestra «—».`,
                ],
              ],
              nota: "Se muestran tus últimos meses con actividad hasta el mes elegido. El mes actual figura «En curso».",
            }}
          >
            {evolucion.length === 0 ? (
              <p className="cj-suave text-sm">{SIN_DATOS}.</p>
            ) : (
              <Evolucion meses={evolucion} />
            )}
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
                ["Inasistencias de clientes", "Turnos en que el cliente no vino. Menos es mejor."],
              ],
              nota: "No se muestran nombres ni números de otras personas. Con menos de 3 profesionales no se muestra.",
            }}
          >
            {datos?.equipo ? (
              <>
                <div className="cj-suave flex items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: VIOLETA }} /> Vos
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: GRIS }} /> Equipo
                  </span>
                </div>
                <div className="cj-linea divide-y divide-current/10">
                  <Comparacion
                    titulo="Ocupación atendida"
                    propio={ind.ocupacionAtendida}
                    equipo={datos.equipo.ocupacion}
                  />
                  <Comparacion
                    titulo="Retención"
                    propio={ind.retencionPropia}
                    equipo={datos.equipo.retencion_propia}
                  />
                  <Comparacion
                    titulo="Clientes recurrentes"
                    propio={ind.recurrentes}
                    equipo={datos.equipo.recurrentes}
                  />
                  <Comparacion
                    titulo="Inasistencias de clientes"
                    propio={ind.inasistencias}
                    equipo={datos.equipo.inasistencias}
                    menosEsMejor
                  />
                </div>
              </>
            ) : (
              <p className="cj-suave text-sm">
                {SIN_DATOS}: hacen falta al menos 3 profesionales con actividad en tu sucursal.
              </p>
            )}
          </Tarjeta>

          {a ? (
            <Tarjeta
              titulo={ficha ? "Asistencia y puntualidad" : "Asistencia"}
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
                              1,
                            );
                            return (
                              <Fila
                                texto="Puntualidad sobre fichajes"
                                valor={v === null ? "—" : `${v}%`}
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
        </div>
      ) : null}
    </div>
  );
}
