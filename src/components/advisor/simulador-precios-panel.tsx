import * as React from "react";
import { ArrowRight, Check, ChevronDown, ChevronLeft, Lightbulb, Minus, Plus, Scissors } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { fmtAR } from "@/components/dashboard/use-dashboard-data";
import { cn } from "@/lib/utils";
import { resolveServicePricing, type EmployeeCommissionMap, type EmployeeServiceOverrideMap } from "@/lib/service-pricing";
import { estimarRiesgo, gruposDeVentas, proyectar, puntoEquilibrio, recomendacion, unidadesCobradas, type NivelRiesgo, type VentaCobrada } from "@/lib/simulador-precios";

const DIAS_BASE = 30;
const fmtDia = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

type Servicio = {
  id: string;
  nombre: string;
  price: number;
  duration_min: number | null;
  cash_discount: number | null;
  /** Ventas cobradas del período, con el profesional y lo cobrado por cada una. */
  ventas: VentaCobrada[];
};
type Base = {
  servicios: Servicio[];
  overrides: EmployeeServiceOverrideMap;
  comisiones: EmployeeCommissionMap | null;
  porPrecio: Record<string, number>;
  desde: Date;
  hasta: Date;
};

const clave = (s: string | null | undefined) => (s ?? "").toLowerCase().trim();

/** Base de la simulación: servicios, ventas cobradas de los últimos 30 días y las reglas de precio y comisión. */
async function cargarBase(businessId: string, branchId: string | null): Promise<Base> {
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - DIAS_BASE * 86_400_000);
  const [catalogo, ajustes, ventas, idos] = await Promise.all([
    supabase.from("price_catalog").select("id,name,price,duration_min,cash_discount").eq("business_id", businessId).eq("active", true).not("duration_min", "is", null).order("name"),
    supabase.from("business_settings").select("schedule").eq("business_id", businessId).maybeSingle(),
    fetchAllRows<any>((from, to) => {
      let q = supabase
        .from("payments")
        .select("id,total,items,service_name,employee_id")
        .eq("business_id", businessId)
        .gte("created_at", desde.toISOString())
        .not("status", "in", "(anulado,reembolsado,pendiente)")
        .order("id", { ascending: true });
      if (branchId) q = q.or(`branch_id.eq.${branchId},branch_id.is.null`);
      return q.range(from, to) as any;
    }),
    (supabase.from("clientes_no_atendidos" as any) as any).select("servicio").eq("business_id", businessId).eq("preferencia", "precio").gte("occurred_at", desde.toISOString()),
  ]);
  if (catalogo.error) throw new Error(catalogo.error.message);
  if (ajustes.error) throw new Error(ajustes.error.message);

  const porServicio = new Map<string, Map<string, VentaCobrada>>();
  for (const v of ventas) {
    for (const u of unidadesCobradas(v)) {
      const k = clave(u.nombre);
      if (!k) continue;
      const grupos = porServicio.get(k) ?? new Map<string, VentaCobrada>();
      const cobrado = Math.round(u.cobrado);
      const g = grupos.get(`${v.employee_id ?? ""}|${cobrado}`) ?? { profesionalId: (v.employee_id as string | null) ?? null, cobrado, ventas: 0 };
      g.ventas += u.cantidad;
      grupos.set(`${v.employee_id ?? ""}|${cobrado}`, g);
      porServicio.set(k, grupos);
    }
  }
  const porPrecio: Record<string, number> = {};
  for (const f of ((idos as any).data ?? []) as Array<{ servicio: string | null }>) {
    const k = clave(f.servicio);
    if (k) porPrecio[k] = (porPrecio[k] ?? 0) + 1;
  }
  const schedule = ((ajustes.data as any)?.schedule ?? {}) as Record<string, unknown>;
  return {
    servicios: ((catalogo.data ?? []) as any[]).map((s) => ({
      id: s.id,
      nombre: s.name,
      price: Number(s.price ?? 0),
      duration_min: s.duration_min,
      cash_discount: s.cash_discount,
      ventas: [...(porServicio.get(clave(s.name))?.values() ?? [])],
    })),
    overrides: (schedule._employeeServiceOverrides ?? {}) as EmployeeServiceOverrideMap,
    comisiones: (schedule._employeeCommissions ?? null) as EmployeeCommissionMap | null,
    porPrecio,
    desde,
    hasta,
  };
}

const CHIP_RIESGO: Record<NivelRiesgo, string> = {
  "Sin aumento": "cj-suave",
  "Sin datos suficientes": "cj-suave",
  Bajo: "cj-verde",
  Medio: "cj-amarillo",
  Alto: "cj-rojo",
};
const firmado = (n: number) => `${n < 0 ? "-" : "+"}${fmtAR(Math.abs(n))}`;
const tonoDif = (n: number) => (n > 0 ? "cj-verde" : n < 0 ? "cj-rojo" : "cj-texto");

export function SimuladorPrecios({
  businessId,
  branchId,
  ocupacionLocal,
  ocupacionPorProfesional,
  onBack,
}: {
  businessId: string | null | undefined;
  branchId: string | null;
  ocupacionLocal: number | null;
  ocupacionPorProfesional: Record<string, number>;
  onBack: () => void;
}) {
  const [base, setBase] = React.useState<Base | "error" | null>(null);
  React.useEffect(() => {
    if (!businessId) return;
    let cancelled = false;
    setBase(null);
    cargarBase(businessId, branchId).then(
      (b) => !cancelled && setBase(b),
      () => !cancelled && setBase("error"),
    );
    return () => {
      cancelled = true;
    };
  }, [businessId, branchId]);

  return (
    <div className="mt-5 space-y-3 pb-28">
      <div className="flex items-center gap-3">
        <button type="button" aria-label="Volver" onClick={onBack} className="cj-tarjeta cj-texto flex h-11 touch-manipulation items-center gap-1 rounded-full! pl-2.5 pr-4 text-sm font-semibold">
          <ChevronLeft className="size-5" /> Volver
        </button>
        <h2 className="cj-texto text-lg font-bold">Simulador de precios</h2>
      </div>
      {base === null ? (
        <div className="cj-tarjeta cj-suave px-4 py-6 text-sm">Cargando tus ventas…</div>
      ) : base === "error" ? (
        <div className="cj-tarjeta cj-rojo px-4 py-6 text-sm">No se pudieron cargar los datos. Volvé a entrar en un momento.</div>
      ) : base.servicios.length === 0 ? (
        <div className="cj-tarjeta cj-suave px-4 py-6 text-sm">Cargá tus servicios con precio en Configuración para simular aumentos.</div>
      ) : (
        <Simulacion base={base} ocupacionLocal={ocupacionLocal} ocupacionPorProfesional={ocupacionPorProfesional} />
      )}
    </div>
  );
}

export function Simulacion({
  base,
  ocupacionLocal,
  ocupacionPorProfesional,
}: {
  base: Base;
  ocupacionLocal: number | null;
  ocupacionPorProfesional: Record<string, number>;
}) {
  const totalDe = (s: Servicio) => s.ventas.reduce((a, v) => a + v.ventas, 0);
  // Arranca en el servicio más vendido.
  const [svcId, setSvcId] = React.useState(() => [...base.servicios].sort((a, b) => totalDe(b) - totalDe(a))[0].id);
  const svc = base.servicios.find((s) => s.id === svcId) ?? base.servicios[0];
  const [aumento, setAumento] = React.useState(1000);
  const [lista, setLista] = React.useState(false);
  const [perdidasPedidas, setPerdidas] = React.useState(0);

  const grupos = gruposDeVentas({ servicio: svc, ventas: svc.ventas, aumento, overrides: base.overrides, comisiones: base.comisiones });
  const ventas = totalDe(svc);
  const perdidas = Math.min(perdidasPedidas, ventas);
  const p = proyectar(grupos, perdidas);
  const pct = svc.price > 0 ? (aumento / svc.price) * 100 : 0;

  // Ocupación de quienes hacen este servicio, ponderada por cuánto lo vende cada uno; sin dato, la del local.
  let peso = 0;
  let suma = 0;
  for (const { profesionalId: id, ventas: n } of svc.ventas) {
    if (!id || ocupacionPorProfesional[id] == null) continue;
    peso += n;
    suma += n * ocupacionPorProfesional[id];
  }
  const { riesgo, factores } = estimarRiesgo({
    aumento,
    pctAumento: pct,
    ventas,
    ocupacionAtendida: peso > 0 ? Math.round(suma / peso) : ocupacionLocal,
    seFueronPorPrecio: base.porPrecio[clave(svc.nombre)] ?? 0,
  });
  const texto = recomendacion({ servicio: svc.nombre, ventas, aumento, pctAumento: pct, riesgo, equilibrio: puntoEquilibrio(grupos) });
  const preciosPropios = svc.ventas.some((v) => resolveServicePricing(svc, v.profesionalId, base.overrides).priceOverridden);
  // Atajos: 5% y 10% de las ventas (de a una cuando son pocas).
  const atajos = [...new Set(ventas < 20 ? [0, 1, 2] : [0, Math.round(ventas * 0.05), Math.round(ventas * 0.1)])].filter((n) => n <= ventas);
  const maxAumento = Math.max(5000, Math.round(svc.price));
  const incluyeDiciembre = base.desde.getMonth() === 11 || base.hasta.getMonth() === 11;

  return (
    <div className="space-y-3">
      <div className="cj-tarjeta p-4">
        <div className="cj-suave flex items-center gap-2 text-[13px]">
          <Scissors className="cj-violeta size-4" /> Servicio seleccionado
        </div>
        {/* Lista propia (la del celular abre una ventana blanca que no combina), desplegada en la misma tarjeta. */}
        <button type="button" aria-haspopup="listbox" aria-expanded={lista} onClick={() => setLista((v) => !v)} className="cj-tarjeta cj-texto mt-1.5 flex min-h-12 w-full touch-manipulation items-center justify-between gap-2 rounded-xl! px-3 text-left text-base font-semibold">
          <span className="min-w-0 truncate">{svc.nombre}</span>
          <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", lista && "rotate-180")} />
        </button>
        {lista && (
          <ul role="listbox" className="cj-tarjeta mt-1.5 max-h-64 overflow-y-auto rounded-xl! p-1">
            {base.servicios.map((s) => (
              <li key={s.id} role="option" aria-selected={s.id === svc.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSvcId(s.id);
                    setPerdidas(0);
                    setLista(false);
                  }}
                  className="cj-texto flex min-h-11 w-full touch-manipulation items-center justify-between gap-2 rounded-lg px-2.5 text-left text-sm font-semibold"
                >
                  <span className="min-w-0">{s.nombre}</span>
                  {s.id === svc.id && <Check className="cj-violeta size-4 shrink-0" />}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="cj-suave mt-2 text-[13px] leading-snug">
          Base: <b className="cj-texto">{ventas} {ventas === 1 ? "venta cobrada" : "ventas cobradas"}</b> en los últimos {DIAS_BASE} días ({fmtDia(base.desde)} al {fmtDia(base.hasta)}).
          {incluyeDiciembre && " Incluye diciembre, un mes de alta demanda: puede no representar un mes normal."}
        </p>

        <div className="cj-linea mt-3 border-t pt-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="cj-suave text-sm">Aumento</span>
            <span className="cj-violeta text-2xl font-bold tabular-nums">+{fmtAR(aumento)}</span>
          </div>
          <input type="range" min={0} max={maxAumento} step={100} value={aumento} onChange={(e) => setAumento(Number(e.target.value))} aria-label="Aumento de precio" className="mt-2 h-8 w-full accent-violet-500" />
          <div className="mt-1 flex items-center justify-between gap-3">
            <div>
              <div className="cj-suave text-[13px]">Precio actual</div>
              <div className="cj-texto text-xl font-bold tabular-nums">{fmtAR(svc.price)}</div>
            </div>
            <ArrowRight className="cj-suave size-5 shrink-0" />
            <div className="text-right">
              <div className="cj-suave text-[13px]">Nuevo precio</div>
              <div className="cj-texto text-xl font-bold tabular-nums">{fmtAR(svc.price + aumento)}</div>
            </div>
          </div>
          <p className="cj-suave mt-1 text-[13px]">
            Aumento del {pct.toFixed(1).replace(".", ",")}%{preciosPropios && " · hay profesionales con precio propio: se les suma el mismo importe"}
          </p>
        </div>
      </div>

      <div className="cj-tarjeta p-4">
        <h3 className="cj-texto text-base font-bold">Simular pérdida de ventas</h3>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="cj-suave text-sm">Ventas menos por mes</span>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Una venta perdida menos" disabled={perdidas <= 0} onClick={() => setPerdidas(perdidas - 1)} className="cj-tarjeta cj-texto grid size-11 touch-manipulation place-items-center rounded-full! disabled:opacity-40">
              <Minus className="size-4" />
            </button>
            <span className="cj-texto w-10 text-center text-xl font-bold tabular-nums">{perdidas}</span>
            <button type="button" aria-label="Una venta perdida más" disabled={perdidas >= ventas} onClick={() => setPerdidas(perdidas + 1)} className="cj-tarjeta cj-texto grid size-11 touch-manipulation place-items-center rounded-full! disabled:opacity-40">
              <Plus className="size-4" />
            </button>
          </div>
        </div>
        {atajos.length > 1 && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {atajos.map((n) => (
              <button key={n} type="button" aria-pressed={perdidas === n} onClick={() => setPerdidas(n)} className="cj-chip cj-linea min-h-9 border touch-manipulation">
                {n === 0 ? "Nadie se va" : ventas < 20 ? `${n} menos` : `${Math.round((n / ventas) * 100)}% menos`}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="cj-tarjeta p-4">
        <h3 className="cj-texto text-base font-bold">Resultado mensual estimado</h3>
        {ventas === 0 ? (
          <p className="cj-suave mt-2 text-sm">Sin ventas en el período: no hay base para proyectar.</p>
        ) : (
          <>
            <div className="mt-2 grid grid-cols-2">
              <div className="pr-3">
                <div className="cj-suave text-[13px]">{p.difIngresos < 0 ? "Menos ingresos" : "Ingresos adicionales"}</div>
                <div className={cn(tonoDif(p.difIngresos), "text-2xl font-bold tabular-nums")}>{firmado(p.difIngresos)}</div>
              </div>
              <div className="cj-linea border-l pl-3">
                <div className="cj-suave text-[13px]">{p.difGanancia < 0 ? "Menos ganancia" : "Ganancia adicional"}</div>
                <div className={cn(tonoDif(p.difGanancia), "text-2xl font-bold tabular-nums")}>{firmado(p.difGanancia)}</div>
              </div>
            </div>
            <table className="cj-linea mt-3 w-full border-t text-sm tabular-nums">
              <thead>
                <tr className="cj-suave text-[13px]">
                  <th className="pb-1 pt-2 text-left font-normal" />
                  <th className="pb-1 pt-2 text-right font-normal">Hoy</th>
                  <th className="pb-1 pt-2 text-right font-normal">Proyectado</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Ventas", String(p.ventasActuales), String(p.ventasProyectadas)],
                    ["Ingresos", fmtAR(p.ingresosActuales), fmtAR(p.ingresosProyectados)],
                    ["Comisiones", fmtAR(p.comisionesActuales), fmtAR(p.comisionesProyectadas)],
                    ["Ganancia", fmtAR(p.gananciaActual), fmtAR(p.gananciaProyectada)],
                  ] as const
                ).map(([nombre, hoy, despues]) => (
                  <tr key={nombre}>
                    <td className="cj-suave py-1">{nombre}</td>
                    <td className="cj-texto py-1 text-right">{hoy}</td>
                    <td className="cj-texto py-1 text-right font-semibold">{despues}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="cj-suave mt-2 text-[12.5px] leading-snug">
              Parte de lo que cobraste de verdad (promedio {fmtAR(Math.round(p.ingresosActuales / ventas))} por venta) y le aplica el aumento en la misma
              proporción, con tus descuentos de siempre. La ganancia solo descuenta las comisiones configuradas.
            </p>
          </>
        )}
      </div>

      <div className="cj-tarjeta p-4">
        <h3 className="cj-texto flex items-center gap-2 text-base font-bold">
          <Lightbulb className="cj-violeta size-5 shrink-0" /> Recomendación del Asesor IA
        </h3>
        <p className="cj-texto mt-2 text-sm leading-relaxed">{texto}</p>
        {aumento > 0 && ventas > 0 && (
          <p className="cj-suave mt-2 text-[13px] leading-snug">
            Riesgo estimado: <b className={CHIP_RIESGO[riesgo]}>{riesgo.toLowerCase()}</b>
            {factores.length > 0 && ` · ${factores.join(" · ")}`}. Es orientativo: no hay forma de saber cuántos clientes dejarían de venir.
          </p>
        )}
      </div>
    </div>
  );
}
