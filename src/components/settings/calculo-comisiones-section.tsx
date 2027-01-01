import * as React from "react";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { leerConfigActual, guardarConfigActual } from "@/lib/config-sucursal";
import {
  COMMISSION_EXAMPLE,
  DEFAULT_COMMISSION_RULE,
  ejemploComision,
  normalizeCommissionRule,
  type CommissionBase,
  type CommissionRule,
} from "@/lib/commission-rule";
import { useGuia } from "@/components/advisor/como-se-calcula";
import type { PasoRecorrido } from "@/components/ui/recorrido";
import { cn } from "@/lib/utils";
import { OpcionClippr, SuperficieClippr, Toggle } from "@/components/settings/shared";

// Configuración → Cálculo de comisiones: sobre qué importe se calcula la comisión del profesional.
// Solo cambia los cobros nuevos: las comisiones ya registradas y las liquidaciones no se recalculan.

const OPCIONES: Array<{ id: CommissionBase; titulo: string; detalle: string; explicacion: string }> = [
  {
    id: "efectivo",
    titulo: "Precio en efectivo",
    detalle: "Independientemente de cómo pague el cliente.",
    explicacion: "La comisión es la misma aunque el cliente pague con otro medio.",
  },
  {
    id: "lista",
    titulo: "Precio de lista",
    detalle: "Independientemente de cómo pague el cliente.",
    explicacion: "La comisión es la misma aunque el cliente pague en efectivo.",
  },
  {
    id: "abonado",
    titulo: "Según el medio de pago",
    detalle: "Utiliza el precio correspondiente al medio de pago elegido.",
    explicacion: "Si paga en efectivo cuenta el precio en efectivo; con otro medio, el de lista.",
  },
];

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const EJ = COMMISSION_EXAMPLE;

const PASOS_BASE: PasoRecorrido[] = OPCIONES.map((o) => {
  const e = ejemploComision({ base: o.id, descuentos: true });
  return {
    clave: o.id,
    titulo: o.titulo,
    texto: o.explicacion,
    tituloDesglose: `Corte de ${pesos(EJ.efectivo)} en efectivo o ${pesos(EJ.lista)} de lista, con ${EJ.pct}% de comisión`,
    desglose: [
      { etiqueta: "Paga en efectivo", valor: pesos(e.enEfectivo), tono: "pos" },
      { etiqueta: "Paga con crédito", valor: pesos(e.enCredito), tono: "pos" },
    ],
  };
});

const PASOS_DESCUENTOS: PasoRecorrido[] = [true, false].map((descuentos) => {
  const final = EJ.lista - EJ.descuento;
  const comision = ejemploComision({ base: "efectivo", descuentos }).conPromo;
  return {
    clave: "descuentos",
    titulo: descuentos ? "Con el ajuste activado" : "Con el ajuste desactivado",
    texto: descuentos
      ? "Si la promoción deja el precio por debajo de la base, la comisión se calcula sobre lo que pagó el cliente."
      : "La promoción no cambia la comisión: se calcula sobre la base completa.",
    tituloDesglose: "Ejemplo con base en efectivo",
    desglose: [
      { etiqueta: "Precio en efectivo", valor: pesos(EJ.efectivo) },
      { etiqueta: "Precio con promoción", valor: pesos(final) },
      { etiqueta: `Comisión: ${EJ.pct}% de ${pesos(descuentos ? final : EJ.efectivo)}`, valor: pesos(comision), tono: "pos", fuerte: true, separador: true },
    ],
  };
});

/** Mismo ícono que las tarjetas del Asesor IA: late cada 5 segundos y se queda quieto con la explicación abierta. */
function BotonInfo({ titulo, abierta, espera, disabled, onClick }: { titulo: string; abierta: boolean; espera: number; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Cómo funciona ${titulo}`}
      aria-haspopup="dialog"
      aria-expanded={abierta}
      disabled={disabled}
      onClick={onClick}
      className="-my-3 grid size-11 shrink-0 touch-manipulation place-items-center rounded-full active:scale-95"
    >
      <span
        aria-hidden
        className={cn("cj-violeta relative size-5", !abierta && "info-pulso")}
        style={{ "--espera": `${espera}ms` } as React.CSSProperties}
      >
        <Info className="size-5" />
      </span>
    </button>
  );
}

export function CalculoComisionesSection() {
  const { businessId } = useAuth();
  const [regla, setRegla] = React.useState<CommissionRule>(DEFAULT_COMMISSION_RULE);
  const [cargando, setCargando] = React.useState(true);
  const [guardando, setGuardando] = React.useState(false);
  const { raiz, abrir, guia } = useGuia();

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
  // Solo cambia lo que se tocó: lo demás queda como está guardado, aunque la pantalla no haya podido leerlo.
  async function cambiar(cambio: Partial<CommissionRule>) {
    if (!businessId || guardando) return;
    const anterior = regla;
    setRegla({ ...regla, ...cambio });
    setGuardando(true);
    try {
      const { data, error: errLeer } = await leerConfigActual(businessId);
      if (errLeer || !data) throw new Error(errLeer?.message ?? "No se pudo leer la configuración");
      const nueva = { ...normalizeCommissionRule(data.schedule._commissionRule), ...cambio };
      const { error } = await guardarConfigActual(businessId, { ...data.schedule, _commissionRule: nueva });
      if (error) throw new Error(error.message);
      setRegla(nueva);
      toast.success("Cálculo de comisiones guardado");
    } catch (e) {
      setRegla(anterior);
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div ref={raiz} className="space-y-4">
      <SuperficieClippr>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-white">Base de comisión</h3>
          <BotonInfo titulo="la base de comisión" abierta={!!guia} espera={0} disabled={cargando} onClick={() => abrir(PASOS_BASE)} />
        </div>
        <p className="mb-3 mt-1 text-[13px] leading-snug text-white/70">
          Elegí qué precio se utiliza para calcular la comisión.
        </p>
        {cargando ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div role="radiogroup" aria-label="Base de comisión" className="-mx-1 space-y-1">
            {OPCIONES.map((o) => (
              <div key={o.id} data-guia={o.id}>
                <OpcionClippr
                  activa={regla.base === o.id}
                  disabled={guardando}
                  onSelect={() => void cambiar({ base: o.id })}
                  titulo={o.titulo}
                  detalle={o.detalle}
                />
              </div>
            ))}
          </div>
        )}
      </SuperficieClippr>

      {!cargando && (
        <div data-guia="descuentos">
          <SuperficieClippr>
            <div className="flex items-center gap-1">
              <h3 className="min-w-0 text-base font-bold leading-snug text-white">Ajustar comisión por descuentos</h3>
              <BotonInfo titulo="el ajuste por descuentos" abierta={!!guia} espera={900} onClick={() => abrir(PASOS_DESCUENTOS)} />
              <span className="ml-auto flex shrink-0">
                <Toggle on={regla.descuentos} onChange={(v) => void cambiar({ descuentos: v })} />
              </span>
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-white/70">
              Los descuentos y promociones reducen la base de comisión cuando el precio final es menor que la base seleccionada.
            </p>
          </SuperficieClippr>
        </div>
      )}
      {guia}
    </div>
  );
}
