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
  { id: "efectivo", titulo: "Precio en efectivo", detalle: "Sin importar cómo pague el cliente." },
  { id: "lista", titulo: "Precio de lista", detalle: "Sin importar cómo pague el cliente." },
  { id: "abonado", titulo: "Precio abonado", detalle: "Según lo que pague el cliente." },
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
      <SectionCard clippr label={null}>
        <p className="mb-2.5 text-[13px] leading-snug text-muted-foreground">Elegí sobre qué precio se calcula la comisión.</p>
        {cargando ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-label="Base de cálculo" className="space-y-2">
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

            <div className="my-3 border-t border-white/10" />

            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">Descuentos y promociones</span>
              <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ ...regla, descuentos: v })} />
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
              Si el cliente paga menos, la comisión se calcula sobre lo abonado.
            </p>

            <div className="my-3 border-t border-white/10" />

            <div className="mb-1.5 text-sm font-semibold">Ejemplo con una comisión del {COMMISSION_EXAMPLE.pct}%</div>
            <div className="divide-y divide-white/10 rounded-2xl border border-white/10">
              <div className="flex justify-between px-3 py-1.5 text-[12px] text-muted-foreground">
                <span>Precio</span>
                <span>Comisión</span>
              </div>
              {ejemplo.map((f) => (
                <div key={f.label} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                  <span>
                    <span className="font-semibold">{f.label}</span>
                    <span className="ml-1.5 text-muted-foreground">{pesos(f.precio)}</span>
                  </span>
                  <span className="text-base font-bold text-emerald-300">{pesos(f.comision)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </SectionCard>
      <p className="px-1 text-[12px] leading-snug text-muted-foreground">
        Se aplica solo a los cobros nuevos.
      </p>
    </div>
  );
}
