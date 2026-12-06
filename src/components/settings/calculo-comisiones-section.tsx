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
import { ChipInfo, OpcionClippr, SuperficieClippr, Toggle } from "@/components/settings/shared";

// Configuración → Cálculo de comisiones: sobre qué importe se calcula la comisión del profesional.
// Solo cambia los cobros nuevos: las comisiones ya registradas y las liquidaciones no se recalculan.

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
      <SuperficieClippr>
        <div className="flex items-center justify-between gap-3">
          <div className="text-base font-bold text-white">Base de cálculo</div>
          <ChipInfo disabled={cargando} onClick={() => setAyuda(true)}>
            <Info className="h-4 w-4" />
          </ChipInfo>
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
            {OPCIONES.map((o) => (
              <OpcionClippr
                key={o.id}
                id={`tour-${o.id}`}
                activa={regla.base === o.id}
                disabled={guardando}
                onSelect={() => void cambiar({ ...regla, base: o.id })}
                titulo={o.titulo}
                detalle={o.detalle}
              />
            ))}
          </div>
        )}
      </SuperficieClippr>

      {ayuda && <ExplicacionComisiones onClose={() => setAyuda(false)} />}

      {!cargando && (
        <SuperficieClippr id="tour-descuentos">
          <div className="flex items-center justify-between gap-3">
            <span className="text-base font-bold text-white">Descuentos y promociones</span>
            <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ ...regla, descuentos: v })} />
          </div>
          <p className="mt-1.5 text-[13px] leading-snug text-white/70">
            Si el cliente recibe un descuento, la comisión se ajusta al importe abonado, sin superar la base seleccionada.
          </p>
        </SuperficieClippr>
      )}
    </div>
  );
}
