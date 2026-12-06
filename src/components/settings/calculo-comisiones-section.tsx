import * as React from "react";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { leerConfigActual, guardarConfigActual } from "@/lib/config-sucursal";
import {
  DEFAULT_COMMISSION_RULE,
  COMMISSION_EXAMPLE,
  commissionExample,
  normalizeCommissionRule,
  type CommissionBase,
  type CommissionRule,
} from "@/lib/commission-rule";
import { ExplicacionComisiones } from "@/components/settings/explicacion-comisiones";
import { SectionCard, Toggle } from "@/components/settings/shared";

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

  const ejemplo = commissionExample(regla);

  return (
    <div className="space-y-5">
      <SectionCard clippr label={null} className="!bg-white/[0.07] !border-white/15">
        <div className="flex items-center justify-between gap-3">
          <div className="text-[15px] font-semibold">Base de cálculo</div>
          <button
            type="button"
            disabled={cargando}
            onClick={() => setAyuda(true)}
            aria-label="Cómo funciona"
            className="-my-2 -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-violet-200 disabled:opacity-40"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-violet-500/20">
              <Info className="h-4 w-4" />
            </span>
          </button>
        </div>
        <p className="mb-3 mt-1 text-[13px] leading-snug text-muted-foreground">
          Elegí sobre qué precio se calcula la comisión del profesional.
        </p>
        {cargando ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div role="radiogroup" aria-label="Base de cálculo" className="space-y-2.5">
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
                  className={`flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${
                    activa ? "border-violet-400/70 bg-violet-500/20" : "border-white/10 bg-white/[0.03]"
                  }`}
                >
                  <span
                    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${activa ? "border-violet-300 bg-violet-500/30" : "border-white/25"}`}
                  >
                    {activa && <span className="h-2.5 w-2.5 rounded-full bg-violet-300" />}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{o.titulo}</span>
                    <span className="block text-[13px] leading-snug text-muted-foreground">{o.detalle}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      {ayuda && <ExplicacionComisiones onClose={() => setAyuda(false)} />}

      {!cargando && (
        <>
          <SectionCard clippr label={null} id="tour-descuentos" className="!bg-white/[0.07] !border-white/15">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[15px] font-semibold">Descuentos y promociones</span>
              <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ ...regla, descuentos: v })} />
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
              Si el cliente recibe un descuento, la comisión se ajusta al importe abonado, sin superar la base seleccionada.
            </p>
          </SectionCard>

          <SectionCard clippr label={null} id="tour-ejemplo" className="!bg-white/[0.07] !border-white/15">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="whitespace-nowrap text-[15px] font-semibold">Ejemplo de comisión</span>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-violet-500/25 px-2.5 py-0.5 text-[12px] font-bold text-violet-200">
                {COMMISSION_EXAMPLE.pct}%
              </span>
            </div>
            <div className="divide-y divide-white/10 rounded-2xl border border-white/10">
              <div className="flex justify-between px-3 py-1.5 text-[12px] text-muted-foreground">
                <span>Precio</span>
                <span>Comisión</span>
              </div>
              {ejemplo.map((f) => (
                <div key={f.label} className="flex items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                  <span>
                    <span className="font-semibold">{f.label}</span>
                    <span className="ml-1.5 text-muted-foreground">{pesos(f.precio)}</span>
                  </span>
                  <span className="text-base font-bold text-emerald-300">{pesos(f.comision)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] leading-snug text-muted-foreground">
              Vista previa interactiva. Podés cambiar las opciones y comprobar cómo se actualizan las comisiones. El ejemplo de descuento toma como referencia el precio de lista.
            </p>
          </SectionCard>
        </>
      )}
    </div>
  );
}
