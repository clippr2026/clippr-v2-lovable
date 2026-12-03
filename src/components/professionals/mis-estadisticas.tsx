import * as React from "react";
import { CalendarCheck, CalendarDays, CalendarX, Info, Loader2, Repeat, UserPlus, UserX, Users } from "lucide-react";
import { SelectClippr } from "@/components/ui/select-clippr";
import { DateClippr } from "@/components/ui/date-clippr";
import { cn } from "@/lib/utils";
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

function Tarjeta({ titulo, info, children, className }: { titulo: string; info?: string; children: React.ReactNode; className?: string }) {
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
      {abierta && info ? <p className="cj-suave rounded-xl px-3 py-2 text-[13px] leading-snug ring-1 ring-current/10">{info}</p> : null}
      {children}
    </section>
  );
}

function Barra({ valor, color, alto = "h-1.5" }: { valor: number | null; color: string; alto?: string }) {
  return (
    <div className={cn("w-full overflow-hidden rounded-full", alto)} style={{ background: PISTA }}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, valor ?? 0)}%`, background: color }} />
    </div>
  );
}

function Dato({ titulo, valor, tono }: { titulo: string; valor: React.ReactNode; tono?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="cj-suave text-sm">{titulo}</span>
      <span className={cn("text-sm font-semibold tabular-nums", tono ?? "cj-texto")}>{valor}</span>
    </div>
  );
}

function Comparacion({ titulo, propio, equipo }: { titulo: string; propio: number | null; equipo: number | null }) {
  if (propio === null && equipo === null) {
    return (
      <div className="flex items-baseline justify-between gap-3 py-1.5">
        <span className="cj-texto text-sm font-medium">{titulo}</span>
        <span className="cj-suave text-xs">{SIN_DATOS}</span>
      </div>
    );
  }
  return (
    <div className="space-y-1 py-1.5">
      <div className="cj-texto text-sm font-medium">{titulo}</div>
      {(
        [
          [propio, VIOLETA, "cj-violeta", "Vos"],
          [equipo, GRIS, "cj-suave", "Promedio del equipo"],
        ] as const
      ).map(([v, color, tono, etiqueta]) => (
        <div key={etiqueta} className="flex items-center gap-2.5" aria-label={etiqueta}>
          <Barra valor={v} color={color} alto="h-1" />
          <span className={cn("w-10 shrink-0 text-right text-sm font-semibold tabular-nums", tono)}>{v === null ? "—" : `${v}%`}</span>
        </div>
      ))}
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
    valor: serie === "atendidos" ? m.turnos : serie === "nuevos" ? m.nuevos : serie === "ocupacion" ? ocupacionMes(m) : porcentaje(m.volvieron_propio, m.evaluables),
  }));
  const max = Math.max(1, ...puntos.map((p) => p.valor ?? 0));
  return (
    <div className="space-y-3">
      <div className="cj-menu grid grid-cols-4 gap-1 rounded-full p-1">
        {SERIES.map((s) => (
          <button key={s.id} type="button" aria-pressed={serie === s.id} onClick={() => setSerie(s.id)} className="cj-chip min-h-9 px-1! text-[0.78rem]!">
            {s.label}
          </button>
        ))}
      </div>
      <div className="flex h-32 items-end gap-1.5">
        {puntos.map((p) => (
          <div key={p.mes} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="cj-texto text-xs font-semibold tabular-nums">{p.valor === null ? "—" : `${p.valor}${conf.sufijo}`}</span>
            <div
              className="w-full max-w-9 rounded-md"
              style={{
                height: `${p.valor === null ? 3 : Math.max(3, (p.valor / max) * 80)}px`,
                background: p.valor === null ? PISTA : p.enCurso ? "rgba(139,92,246,0.45)" : VIOLETA,
                border: p.enCurso && p.valor !== null ? `1px dashed ${VIOLETA}` : undefined,
              }}
            />
            <span className="cj-suave text-[11px] leading-tight">{MESES[Number(p.mes.slice(5, 7)) - 1]}</span>
            <span className={cn("text-[10px] leading-none", p.enCurso ? "cj-violeta" : "invisible")}>En curso</span>
          </div>
        ))}
      </div>
      {serie === "retencion" ? <p className="cj-suave text-xs">Clientes nuevos de cada mes que volvieron con vos. «—»: menos de {MINIMO_CASOS} clientes con {DIAS_PARA_VOLVER} días para volver.</p> : null}
      {serie === "ocupacion" ? <p className="cj-suave text-xs">Ocupación atendida sobre jornadas ya terminadas. «—»: sin jornadas en ese mes.</p> : null}
    </div>
  );
}

/** Mi Panel → Estadísticas: números personales del profesional y el promedio de su sucursal. Solo muestra datos. */
export function MisEstadisticas({ empId }: { empId: string | null }) {
  const hoy = React.useMemo(() => new Date(), []);
  const [periodo, setPeriodo] = React.useState<Periodo>("este_mes");
  const inicial = rangoDePeriodo("este_mes", hoy);
  const [desdeP, setDesdeP] = React.useState(inicial.desde);
  const [hastaP, setHastaP] = React.useState(inicial.hasta);
  const rango = periodo === "personalizado" ? { desde: desdeP, hasta: hastaP } : rangoDePeriodo(periodo, hoy);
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
      .catch((e: Error) => vigente && setError(e.message.includes("sin_acceso") ? "No tenés acceso a estas estadísticas." : "No se pudieron cargar las estadísticas."))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [empId, rango.desde, rango.hasta]);

  if (!empId) return <p className="cj-suave px-1 text-base">Las estadísticas son para quien atiende clientes.</p>;

  const p = datos?.propio;
  const ind = p ? indicadores(p) : null;
  const evolucion = evolucionConDatos(datos?.evolucion ?? []);
  const a = datos?.asistencia ?? null;
  const jornadasTrabajadas = a?.jornadas_trabajadas ?? null;
  const ficha = a ? a.fichaje ?? a.jornadas !== undefined : false;
  const jornadasFichadas = a?.jornadas_fichadas ?? a?.jornadas ?? 0;
  const enCurso = rango.hasta >= rangoDePeriodo("este_mes", hoy).desde;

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
        {periodo === "personalizado" && hastaP < desdeP ? <p className="cj-rojo px-1 text-sm">La fecha «hasta» tiene que ser posterior a «desde».</p> : null}
        {enCurso && periodo !== "personalizado" ? <p className="cj-suave px-1 text-xs">Período en curso: los números se completan a medida que pasan los días.</p> : null}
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
            titulo="Resumen de actividad"
            info="Atendidos: servicios cobrados (un turno con seña o varios pagos cuenta una vez). Clientes: personas distintas que atendiste. Nuevos: su primera visita al negocio fue con vos en el período. Recurrentes: clientes del período que ya se atendieron con vos 2 veces o más. Cancelados y no asistieron salen de tu agenda."
          >
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { icono: CalendarCheck, valor: p.turnos, texto: "Atendidos", tono: "cj-verde" },
                { icono: Users, valor: p.clientes, texto: "Clientes", tono: "cj-violeta" },
                { icono: UserPlus, valor: p.nuevos, texto: "Nuevos", tono: "cj-azul" },
                { icono: Repeat, valor: ind.recurrentesCantidad, texto: "Recurrentes", tono: "cj-violeta" },
                { icono: CalendarX, valor: p.cancelados, texto: "Cancelados", tono: "cj-amarillo" },
                { icono: UserX, valor: p.no_asistieron, texto: "No asistieron", tono: "cj-rojo" },
              ].map(({ icono: Icono, valor, texto, tono }) => (
                <div key={texto} className="min-w-0 rounded-xl px-2.5 py-2 ring-1 ring-current/10">
                  <div className="flex items-center gap-1.5">
                    <Icono className={cn("size-4 shrink-0", tono)} />
                    <span className={cn("text-xl font-bold leading-none tabular-nums", tono)}>{valor}</span>
                  </div>
                  <div className="cj-suave mt-1 truncate text-xs">{texto}</div>
                </div>
              ))}
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Ocupación"
            info="Sobre tus horarios de trabajo (con descansos, horarios especiales y bloqueos), solo en jornadas ya terminadas en las que trabajaste. Agendada: tiempo reservado (los cancelados liberan el horario). Atendida: duración de los servicios que cobraste. Tope de 100% por día."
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
                <p className="cj-suave text-xs">
                  {horas(p.min_atendido)} atendidas de {horas(p.min_disponible)} disponibles
                </p>
              </>
            ) : (
              <p className="cj-suave text-sm">{SIN_DATOS}: todavía no hay jornadas terminadas en el período.</p>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Clientes nuevos y recurrentes"
            info={`Retención: de tus clientes nuevos del período, cuántos volvieron después (al negocio con cualquier profesional, o con vos). Solo cuentan los que ya tuvieron ${DIAS_PARA_VOLVER} días para volver, y hacen falta ${MINIMO_CASOS} o más. Recurrencia: clientes que atendiste en el período según cuántas veces se atendieron con vos en total.`}
          >
            {ind.retencionNegocio === null ? (
              <p className="cj-suave text-sm">
                Retención: {SIN_DATOS.toLowerCase()} ({p.evaluables} de {MINIMO_CASOS} clientes nuevos con {DIAS_PARA_VOLVER} días para volver).
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["Volvieron al negocio", ind.retencionNegocio, p.volvieron_negocio, "cj-texto"],
                    ["Volvieron con vos", ind.retencionPropia, p.volvieron_propio, "cj-violeta"],
                  ] as const
                ).map(([t, v, n, tono]) => (
                  <div key={t}>
                    <div className={cn("text-2xl font-bold tabular-nums", tono)}>{v}%</div>
                    <div className="cj-suave text-xs">
                      {t} · {n} de {p.evaluables}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="cj-linea border-t pt-1.5">
              <Dato titulo="Nuevos (todavía en plazo)" valor={`${p.nuevos} (${p.recientes})`} />
              <Dato titulo="Con una visita" valor={p.una} />
              <Dato titulo="Con dos visitas" valor={p.dos} />
              <Dato titulo="Con tres o más" valor={p.tres_mas} />
            </div>
          </Tarjeta>

          <Tarjeta titulo="Evolución mensual" info="Tus últimos meses con actividad hasta el mes del período elegido. El mes actual figura «En curso».">
            {evolucion.length === 0 ? <p className="cj-suave text-sm">{SIN_DATOS}.</p> : <Evolucion meses={evolucion} />}
          </Tarjeta>

          <Tarjeta
            titulo="Comparado con el equipo"
            info="Promedio de los profesionales de tu sucursal que atendieron en el mismo período, con los mismos cálculos (incluyéndote). No se muestran nombres ni números de otras personas; con menos de 3 profesionales no se muestra."
          >
            {datos?.equipo ? (
              <>
                <div className="cj-suave flex items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: VIOLETA }} /> Vos
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: GRIS }} /> Promedio del equipo
                  </span>
                </div>
                <div className="cj-linea divide-y divide-current/10">
                  <Comparacion titulo="Ocupación atendida" propio={ind.ocupacionAtendida} equipo={datos.equipo.ocupacion} />
                  <Comparacion titulo="Retención con vos" propio={ind.retencionPropia} equipo={datos.equipo.retencion_propia} />
                  <Comparacion titulo="Clientes recurrentes" propio={ind.recurrentes} equipo={datos.equipo.recurrentes} />
                  <Comparacion titulo="Clientes que no asistieron" propio={ind.inasistencias} equipo={datos.equipo.inasistencias} />
                </div>
              </>
            ) : (
              <p className="cj-suave text-sm">{SIN_DATOS}: hacen falta al menos 3 profesionales con actividad en tu sucursal.</p>
            )}
          </Tarjeta>

          {a ? (
            <Tarjeta
              titulo={ficha ? "Asistencia y puntualidad" : "Asistencia"}
              info={
                ficha
                  ? "Jornadas trabajadas: días con servicios atendidos o con fichaje. Con fichaje: días en que registraste la entrada. Tardanza: entrada después del horario esperado."
                  : "Jornadas trabajadas: días con servicios atendidos. No tenés fichaje obligatorio, por eso no se muestra la puntualidad."
              }
            >
              <div className="grid grid-cols-2 gap-x-4">
                <Dato titulo="Jornadas trabajadas" valor={jornadasTrabajadas ?? "—"} />
                {ficha ? (
                  <>
                    <Dato titulo="Con fichaje" valor={jornadasFichadas} />
                    {jornadasFichadas > 0 ? (
                      <>
                        <Dato titulo="A horario" valor={a.a_horario ?? 0} tono="cj-verde" />
                        <Dato titulo="Tardanzas" valor={`${a.tardanzas ?? 0}${(a.minutos_tarde ?? 0) > 0 ? ` · ${a.minutos_tarde} min` : ""}`} tono={(a.tardanzas ?? 0) > 0 ? "cj-rojo" : undefined} />
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
              {ficha && jornadasFichadas === 0 ? <p className="cj-suave text-xs">Sin fichajes registrados en el período.</p> : null}
            </Tarjeta>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
