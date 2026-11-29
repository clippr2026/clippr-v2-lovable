import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

// Origen del dinero de un gasto o adelanto. Desmarcado: sale de la caja del día según el medio de pago.
// Marcado: fondos externos (no toca Efectivo en caja, Dinero digital ni el cierre, y no es un ingreso de caja).

// Con la caja cerrada no hay nada que decidir: en lugar de la casilla se muestra un aviso.

export const TITULO_FUERA_DE_CAJA = "Pagar fuera de la caja del día";
export const DESCRIPCION_FUERA_DE_CAJA = "El pago no afectará la recaudación de hoy.";
export const TITULO_CAJA_CERRADA = "Caja del día cerrada";
export const DESCRIPCION_CAJA_CERRADA = "El pago se registrará sin modificar el cierre de caja.";

export function NoDescontarCaja({
  externo,
  cajaCerrada = false,
  onChange,
}: {
  externo: boolean;
  cajaCerrada?: boolean;
  onChange: (externo: boolean) => void;
}) {
  if (cajaCerrada) {
    return (
      <div role="note" className="flex w-full items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-left">
        <Lock aria-hidden className="cj-violeta mt-0.5 h-5 w-5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-[15px] font-bold leading-6 text-white">{TITULO_CAJA_CERRADA}</span>
          <span className="mt-1 block text-[13px] font-medium leading-snug text-white/60">{DESCRIPCION_CAJA_CERRADA}</span>
        </span>
      </div>
    );
  }
  const marcado = externo;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcado}
      onClick={() => onChange(!externo)}
      className={cn(
        "flex w-full items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition",
        marcado ? "border-violet-400/60 bg-violet-500/15" : "border-white/10 bg-white/[0.04]",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[5px] border-2",
          marcado ? "border-violet-500 bg-violet-600" : "border-white/30",
        )}
      >
        {marcado && <Check className="h-3.5 w-3.5" strokeWidth={3} style={{ color: "#ffffff" }} />}
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold leading-6 text-white">{TITULO_FUERA_DE_CAJA}</span>
        <span className="mt-1 block text-[13px] font-medium leading-snug text-white/60">{DESCRIPCION_FUERA_DE_CAJA}</span>
      </span>
    </button>
  );
}
