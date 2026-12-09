import * as React from "react";
import { toast } from "sonner";
import { ChevronRight, FileText, Info, KeyRound, Loader2, PiggyBank, Plus, Sparkles, Users, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { SuperficieClippr } from "@/components/settings/shared";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { filtrarMovimientos, resumirPeriodo, retirosPorSocio, type FinanzasCalculo, type GastoFijoDef } from "@/lib/finanzas";
import type { FinanzasDatos } from "@/hooks/use-finanzas";
import { cn } from "@/lib/utils";
import { BotonPrimario, FilaDato, diaBA, fechaHoraCorta, plata } from "./finanzas-ui";
import {
  ConfigInicialDialog, GastoFijoDialog, ImportarGastosFijosDialog, MovimientoFondosDialog, PagarGastoFijoDialog, PinConfigDialog, PinGate, ReservaDialog, RetirarDialog, SociosDialog,
} from "./finanzas-dialogos";
import { abrirReporteFinanzas } from "./reporte-finanzas";
import { FilaMovimiento, MovimientosPantalla } from "./movimientos-finanzas";

const desbloqueos = new Set<string>();

type TabMov = "todos" | "retiros" | "gastos" | "liquidaciones" | "aportes";
const TABS_MOV: Array<{ id: TabMov; l: string; tipos: Array<"retiros" | "gastos" | "liquidaciones" | "aportes" | "ajustes" | "internos"> | null }> = [
  { id: "todos", l: "Todos", tipos: null },
  { id: "retiros", l: "Retiros", tipos: ["retiros"] },
  { id: "gastos", l: "Gastos", tipos: ["gastos"] },
  { id: "liquidaciones", l: "Profesionales", tipos: ["liquidaciones"] },
  { id: "aportes", l: "Aportes/Ajustes", tipos: ["aportes", "ajustes", "internos"] },
];

type Dialogo =
  | { t: "config" }
  | { t: "fondos"; modo: "aporte" | "ajuste" | "traspaso" }
  | { t: "reserva" }
  | { t: "retirar" }
  | { t: "gasto"; gasto: GastoFijoDef | null }
  | { t: "pagar"; gasto: GastoFijoDef }
  | { t: "importar" }
  | { t: "socios" }
  | { t: "pin" }
  | { t: "info"; titulo: string; texto: string; nota?: string }
  | null;

function Seccion({ titulo, icono, accion, pie, children, info }: { titulo: string; icono?: React.ReactNode; accion?: React.ReactNode; pie?: React.ReactNode; info?: () => void; children: React.ReactNode }) {
  return (
    <section className="cj-tarjeta p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[15px] font-bold text-white">
          {icono}
          {titulo}
          {info && (
            <button type="button" onClick={info} aria-label="Más información" className="grid size-7 place-items-center rounded-full text-white/50">
              <Info className="size-4" />
            </button>
          )}
        </div>
        {accion}
      </div>
      {children}
      {pie && <div className="mt-3 flex justify-center border-t border-white/10 pt-3">{pie}</div>}
    </section>
  );
}

const BotonTexto = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="inline-flex items-center gap-0.5 text-sm font-semibold text-primary">
    {children}
  </button>
);

// Explicación corta del asesor según la situación; las advertencias largas solo aparecen al retirar de más.
function textoAsesor(c: FinanzasCalculo): string {
  if (c.retiroRecomendado > 0) return "Cubre las obligaciones pendientes y la reserva mínima. Podés retirar este importe sin comprometer el negocio.";
  if (c.total <= 0) return "No hay fondos disponibles.";
  if (c.obligaciones > c.total) return "Las obligaciones pendientes superan los fondos del negocio.";
  return "Te recomiendo conservar los fondos para cubrir las obligaciones pendientes y la reserva.";
}

export function PantallaFinanzas({
  abierta, onClose, businessId, datos, caja, onCajaCambio,
}: {
  abierta: boolean; onClose: () => void; businessId: string; datos: FinanzasDatos; caja: { efectivo: number; banco: number }; onCajaCambio: () => void;
}) {
  const { session, profile } = useAuth();
  const userId = session?.user?.id ?? "";
  const userName = profile?.full_name || session?.user?.email || "Usuario";
  const [dialogo, setDialogo] = React.useState<Dialogo>(null);
  const [movs, setMovs] = React.useState<null | TabMov>(null);
  const [pinEstado, setPinEstado] = React.useState<"revisando" | "pedir" | "libre">(desbloqueos.has(businessId) ? "libre" : "revisando");
  const [tienePin, setTienePin] = React.useState(false);
  const [pagosAbiertos, setPagosAbiertos] = React.useState(false);
  const [negocio, setNegocio] = React.useState("Mi negocio");
  React.useEffect(() => {
    (supabase as any).from("businesses").select("name").eq("id", businessId).maybeSingle().then(({ data }: any) => data?.name && setNegocio(data.name));
  }, [businessId]);

  React.useEffect(() => {
    if (!abierta) return;
    if (desbloqueos.has(businessId)) return setPinEstado("libre");
    setPinEstado("revisando");
    (supabase as any).rpc("finanzas_check_pin_v1", { p_business: businessId, p_pin: null }).then(({ data }: any) => {
      setTienePin(data !== "sin_pin");
      setPinEstado(data === "sin_pin" ? "libre" : "pedir");
    });
  }, [abierta, businessId]);

  React.useEffect(() => {
    if (abierta && pinEstado === "libre") {
      (supabase as any).rpc("finanzas_check_pin_v1", { p_business: businessId, p_pin: null }).then(({ data }: any) => setTienePin(data !== "sin_pin"));
    }
  }, [abierta, pinEstado, businessId]);

  const c = datos.calculo;
  const yo = datos.socios.find((s) => s.user_id === userId);
  const esPropietario = yo?.role === "owner";
  const hoy = cajaDateKeyBA();
  const inicioMes = new Date(`${hoy.slice(0, 8)}01T00:00:00-03:00`).toISOString();
  const retiros = React.useMemo(() => retirosPorSocio(datos.libro, inicioMes), [datos.libro, inicioMes]);
  const [tabMov, setTabMov] = React.useState<TabMov>("todos");
  const [fijosVerTodos, setFijosVerTodos] = React.useState(false);
  const fijosActivos = React.useMemo(() => [...datos.defs].filter((d) => d.active).sort((x, y) => x.next_due.localeCompare(y.next_due)), [datos.defs]);
  const ultimos = React.useMemo(() => {
    const tipos = TABS_MOV.find((t) => t.id === tabMov)?.tipos ?? null;
    const ids = tipos ? new Set(tipos.flatMap((t) => filtrarMovimientos(datos.movimientos, { tipo: t }, diaBA).map((m) => m.id))) : null;
    return datos.movimientos.filter((m) => !ids || ids.has(m.id)).slice(-3).reverse();
  }, [datos.movimientos, tabMov]);
  const mes = React.useMemo(() => resumirPeriodo(datos.movimientos, inicioMes), [datos.movimientos, inicioMes]);

  const listo = () => {
    setDialogo(null);
    void datos.refresh();
    onCajaCambio();
  };
  const base = { businessId, userName, onClose: () => setDialogo(null), onListo: listo };
  const info = (titulo: string, texto: string, nota?: string) => () => setDialogo({ t: "info", titulo, texto, nota });

  const cuerpo = () => {
    if (pinEstado === "revisando" || datos.loading) {
      return <div className="grid place-items-center py-16"><Loader2 className="size-6 animate-spin text-white/60" /></div>;
    }
    if (datos.error) {
      return <div className="cj-tarjeta p-4 text-sm text-rose-400">No se pudo cargar Finanzas: {datos.error}</div>;
    }
    if (!datos.configurado) {
      return (
        <SuperficieClippr className="space-y-3">
          <div className="flex items-center gap-2 text-lg font-bold text-white"><Sparkles className="size-5 text-violet-300" /> Finanzas</div>
          <p className="text-sm text-white/70">
            Controlá cuánto dinero tiene el negocio, cuánto tiene comprometido, cuánto conviene guardar y cuánto podés retirar. Para empezar, cargá los saldos de arranque.
          </p>
          <BotonPrimario onClick={() => setDialogo({ t: "config" })}>Cargar saldos iniciales</BotonPrimario>
        </SuperficieClippr>
      );
    }
    return (
      <>
        {/* 1. Alan IA */}
        <SuperficieClippr className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white/80"><Sparkles className="size-4 text-violet-300" /> Alan IA · Asesor financiero</div>
          <div>
            <div className="text-sm text-white/65">Recomendado para retirar</div>
            <div className={cn("text-3xl font-extrabold leading-tight tracking-tight tabular-nums", c.retiroRecomendado > 0 ? "text-emerald-400" : "text-rose-500")}>{plata(c.retiroRecomendado)}</div>
            <p className="mt-1.5 text-[13.5px] leading-snug text-white/75">{textoAsesor(c)}</p>
            {c.faltanGastosFijos && (
              <p className="mt-1.5 text-[13px] leading-snug text-amber-300">Cargá tus gastos fijos para que la reserva se tenga en cuenta.</p>
            )}
          </div>
          <BotonPrimario onClick={() => setDialogo({ t: "retirar" })} className="w-full">Retirar dinero</BotonPrimario>
        </SuperficieClippr>

        {/* 2. Fondos del negocio */}
        <Seccion titulo="Fondos del negocio" icono={<Wallet className="size-4 text-sky-300" />}
          info={info("Fondos del negocio", "Es todo el dinero que tiene tu negocio en efectivo y cuentas bancarias, incluyendo la reserva financiera.\n\nLos gastos y las comisiones pendientes se descuentan cuando se pagan.", "Los saldos se basan en los movimientos registrados en Clippr, no en una conexión directa con tu banco.")}
          pie={<BotonTexto onClick={() => setDialogo({ t: "fondos", modo: "aporte" })}>Ajustar o mover fondos <ChevronRight className="size-3.5" /></BotonTexto>}>
          <div className="text-3xl font-extrabold tracking-tight text-white tabular-nums">{plata(c.total)}</div>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div><div className="text-xs text-white/55">Efectivo</div><div className="text-base font-bold tabular-nums text-white">{plata(c.efectivo)}</div></div>
            <div><div className="text-xs text-white/55">Fondos bancarios</div><div className="text-base font-bold tabular-nums text-white">{plata(c.banco)}</div></div>
          </div>
        </Seccion>

        {/* 3. Reserva financiera */}
        <Seccion titulo="Reserva financiera" icono={<PiggyBank className="size-4 text-emerald-300" />}
          info={info("Reserva financiera", "Se recomienda mantener entre 3 y 6 meses de gastos fijos. La reserva no se separa: es el dinero que queda acumulado en los fondos después de cubrir las obligaciones. Es una recomendación, no una condición para retirar.")}
          accion={<BotonTexto onClick={() => setDialogo({ t: "reserva" })}>Objetivo</BotonTexto>}>
          {c.faltanGastosFijos ? (
            <button type="button" onClick={() => setDialogo({ t: "gasto", gasto: null })} className="w-full rounded-2xl bg-amber-400/10 px-4 py-3 text-left text-sm font-semibold text-amber-300">
              Cargar gastos fijos para calcular cuánto dinero tener en reserva
            </button>
          ) : (
            <>
              <div className="text-xs text-white/55">Reserva acumulada</div>
              <div className={cn("text-3xl font-extrabold tracking-tight tabular-nums", c.reservaSeparada >= c.reservaMinima ? "text-emerald-400" : "text-amber-400")}>{plata(c.reservaSeparada)}</div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
                <div className={cn("h-full rounded-full bg-gradient-to-r", c.reservaSeparada >= c.reservaMinima ? "from-emerald-400 to-teal-400" : "from-amber-400 to-orange-400")} style={{ width: `${Math.round(c.progresoReserva * 100)}%` }} />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs text-white/60">
                <span>{Math.round(c.progresoReserva * 100)}% alcanzado</span>
                <span>{c.mesesCubiertos == null ? "—" : Number.isInteger(c.mesesCubiertos) ? c.mesesCubiertos : c.mesesCubiertos.toFixed(1).replace(".", ",")} de {Math.max(3, datos.reserveMeses)} meses</span>
              </div>
              <div className="mt-3 border-t border-white/10 pt-2">
                <FilaDato etiqueta="Gastos fijos mensuales" valor={plata(datos.gastosFijosMes ?? 0)} />
                <FilaDato etiqueta="Objetivo de reserva" valor={plata(c.reservaObjetivo)} fuerte />
              </div>
              {datos.gastosFijosOrigen === "historial" && (
                <p className="mt-1 text-xs text-white/50">Calculado con el promedio de los gastos fijos que cargaste en Caja. Usá “Importar de Caja” en Gastos fijos para que sea exacto.</p>
              )}
            </>
          )}
        </Seccion>

        {/* 4. Gastos fijos y obligaciones pendientes */}
        <Seccion titulo="Gastos fijos" accion={<span className="flex items-center gap-3"><BotonTexto onClick={() => setDialogo({ t: "importar" })}>Importar de Caja</BotonTexto><BotonTexto onClick={() => setDialogo({ t: "gasto", gasto: null })}><Plus className="size-3.5" /> Agregar</BotonTexto></span>}
          info={info("Obligaciones pendientes", "No bajan los fondos disponibles hasta que se pagan, pero sí se tienen en cuenta para calcular el retiro recomendado. Las comisiones incluyen lo ya cobrado que todavía no se liquidó.")}>
          <div className="text-xs text-white/55">Pendiente del período</div>
          <div className={cn("text-2xl font-extrabold tracking-tight tabular-nums", c.obligaciones > 0 ? "text-amber-400" : "text-emerald-400")}>{plata(c.obligaciones)}</div>
          <div className="mt-0.5 text-xs text-white/55">
            {[
              datos.comisionesPendientes > 0 && `Comisiones ${plata(datos.comisionesPendientes)}`,
              datos.fijosPendientes.length > 0 && `Gastos fijos ${plata(datos.fijosPendientes.reduce((s, d) => s + d.amount, 0))}`,
              datos.otrosPendientes.length > 0 && `Otros ${plata(datos.otrosPendientes.reduce((s, o) => s + o.amount, 0))}`,
            ].filter(Boolean).join(" · ") || "Todo cubierto"}
          </div>
          <div className="mt-3 border-t border-white/10 pt-3">
          {fijosActivos.length === 0 ? (
            <div className="text-sm text-white/55">Todavía no cargaste gastos fijos.</div>
          ) : (
            <div className="space-y-2">
              {(fijosVerTodos ? fijosActivos : fijosActivos.slice(0, 3)).map((d) => {
                const dias = Math.round((Date.parse(`${d.next_due}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000);
                const pagadoEsteMes = datos.pagos.some((p) => (p as { def_id?: string | null }).def_id === d.id && diaBA(p.paid_at).slice(0, 7) === hoy.slice(0, 7)) && d.next_due.slice(0, 7) > hoy.slice(0, 7);
                const estado = pagadoEsteMes ? { t: "✓ Pagado", c: "bg-emerald-400/15 text-emerald-300" } : dias < 0 ? { t: `Vencido hace ${-dias} ${dias === -1 ? "día" : "días"}`, c: "bg-rose-400/15 text-rose-300" } : dias === 0 ? { t: "Vence hoy", c: "bg-rose-400/15 text-rose-300" } : dias <= 7 ? { t: `Vence en ${dias} ${dias === 1 ? "día" : "días"}`, c: "bg-amber-400/15 text-amber-300" } : { t: `Faltan ${dias} días`, c: "bg-white/10 text-white/70" };
                return (
                  <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
                    <button type="button" onClick={() => setDialogo({ t: "gasto", gasto: d })} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-sm font-bold text-white">{d.name}</div>
                      <div className="text-xs text-white/55">{plata(d.amount)} · {d.frequency} · vence {d.next_due.split("-").reverse().join("/")}</div>
                      <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", estado.c)}>{estado.t}</span>
                    </button>
                    <button type="button" onClick={() => setDialogo({ t: "pagar", gasto: d })} className="rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-3.5 py-1.5 text-xs font-semibold text-background">Pagar</button>
                  </div>
                );
              })}
            </div>
          )}
          {fijosActivos.length > 3 && (
            <div className="mt-2 flex justify-center"><BotonTexto onClick={() => setFijosVerTodos((v) => !v)}>{fijosVerTodos ? "Ver menos" : `Ver todos (${fijosActivos.length})`}</BotonTexto></div>
          )}
          {datos.pagos.length > 0 && (
            <div className="mt-2">
              <BotonTexto onClick={() => setPagosAbiertos((v) => !v)}>{pagosAbiertos ? "Ocultar historial" : "Historial de pagos"}</BotonTexto>
              {pagosAbiertos && (
                <div className="mt-1">
                  {datos.pagos.map((p) => (
                    <FilaDato key={p.id} etiqueta={<span>{p.name}<span className="block text-xs text-white/45">{fechaHoraCorta(p.paid_at)} · {p.payment_method} · {p.origin === "caja" ? "Caja del día" : "Fondos del negocio"}</span></span>} valor={`−${plata(p.amount)}`} tono="neg" />
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </Seccion>

        {/* 5. Movimientos (incluye retiros personales) */}
        <Seccion titulo="Movimientos" accion={<BotonTexto onClick={() => setMovs(tabMov)}>Ver todo <ChevronRight className="size-3.5" /></BotonTexto>}>
          <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {TABS_MOV.map((t) => (
              <button key={t.id} type="button" onClick={() => setTabMov(t.id)}
                className={cn("shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold ring-1 transition", tabMov === t.id ? "bg-violet-500/30 text-white ring-violet-400/50" : "bg-white/[0.04] text-white/70 ring-white/10")}>
                {t.l}
              </button>
            ))}
          </div>
          {(tabMov === "todos" || tabMov === "retiros") && datos.socios.some((s) => (retiros.get(s.user_id) ?? 0) > 0) && (
            <div className="mb-3 rounded-2xl bg-white/[0.04] px-3 py-2.5 text-sm">
              <div className="text-xs text-white/55">Retiros personales · este mes</div>
              <div className="mt-0.5 font-semibold text-white">
                {datos.socios.filter((s) => (retiros.get(s.user_id) ?? 0) > 0).map((s) => `${(s.full_name || "Sin nombre").split(" ")[0]}: ${plata(retiros.get(s.user_id) ?? 0)}`).join(" · ")}
              </div>
            </div>
          )}
          {ultimos.length === 0 ? <div className="text-sm text-white/55">No hay movimientos para mostrar.</div> : <div className="space-y-2">{ultimos.map((m) => <FilaMovimiento key={m.id} m={m} socios={datos.socios} />)}</div>}
        </Seccion>

        {/* Estadísticas del mes */}
        <Seccion titulo="Este mes" info={info("Este mes", "Resumen de lo que se movió desde el día 1. Los retiros personales y los aportes no son ingresos ni gastos del negocio: no cambian la rentabilidad.")}>
          <FilaDato etiqueta="Ingresos netos de jornadas" valor={plata(mes.ingresosNetos)} tono="pos" />
          <FilaDato etiqueta="Gastos fijos pagados" valor={plata(mes.gastosFijos)} />
          <FilaDato etiqueta="Otros gastos (fondos del negocio)" valor={plata(mes.gastosOperativos)} />
          <FilaDato etiqueta="Liquidaciones y adelantos (fondos)" valor={plata(mes.liquidaciones)} />
          <FilaDato etiqueta="Aportes de capital" valor={plata(mes.aportes)} />
          <FilaDato etiqueta="Retiros personales" valor={plata(mes.retirosPersonales)} />
        </Seccion>

        <div className="flex flex-wrap gap-2 pb-2">
          <button type="button" onClick={() => setDialogo({ t: "socios" })} className="cj-tarjeta inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white"><Users className="size-4" /> Socios y participación</button>
          <button type="button" onClick={() => { if (!abrirReporteFinanzas({ negocio, datos, mes, retiros, socios: datos.socios })) toast.error("Permití las ventanas emergentes para ver el reporte."); }} className="cj-tarjeta inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white"><FileText className="size-4" /> Reporte PDF</button>
          <button type="button" onClick={() => setDialogo({ t: "pin" })} className="cj-tarjeta inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white"><KeyRound className="size-4" /> PIN {tienePin ? "(activado)" : ""}</button>
        </div>
      </>
    );
  };

  return (
    <>
      <PantallaClientes sinBloqueo abierta={abierta} titulo="Finanzas" detalle="Tu dinero, tus obligaciones y tus retiros" soloVolver onClose={onClose}>
        {cuerpo()}
      </PantallaClientes>

      {abierta && pinEstado === "pedir" && (
        <PinGate businessId={businessId} onCancelar={onClose} onDesbloqueado={() => { desbloqueos.add(businessId); setPinEstado("libre"); }} />
      )}

      {movs && (
        <MovimientosPantalla key={movs} abierta onClose={() => setMovs(null)} businessId={businessId} userName={userName} movimientos={datos.movimientos} socios={datos.socios}
          tipoInicial={movs} onCambio={() => { void datos.refresh(); onCajaCambio(); }} />
      )}

      {dialogo?.t === "config" && <ConfigInicialDialog {...base} />}
      {dialogo?.t === "fondos" && <MovimientoFondosDialog {...base} calculo={c} inicial={dialogo.modo} />}
      {dialogo?.t === "reserva" && <ReservaDialog {...base} calculo={c} meses={datos.reserveMeses} reservaActual={datos.reserveAmount} />}
      {dialogo?.t === "retirar" && <RetirarDialog {...base} userId={userId} esPropietario={esPropietario} socios={datos.socios} calculo={c} caja={caja} />}
      {dialogo?.t === "importar" && <ImportarGastosFijosDialog {...base} existentes={datos.defs} />}
      {dialogo?.t === "gasto" && <GastoFijoDialog {...base} gasto={dialogo.gasto} />}
      {dialogo?.t === "pagar" && <PagarGastoFijoDialog {...base} gasto={dialogo.gasto} calculo={c} caja={caja} />}
      {dialogo?.t === "socios" && <SociosDialog businessId={businessId} socios={datos.socios} onClose={() => setDialogo(null)} onListo={listo} />}
      {dialogo?.t === "pin" && <PinConfigDialog businessId={businessId} tienePin={tienePin} onClose={() => setDialogo(null)} onListo={() => { setTienePin(true); setDialogo(null); desbloqueos.delete(businessId); void (supabase as any).rpc("finanzas_check_pin_v1", { p_business: businessId, p_pin: null }).then(({ data }: any) => { setTienePin(data !== "sin_pin"); if (data !== "sin_pin") desbloqueos.add(businessId); }); }} />}
      {dialogo?.t === "info" && (
        <VentanaClippr titulo={dialogo.titulo} onClose={() => setDialogo(null)} conCruz centrada ancho="max-w-sm">
          <p className="whitespace-pre-line text-sm leading-relaxed text-white/75">{dialogo.texto}</p>
          {dialogo.nota && <p className="mt-3 text-xs leading-relaxed text-white/50">{dialogo.nota}</p>}
        </VentanaClippr>
      )}
    </>
  );
}
