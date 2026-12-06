import * as React from "react";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { leerConfigActual, guardarConfigActual } from "@/lib/config-sucursal";
import {
  DEFAULT_COMMISSION_RULE,
  normalizeCommissionRule,
  type CommissionBase,
  type CommissionRule,
} from "@/lib/commission-rule";
import { ExplicacionComisiones } from "@/components/settings/explicacion-comisiones";
import { Toggle } from "@/components/settings/shared";

// Configuración → Cálculo de comisiones: sobre qué importe se calcula la comisión del profesional.
// Solo cambia los cobros nuevos: las comisiones ya registradas y las liquidaciones no se recalculan.
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

const OPCIONES: Array<{ id: CommissionBase; titulo: string; detalle: string }> = [
  { id: "efectivo", titulo: "Precio en efectivo", detalle: "Siempre sobre el precio en efectivo del servicio." },
  { id: "lista", titulo: "Precio de lista", detalle: "Siempre sobre el precio de lista del servicio." },
  { id: "abonado", titulo: "Precio efectivo o lista", detalle: "Según el precio correspondiente al medio de pago seleccionado." },
];

export function CalculoComisionesSection() {
  const { businessId } = useAuth();
  const [regla, setRegla] = React.useState<CommissionRule>(DEFAULT_COMMISSION_RULE);
  const [cargando, setCargando] = React.useState(true);
  const [guardando, setGuardando] = React.useState(false);
  const [ayuda, setAyuda] = React.useState(false);

  React.useEffect(() => {
    if (!businessId) return;
    let cancelado = false;
    void leerConfigActual(businessId).then(({ data }) => {
      if (cancelado) return;
      setRegla(normalizeCommissionRule(data?.schedule?._commissionRule));
      setCargando(false);
    });
    return () => {
      cancelado = true;
    };
  }, [businessId]);

  // Se guarda al elegir, leyendo la configuración justo antes de escribir para no pisar nada más.
  async function cambiar(nueva: CommissionRule) {
    if (!businessId || guardando) return;
    const anterior = regla;
    setRegla(nueva);
    setGuardando(true);
    try {
      const { data, error: errLeer } = await leerConfigActual(businessId);
      if (errLeer || !data) throw new Error(errLeer?.message ?? "No se pudo leer la configuración");
      const { error } = await guardarConfigActual(businessId, { ...data.schedule, _commissionRule: nueva });
      if (error) throw new Error(error.message);
      toast.success("Cálculo de comisiones guardado");
    } catch (e) {
      setRegla(anterior);
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-4">
      <Tarjeta>
        <div className="flex items-center justify-between gap-3">
          <div className="text-base font-bold text-white">Base de cálculo</div>
          <button
            type="button"
            disabled={cargando}
            onClick={() => setAyuda(true)}
            aria-label="Cómo funciona"
            className="-my-2 -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full cj-violeta disabled:opacity-40"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-sky-500/25 to-violet-500/25">
              <Info className="h-4 w-4" />
            </span>
          </button>
        </div>
        <p className="mb-3 mt-1 text-[13px] leading-snug text-white/70">
          Elegí sobre qué precio se calcula la comisión del profesional.
        </p>
        {cargando ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div role="radiogroup" aria-label="Base de cálculo" className="-mx-1 space-y-1">
            {OPCIONES.map((o) => {
              const activa = regla.base === o.id;
              return (
                <button
                  key={o.id}
                  id={`tour-${o.id}`}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  disabled={guardando}
                  onClick={() => !activa && void cambiar({ ...regla, base: o.id })}
                  className={`flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors ${
                    activa
                      ? "bg-gradient-to-r from-sky-500/25 to-violet-500/25 shadow-[0_6px_22px_-10px_rgba(139,92,246,.7)]"
                      : "active:bg-white/[0.05]"
                  }`}
                >
                  <span
                    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                      activa ? "bg-gradient-to-br from-sky-400 to-violet-500" : "border border-white/30"
                    }`}
                  >
                    {activa && <span className="h-2 w-2 rounded-full bg-white" />}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-white">{o.titulo}</span>
                    <span className="block text-[13px] leading-snug text-white/70">{o.detalle}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Tarjeta>

      {ayuda && <ExplicacionComisiones onClose={() => setAyuda(false)} />}

      {!cargando && (
        <Tarjeta id="tour-descuentos">
          <div className="flex items-center justify-between gap-3">
            <span className="text-base font-bold text-white">Descuentos y promociones</span>
            <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ ...regla, descuentos: v })} />
          </div>
          <p className="mt-1.5 text-[13px] leading-snug text-white/70">
            Si el cliente recibe un descuento, la comisión se ajusta al importe abonado, sin superar la base seleccionada.
          </p>
        </Tarjeta>
      )}
    </div>
  );
}

// Tarjeta Clippr: tonos azulados y violetas con luz suave, sin borde (se separa por espacio, fondo y luz).
function Tarjeta({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <div
      id={id}
      className="rounded-2xl bg-white/[0.04] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.08),0_10px_30px_-18px_rgba(79,125,255,.5)]"
      style={{
        backgroundImage:
          "radial-gradient(120% 100% at 100% 0%, rgba(79,125,255,.26), transparent 60%), radial-gradient(100% 90% at 0% 100%, rgba(139,92,246,.2), transparent 65%)",
      }}
    >
      {children}
    </div>
  );
}
