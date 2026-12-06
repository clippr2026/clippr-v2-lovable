import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePaymentFees, useSavePaymentFees } from "@/hooks/use-payment-fees";
import {
  MEDIOS_CON_COMISION,
  normalizarPorcentaje,
  type MedioConComision,
} from "@/lib/comisiones-medios";
import { SectionCard, inputCls } from "@/components/settings/shared";

// Configuración → Medios de pago: el porcentaje que le descuentan al negocio por cobrar con tarjeta o QR.
// Es un costo financiero del negocio: no cambia el precio del servicio, ni lo que cobra el profesional,
// ni los cobros ya hechos (cada cobro guarda el porcentaje que tenía al momento de cobrar).
const MEDIO_NOMBRE: Record<MedioConComision, string> = { debit: "Débito", credit: "Crédito", qr: "QR" };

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
      toast.success("Costos por cobro guardados");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los costos por cobro");
    }
  }

  return (
    <div className="space-y-3">
      <SectionCard clippr label="Medios de pago">
        <p className="mb-3 text-[13px] leading-snug text-muted-foreground">
          Elegí los medios de pago que acepta tu negocio y configurá el porcentaje que te descuenta cada proveedor de pagos.
        </p>
        {isLoading ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            <div className="py-3">
              <div className="text-sm font-semibold">Efectivo</div>
              <div className="mt-1.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Costo por cobro</span>
                <span className="font-medium">Sin costo</span>
              </div>
            </div>
            <div className="py-3">
              <div className="text-sm font-semibold">Transferencia</div>
              <div className="mt-1.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Costo por cobro</span>
                <span className="font-medium">Sin costo</span>
              </div>
            </div>
            {MEDIOS_CON_COMISION.map((m) => (
              <label key={m} className="block py-3">
                <div className="text-sm font-semibold">{MEDIO_NOMBRE[m]}</div>
                <div className="mt-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">Costo por cobro</span>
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
                      aria-label={`Costo por cobro de ${MEDIO_NOMBRE[m]}`}
                    />
                    <span className="text-muted-foreground">%</span>
                  </span>
                </div>
              </label>
            ))}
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
        Estos costos corresponden al medio de pago y no afectan la comisión del profesional. Cambiar un porcentaje solo afecta los cobros nuevos: los anteriores conservan el que tenían.
      </p>
    </div>
  );
}
