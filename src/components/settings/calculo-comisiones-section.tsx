import * as React from "react";
import { Loader2 } from "lucide-react";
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
import { SectionCard, Toggle } from "@/components/settings/shared";

// Configuración → Cálculo de comisiones: sobre qué importe se calcula la comisión del profesional.
// Solo cambia los cobros nuevos: las comisiones ya registradas y las liquidaciones no se recalculan.
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

const OPCIONES: Array<{ id: CommissionBase; titulo: string; detalle: string }> = [
  { id: "efectivo", titulo: "Precio en efectivo", detalle: "Independientemente de cómo pague el cliente." },
  { id: "abonado", titulo: "Precio abonado", detalle: "Según el precio que pague el cliente, ya sea efectivo o lista." },
];

export function CalculoComisionesSection() {
  const { businessId } = useAuth();
  const [regla, setRegla] = React.useState<CommissionRule>(DEFAULT_COMMISSION_RULE);
  const [cargando, setCargando] = React.useState(true);
  const [guardando, setGuardando] = React.useState(false);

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
    <div className="space-y-3">
      <SectionCard clippr label="Cálculo de comisiones">
        <p className="mb-3 text-[13px] leading-snug text-muted-foreground">Elegí sobre qué precio se calcula la comisión del profesional.</p>
        {cargando ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-label="Base de cálculo" className="space-y-3">
              {OPCIONES.map((o) => {
                const activa = regla.base === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={activa}
                    disabled={guardando}
                    onClick={() => !activa && void cambiar({ ...regla, base: o.id })}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span
                      className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${activa ? "border-white bg-white/10" : "border-white/25"}`}
                    >
                      {activa && <span className="h-2.5 w-2.5 rounded-full bg-white" />}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">{o.titulo}</span>
                      <span className="block text-[13px] leading-snug text-muted-foreground">{o.detalle}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="my-4 border-t border-white/10" />

            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">Descuentos y promociones</span>
              <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ ...regla, descuentos: v })} />
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
              Cuando el cliente abone un importe inferior al precio correspondiente al medio de pago seleccionado, calcular la comisión sobre el importe abonado.
            </p>

            <div className="my-4 border-t border-white/10" />

            <div className="mb-2 text-sm font-semibold">Ejemplo con una comisión del {COMMISSION_EXAMPLE.pct}%</div>
            <div className="space-y-2">
              {ejemplo.map((f) => (
                <div key={f.label} className="rounded-2xl border border-white/10 px-3.5 py-3">
                  <div className="flex items-center justify-between text-sm font-semibold">
                    <span>{f.label}</span>
                    <span>{pesos(f.precio)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Comisión</span>
                    <span className="text-base font-bold text-emerald-300">{pesos(f.comision)}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] leading-snug text-muted-foreground">
              Para el ejemplo del descuento se utiliza el precio de lista. Los costos de los medios de pago no afectan la comisión.
            </p>
          </>
        )}
      </SectionCard>
      <p className="px-1 text-[12px] leading-snug text-muted-foreground">
        Solo se aplica a los cobros nuevos: las comisiones ya registradas y las liquidaciones no cambian. Los montos fijos, las propinas y los servicios sin cargo siguen igual.
      </p>
    </div>
  );
}
