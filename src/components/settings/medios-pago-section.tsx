import * as React from "react";
import { ArrowLeftRight, Banknote, CreditCard, Info, Loader2, QrCode } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePaymentFees, useSavePaymentFees } from "@/hooks/use-payment-fees";
import {
  MEDIOS_CON_COMISION,
  escribirPorcentaje,
  normalizarPorcentaje,
  type MedioConComision,
} from "@/lib/comisiones-medios";
import { SectionCard } from "@/components/settings/shared";

// Configuración → Medios de pago: el porcentaje que le descuentan al negocio por cada medio (0% = sin costo).
// Es un costo financiero del negocio: no cambia el precio del servicio, ni lo que cobra el profesional,
// ni los cobros ya hechos (cada cobro guarda el porcentaje que tenía al momento de cobrar).
const MEDIO: Record<MedioConComision, { nombre: string; Icon: React.ComponentType<{ className?: string }> }> = {
  transfer: { nombre: "Transferencia", Icon: ArrowLeftRight },
  debit: { nombre: "Débito", Icon: CreditCard },
  credit: { nombre: "Crédito", Icon: CreditCard },
  qr: { nombre: "QR", Icon: QrCode },
};
const VACIO: Record<MedioConComision, string> = { transfer: "", debit: "", credit: "", qr: "" };

export function MediosPagoSection() {
  const { activeBranchId } = useAuth();
  // Una pantalla por sucursal: lo escrito en una nunca se guarda en otra al cambiar de sucursal.
  return <CostosPorMedio key={activeBranchId ?? ""} />;
}

function CostosPorMedio() {
  const { businessId } = useAuth();
  const { data, isLoading } = usePaymentFees(businessId);
  const guardar = useSavePaymentFees(businessId);
  const [valores, setValores] = React.useState(VACIO);
  const [sucio, setSucio] = React.useState(false);

  React.useEffect(() => {
    if (!data || sucio) return;
    const leidos = { ...VACIO };
    for (const m of MEDIOS_CON_COMISION) leidos[m] = data[m] ? String(data[m]).replace(".", ",") : "";
    setValores(leidos);
  }, [data, sucio]);

  async function onGuardar() {
    try {
      const nuevos: Partial<Record<MedioConComision, number>> = {};
      for (const m of MEDIOS_CON_COMISION) nuevos[m] = normalizarPorcentaje(valores[m]);
      await guardar.mutateAsync(nuevos);
      setSucio(false);
      toast.success("Costos guardados");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los costos");
    }
  }

  return (
    <SectionCard clippr label="Costos por medio de pago">
      <p className="cj-suave -mt-2 mb-3 text-sm leading-snug">Configurá el porcentaje que te cobra cada medio de pago.</p>
      {isLoading ? (
        <div className="grid place-items-center py-6">
          <Loader2 className="cj-suave h-5 w-5 animate-spin" />
        </div>
      ) : (
        <>
          <div className="cj-suave flex items-center justify-between pb-2 text-xs font-semibold">
            <span>Medio de pago</span>
            <span>Costo por cobro</span>
          </div>
          <div className="cj-linea flex min-h-13 items-center gap-3 border-t">
            <Banknote className="cj-violeta h-5 w-5 shrink-0" />
            <span className="cj-texto min-w-0 flex-1 text-base font-semibold">Efectivo</span>
            <span className="cj-suave text-sm">Sin costo</span>
          </div>
          {MEDIOS_CON_COMISION.map((m) => {
            const { nombre, Icon } = MEDIO[m];
            return (
              <label key={m} className="cj-linea flex min-h-13 items-center gap-3 border-t">
                <Icon className="cj-violeta h-5 w-5 shrink-0" />
                <span className="cj-texto min-w-0 flex-1 text-base font-semibold">{nombre}</span>
                <input
                  inputMode="decimal"
                  value={valores[m]}
                  placeholder="0"
                  onChange={(e) => {
                    setSucio(true);
                    const escrito = e.target.value;
                    setValores((v) => ({ ...v, [m]: escribirPorcentaje(escrito, v[m]) }));
                  }}
                  className="pr-campo h-9 w-[4.5rem] rounded-full px-3 text-center text-base font-semibold outline-none"
                  aria-label={`Costo por cobro de ${nombre}, en porcentaje`}
                />
                <span className="cj-suave text-sm">%</span>
              </label>
            );
          })}
          <div className="cj-linea border-t pt-3">
            <p className="flex items-start gap-2.5 rounded-2xl bg-violet-500/10 p-3 text-sm leading-snug">
              <Info className="cj-violeta mt-0.5 h-4 w-4 shrink-0" />
              <span className="cj-texto">Estos costos los asume el negocio: no modifican la comisión del profesional ni el precio del cliente.</span>
            </p>
            <p className="cj-suave mt-2.5 text-xs">Los cambios solo se aplican a cobros nuevos.</p>
          </div>
        </>
      )}
      <button
        type="button"
        disabled={!sucio || guardar.isPending}
        onClick={onGuardar}
        className="pr-guardar mt-4 h-11 w-full rounded-full text-sm font-bold disabled:opacity-40"
      >
        {guardar.isPending ? "Guardando…" : "Guardar cambios"}
      </button>
    </SectionCard>
  );
}
