import * as React from "react";
import { CheckCircle2, Store, User, Users } from "lucide-react";
import { toast } from "sonner";
import { VentanaSuscripcion } from "@/components/suscripcion/ventana";
import { PLANES, fechaCorta, guardarPlanes, type PlanClave, type Suscripcion } from "@/lib/suscripcion-admin";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const ORDEN: PlanClave[] = ["individual", "equipo", "negocio"];
const ICONO: Record<PlanClave, React.ComponentType<{ className?: string }>> = { individual: User, equipo: Users, negocio: Store };

/**
 * Selector de planes por sucursal: cuántos planes de cada tipo contrata el negocio (contador − / +) y qué plan tiene
 * cada sucursal. El servidor valida todo (no menos planes que sucursales activas, plan compatible con los integrantes)
 * y el cambio entra en el próximo pago. Vale para todo negocio; lo abren Mi suscripción y el alta de una sucursal.
 */
export function SelectorPlanes({
  negocio,
  sus,
  nuevaSucursal,
  onCerrar,
  onGuardado,
}: {
  negocio: string;
  sus: Suscripcion;
  nuevaSucursal?: string | null;
  onCerrar: () => void;
  onGuardado: (s: Suscripcion) => void;
}) {
  const sucursales = sus.detalle.filter((d) => !d.reservado && d.id);
  const inicialAsig = React.useMemo(() => Object.fromEntries(sucursales.map((d) => [d.id as string, d.plan])) as Record<string, PlanClave>, [sus]); // eslint-disable-line react-hooks/exhaustive-deps
  const [asig, setAsig] = React.useState<Record<string, PlanClave>>(inicialAsig);
  const [cupos, setCupos] = React.useState<Record<PlanClave, number>>({ ...sus.cupos });
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  const usados = (p: PlanClave, a = asig) => Object.values(a).filter((x) => x === p).length;
  const precio = (p: PlanClave) => sus.precio_especial ?? sus.planes[p].precio;
  const total = ORDEN.reduce((t, p) => t + cupos[p] * precio(p), 0);
  const cambio = ORDEN.some((p) => cupos[p] !== sus.cupos[p]) || Object.keys(asig).some((k) => asig[k] !== inicialAsig[k]);
  const nueva = nuevaSucursal ? sucursales.find((d) => d.id === nuevaSucursal) : null;
  const max = (p: PlanClave) => sus.planes[p].max;

  const cambiarCupo = (p: PlanClave, n: number) => {
    if (n < usados(p)) {
      setAviso(`Tenés ${usados(p)} ${usados(p) === 1 ? "sucursal" : "sucursales"} con Plan ${PLANES[p]}. Para tener menos planes, primero deshabilitá una sucursal desde Configuración → Sucursales o pasala a otro plan.`);
      return;
    }
    setAviso(null);
    setCupos((c) => ({ ...c, [p]: Math.min(50, n) }));
  };

  const cambiarPlanSucursal = (id: string, p: PlanClave) => {
    const d = sucursales.find((x) => x.id === id);
    if (!d || asig[id] === p) return;
    const m = max(p);
    if (m != null && d.integrantes > m) {
      setAviso(`${d.nombre} tiene ${d.integrantes} integrantes y el Plan ${PLANES[p]} permite hasta ${m}. Primero quitá integrantes de esa sucursal.`);
      return;
    }
    setAviso(null);
    const anterior = asig[id];
    const nuevaAsig = { ...asig, [id]: p };
    setAsig(nuevaAsig);
    // La sucursal se lleva su lugar: suma uno en el plan nuevo si hace falta y libera el del plan anterior.
    setCupos((c) => ({
      ...c,
      [p]: Math.max(c[p], usados(p, nuevaAsig)),
      [anterior]: Math.max(usados(anterior, nuevaAsig), c[anterior] - 1),
    }));
  };

  const confirmar = async () => {
    setGuardando(true);
    try {
      const s = await guardarPlanes(negocio, cupos, asig);
      toast.success("Planes actualizados");
      onGuardado(s);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo guardar. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <VentanaSuscripcion
      titulo={nueva ? `Plan de ${nueva.nombre}` : "Planes de tu negocio"}
      onCerrar={onCerrar}
      pie={
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-white/70">Nuevo total mensual</span>
            {sus.estado === "sin_cargo" ? (
              <span>
                <span className="mr-2 text-sm tabular-nums text-white/45 line-through">{pesos(total)}</span>
                <span className="font-display text-xl font-bold text-emerald-300">Sin cargo</span>
              </span>
            ) : (
              <span className="font-display text-xl font-bold tabular-nums">{pesos(total)}</span>
            )}
          </div>
          <button
            type="button"
            disabled={guardando || (!cambio && !nueva)}
            onClick={() => void confirmar()}
            className="h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50"
          >
            {guardando ? "Guardando…" : nueva ? "Confirmar plan" : "Confirmar cambio"}
          </button>
        </>
      }
    >
      {nueva ? <p className="text-sm text-white/70">Elegí el plan para tu sucursal nueva. Podés cambiarlo cuando quieras desde Mi suscripción.</p> : null}

      <div className="space-y-2">
        {ORDEN.map((p) => {
          const Icono = ICONO[p];
          const m = max(p);
          return (
            <div key={p} className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 ${cupos[p] > 0 ? "border-violet-400/60 bg-violet-500/10" : "border-white/10 bg-white/[0.03]"}`}>
              <Icono className="h-7 w-7 shrink-0 text-violet-300" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold">{PLANES[p]}</div>
                <div className="text-base font-semibold tabular-nums">{pesos(precio(p))} / mes</div>
                <div className="text-sm text-white/60">1 sucursal · {m == null ? "Sin límite de integrantes" : m === 1 ? "1 integrante" : `Hasta ${m} integrantes`}</div>
              </div>
              <button type="button" aria-label={`Quitar Plan ${PLANES[p]}`} onClick={() => cambiarCupo(p, cupos[p] - 1)} disabled={cupos[p] <= 0} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.06] text-xl font-semibold ring-1 ring-white/10 disabled:opacity-35">
                −
              </button>
              <span className="w-7 text-center font-display text-2xl font-bold tabular-nums">{cupos[p]}</span>
              <button type="button" aria-label={`Agregar Plan ${PLANES[p]}`} onClick={() => cambiarCupo(p, cupos[p] + 1)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-xl font-semibold text-white">
                +
              </button>
            </div>
          );
        })}
        <div className="flex items-center gap-2 px-1 text-sm text-white/70">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" /> Todos los planes incluyen todas las funcionalidades. El dueño cuenta como integrante.
        </div>
      </div>

      {aviso ? <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-100">{aviso}</div> : null}

      <div>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Plan de cada sucursal</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          {sucursales.map((d) => (
            <div key={d.id} className={`border-t border-white/10 py-2.5 first:border-t-0 ${d.id === nuevaSucursal ? "-mx-3.5 bg-violet-500/10 px-3.5" : ""}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-base font-semibold">{d.nombre}</span>
                <span className="shrink-0 text-sm text-white/55">{d.integrantes} {d.integrantes === 1 ? "integrante" : "integrantes"}</span>
              </div>
              <div className="mt-1.5 flex gap-1.5">
                {ORDEN.map((p) => {
                  const m = max(p);
                  const noEntra = m != null && d.integrantes > m;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => cambiarPlanSucursal(d.id as string, p)}
                      className={`h-9 flex-1 rounded-full text-sm font-semibold ${asig[d.id as string] === p ? "bg-gradient-to-r from-sky-400 to-violet-500 text-white" : "bg-white/[0.06] text-white/80 ring-1 ring-white/10"} ${noEntra ? "opacity-40" : ""}`}
                    >
                      {PLANES[p]}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Resumen</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          {ORDEN.filter((p) => cupos[p] > 0).map((p) => {
            const nombres = sucursales.filter((d) => asig[d.id as string] === p).map((d) => d.nombre);
            const libres = cupos[p] - nombres.length;
            return (
              <div key={p} className="flex items-start justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0">
                <div className="min-w-0">
                  <div className="text-base font-semibold">
                    {PLANES[p]} × {cupos[p]}
                  </div>
                  <div className="text-sm text-white/60">
                    {[nombres.join(", "), libres > 0 ? `${libres} ${libres === 1 ? "lugar reservado" : "lugares reservados"} para una próxima sucursal` : ""].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="shrink-0 text-base font-semibold tabular-nums">{pesos(cupos[p] * precio(p))}</div>
              </div>
            );
          })}
          <div className="flex items-baseline justify-between border-t border-white/10 py-2.5 text-sm text-white/60">
            <span>Total mensual actual</span>
            <span className="tabular-nums">{pesos(sus.bruto)}</span>
          </div>
        </div>
        <p className="mt-2 px-1 text-sm text-white/55">
          {sus.estado === "sin_cargo"
            ? "Tu negocio usa Clippr sin cargo: el importe es solo de referencia."
            : sus.estado === "prueba"
              ? `Durante la prueba no se cobra nada. Este total se paga al activar la suscripción (vence el ${fechaCorta(sus.vence)}).`
              : `El nuevo total se aplica desde tu próximo pago (${fechaCorta(sus.vence)}). No se cobran diferencias proporcionales.`}
          {sus.descuento > 0 ? " Tu descuento se aplica sobre este total." : ""}
        </p>
      </div>
    </VentanaSuscripcion>
  );
}
