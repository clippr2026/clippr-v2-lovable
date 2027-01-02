import * as React from "react";
import { Check, ChevronDown, Store, User, Users } from "lucide-react";
import { toast } from "sonner";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { cuposDePlanes, entraEnPlan, lugaresOcupados, ORDEN_PLANES, precioPlan, totalPlanes, vigenciaCambio, type Asignacion } from "@/lib/planes-sucursal";
import { nombreCortoSucursal } from "@/lib/sucursales";
import { PLANES, fechaCorta, guardarPlanes, textoIntegrantes, type PlanClave, type Suscripcion } from "@/lib/suscripcion-admin";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const ICONO: Record<PlanClave, React.ComponentType<{ className?: string }>> = { individual: User, equipo: Users, negocio: Store };
const cuantos = (n: number) => `${n} ${n === 1 ? "integrante" : "integrantes"}`;

/**
 * Plan de cada sucursal: se elige directamente en su fila. El servidor valida todo (el plan tiene que alcanzar para los
 * integrantes) y el importe nuevo entra en el próximo pago. Vale para todo negocio; lo abren Mi suscripción y el alta de
 * una sucursal. Las sucursales se agregan o archivan solo desde Configuración → Sucursales.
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
  const inicial = React.useMemo(() => Object.fromEntries(sus.detalle.filter((d) => !d.reservado && d.id).map((d) => [d.id as string, d.plan])) as Asignacion, [sus]);
  const [asig, setAsig] = React.useState<Asignacion>(inicial);
  const [quitados, setQuitados] = React.useState<Partial<Record<PlanClave, number>>>({});
  const [abierta, setAbierta] = React.useState<string | null>(nuevaSucursal ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  const cupos = cuposDePlanes(sus.cupos, inicial, asig, quitados);
  const { subtotal, descuento, total } = totalPlanes(sus, cupos);
  const cambiadas = Object.fromEntries(Object.entries(asig).filter(([id, p]) => inicial[id] !== p)) as Asignacion;
  const cambio = Object.keys(cambiadas).length > 0 || Object.values(quitados).some(Boolean);
  const nueva = nuevaSucursal ? sucursales.find((d) => d.id === nuevaSucursal) : null;
  const bonificada = sus.estado === "sin_cargo";
  const reservados = ORDEN_PLANES.flatMap((p) => {
    const n = cupos[p] - Object.values(asig).filter((x) => x === p).length;
    return n > 0 ? [{ p, n }] : [];
  });

  const confirmar = async () => {
    setGuardando(true);
    setError(null);
    try {
      // Solo van las sucursales que cambiaron: otra que hoy se pase de su plan no frena este cambio.
      const s = await guardarPlanes(negocio, cupos, cambiadas);
      toast.success("Planes actualizados");
      onGuardado(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  const linea = (titulo: string, valor: string, verde = false) => (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="text-white/70">{titulo}</span>
      <span className={`tabular-nums ${verde ? "font-semibold text-emerald-300" : "font-semibold text-white"}`}>{valor}</span>
    </div>
  );

  return (
    <VentanaClippr
      titulo={nueva ? `Plan de ${nombreCortoSucursal(nueva.nombre)}` : "Cambiar planes"}
      onClose={onCerrar}
      conCruz
      footer={
        <div className="w-full">
          {descuento > 0 ? (
            <>
              {linea("Subtotal", pesos(subtotal))}
              {linea(bonificada ? "Bonificación del 100%" : sus.descuento_pct != null ? `Descuento del ${sus.descuento_pct}%` : "Descuento", `−${pesos(descuento)}`, true)}
            </>
          ) : null}
          <div className="flex items-baseline justify-between gap-3 py-1">
            <span className="text-base font-semibold text-white">Total mensual</span>
            <span className={`font-display text-2xl font-bold tabular-nums ${bonificada ? "text-emerald-300" : "text-white"}`}>{pesos(total)}</span>
          </div>
          {cambio || nueva ? <p className="pb-2 text-sm text-white/60">{vigenciaCambio(sus, fechaCorta)}</p> : null}
          {error ? <p className="pb-2 text-sm text-rose-300">{error}</p> : null}
          <button
            type="button"
            disabled={guardando || (!cambio && !nueva)}
            onClick={() => void confirmar()}
            className="mt-1 h-12 w-full rounded-full pr-guardar text-base font-semibold disabled:opacity-50"
          >
            {guardando ? "Guardando…" : nueva ? "Confirmar plan" : "Confirmar cambio"}
          </button>
        </div>
      }
    >
      <section>
        <h4 className="text-base font-semibold text-white">Planes disponibles</h4>
        <p className="mt-0.5 text-sm text-white/60">Todos los planes incluyen las mismas funcionalidades. El precio es por sucursal.</p>
        <div className="mt-2.5 space-y-2">
          {ORDEN_PLANES.map((p) => {
            const Icono = ICONO[p];
            return (
              <div key={p} className="flex items-center gap-3 rounded-2xl border border-white/10 px-3.5 py-2.5">
                <Icono className="h-5 w-5 shrink-0 text-violet-300" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold leading-tight text-white">{PLANES[p]}</div>
                  <div className="text-sm text-white/60">{textoIntegrantes(p, sus.planes)}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-base font-semibold leading-tight tabular-nums text-white">{pesos(precioPlan(sus, p))}</div>
                  <div className="text-sm text-white/60">Por mes</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-5">
        <h4 className="text-base font-semibold text-white">Plan por sucursal</h4>
        <div className="mt-1">
          {sucursales.map((d) => {
            const id = d.id as string;
            const abierto = abierta === id;
            const ocupados = lugaresOcupados(d);
            const invitados = d.invitados ?? 0;
            const nombre = nombreCortoSucursal(d.nombre);
            return (
              <div key={id} className="border-t border-white/10 py-3 first:border-t-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-base font-semibold text-white">{nombre}</div>
                    <div className="text-sm text-white/60">
                      {cuantos(d.integrantes)}
                      {invitados ? ` · ${invitados} ${invitados === 1 ? "invitación" : "invitaciones"} sin aceptar` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={abierto}
                    aria-label={`Plan de ${nombre}: ${PLANES[asig[id]]}`}
                    onClick={() => setAbierta(abierto ? null : id)}
                    className="su-ubicacion flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-base font-semibold text-violet-300"
                  >
                    {PLANES[asig[id]]}
                    <ChevronDown className={`h-4 w-4 transition-transform ${abierto ? "rotate-180" : ""}`} />
                  </button>
                </div>
                {abierto ? (
                  <div role="radiogroup" aria-label={`Elegir plan de ${nombre}`} className="mt-2.5 overflow-hidden rounded-2xl border border-white/10">
                    {ORDEN_PLANES.map((p) => {
                      const elegido = asig[id] === p;
                      const entra = entraEnPlan(sus, p, ocupados);
                      return (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={elegido}
                          disabled={!entra && !elegido}
                          onClick={() => {
                            setError(null);
                            setAsig((a) => ({ ...a, [id]: p }));
                            setAbierta(null);
                          }}
                          className={`flex w-full items-center gap-3 border-t border-white/10 px-3.5 py-2.5 text-left first:border-t-0 ${elegido ? "su-ubicacion" : ""}`}
                        >
                          <span className={`min-w-0 flex-1 ${entra ? "" : "opacity-60"}`}>
                            <span className="block text-base font-semibold leading-tight text-white">{PLANES[p]}</span>
                            <span className="block text-sm text-white/60">{entra ? textoIntegrantes(p, sus.planes) : `No alcanza: la sucursal ocupa ${ocupados} lugares`}</span>
                          </span>
                          <span className={`shrink-0 text-base font-semibold tabular-nums text-white ${entra ? "" : "opacity-60"}`}>{pesos(precioPlan(sus, p))}</span>
                          <Check className={`h-4 w-4 shrink-0 text-violet-300 ${elegido ? "" : "invisible"}`} />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
          {reservados.map(({ p, n }) => (
            <div key={p} className="flex items-center justify-between gap-3 border-t border-white/10 py-3">
              <div className="min-w-0">
                <div className="text-base font-semibold text-white">Lugar reservado{n > 1 ? ` × ${n}` : ""}</div>
                <div className="text-sm text-white/60">Plan {PLANES[p]} · para tu próxima sucursal</div>
              </div>
              <button type="button" onClick={() => setQuitados((q) => ({ ...q, [p]: (q[p] ?? 0) + 1 }))} className="h-10 shrink-0 rounded-full border border-white/10 px-4 text-sm font-semibold text-white">
                Quitar
              </button>
            </div>
          ))}
        </div>
        <p className="mt-1 text-sm text-white/60">
          Cuentan como integrantes el propietario, la recepción y todos los que tienen acceso a la sucursal. El propietario cuenta en cada una.
        </p>
        {nueva ? null : <p className="mt-2 text-sm text-white/60">Para agregar o archivar una sucursal, andá a Configuración → Sucursales.</p>}
      </section>
    </VentanaClippr>
  );
}
