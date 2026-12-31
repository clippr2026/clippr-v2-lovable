import * as React from "react";
import { X } from "lucide-react";
import { enfocarPantalla, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { OcupacionDetalle } from "@/components/advisor/ocupacion-detalle";
import { periodoComparado } from "@/components/advisor/rendimiento-detalle";
import { useNombreSucursal } from "@/hooks/use-nombre-sucursal";
import { comparableUptoDay, monthLabel, shiftMonth } from "@/lib/monthly-performance";
import type { RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { RetornoDetalle } from "@/components/advisor/retorno-detalle";
import { DIAS_REGRESO } from "@/lib/estadisticas";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

export type IndicadorKind = "ocupacion" | "retorno";

/** Detalle de la ocupación (el mismo de Diagnóstico) y del retorno de clientes nuevos (la misma cuenta que Clientes). */
export function DetalleIndicador({
  kind,
  onClose,
  monthKey,
  ocupacion,
  diferencia,
  regreso,
  hoy,
}: {
  kind: IndicadorKind | null;
  onClose: () => void;
  monthKey: string;
  ocupacion: OcupacionPeriodo | null;
  diferencia: number | null;
  regreso: RegresoNuevos | null;
  hoy: string;
}) {
  const sucursal = useNombreSucursal();
  const enCurso = hoy.slice(0, 7) === monthKey;
  return (
    <Sheet open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent onOpenAutoFocus={enfocarPantalla} side="right" hideClose className="cj-hoja outline-none adv-detalle flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl">
        <div className="cj-hoja cj-linea flex shrink-0 items-start justify-between gap-3 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] sm:px-6">
          <SheetHeader className="min-w-0 space-y-0 text-left">
            <SheetTitle className="cj-texto text-2xl font-bold">{kind === "retorno" ? "Retorno de clientes nuevos" : "Ocupación real"}</SheetTitle>
            <SheetDescription className="cj-suave text-sm">
              {kind === "retorno" ? `Últimos ${DIAS_REGRESO} días` : [sucursal, monthLabel(monthKey)].filter(Boolean).join(" · ")}
              {kind === "ocupacion" && diferencia != null && (
                <span className="block text-[13px]">{periodoComparado(shiftMonth(monthKey, -1), enCurso ? comparableUptoDay(Number(hoy.slice(8, 10))) : null)}</span>
              )}
            </SheetDescription>
          </SheetHeader>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="cj-tarjeta cj-texto grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full! active:scale-95">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          {kind === "ocupacion" ? (
            <OcupacionDetalle ocupacion={ocupacion} diferencia={diferencia} monthKey={monthKey} hoy={hoy} />
          ) : kind === "retorno" && regreso ? (
            <RetornoDetalle regreso={regreso} hoy={hoy} />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
