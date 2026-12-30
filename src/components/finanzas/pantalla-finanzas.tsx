import * as React from "react";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2, ChevronRight, FileText, History, Image as ImageIcon, Info, KeyRound, Loader2, MoreVertical, Plus, Sparkles, Users, Wallet } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { BUCKET_COMPROBANTES_FINANZAS } from "@/lib/comprobante";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIdentidadComercial } from "@/hooks/use-identidad";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { SuperficieClippr } from "@/components/settings/shared";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { filtrarMovimientos, resumirPeriodo, retirosPorSocio, type FinanzasCalculo, type GastoFijoDef } from "@/lib/finanzas";
import type { FinanzasDatos, PagoGastoFijo } from "@/hooks/use-finanzas";
import { cn } from "@/lib/utils";
import { BotonPrimario, FilaDato, campoCls, diaBA, fechaHoraCorta, plata } from "./finanzas-ui";
import {
  ConfigInicialDialog, GastoFijoDialog, MovimientoFondosDialog, PagarGastoFijoDialog, PinConfigDialog, PinGate, ReservaDialog, RetirarDialog, SociosDialog,
} from "./finanzas-dialogos";
import { CuidarReserva, ReservaAcumulada } from "./reserva-acumulada";
import { Recorrido, pasosVisibles, type PasoRecorrido } from "@/components/ui/recorrido";
import { PASOS_POR_TARJETA, pasosFinanzas, type TarjetaFinanzas } from "@/lib/finanzas-explicacion";
import { abrirReporteFinanzas } from "./reporte-finanzas";
import { FilaMovimiento, ListaMovimientos, MovimientosPantalla } from "./movimientos-finanzas";

const desbloqueos = new Set<string>();

type TabMov = "todos" | "ingresos" | "retiros" | "gastos" | "liquidaciones";
const TABS_MOV: Array<{ id: TabMov; l: string; tipos: Array<"ingresos" | "retiros" | "gastos" | "liquidaciones"> | null }> = [
  { id: "todos", l: "Todos", tipos: null },
  { id: "ingresos", l: "Ingresos", tipos: ["ingresos"] },
  { id: "retiros", l: "Retiros", tipos: ["retiros"] },
  { id: "gastos", l: "Gastos", tipos: ["gastos"] },
  { id: "liquidaciones", l: "Profesionales", tipos: ["liquidaciones"] },
];

type Dialogo =
  | { t: "config" }
  | { t: "fondos"; modo: "aporte" | "ajuste" | "traspaso" }
  | { t: "reserva" }
  | { t: "cuidar-reserva" }
  | { t: "retirar" }
  | { t: "gasto"; gasto: GastoFijoDef | null }
  | { t: "pagar"; gasto: GastoFijoDef }
  | { t: "recurrentes" }
  | { t: "historial" }
  | { t: "anular"; pago: PagoGastoFijo }
  | { t: "socios" }
  | { t: "pin" }
  | null;

function Seccion({ titulo, icono, accion, pie, children, info, refSeccion }: { refSeccion?: React.Ref<HTMLElement>; titulo: string; icono?: React.ReactNode; accion?: React.ReactNode; pie?: React.ReactNode; info?: () => void; children: React.ReactNode }) {
  return (
    <section ref={refSeccion} className="cj-tarjeta scroll-mt-24 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[15px] font-bold text-white">
          {icono}
          {titulo}
          {info && (
            <button type="button" onClick={info} aria-label="Más información" className="-my-1.5 grid size-10 touch-manipulation place-items-center rounded-full text-white/50">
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

const FilaAcceso = ({ icono, children, onClick }: { icono: React.ReactNode; children: React.ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left text-sm font-bold text-white">
    <span className="text-white/60">{icono}</span>
    <span className="flex-1">{children}</span>
    <ChevronRight className="size-4 text-white/45" />
  </button>
);

// Explicación corta del asesor según la situación; las advertencias largas solo aparecen al retirar de más.
function textoAsesor(c: FinanzasCalculo): string {
  if (c.disponibleRetirar > 0) return "Es lo que sobra después de cubrir los pagos pendientes y tu reserva.";
  if (c.total <= 0) return "No hay fondos disponibles.";
  if (c.obligaciones > c.total) return `Te faltan ${plata(c.obligaciones - c.total)} para cubrir todos los pagos pendientes. Te recomiendo priorizarlos.`;
  if (c.faltanGastosFijos) return "Cargá tus gastos fijos para saber cuánto podés retirar sin comprometer el negocio.";
  return "Te recomiendo conservar los fondos para cubrir los pagos pendientes y la reserva.";
}

export function PantallaFinanzas({
  abierta, onClose, businessId, datos, caja, onCajaCambio, sucursal = null, irAPagos = false, incrustada = false,
}: {
  abierta: boolean; onClose: () => void; businessId: string; datos: FinanzasDatos; caja: { efectivo: number; banco: number }; onCajaCambio: () => void; sucursal?: string | null; irAPagos?: boolean; /** Como sección de Caja, sin ventana propia. */ incrustada?: boolean;
}) {
  const { session, profile } = useAuth();
  const userId = session?.user?.id ?? "";
  const userName = profile?.full_name || session?.user?.email || "Usuario";
  const [dialogo, setDialogo] = React.useState<Dialogo>(null);
  const [movs, setMovs] = React.useState<null | TabMov>(null);
  const [pinEstado, setPinEstado] = React.useState<"revisando" | "pedir" | "libre">(desbloqueos.has(businessId) ? "libre" : "revisando");
  const [tienePin, setTienePin] = React.useState(false);
  const navigate = useNavigate();
  // Liquidaciones y Gastos a pagar viven en Caja: se abre esa pestaña.
  const irACaja = (tab: "profesionales" | "gastos") => void navigate({ to: "/cash-register", search: (prev: any) => ({ ...prev, tab }) } as any);
  // Nombre comercial de la sucursal activa (el de su página pública), no el de la principal.
  const negocio = useIdentidadComercial()?.nombre ?? "Mi negocio";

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
  // Estado de un vencimiento (fecha AAAA-MM-DD) para las etiquetas de color.
  const estadoVencimiento = (fecha: string) => {
    const dias = Math.round((Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000);
    const dm = `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
    if (dias < 0) return { t: `Vencido hace ${-dias} ${dias === -1 ? "día" : "días"}`, c: "bg-rose-400/15 text-rose-300" };
    if (dias === 0) return { t: "Vence hoy", c: "bg-rose-400/15 text-rose-300" };
    if (dias <= 7) return { t: `Vence en ${dias} ${dias === 1 ? "día" : "días"} · ${dm}`, c: "bg-amber-400/15 text-amber-300" };
    return { t: `Vence el ${dm}`, c: "bg-white/10 text-white/70" };
  };
  // Comprobante privado: enlace firmado de 5 minutos. La pestaña se abre antes de pedirlo (el iPhone bloquea las que se abren después).
  const verComprobante = async (path: string) => {
    const pestaña = window.open("", "_blank");
    const { data, error } = await (supabase as any).storage.from(BUCKET_COMPROBANTES_FINANZAS).createSignedUrl(path, 300);
    if (error || !data?.signedUrl) {
      pestaña?.close();
      return toast.error("No se pudo abrir el comprobante.");
    }
    if (pestaña) pestaña.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  };
  // Solo se puede anular el último pago vigente de cada gasto (lo mismo controla la base).
  const anulables = React.useMemo(() => {
    const ultimo = new Map<string, PagoGastoFijo>();
    for (const p of datos.pagos) {
      if (p.voided_at || !p.def_id) continue;
      const u = ultimo.get(p.def_id);
      if (!u || p.paid_at > u.paid_at) ultimo.set(p.def_id, p);
    }
    return new Set([...ultimo.values()].map((p) => p.id));
  }, [datos.pagos]);
  const [anulandoPago, setAnulandoPago] = React.useState(false);
  const [menuPago, setMenuPago] = React.useState<string | null>(null);
  const anularPago = async (p: PagoGastoFijo) => {
    if (anulandoPago) return;
    setAnulandoPago(true);
    const { error } = await (supabase as any).rpc("finanzas_anular_pago_gasto_fijo_v1", { p_pago: p.id, p_user_name: userName });
    setAnulandoPago(false);
    if (error) return toast.error(error.message);
    toast.success("Pago anulado. El gasto volvió a pendientes.");
    await datos.refresh();
    onCajaCambio();
    setDialogo({ t: "historial" });
  };
  const fijosActivos = React.useMemo(() => [...datos.defs].filter((d) => d.active).sort((x, y) => x.next_due.localeCompare(y.next_due)), [datos.defs]);
  const ultimos = React.useMemo(() => {
    const tipos = TABS_MOV.find((t) => t.id === tabMov)?.tipos ?? null;
    const ids = tipos ? new Set(tipos.flatMap((t) => filtrarMovimientos(datos.movimientos, { tipo: t }, diaBA).map((m) => m.id))) : null;
    return datos.movimientos.filter((m) => !ids || ids.has(m.id)).slice(-3).reverse();
  }, [datos.movimientos, tabMov]);
  const mes = React.useMemo(() => resumirPeriodo(datos.movimientos, inicioMes), [datos.movimientos, inicioMes]);

  // Desde el aviso de Inicio se llega directo a los gastos pendientes.
  const seccionPagos = React.useRef<HTMLElement>(null);
  const mostrarPagos = abierta && irAPagos && pinEstado === "libre" && !datos.loading && datos.configurado;
  React.useEffect(() => {
    if (!mostrarPagos) return;
    const cuadro = requestAnimationFrame(() => seccionPagos.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(cuadro);
  }, [mostrarPagos]);

  const listo = () => {
    setDialogo(null);
    void datos.refresh();
    onCajaCambio();
  };
  const base = { businessId, branchId: datos.branchId, userName, onClose: () => setDialogo(null), onListo: listo };

  // Guía paso a paso: cada ícono de información la abre en lo que explica.
  const raiz = React.useRef<HTMLDivElement>(null);
  const [guia, setGuia] = React.useState<{ pasos: PasoRecorrido[]; inicio: number } | null>(null);
  const abrirGuia = (tarjeta: TarjetaFinanzas) => () => {
    const claves: readonly string[] = PASOS_POR_TARJETA[tarjeta];
    const todos = pasosFinanzas({ calculo: c, meses: Math.max(1, datos.reserveMeses) });
    const pasos = pasosVisibles(raiz.current, todos.filter((p) => claves.includes(p.clave)));
    if (pasos.length) setGuia({ pasos, inicio: 0 });
  };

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
      <div ref={raiz} className="space-y-3">
        {/* 1. Alan (asesor) */}
        <SuperficieClippr className="space-y-3">
          <div className="flex items-center gap-3">
            <img src="/alan-asesor.jpg" alt="Alan" width={56} height={56} className="size-14 shrink-0 rounded-full object-cover ring-2 ring-violet-400/50" />
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold leading-tight text-white">Alan</div>
              <div className="text-[13px] leading-tight text-white/60">Asesor financiero virtual</div>
            </div>
            <button type="button" onClick={abrirGuia("retirar")} aria-label="Qué es el retiro recomendado" className="-mr-1.5 grid size-10 shrink-0 touch-manipulation place-items-center self-start rounded-full text-white/50">
              <Info className="size-4" />
            </button>
          </div>
          <div data-guia="retirar">
            <div className="text-sm text-white/65">Retiro recomendado</div>
            {c.faltanGastosFijos && c.total > 0 && c.obligaciones <= c.total ? (
              <div className="text-xl font-bold leading-tight text-white">Sin datos suficientes</div>
            ) : (
              <div className={cn("text-3xl font-extrabold leading-tight tracking-tight tabular-nums", c.disponibleRetirar > 0 ? "text-emerald-400" : "text-white")}>{plata(c.disponibleRetirar)}</div>
            )}
            <p className="mt-1.5 text-[13.5px] leading-snug text-white/75">{textoAsesor(c)}</p>
          </div>
          <BotonPrimario onClick={() => setDialogo({ t: "retirar" })} className="w-full">Retirar dinero</BotonPrimario>
        </SuperficieClippr>

        {/* 2. Fondos del negocio */}
        <Seccion titulo="Fondos del negocio" icono={<Wallet className="size-4 text-sky-300" />}
          info={abrirGuia("fondos")}
          pie={<BotonTexto onClick={() => setDialogo({ t: "fondos", modo: "aporte" })}>Gestionar fondos <ChevronRight className="size-3.5" /></BotonTexto>}>
          <div data-guia="fondos">
          <div className="text-3xl font-extrabold tracking-tight text-white tabular-nums">{plata(c.total)}</div>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div><div className="text-xs text-white/55">Efectivo</div><div className="text-base font-bold tabular-nums text-white">{plata(c.efectivo)}</div></div>
            <div><div className="text-xs text-white/55">Fondos bancarios</div><div className="text-base font-bold tabular-nums text-white">{plata(c.banco)}</div></div>
          </div>
          {/* Informativo: lo cobrado que todavía no pasó por un cierre. No se suma a los fondos hasta cerrar la caja. */}
          {(Math.abs(caja.efectivo) >= 1 || Math.abs(caja.banco) >= 1) && (
            <div className="mt-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-white">En la caja sin cerrar</span>
                <span className="text-sm font-extrabold tabular-nums text-emerald-400">{caja.efectivo + caja.banco >= 0 ? "+" : "−"}{plata(Math.abs(caja.efectivo + caja.banco))}</span>
              </div>
              <div className="mt-0.5 text-xs text-white/55">Efectivo {plata(caja.efectivo)} · Cuenta {plata(caja.banco)}</div>
              <div className="mt-0.5 text-xs text-white/45">Se suma a los fondos al cerrar la caja.</div>
            </div>
          )}
          </div>
        </Seccion>

        {/* 3. Obligaciones pendientes: solo lo que falta pagar. Gestión de recurrentes e historial, en sus ventanas. */}
        <Seccion refSeccion={seccionPagos} titulo="Obligaciones pendientes" accion={<BotonTexto onClick={() => setDialogo({ t: "gasto", gasto: null })}><Plus className="size-3.5" /> Agregar</BotonTexto>}
          info={abrirGuia("pendiente")}>
          <div data-guia="pendiente">
          <div className={cn("text-2xl font-extrabold tracking-tight tabular-nums", c.obligaciones > 0 ? "text-amber-400" : "text-emerald-400")}>{plata(c.obligaciones)}</div>
          <div className="mt-3 space-y-2">
            {datos.comisionesPendientes > 0 && (
              <div className="rounded-2xl bg-white/[0.04] px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-bold text-white"><Users className="size-4 text-white/60" /> Profesionales</span>
                  <span className="text-sm font-extrabold tabular-nums text-white">{plata(datos.comisionesPendientes)}</span>
                </div>
                <div className="mt-1 flex justify-end">
                  <BotonTexto onClick={() => irACaja("profesionales")}>Ver liquidaciones <ChevronRight className="size-3.5" /></BotonTexto>
                </div>
              </div>
            )}
            {datos.fijosPendientes.map((d) => {
              const e = estadoVencimiento(d.next_due);
              return (
                <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-white">{d.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/55">
                      <span>{plata(d.pendiente)}</span>
                      {d.cuotas > 1 && <span>{d.cuotas} vencimientos</span>}
                      <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", e.c)}>{e.t}</span>
                    </div>
                  </div>
                  <button type="button" onClick={() => setDialogo({ t: "pagar", gasto: d })} className="rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-3.5 py-1.5 text-xs font-semibold text-background">Pagar</button>
                </div>
              );
            })}
            {datos.otrosPendientes.map((o) => {
              const e = estadoVencimiento(o.due_date);
              return (
                <div key={o.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-white">{o.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/55">
                      <span>{plata(o.amount)}</span>
                      <span>Puntual</span>
                      <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", e.c)}>{e.t}</span>
                    </div>
                  </div>
                  <BotonTexto onClick={() => irACaja("gastos")}>Pagar en Caja <ChevronRight className="size-3.5" /></BotonTexto>
                </div>
              );
            })}
            {datos.fijosPendientes.length === 0 && datos.otrosPendientes.length === 0 && (
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400"><CheckCircle2 className="size-4" /> No tenés gastos pendientes este mes.</div>
            )}
          </div>
          </div>
          <div className="mt-3 divide-y divide-white/10 border-t border-white/10">
            <FilaAcceso icono={<CalendarDays className="size-4" />} onClick={() => setDialogo({ t: "recurrentes" })}>Gestionar gastos recurrentes</FilaAcceso>
            <FilaAcceso icono={<History className="size-4" />} onClick={() => setDialogo({ t: "historial" })}>Historial de pagos</FilaAcceso>
          </div>
        </Seccion>

        {/* 4. Reserva financiera */}
        <ReservaAcumulada calculo={c} meses={Math.max(1, datos.reserveMeses)} onInfo={abrirGuia("reserva")}
          onObjetivo={() => setDialogo({ t: "reserva" })} onCuidar={() => setDialogo({ t: "cuidar-reserva" })} onCargarGastos={() => setDialogo({ t: "gasto", gasto: null })} />

        {/* 5. Movimientos (incluye retiros personales) */}
        <Seccion titulo="Movimientos" info={abrirGuia("movimientos")} accion={<BotonTexto onClick={() => setMovs(tabMov)}>Ver todo <ChevronRight className="size-3.5" /></BotonTexto>}>
          <select value={tabMov} onChange={(e) => setTabMov(e.target.value as TabMov)} aria-label="Filtrar movimientos" data-guia="movimientos" className={cn(campoCls, "mb-3")}>
            {TABS_MOV.map((t) => <option key={t.id} value={t.id}>{t.l}</option>)}
          </select>
          {tabMov === "retiros" && datos.socios.some((s) => (retiros.get(s.user_id) ?? 0) > 0) && (
            <div className="mb-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
              <div className="text-xs text-white/55">Retiros personales · este mes</div>
              {datos.socios.filter((s) => (retiros.get(s.user_id) ?? 0) > 0).map((s) => (
                <div key={s.user_id} className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-white">{(s.full_name || "Sin nombre").split(" ")[0]}</span>
                  <span className="text-lg font-extrabold tabular-nums text-white">{plata(retiros.get(s.user_id) ?? 0)}</span>
                </div>
              ))}
            </div>
          )}
          {ultimos.length === 0 ? <div className="text-sm text-white/55">No hay movimientos para mostrar.</div> : <div data-guia="movimientos"><ListaMovimientos>{ultimos.map((m) => <FilaMovimiento key={m.id} m={m} socios={datos.socios} />)}</ListaMovimientos></div>}
        </Seccion>
      </div>
    );
  };

  return (
    <>
      {incrustada ? (
        <div className="mx-auto w-full max-w-3xl space-y-3 pb-4">{cuerpo()}</div>
      ) : (
      <PantallaClientes sinBloqueo abierta={abierta} titulo="Finanzas" detalle={sucursal ? `${sucursal} · tu dinero, tus obligaciones y tus retiros` : "Tu dinero, tus obligaciones y tus retiros"} soloVolver onClose={onClose}>
        {cuerpo()}
      </PantallaClientes>
      )}

      {abierta && pinEstado === "pedir" && (
        <PinGate businessId={businessId} onCancelar={onClose} onDesbloqueado={() => { desbloqueos.add(businessId); setPinEstado("libre"); }} />
      )}

      {movs && (
        <MovimientosPantalla key={movs} abierta onClose={() => setMovs(null)} businessId={businessId} userName={userName} movimientos={datos.movimientos} socios={datos.socios}
          tipoInicial={movs} onCambio={() => { void datos.refresh(); onCajaCambio(); }} />
      )}

      {guia && <Recorrido raiz={raiz} pasos={guia.pasos} inicio={guia.inicio} onCerrar={() => setGuia(null)} />}

      {dialogo?.t === "config" && <ConfigInicialDialog {...base} />}
      {dialogo?.t === "fondos" && <MovimientoFondosDialog {...base} calculo={c} inicial={dialogo.modo} />}
      {dialogo?.t === "cuidar-reserva" && <CuidarReserva gastosMensuales={c.faltanGastosFijos ? 0 : c.gastosFijosMensuales} onClose={() => setDialogo(null)} />}
      {dialogo?.t === "reserva" && <ReservaDialog {...base} calculo={c} meses={datos.reserveMeses} reservaActual={datos.reserveAmount} />}
      {dialogo?.t === "retirar" && <RetirarDialog {...base} userId={userId} esPropietario={esPropietario} socios={datos.sociosQueRetiran} calculo={c} caja={caja} />}
      {dialogo?.t === "gasto" && <GastoFijoDialog {...base} gasto={dialogo.gasto} />}
      {dialogo?.t === "pagar" && <PagarGastoFijoDialog {...base} gasto={dialogo.gasto} calculo={c} caja={caja} />}
      {dialogo?.t === "recurrentes" && (
        <VentanaClippr
          titulo="Gastos recurrentes"
          subtitulo="Tocá un gasto para cambiar su importe, vencimiento o frecuencia"
          onClose={() => setDialogo(null)}
          footer={<BotonPrimario onClick={() => setDialogo({ t: "gasto", gasto: null })}><Plus className="size-4" /> Agregar gasto</BotonPrimario>}
        >
          {fijosActivos.length === 0 ? (
            <div className="text-sm text-white/55">Todavía no cargaste gastos recurrentes.</div>
          ) : (
            <div className="space-y-2">
              {fijosActivos.map((d) => {
                const pendiente = datos.fijosPendientes.some((p) => p.id === d.id);
                const pagosDelMes = pendiente ? [] : datos.pagos.filter((p) => !p.voided_at && (p as { def_id?: string | null }).def_id === d.id && diaBA(p.paid_at).slice(0, 7) === hoy.slice(0, 7));
                const pagadoEsteMes = pagosDelMes.length > 0;
                const e = estadoVencimiento(d.next_due);
                return (
                  <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-3 py-2.5">
                    <button type="button" onClick={() => setDialogo({ t: "gasto", gasto: d })} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-sm font-bold text-white">{d.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/55">
                        {/* Ya pagado: se muestra lo que se pagó de verdad, que puede no ser el importe habitual. */}
                        <span>{plata(pagadoEsteMes ? pagosDelMes.reduce((t, p) => t + p.amount, 0) : d.amount)}</span>
                        {pagadoEsteMes ? (
                          <span className="inline-block rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">✓ Pagado este mes</span>
                        ) : (
                          <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", e.c)}>{e.t}</span>
                        )}
                      </div>
                      {pagadoEsteMes && (
                        <div className="mt-1 text-xs text-white/45">Próximo {d.next_due.slice(8, 10)}/{d.next_due.slice(5, 7)}: {plata(d.amount)}</div>
                      )}
                    </button>
                    {pendiente && (
                      <button type="button" onClick={() => setDialogo({ t: "pagar", gasto: d })} className="rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-3.5 py-1.5 text-xs font-semibold text-background">Pagar</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </VentanaClippr>
      )}
      {dialogo?.t === "historial" && (
        <VentanaClippr titulo="Historial de pagos" subtitulo="Gastos recurrentes ya pagados" onClose={() => setDialogo(null)}>
          {datos.pagos.length === 0 ? (
            <div className="text-sm text-white/55">Todavía no hay pagos registrados.</div>
          ) : (
            <div>
              {datos.pagos.map((p) => {
                const anulado = !!p.voided_at;
                return (
                  <FilaDato
                    key={p.id}
                    etiqueta={
                      <span className={cn(anulado && "opacity-60")}>
                        {p.name}
                        {anulado && <span className="ml-2 inline-block rounded-full bg-rose-400/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">Anulado</span>}
                        <span className="block text-xs text-white/45">{fechaHoraCorta(p.paid_at)} · {p.payment_method} · {p.origin === "caja" ? "Caja del día" : "Fondos acumulados"}</span>
                        {anulado && (
                          <span className="block text-xs text-white/45">Anulado el {fechaHoraCorta(p.voided_at as string)}{p.voided_by ? ` por ${p.voided_by}` : ""}</span>
                        )}
                        <span className="mt-0.5 flex flex-wrap gap-x-4">
                          {p.receipt_path && (
                            <button type="button" onClick={() => void verComprobante(p.receipt_path as string)} className="flex items-center gap-1 text-xs font-semibold text-violet-300">
                              <ImageIcon className="size-3.5" /> Ver comprobante
                            </button>
                          )}
                        </span>
                      </span>
                    }
                    valor={
                      <span className="flex items-center gap-1 whitespace-nowrap">
                        {anulado ? <span className="line-through">{plata(p.amount)}</span> : `−${plata(p.amount)}`}
                        {anulables.has(p.id) && (
                          <span className="relative">
                            <button
                              type="button"
                              aria-label="Más opciones"
                              onClick={() => setMenuPago((m) => (m === p.id ? null : p.id))}
                              className="grid size-8 place-items-center rounded-full text-white/60 hover:bg-white/10"
                            >
                              <MoreVertical className="size-4" />
                            </button>
                            {menuPago === p.id && (
                              <span className="absolute right-0 top-9 z-20 block min-w-[150px] overflow-hidden rounded-xl border border-white/10 bg-background shadow-xl">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuPago(null);
                                    setDialogo({ t: "anular", pago: p });
                                  }}
                                  className="block w-full px-4 py-3 text-left text-sm font-semibold text-rose-400 hover:bg-white/5"
                                >
                                  Anular pago
                                </button>
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    }
                    tono={anulado ? undefined : "neg"}
                  />
                );
              })}
            </div>
          )}
        </VentanaClippr>
      )}
      {dialogo?.t === "anular" && (
        <VentanaClippr
          titulo="Anular pago"
          subtitulo={dialogo.pago.name}
          onClose={() => setDialogo({ t: "historial" })}
          footer={
            <BotonPrimario onClick={() => void anularPago(dialogo.pago)} disabled={anulandoPago} className="bg-none bg-rose-600">
              {anulandoPago ? <Loader2 className="size-4 animate-spin" /> : null} Anular pago
            </BotonPrimario>
          }
        >
          <div className="text-sm text-white/80">
            Se anula el pago de <b>{plata(dialogo.pago.amount)}</b> del {fechaHoraCorta(dialogo.pago.paid_at)}.
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-white/65">
            <li>El gasto vuelve a Obligaciones pendientes con su vencimiento.</li>
            <li>El dinero vuelve a {dialogo.pago.origin === "caja" ? "la caja del día" : "los fondos acumulados"}.</li>
            <li>El pago queda en el historial como «Anulado».</li>
          </ul>
        </VentanaClippr>
      )}
      {dialogo?.t === "socios" && <SociosDialog businessId={businessId} socios={datos.socios} onClose={() => setDialogo(null)} onListo={listo} />}
      {dialogo?.t === "pin" && <PinConfigDialog businessId={businessId} tienePin={tienePin} onClose={() => setDialogo(null)} onListo={() => { setTienePin(true); setDialogo(null); desbloqueos.delete(businessId); void (supabase as any).rpc("finanzas_check_pin_v1", { p_business: businessId, p_pin: null }).then(({ data }: any) => { setTienePin(data !== "sin_pin"); if (data !== "sin_pin") desbloqueos.add(businessId); }); }} />}
    </>
  );
}
