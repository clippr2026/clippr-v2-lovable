import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Calculator, CalendarDays, CalendarPlus, ChevronRight, ListChecks, Package, Users, Wallet } from "lucide-react";
import { DetalleIndicador } from "@/components/advisor/detalle-indicador";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { useClientsData } from "@/hooks/use-clients-data";
import { computeMonthlyDetail, fetchMonthlyDetailRaw } from "@/lib/monthly-detail";
import { loadMonthlyPerformance } from "@/lib/monthly-performance";
import { useNoAtendidos } from "@/components/advisor/clientes-perdidos-card";
import { accionesRecomendadas, type Accion } from "@/lib/diagnostico";
import { useRegresoNuevos } from "@/components/clientes/grupo-cliente";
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

/**
 * Las recomendaciones del mes: las mismas en el resumen de Análisis y en Diagnóstico. Salen todas juntas: hasta tener
 * todos los datos se muestran las últimas vistas en el dispositivo, o null si nunca se calcularon.
 */
function useAcciones({ businessId, monthKey, nuevos, ocupacion, diasHabituales, cargando }: DatosAcciones): Accion[] | null {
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
    const lista = clientes.data.map((c) => ({ id: c.id, name: c.name, created_at: c.created_at, status: c.status, vipTag: c.vipTag, grupo: c.grupo }));
    const d = computeMonthlyDetail(monthKey, raw.data, perf.data, lista);
    return { total: d.ventas.total, conProducto: d.ventas.conProducto, conTurno: d.ticket.conTurno, sinTurno: d.ticket.sinTurno };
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
  const resultado = perf.data
    ? { facturacion: perf.data.facturacion, ganancia: perf.data.ganancia, gastos: perf.data.gastosTotal + perf.data.comisionesMedios, comisiones: perf.data.pagoProfesionales }
    : null;
  const r = resumirNoAtendidos(consulta.data?.filas ?? [], null);
  const acciones = accionesRecomendadas({
    nuevos, ventas, resultado, ocupacion, diasHabituales, hayStock: stock.data === true,
    sinDisponibilidad: r.sinDisponibilidad, porPrecio: r.porPrecio, rechazosPorHora: r.porHora,
  });
  const consultas = [consulta, clientes, perf, raw, stock, regreso];
  const listo = !cargando && !!businessId && consultas.every((q) => !q.isLoading);
  // Con una consulta fallida se muestra lo que se pudo calcular, pero no se guarda.
  const completo = listo && !!ocupacion && consultas.every((q) => !q.isError);
  const clave = `${profile?.id}|${businessId}|${activeBranchId ?? "todas"}|${monthKey}|acciones`;
  const guardadas = React.useMemo(
    () => (!listo && profile?.id ? leerUltimo<Accion[]>(clave) : undefined),
    [listo, profile?.id, clave],
  );
  const texto = completo ? JSON.stringify(acciones) : null;
  React.useEffect(() => {
    if (texto && profile?.id) guardarUltimo(clave, JSON.parse(texto));
  }, [texto, profile?.id, clave]);
  return listo ? acciones : (guardadas ?? null);
}

function CalculandoAcciones() {
  return (
    <section className="cj-tarjeta px-4 py-4" role="status">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </h2>
      <p className="cj-suave grid min-h-40 place-items-center text-sm">Calculando…</p>
    </section>
  );
}

const ICONO = { rentabilidad: Wallet, clientes: Users, capacidad: CalendarDays, lugar: CalendarDays, productos: Package, reserva: CalendarPlus, precios: Calculator } as const;

const ETIQUETA = {
  alta: { texto: "Prioridad alta", clase: "cj-rojo bg-rose-500/15" },
  media: { texto: "Prioridad media", clase: "cj-amarillo bg-amber-500/15" },
  oportunidad: { texto: "Oportunidad", clase: "cj-violeta bg-violet-500/15" },
} as const;

/** Resumen en Análisis: las dos recomendaciones principales. Toda la tarjeta lleva a Diagnóstico. */
export function ResumenAcciones({ onVerTodas, ...datos }: DatosAcciones & { onVerTodas: () => void }) {
  const acciones = useAcciones(datos);
  if (!acciones) return <CalculandoAcciones />;
  if (acciones.length === 0) return null;
  const altas = acciones.filter((a) => a.prioridad === "alta").length;
  return (
    <button type="button" onClick={onVerTodas} className="cj-tarjeta w-full touch-manipulation px-4 pt-4 text-left transition active:scale-[0.99]">
      <span className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </span>
      {altas > 0 && <span className="cj-rojo mt-2 inline-block rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-bold">{altas} de prioridad alta</span>}
      <span className="mt-1 block">
        {acciones.slice(0, 2).map((a) => {
          const Icono = ICONO[a.clave];
          return (
            <span key={a.clave} className="cj-linea flex gap-3 border-b py-2.5">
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
        Ver todas las recomendaciones <ChevronRight className="size-4" />
      </span>
    </button>
  );
}

/** Qué hacer, cruzando ocupación, clientes nuevos, ventas y quienes se fueron sin atender. Cada acción con sus datos. */
export function AccionesRecomendadas({
  anterior,
  vsLabel,
  hoy,
  onSimular,
  enfocar,
  onEnfocado,
  ...datos
}: DatosAcciones & {
  anterior: OcupacionPeriodo | null;
  vsLabel: string;
  hoy: string;
  onSimular: () => void;
  /** Se llegó desde el resumen de Análisis: hay que dejar la tarjeta a la vista. */
  enfocar: boolean;
  onEnfocado: () => void;
}) {
  const { monthKey, ocupacion } = datos;
  const navigate = useNavigate();
  const { profile, permissions } = useAuth();
  const esDueno = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [verOcupacion, setVerOcupacion] = React.useState(false);
  const acciones = useAcciones(datos);
  const seccion = React.useRef<HTMLElement | null>(null);
  const hay = !!acciones && acciones.length > 0;
  React.useEffect(() => {
    if (!enfocar || !hay) return;
    seccion.current?.scrollIntoView({ block: "start" });
    onEnfocado();
  }, [enfocar, hay, onEnfocado]);
  if (!acciones) return <CalculandoAcciones />;
  if (acciones.length === 0) return null;
  // Sin permiso para la pantalla de destino, la recomendación se muestra igual, sin el acceso.
  const ir: Record<NonNullable<Accion["destino"]>, { boton: string; abrir: () => void } | null> = {
    ocupacion: { boton: "Ver ocupación", abrir: () => setVerOcupacion(true) },
    precios: { boton: "Simular precios", abrir: onSimular },
    clientes: esDueno || permissions.clientes ? { boton: "Ver clientes", abrir: () => void navigate({ to: "/clients" }) } : null,
    agenda: esDueno || permissions.agenda ? { boton: "Ver agenda", abrir: () => void navigate({ to: "/agenda" }) } : null,
  };
  return (
    <section ref={seccion} className="cj-tarjeta scroll-mt-4 px-4 pt-4">
      <h2 className="cj-texto flex items-center gap-2 text-lg font-bold">
        <ListChecks className="cj-violeta size-5 shrink-0" /> Acciones recomendadas
      </h2>
      <ul className="mt-1">
        {acciones.map((a) => {
          const acceso = a.destino ? ir[a.destino] : null;
          return (
            <li key={a.clave} className="cj-linea border-b py-3 last:border-b-0">
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${ETIQUETA[a.prioridad].clase}`}>
                {ETIQUETA[a.prioridad].texto}
              </span>
              <h3 className="cj-texto mt-1.5 text-[15px] font-bold leading-snug">{a.titulo}</h3>
              <p className="cj-suave mt-0.5 text-sm leading-relaxed">{a.texto}</p>
              {acceso && (
                <button type="button" onClick={acceso.abrir} className="cj-violeta -mb-2 flex min-h-11 touch-manipulation items-center gap-1.5 text-sm font-bold">
                  {acceso.boton} <ArrowRight className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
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
    </section>
  );
}
