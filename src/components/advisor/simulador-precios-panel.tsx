import { leerConfigActual } from "@/lib/config-sucursal";
import * as React from "react";
import { normalizeCommissionRule, type CommissionRule } from "@/lib/commission-rule";
import { ArrowRight, Check, ChevronDown, ChevronLeft, Info, Minus, Plus, Scissors, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { useGuia } from "@/components/advisor/como-se-calcula";
import { fmtAR } from "@/components/dashboard/use-dashboard-data";
import { cn } from "@/lib/utils";
import { computeStandardEffectivePrice, resolveServicePricing, type EmployeeCommissionMap, type EmployeeServiceOverrideMap } from "@/lib/service-pricing";
import { diaAR } from "@/lib/fecha-ar";
import { DIAS_BASE, gruposDeVentas, parteEnEfectivo, periodoBase, proyectar, puntoEquilibrio, sinCorrecciones, unidadesCobradas, type VentaCobrada } from "@/lib/simulador-precios";

const AUMENTO_MAXIMO = 1_000_000;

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
  regla?: CommissionRule;
  /** Primer y último día del período ("2026-12-02"). */
  desde: string;
  hasta: string;
};

const clave = (s: string | null | undefined) => (s ?? "").toLowerCase().trim();

/** Base de la simulación: servicios, ventas cobradas de los últimos 30 días y las reglas de precio y comisión. */
async function cargarBase(businessId: string, branchId: string | null): Promise<Base> {
  const { desde, hasta, hoy } = periodoBase(diaAR(new Date().toISOString()));
  const [catalogo, ajustes, equipo, ventas] = await Promise.all([
    // Solo el catálogo de la sucursal elegida (cada sucursal tiene sus propios servicios y precios).
    (() => {
      let q = supabase.from("price_catalog").select("id,name,price,duration_min,cash_discount").eq("business_id", businessId).eq("active", true).not("duration_min", "is", null);
      if (branchId) q = q.eq("branch_id", branchId);
      return q.order("name");
    })(),
    leerConfigActual(businessId),
    supabase.from("employees").select("id").eq("business_id", businessId).eq("commission_enabled", false),
    fetchAllRows<any>((from, to) => {
      let q = supabase
        .from("payments")
        .select("id,total,items,service_name,employee_id,method,payment_method,splits,adjustment_of_payment_id")
        .eq("business_id", businessId)
        .gte("created_at", `${desde}T00:00:00-03:00`)
        .lt("created_at", `${hoy}T00:00:00-03:00`)
        .not("status", "in", "(anulado,reembolsado,pendiente)")
        .order("id", { ascending: true });
      if (branchId) q = q.or(`branch_id.eq.${branchId},branch_id.is.null`);
      return q.range(from, to) as any;
    }),
  ]);
  if (catalogo.error) throw new Error(catalogo.error.message);
  if (ajustes.error) throw new Error(ajustes.error.message);
  if (equipo.error) throw new Error(equipo.error.message);
  const sinComision = new Set((equipo.data ?? []).map((e) => e.id as string));

  const porServicio = new Map<string, Map<string, VentaCobrada>>();
  for (const v of sinCorrecciones(ventas)) {
    const efectivo = parteEnEfectivo(v);
    for (const u of unidadesCobradas(v)) {
      const k = clave(u.nombre);
      if (!k) continue;
      const grupos = porServicio.get(k) ?? new Map<string, VentaCobrada>();
      const cobrado = Math.round(u.cobrado);
      const grupo = `${v.employee_id ?? ""}|${cobrado}|${efectivo.toFixed(3)}`;
      const g = grupos.get(grupo) ?? { profesionalId: (v.employee_id as string | null) ?? null, cobrado, efectivo, sinComision: sinComision.has(v.employee_id), ventas: 0 };
      g.ventas += u.cantidad;
      grupos.set(grupo, g);
      porServicio.set(k, grupos);
    }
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
    regla: normalizeCommissionRule(schedule._commissionRule),
    desde,
    hasta,
  };
}

const firmado = (n: number) => `${n < 0 ? "-" : "+"}${fmtAR(Math.abs(n))}`;
const tonoDif = (n: number) => (n > 0 ? "cj-verde" : n < 0 ? "cj-rojo" : "cj-texto");
const decimal = (n: number) => n.toFixed(1).replace(".", ",");
const fechaCorta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const nVentas = (n: number) => `${n.toLocaleString("es-AR")} ${n === 1 ? "venta" : "ventas"}`;

/** Precio nuevo que se puede escribir. Mientras se escribe solo vale si está entre los límites; al salir se ajusta. */
function CampoPrecio({ id, valor, min, max, onValor }: { id: string; valor: number; min: number; max: number; onValor: (n: number) => void }) {
  const [texto, setTexto] = React.useState<string | null>(null);
  return (
    <span className="cj-tarjeta flex h-11 w-[8.25rem] items-center gap-0.5 rounded-xl! px-3">
      <span className="cj-verde font-bold">$</span>
      {/* 16 px o más: si no, el iPhone hace zoom al escribir. */}
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={texto ?? valor.toLocaleString("es-AR")}
        onFocus={() => setTexto(valor.toLocaleString("es-AR"))}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, "")) || 0;
          setTexto(n ? n.toLocaleString("es-AR") : "");
          if (n >= min && n <= max) onValor(n);
        }}
        onBlur={() => {
          const n = Number((texto ?? "").replace(/\D/g, "")) || 0;
          if (n && (n < min || n > max)) onValor(Math.min(max, Math.max(min, n)));
          setTexto(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="cj-verde w-full min-w-0 bg-transparent text-right text-lg font-bold tabular-nums outline-none"
      />
    </span>
  );
}

export function SimuladorPrecios({
  businessId,
  branchId,
  onBack,
}: {
  businessId: string | null | undefined;
  branchId: string | null;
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
    <div className="mt-5 space-y-3 pb-12 lg:pb-0">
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
        <Simulacion base={base} />
      )}
    </div>
  );
}

export function Simulacion({ base }: { base: Base }) {
  const totalDe = (s: Servicio) => s.ventas.reduce((a, v) => a + v.ventas, 0);
  // Arranca en el servicio más vendido.
  const [svcId, setSvcId] = React.useState(() => [...base.servicios].sort((a, b) => totalDe(b) - totalDe(a))[0].id);
  const svc = base.servicios.find((s) => s.id === svcId) ?? base.servicios[0];
  const [aumento, setAumento] = React.useState(1000);
  const [lista, setLista] = React.useState(false);
  const guiaPrecios = useGuia();
  const guiaCalculo = useGuia<HTMLTableElement>();
  const [perdidasPedidas, setPerdidas] = React.useState(0);
  // Precio en efectivo escrito a mano; null = sube en la misma proporción que el de lista.
  const [efectivoPedido, setEfectivoPedido] = React.useState<number | null>(null);

  // Precio en efectivo del servicio (el descuento configurado), antes y después.
  const listaNueva = svc.price + aumento;
  const efectivo = computeStandardEffectivePrice(svc.price, svc.cash_discount);
  const efectivoCalculado = computeStandardEffectivePrice(listaNueva, svc.cash_discount);
  const efectivoNuevo = efectivo != null && efectivoPedido != null ? Math.min(efectivoPedido, listaNueva) : efectivoCalculado;
  const aumentoEfectivo = efectivo != null && efectivoNuevo != null ? efectivoNuevo - efectivo : 0;

  const grupos = gruposDeVentas({ servicio: svc, ventas: svc.ventas, aumento, aumentoEfectivo, overrides: base.overrides, comisiones: base.comisiones, regla: base.regla });
  const ventas = totalDe(svc);
  const perdidas = Math.min(perdidasPedidas, ventas);
  const p = proyectar(grupos, perdidas);
  const equilibrio = puntoEquilibrio(grupos);
  const pct = svc.price > 0 ? (aumento / svc.price) * 100 : 0;

  const preciosPropios = svc.ventas.some((v) => {
    const r = resolveServicePricing(svc, v.profesionalId, base.overrides);
    return r.priceOverridden || r.effectivePriceOverridden;
  });
  // Atajos: 5% y 10% de las ventas (de a una cuando son pocas).
  const hayAumento = aumento > 0 || aumentoEfectivo > 0;
  const limite = hayAumento && equilibrio > 0 ? [{ n: equilibrio, texto: "Límite" }] : [];
  const atajos = (
    ventas < 20
      ? [{ n: 0, texto: "0" }, ...limite, { n: 1, texto: "1" }, { n: 2, texto: "2" }]
      : [{ n: 0, texto: "0%" }, ...limite, { n: Math.round(ventas * 0.05), texto: "5%" }, { n: Math.round(ventas * 0.1), texto: "10%" }]
  ).filter((a, i, todos) => a.n <= ventas && todos.findIndex((b) => b.n === a.n) === i);
  // La barra llega hasta donde tiene sentido mirar; con + se puede seguir de a una.
  const topeBarra = Math.min(ventas, Math.max(5, Math.round(ventas * 0.2), equilibrio * 2, perdidas));
  const maxAumento = Math.max(5000, Math.round(svc.price));
  const incluyeDiciembre = [base.desde, base.hasta].some((d) => d.slice(5, 7) === "12");
  const explicarCalculo = () =>
    guiaCalculo.abrir([
      {
        clave: "ganancia",
        titulo: "Resultado después de comisiones",
        texto: `La simulación utiliza los ingresos cobrados (promedio ${fmtAR(Math.round(p.ingresosActuales / ventas))} por venta) y mantiene la proporción de descuentos y promociones.`,
        nota: incluyeDiciembre ? "El período incluye diciembre, un mes de alta demanda: puede no representar un mes normal." : undefined,
      },
    ]);

  return (
    <div className="space-y-3">
      <div className="cj-tarjeta p-4">
        <div className="cj-suave flex items-center gap-2 text-[13px]">
          <Scissors className="cj-violeta size-4" /> Servicio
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
                    setEfectivoPedido(null);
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
        <p className="cj-suave mt-2 text-[13px] leading-snug tabular-nums">
          <b className="cj-texto">{ventas} {ventas === 1 ? "venta cobrada" : "ventas cobradas"} de este servicio</b> en los últimos {DIAS_BASE} días completos (del {fechaCorta(base.desde)} al {fechaCorta(base.hasta)}). No incluye otros servicios ni productos, por eso no coincide con las ventas del mes en Análisis.
        </p>

        <div className="cj-linea mt-3 border-t pt-3">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sim-aumento" className="cj-texto text-base font-bold">Aumento</label>
            <div className="cj-tarjeta flex h-12 items-center gap-1 rounded-xl! px-3">
              <span className="cj-violeta text-xl font-bold">+$</span>
              {/* 16 px o más: si no, el iPhone hace zoom al escribir. */}
              <input
                id="sim-aumento"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={aumento === 0 ? "" : aumento.toLocaleString("es-AR")}
                placeholder="0"
                onChange={(e) => setAumento(Math.min(AUMENTO_MAXIMO, Number(e.target.value.replace(/\D/g, "")) || 0))}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className="cj-violeta w-28 bg-transparent text-right text-2xl font-bold tabular-nums outline-none"
              />
            </div>
          </div>
          <input type="range" min={0} max={Math.max(maxAumento, aumento)} step={100} value={aumento} onChange={(e) => setAumento(Number(e.target.value))} aria-label="Aumento de precio" className="mt-2 h-8 w-full accent-violet-500" />
          <div className="mt-1 grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2">
            <span className="cj-suave text-[13px]">Precio actual</span>
            <span />
            <span className="cj-suave text-right text-[13px]">Nuevo precio</span>
            <label htmlFor="sim-lista" className="min-w-0">
              <span className="cj-suave block text-[13px]">Lista</span>
              <span className="cj-texto block text-lg font-bold leading-tight tabular-nums">{fmtAR(svc.price)}</span>
            </label>
            <ArrowRight className="cj-suave size-5" />
            <CampoPrecio key={`l${svc.id}`} id="sim-lista" valor={listaNueva} min={svc.price} max={svc.price + AUMENTO_MAXIMO} onValor={(n) => setAumento(n - svc.price)} />
            {efectivo != null && efectivoNuevo != null && (
              <>
                <label htmlFor="sim-efectivo" className="min-w-0">
                  <span className="cj-suave block text-[13px]">Efectivo</span>
                  <span className="cj-texto block text-lg font-bold leading-tight tabular-nums">{fmtAR(efectivo)}</span>
                </label>
                <ArrowRight className="cj-suave size-5" />
                <CampoPrecio key={`e${svc.id}`} id="sim-efectivo" valor={efectivoNuevo} min={efectivo} max={listaNueva} onValor={setEfectivoPedido} />
              </>
            )}
          </div>
          {efectivoPedido != null && (
            <button type="button" onClick={() => setEfectivoPedido(null)} className="cj-violeta flex min-h-11 touch-manipulation items-center text-[13px] font-semibold">
              Calcular el efectivo con el descuento de siempre
            </button>
          )}
          <div ref={guiaPrecios.raiz}>
          {guiaPrecios.guia}
          <div data-guia="precio" className="mt-1 flex min-h-11 items-center justify-between gap-2">
            <span className="cj-verde rounded-full bg-emerald-500/15 px-3 py-1 text-sm font-bold tabular-nums">{efectivo != null && Math.abs((aumentoEfectivo / efectivo) * 100 - pct) >= 0.05
                ? `+${decimal(pct)}% en lista · +${decimal((aumentoEfectivo / efectivo) * 100)}% en efectivo`
                : `Aumento del ${decimal(pct)}%`}</span>
            {preciosPropios && (
              <button type="button" aria-label="Profesionales con precio propio" aria-haspopup="dialog" onClick={() => guiaPrecios.abrir([{ clave: "precio", titulo: "Precios propios", texto: "Hay profesionales con precio propio: a cada uno se le suma el mismo importe, en lista y en efectivo." }])} className="grid size-11 shrink-0 touch-manipulation place-items-center">
                <Info className="cj-violeta size-5" />
              </button>
            )}
          </div>
          </div>
          <p className="cj-linea cj-suave flex items-center gap-2 border-t pt-3 text-[13px]">
            <ShieldCheck className="size-4 shrink-0" /> La simulación no modifica tus precios.
          </p>
        </div>
      </div>

      {hayAumento && ventas > 0 && (
        <div className="cj-tarjeta p-4">
          <h3 className="cj-violeta text-base font-bold">Pérdida máxima de ventas tolerable</h3>
          {equilibrio > 0 ? (
            <>
              <div className="cj-texto font-display mt-1 text-2xl font-semibold tabular-nums">
                {nVentas(equilibrio)} · {decimal((equilibrio / ventas) * 100)}%
              </div>
              <p className="cj-texto mt-1 text-sm leading-snug tabular-nums">
                Con este aumento, podrías pasar de {ventas.toLocaleString("es-AR")} a {nVentas(ventas - equilibrio)} mensuales sin reducir tu resultado después de comisiones, según la simulación.
              </p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-violet-500/15">
                <div className="h-full rounded-full bg-violet-500" style={{ width: `${((ventas - equilibrio) / ventas) * 100}%` }} />
              </div>
              <div className="cj-suave mt-1 flex justify-between gap-3 text-[13px] tabular-nums">
                <span>{nVentas(ventas - equilibrio)} necesarias</span>
                <span>{equilibrio.toLocaleString("es-AR")} de margen</span>
              </div>
            </>
          ) : (
            <p className="cj-texto mt-1 text-sm font-semibold leading-snug">Con una sola venta menos ya te quedaría menos que antes.</p>
          )}
        </div>
      )}

      {ventas > 0 && (
        <div className="cj-tarjeta p-4">
          <h3 className="cj-texto text-base font-bold">Simular pérdida de ventas</h3>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span>
              <span className="cj-suave block text-sm">Ventas perdidas por mes</span>
              <span className="cj-texto block text-xl font-bold tabular-nums">
                {perdidas.toLocaleString("es-AR")} · {decimal((perdidas / ventas) * 100).replace(",0", "")}%
              </span>
            </span>
            <span className="flex items-center gap-2">
              <button type="button" aria-label="Una venta perdida menos" disabled={perdidas <= 0} onClick={() => setPerdidas(perdidas - 1)} className="cj-tarjeta cj-texto grid size-11 touch-manipulation place-items-center rounded-full! disabled:opacity-40">
                <Minus className="size-4" />
              </button>
              <button type="button" aria-label="Una venta perdida más" disabled={perdidas >= ventas} onClick={() => setPerdidas(perdidas + 1)} className="cj-tarjeta cj-texto grid size-11 touch-manipulation place-items-center rounded-full! disabled:opacity-40">
                <Plus className="size-4" />
              </button>
            </span>
          </div>
          <input type="range" min={0} max={topeBarra} step={1} value={perdidas} onChange={(e) => setPerdidas(Number(e.target.value))} aria-label="Ventas perdidas por mes" className="mt-1 h-8 w-full accent-violet-500" />
          <div className="mt-1 flex gap-1.5">
            {atajos.map((a) => (
              <button key={a.texto} type="button" aria-pressed={perdidas === a.n} onClick={() => setPerdidas(a.n)} className="cj-chip cj-linea flex min-h-14 min-w-0 flex-1 flex-col! items-center justify-center whitespace-normal! rounded-xl! border px-0.5! leading-tight touch-manipulation">
                <span className="text-base font-bold tabular-nums">{a.texto}</span>
                <span className="text-[11px] font-medium tabular-nums">{a.n === 0 ? "Sin pérdida" : nVentas(a.n)}</span>
              </button>
            ))}
          </div>
          <div className={cn("mt-3 rounded-2xl border p-3.5", p.difGanancia > 0 ? "cj-ganancia" : p.difGanancia < 0 ? "cj-perdida" : "cj-linea")}>
            <div className="cj-suave text-sm">Variación mensual después de comisiones</div>
            <div className={cn(tonoDif(p.difGanancia), "font-display text-3xl font-semibold leading-tight tabular-nums")}>{firmado(p.difGanancia)}</div>
            <div className={cn(tonoDif(p.difGanancia), "mt-0.5 text-sm font-semibold")}>
              {p.difGanancia > 0 ? "Resultado superior al actual" : p.difGanancia < 0 ? "Resultado inferior al actual" : "Resultado igual al actual"}
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-3">
            <span className="cj-suave text-sm">Ventas proyectadas</span>
            <span className="cj-texto text-lg font-bold tabular-nums">{p.ventasProyectadas.toLocaleString("es-AR")}</span>
          </div>
          <p className="cj-suave mt-1 text-[13px] leading-snug">Supone que las ventas perdidas dejan lo mismo, en promedio, que las demás.</p>
        </div>
      )}

      <div className="cj-tarjeta p-4">
        <h3 className="cj-texto text-base font-bold">Resultado mensual estimado</h3>
        {ventas === 0 ? (
          <p className="cj-suave mt-2 text-sm">Sin ventas en el período: no hay base para proyectar.</p>
        ) : (
          <>
            <div className={cn("mt-2.5 rounded-2xl border p-3.5", p.difGanancia > 0 ? "cj-ganancia" : p.difGanancia < 0 ? "cj-perdida" : "cj-linea")}>
              <div className={cn(tonoDif(p.difGanancia), "text-sm font-semibold")}>{p.difGanancia < 0 ? "Resultado que perderías por mes" : "Resultado adicional mensual"}</div>
              <div className={cn(tonoDif(p.difGanancia), "font-display text-[clamp(2rem,10vw,2.5rem)] font-semibold leading-tight tabular-nums")}>{firmado(p.difGanancia)}</div>
              <div className="cj-suave text-[13px]">Después de comisiones, antes de otros gastos.</div>
              <div className="cj-linea mt-2.5 space-y-1 border-t pt-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="cj-texto text-sm">{p.difIngresos < 0 ? "Menos ingresos" : "Ingresos adicionales"}</span>
                  <span className={cn(tonoDif(p.difIngresos), "whitespace-nowrap text-base font-bold tabular-nums")}>{firmado(p.difIngresos)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="cj-texto text-sm">{p.difComisiones < 0 ? "Menos comisiones" : "Comisiones adicionales"}</span>
                  <span className="cj-texto whitespace-nowrap text-base font-bold tabular-nums">{fmtAR(Math.abs(p.difComisiones))}</span>
                </div>
              </div>
            </div>
            {guiaCalculo.guia}
            <table ref={guiaCalculo.raiz} className="mt-2.5 w-full text-[13.5px] tabular-nums">
              <thead>
                <tr className="cj-suave text-[13px]">
                  <th className="pb-1 pt-1 text-left font-normal">Concepto</th>
                  <th className="pb-1 pl-4 pt-1 text-right font-normal">Actual</th>
                  <th className="pb-1 pl-4 pt-1 text-right font-normal">Proyectado</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Ventas", p.ventasActuales.toLocaleString("es-AR"), p.ventasProyectadas.toLocaleString("es-AR")],
                    ["Ingresos", fmtAR(p.ingresosActuales), fmtAR(p.ingresosProyectados)],
                    ["Comisiones", fmtAR(p.comisionesActuales), fmtAR(p.comisionesProyectadas)],
                    ["Resultado", fmtAR(p.gananciaActual), fmtAR(p.gananciaProyectada)],
                  ] as const
                ).map(([nombre, actual, despues]) => (
                  <tr key={nombre} data-guia={nombre === "Resultado" ? "ganancia" : undefined} className="cj-linea border-t">
                    <td className="cj-suave py-2">
                      {nombre === "Resultado" ? (
                        <button type="button" aria-label="Cómo se calcula" aria-haspopup="dialog" onClick={explicarCalculo} className="-my-2 flex min-h-11 touch-manipulation items-center gap-1.5 text-left leading-tight">
                          Resultado <Info className="cj-violeta size-4 shrink-0" />
                        </button>
                      ) : (
                        nombre
                      )}
                    </td>
                    <td className="cj-texto whitespace-nowrap py-2 pl-4 text-right">{actual}</td>
                    <td className="cj-texto whitespace-nowrap py-2 pl-4 text-right font-semibold">{despues}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="cj-suave mt-2 text-[13px] leading-snug">No es la ganancia final: falta descontar los demás gastos del negocio. Cada venta usa la comisión configurada de su profesional en este servicio; un día con una comisión especial no se tiene en cuenta.</p>
          </>
        )}
      </div>

    </div>
  );
}
