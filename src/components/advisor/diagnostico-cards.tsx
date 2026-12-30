import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Brain, Calculator, CalendarDays, CalendarPlus, ChevronRight, Package, TrendingDown, Users, Wallet, X } from "lucide-react";
import { useMonthlyPerformance } from "@/components/advisor/rendimiento-mensual";
import { enfocarPantalla, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useVolverAlLugar } from "@/hooks/use-volver-al-lugar";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { TarjetaConInfo } from "@/components/advisor/como-se-calcula";
import { DetalleSheet } from "@/components/advisor/rendimiento-detalle";
import { DetalleIndicador } from "@/components/advisor/detalle-indicador";
import { useAuth } from "@/hooks/use-auth";
import { useNombreSucursal } from "@/hooks/use-nombre-sucursal";
import { supabase } from "@/integrations/supabase/client";
import { useClientsData } from "@/hooks/use-clients-data";
import { computeMonthlyDetail, fetchMonthlyDetailRaw } from "@/lib/monthly-detail";
import { comparableUptoDay, loadMonthlyPerformance, monthLabel, shiftMonth, type MonthlyPerformance } from "@/lib/monthly-performance";
import { useNoAtendidos } from "@/components/advisor/clientes-perdidos-card";
import { accionesRecomendadas, UMBRALES, type Accion, type Resultado } from "@/lib/diagnostico";
import { useRegresoNuevos } from "@/components/clientes/grupo-cliente";
import { PASO_RECOMENDACIONES } from "@/lib/analisis-explicacion";
import { guardarUltimo, leerUltimo } from "@/lib/ultimo-calculo";
import { resumirNoAtendidos } from "@/lib/clientes-no-atendidos-resumen";
import { variacionOcupacion, type OcupacionPeriodo } from "@/lib/ocupacion";

type DatosAcciones = {
  businessId: string | null | undefined;
  monthKey: string;
  nuevos: { elegibles: number; volvieron: number } | null;
  ocupacion: OcupacionPeriodo | null;
  diasHabituales: number[];
  /** El análisis del mes (ocupación y clientes nuevos) todavía no terminó. */
  cargando: boolean;
};

const aResultado = (p: MonthlyPerformance): Resultado => ({
  facturacion: p.facturacion,
  ganancia: p.ganancia,
  gastos: p.gastosTotal + p.comisionesMedios,
  comisiones: p.pagoProfesionales,
  ocasionales: p.gastosPorTipo?.find((t) => t.tipo === "Ocasional")?.total ?? 0,
});

/** `dias`: días trabajados del mes con que se calcularon; null si no se pudieron contar. */
type AccionesDelMes = { acciones: Accion[]; dias: number | null };

/**
 * Las recomendaciones del mes: el resumen y la lista completa se abren desde Análisis. Salen todas juntas: hasta tener
 * todos los datos se muestran las últimas vistas en el dispositivo, o null si nunca se calcularon.
 */
function useAcciones({ businessId, monthKey, nuevos, ocupacion, diasHabituales, cargando }: DatosAcciones): AccionesDelMes | null {
  const { activeBranchId, profile } = useAuth();
  const regreso = useRegresoNuevos(businessId ?? null);
  const consulta = useNoAtendidos(businessId, monthKey);
  // Las mismas consultas que Indicadores destacados (y que el detalle de Análisis): no se piden dos veces.
  const clientes = useClientsData(businessId ?? null, { staleTime: 60_000 });
  const perf = useQuery({
    queryKey: ["monthly-performance", businessId, activeBranchId, monthKey, "mes-completo"],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () => loadMonthlyPerformance(businessId!, activeBranchId, monthKey),
  });
  const raw = useQuery({
    queryKey: ["monthly-detail", businessId, activeBranchId, monthKey],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () => fetchMonthlyDetailRaw(businessId!, activeBranchId, monthKey),
  });
  const ventas = React.useMemo(() => {
    if (!perf.data || !raw.data || !clientes.data) return null;
    const lista = clientes.data.map((c) => ({ id: c.id, name: c.name, created_at: c.created_at, status: c.status, vipTag: c.vipTag, grupo: c.grupo, firstVisitAt: c.firstVisitAt }));
    const d = computeMonthlyDetail(monthKey, raw.data, perf.data, lista);
    return { total: d.ventas.total, conProducto: d.ventas.conProducto, soloServicios: d.ticket.soloServicios, conProductos: d.ticket.conProductos, conTurno: d.ticket.conTurno, sinTurno: d.ticket.sinTurno };
  }, [perf.data, raw.data, clientes.data, monthKey]);
  // Productos con unidades para vender en la sucursal.
  const stock = useQuery({
    queryKey: ["hay-stock", businessId, activeBranchId],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: async () => {
      let q = supabase.from("price_catalog").select("id").eq("business_id", businessId!).eq("active", true).is("duration_min", null).gt("stock", 0);
      if (activeBranchId) q = q.eq("branch_id", activeBranchId);
      const { data, error } = await q.limit(1);
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  });
  // El margen se compara igual que en Resumen del negocio: días completos contra los mismos del mes anterior.
  const hoy = cajaDateKeyBA();
  const enCurso = monthKey >= hoy.slice(0, 7);
  const hasta = enCurso ? comparableUptoDay(Number(hoy.slice(8, 10))) : null;
  const comparar = !enCurso || hasta != null;
  const actual = useMonthlyPerformance(businessId ?? null, activeBranchId, monthKey, hasta ?? undefined, enCurso && comparar);
  const previo = useMonthlyPerformance(businessId ?? null, activeBranchId, shiftMonth(monthKey, -1), hasta ?? undefined, comparar);
  const mesActual = enCurso ? actual.data : perf.data;
  const mesPrevio = previo.data?.hasData && previo.data.representative ? previo.data : null;
  const comparacion = comparar && mesActual && mesPrevio ? { actual: aResultado(mesActual), anterior: aResultado(mesPrevio) } : null;
  const resultado = perf.data ? aResultado(perf.data) : null;
  const margenRepresentativo = !!perf.data?.representative && (!enCurso || Number(hoy.slice(8, 10)) >= UMBRALES.diaParaMargen);
  const r = resumirNoAtendidos(consulta.data?.filas ?? [], null);
  const acciones = accionesRecomendadas({
    nuevos, ventas, resultado, margenRepresentativo, comparacion, ocupacion, diasHabituales, hayStock: stock.data === true,
    sinDisponibilidad: r.sinDisponibilidad, porPrecio: r.porPrecio, rechazosPorHora: r.porHora,
  });
  const consultas = [consulta, clientes, perf, raw, stock, regreso, actual, previo];
  const listo = !cargando && !!businessId && consultas.every((q) => !q.isLoading && !q.isPlaceholderData);
  // Con una consulta fallida se muestra lo que se pudo calcular, pero no se guarda.
  const completo = listo && !!ocupacion && consultas.every((q) => !q.isError);
  const clave = `${profile?.id}|${businessId}|${activeBranchId ?? "todas"}|${monthKey}|acciones-v2`;
  const guardadas = React.useMemo(
    () => (!listo && profile?.id ? leerUltimo<AccionesDelMes>(clave) : undefined),
    [listo, profile?.id, clave],
  );
  const delMes: AccionesDelMes = { acciones, dias: ocupacion?.diasTrabajados ?? null };
  const texto = completo ? JSON.stringify(delMes) : null;
  React.useEffect(() => {
    if (texto && profile?.id) guardarUltimo(clave, JSON.parse(texto));
  }, [texto, profile?.id, clave]);
  return listo ? delMes : (guardadas ?? null);
}

/** Encabezado de los consejos del Asesor IA: el cerebro, con un brillo que lo cruza cada tanto. */
function Encabezado() {
  return (
    <>
      <span className="adv-consejo-icono grid size-7 shrink-0 place-items-center rounded-[9px]" aria-hidden>
        <Brain className="size-[18px]" />
      </span>
      Recomendaciones destacadas
    </>
  );
}

function CalculandoAcciones() {
  return (
    <section className="adv-consejo rounded-[20px] border px-4 py-4" role="status">
      <h2 className="adv-consejo-titulo flex items-center gap-2 text-[clamp(0.95rem,4.3vw,1.125rem)] font-bold">
        <Encabezado />
      </h2>
      <p className="cj-suave grid min-h-40 place-items-center text-sm">Calculando…</p>
    </section>
  );
}

/** Sin recomendaciones: con pocos días trabajados se explica por qué; si no, no hay nada para avisar. */
function SinAcciones({ dias }: { dias: number | null }) {
  if (dias == null || dias >= UMBRALES.diasMinimos) return null;
  return (
    <section className="adv-consejo rounded-[20px] border px-4 py-4">
      <h2 className="adv-consejo-titulo flex items-center gap-2 text-[clamp(0.95rem,4.3vw,1.125rem)] font-bold">
        <Encabezado />
      </h2>
      <p className="cj-suave mt-1 text-sm leading-relaxed">
        Todavía hay pocos datos para recomendar algo confiable: hacen falta {UMBRALES.diasMinimos} días trabajados en el mes y hay {dias}.
      </p>
    </section>
  );
}

const ICONO = { rentabilidad: Wallet, margen: TrendingDown, clientes: Users, capacidad: CalendarDays, lugar: CalendarDays, productos: Package, reserva: CalendarPlus, precios: Calculator } as const;

const ETIQUETA = {
  alta: { texto: "Prioridad alta", clase: "cj-rojo bg-rose-500/15" },
  media: { texto: "Prioridad media", clase: "cj-amarillo bg-amber-500/15" },
  oportunidad: { texto: "Oportunidad", clase: "cj-violeta bg-violet-500/15" },
} as const;

type AccesosAcciones = {
  anterior: OcupacionPeriodo | null;
  vsLabel: string;
  hoy: string;
  onSimular: () => void;
};

/** Resumen en Análisis: las dos recomendaciones principales. Al tocarla se abre la pantalla con todas. */
export function ResumenAcciones({ anterior, vsLabel, hoy, onSimular, ...datos }: DatosAcciones & AccesosAcciones) {
  const delMes = useAcciones(datos);
  const sucursal = useNombreSucursal();
  const [abierta, setAbierta] = React.useState(false);
  const { raiz, recordar, volver } = useVolverAlLugar<HTMLButtonElement>();
  const cerrar = () => {
    setAbierta(false);
    volver();
  };
  if (!delMes) return <CalculandoAcciones />;
  const { acciones, dias } = delMes;
  if (acciones.length === 0) return <SinAcciones dias={dias} />;
  const altas = acciones.filter((a) => a.prioridad === "alta").length;
  return (
    <>
    <TarjetaConInfo paso={PASO_RECOMENDACIONES}>
    <button ref={raiz} type="button" aria-haspopup="dialog" onClick={() => { recordar(); setAbierta(true); }} className="adv-consejo w-full touch-manipulation rounded-[20px] border px-4 pt-4 text-left transition active:scale-[0.99]">
      <span className="adv-consejo-titulo flex items-center gap-2 text-[clamp(0.95rem,4.3vw,1.125rem)] font-bold">
        <Encabezado />
      </span>
      {altas > 0 && <span className="cj-rojo mt-2 inline-block rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-bold">{altas} de prioridad alta</span>}
      <span className="mt-1 block">
        {acciones.slice(0, 2).map((a) => {
          const Icono = ICONO[a.clave];
          return (
            <span key={a.clave} className="adv-consejo-linea flex gap-3 border-b py-2.5">
              <Icono className="cj-violeta mt-0.5 size-5 shrink-0" />
              <span className="min-w-0">
                <span className="cj-texto block text-[15px] font-bold leading-snug">{a.titulo}</span>
                <span className="cj-suave mt-0.5 block text-[13px] leading-snug">{a.corto}</span>
              </span>
            </span>
          );
        })}
      </span>
      <span className="cj-violeta flex min-h-12 items-center justify-between text-sm font-bold">
        Ver recomendaciones ({acciones.length}) <ChevronRight className="size-4" />
      </span>
    </button>
    </TarjetaConInfo>
    <Sheet open={abierta} onOpenChange={(open) => !open && cerrar()}>
      <SheetContent onOpenAutoFocus={enfocarPantalla} side="right" hideClose className="cj-hoja outline-none adv-detalle flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl">
        <div className="cj-hoja cj-linea flex shrink-0 items-start justify-between gap-3 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] sm:px-6">
          <SheetHeader className="min-w-0 space-y-0 text-left">
            <SheetTitle className="cj-texto text-2xl font-bold">Recomendaciones</SheetTitle>
            <SheetDescription className="cj-suave text-sm">{[sucursal, monthLabel(datos.monthKey)].filter(Boolean).join(" · ")}</SheetDescription>
          </SheetHeader>
          <button type="button" aria-label="Cerrar" onClick={cerrar} className="cj-tarjeta cj-texto grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full! active:scale-95">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          <div className="cj-tarjeta px-4 pt-1">
            <ListaAcciones acciones={acciones} datos={datos} anterior={anterior} vsLabel={vsLabel} hoy={hoy} onSimular={onSimular} />
          </div>
        </div>
      </SheetContent>
    </Sheet>
    </>
  );
}

/** Cada acción con los datos que la justifican y el acceso a su pantalla. */
function ListaAcciones({ acciones, datos, anterior, vsLabel, hoy, onSimular }: AccesosAcciones & { acciones: Accion[]; datos: DatosAcciones }) {
  const { monthKey, ocupacion } = datos;
  const navigate = useNavigate();
  const { profile, permissions, activeBranchId } = useAuth();
  const esDueno = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [verOcupacion, setVerOcupacion] = React.useState(false);
  // El mismo detalle de Gastos y Comisiones que abre Análisis, con las mismas consultas ya hechas.
  const [detalle, setDetalle] = React.useState<"gastos" | "profesionales" | null>(null);
  const enCurso = monthKey >= hoy.slice(0, 7);
  const hasta = enCurso ? comparableUptoDay(Number(hoy.slice(8, 10))) : null;
  const comparar = !enCurso || hasta != null;
  const negocio = datos.businessId ?? null;
  const mes = useMonthlyPerformance(negocio, activeBranchId, monthKey);
  const hastaAyer = useMonthlyPerformance(negocio, activeBranchId, monthKey, hasta ?? undefined, enCurso && comparar);
  const previo = useMonthlyPerformance(negocio, activeBranchId, shiftMonth(monthKey, -1), hasta ?? undefined, comparar);
  // Sin permiso para la pantalla de destino, la recomendación se muestra igual, sin el acceso.
  const ir: Record<Accion["destino"], { boton: string; abrir: () => void } | null> = {
    ocupacion: { boton: "Ver ocupación", abrir: () => setVerOcupacion(true) },
    gastos: { boton: "Ver gastos", abrir: () => setDetalle("gastos") },
    comisiones: { boton: "Ver comisiones", abrir: () => setDetalle("profesionales") },
    // Inventario es parte de Caja: usa el mismo permiso.
    productos: esDueno || permissions.caja ? { boton: "Ver productos", abrir: () => void navigate({ to: "/inventory" }) } : null,
    precios: { boton: "Simular precios", abrir: onSimular },
    clientes: esDueno || permissions.clientes ? { boton: "Ver clientes", abrir: () => void navigate({ to: "/clients" }) } : null,
    agenda: esDueno || permissions.agenda ? { boton: "Ver agenda", abrir: () => void navigate({ to: "/agenda" }) } : null,
  };
  return (
    <>
      <ul className="mt-1">
        {acciones.map((a) => {
          const acceso = ir[a.destino];
          return (
            <li key={a.clave} className="cj-linea border-b py-3 last:border-b-0">
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${ETIQUETA[a.prioridad].clase}`}>
                {ETIQUETA[a.prioridad].texto}
              </span>
              <h3 className="cj-texto mt-1.5 text-[15px] font-bold leading-snug">{a.titulo}</h3>
              <p className="cj-suave mt-0.5 text-sm leading-snug">{a.dato}</p>
              <p className="cj-texto mt-1.5 text-sm leading-snug">{a.consejo}</p>
              {acceso && (
                <button type="button" onClick={acceso.abrir} className="cj-violeta -mb-2 flex min-h-11 touch-manipulation items-center gap-1.5 text-sm font-bold">
                  {acceso.boton} <ArrowRight className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {mes.data && (
        <DetalleSheet
          kind={detalle}
          onClose={() => setDetalle(null)}
          monthKey={monthKey}
          perf={mes.data}
          prev={previo.data?.hasData && previo.data.representative ? previo.data : null}
          vsLabel={vsLabel}
          compDay={hasta}
          perfCmp={enCurso ? hastaAyer.data : mes.data}
        />
      )}
      <DetalleIndicador
        kind={verOcupacion ? "ocupacion" : null}
        onClose={() => setVerOcupacion(false)}
        monthKey={monthKey}
        ocupacion={ocupacion}
        diferencia={variacionOcupacion(ocupacion, anterior)}
        vsLabel={vsLabel}
        regreso={null}
        hoy={hoy}
      />
    </>
  );
}
