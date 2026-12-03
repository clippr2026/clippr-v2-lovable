import * as React from "react";
import { CalendarCheck, CalendarDays, CalendarX, Info, Loader2, RefreshCw, UserPlus, UserX, Users } from "lucide-react";
import { SelectClippr } from "@/components/ui/select-clippr";
import { DateClippr } from "@/components/ui/date-clippr";
import {
  DIAS_PARA_VOLVER,
  MINIMO_CASOS,
  PERIODOS,
  cargarEstadisticas,
  evolucionConDatos,
  horas,
  indicadores,
  porcentaje,
  rangoDePeriodo,
  type Estadisticas,
  type Periodo,
} from "@/lib/estadisticas";

const SIN_DATOS = "Sin datos suficientes";
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function Tarjeta({ titulo, info, children }: { titulo: string; info: string; children: React.ReactNode }) {
  const [abierta, setAbierta] = React.useState(false);
  return (
    <section className="cj-tarjeta space-y-3 rounded-2xl px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg font-semibold">{titulo}</h3>
        <button
          type="button"
          onClick={() => setAbierta((v) => !v)}
          aria-label={`Cómo se calcula: ${titulo}`}
          aria-expanded={abierta}
          className="-mr-2 grid h-9 w-9 place-items-center rounded-full text-white/55"
        >
          <Info className="h-5 w-5" />
        </button>
      </div>
      {abierta ? <p className="rounded-xl bg-white/[0.05] px-3 py-2 text-sm text-white/70">{info}</p> : null}
      {children}
    </section>
  );
}

function Fila({ titulo, valor, tono }: { titulo: string; valor: React.ReactNode; tono?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-white/10 py-2 first:border-t-0">
      <span className="text-base text-white/70">{titulo}</span>
      <span className={`text-right text-base font-semibold tabular-nums ${tono ?? ""}`}>{valor}</span>
    </div>
  );
}

function Barra({ titulo, valor, color }: { titulo: string; valor: number | null; color: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-semibold">{titulo}</span>
        {valor === null ? <span className="text-sm text-white/50">{SIN_DATOS}</span> : <span className="font-display text-xl font-bold tabular-nums">{valor}%</span>}
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{ width: `${valor ?? 0}%`, background: color }} />
      </div>
    </div>
  );
}

const VIOLETA = "#a78bfa";
const GRIS = "rgba(255,255,255,0.35)";

function Comparacion({ titulo, propio, equipo, sufijo = "%" }: { titulo: string; propio: number | null; equipo: number | null; sufijo?: string }) {
  const tope = Math.max(100, propio ?? 0, equipo ?? 0);
  const fila = (v: number | null, color: string, etiqueta: string) => (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10" aria-label={etiqueta}>
        <div className="h-full rounded-full" style={{ width: `${((v ?? 0) / tope) * 100}%`, background: color }} />
      </div>
      <span className="w-14 text-right text-base font-bold tabular-nums" style={{ color: v === null ? undefined : color }}>
        {v === null ? "—" : `${v}${sufijo}`}
      </span>
    </div>
  );
  return (
    <div className="space-y-1.5 border-t border-white/10 pt-2.5 first:border-t-0 first:pt-0">
      <div className="text-base font-semibold">{titulo}</div>
      {fila(propio, VIOLETA, "Vos")}
      {fila(equipo, GRIS, "Promedio del equipo")}
    </div>
  );
}

function MiniGrafico({ titulo, puntos, sufijo = "" }: { titulo: string; puntos: Array<{ mes: string; valor: number | null }>; sufijo?: string }) {
  const max = Math.max(1, ...puntos.map((p) => p.valor ?? 0));
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-semibold text-white/75">{titulo}</div>
      <div className="flex h-24 items-end gap-2">
        {puntos.map((p, i) => (
          <div key={p.mes} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="text-xs tabular-nums text-white/70">{p.valor === null ? "—" : `${p.valor}${sufijo}`}</span>
            <div
              className="w-full max-w-10 rounded-md"
              style={{ height: `${p.valor === null ? 4 : Math.max(4, (p.valor / max) * 60)}px`, background: p.valor === null ? "rgba(255,255,255,0.12)" : i === puntos.length - 1 ? VIOLETA : "rgba(167,139,250,0.55)" }}
            />
            <span className="text-xs text-white/50">{MESES[Number(p.mes.slice(5, 7)) - 1]}</span>
          </div>
        ))}
      </div>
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

  if (!empId) return <p className="px-1 text-base text-white/60">Las estadísticas son para quien atiende clientes.</p>;

  const p = datos?.propio;
  const ind = p ? indicadores(p) : null;
  const evolucion = evolucionConDatos(datos?.evolucion ?? []);
  const totalVisitas = p ? p.una + p.dos + p.tres_mas : 0;

  return (
    <div className="space-y-4 pb-24">
      <div className="space-y-2">
        <SelectClippr
          opciones={PERIODOS}
          valor={periodo}
          onChange={(id) => setPeriodo(id as Periodo)}
          ariaLabel="Período"
          icono={<CalendarDays className="h-5 w-5 text-violet-300" />}
        />
        {periodo === "personalizado" ? (
          <div className="grid grid-cols-2 gap-2">
            <DateClippr value={desdeP} onChange={setDesdeP} max={hastaP} placeholder="Desde" />
            <DateClippr value={hastaP} onChange={setHastaP} placeholder="Hasta" />
          </div>
        ) : null}
        {periodo === "personalizado" && hastaP < desdeP ? <p className="px-1 text-sm text-rose-300">La fecha «hasta» tiene que ser posterior a «desde».</p> : null}
      </div>

      {error ? <p className="cj-tarjeta rounded-2xl px-4 py-3 text-base text-rose-300">{error}</p> : null}
      {cargando && !datos ? (
        <div className="grid place-items-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/50" />
        </div>
      ) : null}

      {p && ind ? (
        <div className={`space-y-4 transition-opacity ${cargando ? "opacity-60" : ""}`}>
          <Tarjeta
            titulo="Resumen de actividad"
            info="Turnos atendidos: servicios cobrados (un turno con pagos parciales, seña o varios medios de pago cuenta una vez). Clientes únicos: personas distintas que atendiste. Nuevos: su primera visita al negocio fue con vos en este período. Cancelados y no asistieron salen de tu agenda."
          >
            <div className="grid grid-cols-2 gap-2">
              {[
                { icono: CalendarCheck, valor: p.turnos, texto: "Turnos atendidos", tono: "text-emerald-300" },
                { icono: Users, valor: p.clientes, texto: "Clientes únicos", tono: "text-violet-300" },
                { icono: UserPlus, valor: p.nuevos, texto: "Clientes nuevos", tono: "text-sky-300" },
                { icono: CalendarX, valor: p.cancelados, texto: "Turnos cancelados", tono: "text-amber-300" },
                { icono: UserX, valor: p.no_asistieron, texto: "No asistieron", tono: "text-rose-300" },
              ].map(({ icono: Icono, valor, texto, tono }) => (
                <div key={texto} className="rounded-2xl bg-white/[0.04] px-3 py-2.5 ring-1 ring-white/10">
                  <Icono className={`h-5 w-5 ${tono}`} />
                  <div className={`mt-1 font-display text-3xl font-bold tabular-nums ${tono}`}>{valor}</div>
                  <div className="text-sm text-white/65">{texto}</div>
                </div>
              ))}
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Ocupación"
            info="Sobre tus horarios reales de trabajo, descontando descansos y bloqueos, solo en los días que trabajaste y hasta hoy. Agendada: tiempo reservado (los cancelados liberan el horario). Atendida: tiempo de los servicios que cobraste, con turno o por orden de llegada. Cada día tiene un tope de 100%."
          >
            <Barra titulo="Agendada" valor={ind.ocupacionAgendada} color={VIOLETA} />
            <Barra titulo="Atendida" valor={ind.ocupacionAtendida} color="#6ee7b7" />
            <div className="pt-1">
              <Fila titulo="Horas disponibles" valor={p.min_disponible > 0 ? horas(p.min_disponible) : SIN_DATOS} />
              <Fila titulo="Horas atendidas" valor={p.min_disponible > 0 ? horas(p.min_atendido) : SIN_DATOS} />
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Retención de clientes nuevos"
            info={`De tus clientes nuevos del período, cuántos volvieron después (al negocio, con cualquier profesional, o con vos). Solo cuentan los que ya tuvieron al menos ${DIAS_PARA_VOLVER} días para volver; los más recientes se muestran aparte para no bajar el porcentaje. Hacen falta ${MINIMO_CASOS} clientes o más para calcularlo.`}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="font-display text-3xl font-bold tabular-nums">{ind.retencionNegocio === null ? "—" : `${ind.retencionNegocio}%`}</div>
                <div className="text-sm text-white/65">Volvieron al negocio</div>
                {ind.retencionNegocio !== null ? <div className="text-sm text-white/50">{p.volvieron_negocio} de {p.evaluables}</div> : null}
              </div>
              <div>
                <div className="font-display text-3xl font-bold tabular-nums text-violet-300">{ind.retencionPropia === null ? "—" : `${ind.retencionPropia}%`}</div>
                <div className="text-sm text-white/65">Volvieron con vos</div>
                {ind.retencionPropia !== null ? <div className="text-sm text-white/50">{p.volvieron_propio} de {p.evaluables}</div> : null}
              </div>
            </div>
            {ind.retencionNegocio === null ? <p className="text-sm text-white/55">{SIN_DATOS}: hacen falta al menos {MINIMO_CASOS} clientes nuevos con {DIAS_PARA_VOLVER} días o más desde su primera visita.</p> : null}
            <div>
              <Fila titulo="Clientes nuevos atendidos" valor={p.nuevos} />
              <Fila titulo={`Todavía en plazo (menos de ${DIAS_PARA_VOLVER} días)`} valor={p.recientes} />
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Clientes recurrentes"
            info="Clientes que atendiste en el período, según cuántas veces se atendieron con vos en total (hasta el final del período). Recurrentes: los que vinieron 2 veces o más."
          >
            <div className="flex items-center gap-4">
              <div className="shrink-0 text-center">
                <div className="font-display text-3xl font-bold tabular-nums text-violet-300">{ind.recurrentes === null ? "—" : `${ind.recurrentes}%`}</div>
                <div className="text-sm text-white/60">Recurrentes</div>
              </div>
              <div className="min-w-0 flex-1">
                <Fila titulo="Una visita" valor={p.una} />
                <Fila titulo="Dos visitas" valor={p.dos} />
                <Fila titulo="Tres o más" valor={p.tres_mas} />
              </div>
            </div>
            {ind.recurrentes === null && totalVisitas < MINIMO_CASOS ? <p className="text-sm text-white/55">{SIN_DATOS}.</p> : null}
          </Tarjeta>

          <Tarjeta
            titulo="Evolución mensual"
            info={`Tus últimos meses con actividad, hasta el mes del período elegido. La retención de los meses recientes aparece sin datos hasta que sus clientes nuevos tengan ${DIAS_PARA_VOLVER} días para volver.`}
          >
            {evolucion.length === 0 ? (
              <p className="text-base text-white/55">{SIN_DATOS}.</p>
            ) : (
              <div className="space-y-4">
                <MiniGrafico titulo="Turnos atendidos" puntos={evolucion.map((m) => ({ mes: m.mes, valor: m.turnos }))} />
                <MiniGrafico
                  titulo="Ocupación atendida"
                  sufijo="%"
                  puntos={evolucion.map((m) => ({ mes: m.mes, valor: m.min_disponible > 0 ? Math.min(100, Math.round((100 * m.min_atendido) / m.min_disponible)) : null }))}
                />
                <MiniGrafico titulo="Clientes nuevos" puntos={evolucion.map((m) => ({ mes: m.mes, valor: m.nuevos }))} />
                <MiniGrafico titulo="Retención con vos" sufijo="%" puntos={evolucion.map((m) => ({ mes: m.mes, valor: porcentaje(m.volvieron_propio, m.evaluables) }))} />
              </div>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Comparado con el equipo"
            info="Promedio de los profesionales de tu sucursal que atendieron en el período (incluyéndote), con los mismos cálculos. No se muestran nombres ni números de otras personas; con menos de 3 profesionales no se muestra para que no se pueda deducir el de nadie. Inasistencias: turnos en los que el cliente no vino, sobre el total."
          >
            {datos?.equipo ? (
              <>
                <div className="flex items-center gap-4 text-sm text-white/65">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: VIOLETA }} /> Vos</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: GRIS }} /> Promedio del equipo</span>
                </div>
                <div className="space-y-3">
                  <Comparacion titulo="Ocupación atendida" propio={ind.ocupacionAtendida} equipo={datos.equipo.ocupacion} />
                  <Comparacion titulo="Retención propia" propio={ind.retencionPropia} equipo={datos.equipo.retencion_propia} />
                  <Comparacion titulo="Clientes recurrentes" propio={ind.recurrentes} equipo={datos.equipo.recurrentes} />
                  <Comparacion titulo="Inasistencias" propio={ind.inasistencias} equipo={datos.equipo.inasistencias} />
                </div>
              </>
            ) : (
              <p className="text-base text-white/55">{SIN_DATOS} para comparar: hacen falta al menos 3 profesionales con actividad en tu sucursal.</p>
            )}
          </Tarjeta>

          {datos?.asistencia ? (
            <Tarjeta
              titulo="Asistencia y puntualidad"
              info="Sale de tus fichajes del período. Tardanza: entrada registrada después del horario esperado. Los minutos son la suma de todas las tardanzas."
            >
              <div>
                <Fila titulo="Jornadas trabajadas" valor={datos.asistencia.jornadas} />
                <Fila titulo="Llegadas a horario" valor={datos.asistencia.a_horario} tono="text-emerald-300" />
                <Fila titulo="Tardanzas" valor={datos.asistencia.tardanzas} tono={datos.asistencia.tardanzas > 0 ? "text-rose-300" : undefined} />
                <Fila titulo="Minutos de tardanza" valor={`${datos.asistencia.minutos_tarde} min`} />
              </div>
            </Tarjeta>
          ) : null}

          <p className="flex items-center gap-2 px-1 text-xs text-white/45">
            <RefreshCw className="h-3.5 w-3.5" /> Datos reales de Clippr, actualizados al abrir la pestaña.
          </p>
        </div>
      ) : null}
    </div>
  );
}
