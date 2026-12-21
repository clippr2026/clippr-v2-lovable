import type { ReactNode } from "react";
import { Banknote, Lock, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

// Origen del dinero de un pago (gasto, adelanto, liquidación, devolución, retiro). Mismos nombres en toda la app:
//   · Fondos acumulados — dinero guardado de jornadas anteriores (Finanzas). No toca la caja del día ni el cierre.
//   · Caja del día      — dinero de la jornada actual: sale del efectivo o del dinero en cuenta y entra en el cierre.
// Solo cambia lo que se ve: cada pantalla sigue guardando su valor de siempre ("externo"/"otros"/"fondos" o "caja").

export const PREGUNTA_ORIGEN = "¿De dónde sale el dinero?";
export const ORIGEN_FONDOS = { titulo: "Fondos acumulados", detalle: "Dinero guardado" } as const;
export const ORIGEN_CAJA = { titulo: "Caja del día", detalle: "Dinero de hoy" } as const;
export const TITULO_CAJA_CERRADA = "Caja del día cerrada";
export const DESCRIPCION_CAJA_CERRADA = "El pago sale de los fondos acumulados, sin modificar el cierre de caja.";

function Opcion({ activa, deshabilitada, onClick, icono, titulo, detalle }: {
  activa: boolean;
  deshabilitada?: boolean;
  onClick: () => void;
  icono: ReactNode;
  titulo: string;
  detalle: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      disabled={deshabilitada}
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-1 rounded-2xl border px-3 py-3 text-center transition disabled:opacity-40",
        activa ? "border-violet-400/60 bg-violet-500/20 text-white" : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/[0.08]",
      )}
    >
      {icono}
      <span className="block text-[15px] font-bold leading-tight">{titulo}</span>
      <span className="block text-[12px] leading-snug opacity-70">{detalle}</span>
    </button>
  );
}

/** Selector «¿De dónde sale el dinero?»: Fondos acumulados / Caja del día. */
export function OrigenDinero({
  fondos,
  onChange,
  cajaDeshabilitada = false,
  deshabilitado = false,
  titulo = PREGUNTA_ORIGEN,
}: {
  fondos: boolean | null;
  onChange: (fondos: boolean) => void;
  cajaDeshabilitada?: boolean;
  deshabilitado?: boolean;
  titulo?: string | null;
}) {
  return (
    <div>
      {titulo && <span className="mb-1.5 block text-sm font-semibold text-white">{titulo}</span>}
      <div className="grid grid-cols-2 gap-2">
        <Opcion
          activa={fondos === true}
          deshabilitada={deshabilitado}
          onClick={() => onChange(true)}
          icono={<Wallet aria-hidden className="cj-violeta size-5" />}
          titulo={ORIGEN_FONDOS.titulo}
          detalle={ORIGEN_FONDOS.detalle}
        />
        <Opcion
          activa={fondos === false}
          deshabilitada={deshabilitado || cajaDeshabilitada}
          onClick={() => onChange(false)}
          icono={<Banknote aria-hidden className="cj-violeta size-5" />}
          titulo={ORIGEN_CAJA.titulo}
          detalle={ORIGEN_CAJA.detalle}
        />
      </div>
    </div>
  );
}

// Gastos, adelantos y liquidaciones en Caja. `externo` = Fondos acumulados.
// Con la caja cerrada no hay nada que decidir: en lugar de las opciones se muestra un aviso.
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
  return <OrigenDinero fondos={externo} onChange={onChange} />;
}
