import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePaymentFees, useSavePaymentFees } from "@/hooks/use-payment-fees";
import {
  MEDIOS_CON_COMISION,
  MEDIO_COMISION_LABEL,
  normalizarPorcentaje,
  type MedioConComision,
} from "@/lib/comisiones-medios";
import { SectionCard, inputCls } from "@/components/settings/shared";

// Configuración → Medios de pago: el porcentaje que le descuentan al negocio por cobrar con tarjeta o QR.
// Es un costo financiero del negocio: no cambia el precio del servicio, ni lo que cobra el profesional,
// ni los cobros ya hechos (cada cobro guarda el porcentaje que tenía al momento de cobrar).
export function MediosPagoSection() {
  const { businessId } = useAuth();
  const { data, isLoading } = usePaymentFees(businessId);
  const guardar = useSavePaymentFees(businessId);
  const [valores, setValores] = React.useState<Record<MedioConComision, string>>({
    debit: "",
    credit: "",
    qr: "",
  });
  const [sucio, setSucio] = React.useState(false);

  React.useEffect(() => {
    if (!data || sucio) return;
    setValores({
      debit: data.debit ? String(data.debit).replace(".", ",") : "",
      credit: data.credit ? String(data.credit).replace(".", ",") : "",
      qr: data.qr ? String(data.qr).replace(".", ",") : "",
    });
  }, [data, sucio]);

  async function onGuardar() {
    try {
      await guardar.mutateAsync({
        debit: normalizarPorcentaje(valores.debit),
        credit: normalizarPorcentaje(valores.credit),
        qr: normalizarPorcentaje(valores.qr),
      });
      setSucio(false);
      toast.success("Comisiones guardadas");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar las comisiones");
    }
  }

  return (
    <div className="space-y-3">
      <SectionCard clippr label="Comisión de cada medio de pago">
        <p className="mb-3 text-[13px] leading-snug text-muted-foreground">
          Porcentaje que le descuentan al negocio por cobrar con cada medio. Al cobrar, Clippr
          calcula cuánto se recibe realmente y registra la diferencia como costo financiero.
        </p>
        {isLoading ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2">
            {MEDIOS_CON_COMISION.map((m) => (
              <label
                key={m}
                className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 ring-1 ring-white/10"
              >
                <span className="text-sm font-medium">{MEDIO_COMISION_LABEL[m]}</span>
                <span className="flex items-center gap-1.5">
                  <input
                    inputMode="decimal"
                    value={valores[m]}
                    placeholder="0"
                    onChange={(e) => {
                      setSucio(true);
                      setValores((v) => ({ ...v, [m]: e.target.value.replace(/[^0-9.,]/g, "") }));
                    }}
                    className={`${inputCls} w-20 text-right`}
                    aria-label={`Porcentaje de ${MEDIO_COMISION_LABEL[m]}`}
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                </span>
              </label>
            ))}
            <div className="flex items-center justify-between rounded-xl px-3 py-2 text-sm ring-1 ring-white/10">
              <span className="font-medium">Efectivo y transferencia</span>
              <span className="text-muted-foreground">Sin descuento</span>
            </div>
          </div>
        )}
        <button
          type="button"
          disabled={!sucio || guardar.isPending}
          onClick={onGuardar}
          className="mt-4 h-11 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-sm font-bold text-white disabled:opacity-40"
        >
          {guardar.isPending ? "Guardando…" : "Guardar"}
        </button>
      </SectionCard>
      <p className="px-1 text-[12px] leading-snug text-muted-foreground">
        Cambiar un porcentaje solo afecta los cobros nuevos. Los anteriores conservan el que tenían.
      </p>
    </div>
  );
}
