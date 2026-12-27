import * as React from "react";
import { X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { OcupacionMesCard } from "@/components/advisor/ocupacion-mes-card";
import type { RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { textoRegreso } from "@/lib/clientes-explicacion";
import { DIAS_RECIENTES, DIAS_REGRESO } from "@/lib/estadisticas";
import type { OcupacionPeriodo } from "@/lib/ocupacion";

export type IndicadorKind = "ocupacion" | "retorno";

const n = (v: number) => v.toLocaleString("es-AR");

/** Detalle de la ocupación (el mismo de Diagnóstico) y del retorno de clientes nuevos (la misma cuenta que Clientes). */
export function DetalleIndicador({
  kind,
  onClose,
  mes,
  ocupacion,
  comparacion,
  regreso,
  hoy,
}: {
  kind: IndicadorKind | null;
  onClose: () => void;
  mes: string;
  ocupacion: OcupacionPeriodo | null;
  comparacion: React.ReactNode;
  regreso: RegresoNuevos | null;
  hoy: string;
}) {
  return (
    <Sheet open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" hideClose className="cj-hoja flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl">
        <div className="cj-hoja cj-linea flex shrink-0 items-start justify-between gap-3 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] sm:px-6">
          <SheetHeader className="min-w-0 space-y-0 text-left">
            <SheetTitle className="cj-texto text-2xl font-bold">{kind === "retorno" ? "Retorno de clientes nuevos" : "Ocupación real"}</SheetTitle>
            <SheetDescription className="cj-suave text-sm">{kind === "retorno" ? `Últimos ${DIAS_REGRESO} días` : mes}</SheetDescription>
          </SheetHeader>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="cj-tarjeta cj-texto grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full! active:scale-95">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          {kind === "ocupacion" ? (
            <>
              <p className="cj-suave text-sm leading-snug">
                La ocupación real es la <b className="cj-texto">atendida</b>: qué parte de los horarios disponibles se usó para atender clientes, con turno o por orden de llegada. Solo cuenta días terminados.
              </p>
              {comparacion}
              <OcupacionMesCard ocupacion={ocupacion} />
            </>
          ) : kind === "retorno" && regreso ? (
            <>
              <div className="cj-tarjeta px-4 py-3.5">
                <div className="cj-suave text-[13px]">Volvieron por segunda vez</div>
                <div className="cj-texto text-3xl font-bold tabular-nums">{textoRegreso(regreso, hoy).valor}</div>
                <div className="cj-suave text-[13px]">
                  {regreso.evaluables > 0 ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)} clientes nuevos` : textoRegreso(regreso, hoy).detalle}
                </div>
              </div>
              {regreso.en_plazo > 0 && (
                <div className="cj-tarjeta flex items-center justify-between gap-3 px-4 py-3.5">
                  <span className="cj-suave text-sm">Vinieron hace menos de {DIAS_RECIENTES} días y todavía no volvieron</span>
                  <b className="cj-texto text-lg tabular-nums">{n(regreso.en_plazo)}</b>
                </div>
              )}
              <p className="cj-suave text-sm leading-snug">
                Mira a quienes vinieron por primera vez en los últimos {DIAS_REGRESO} días, contando desde hoy, y no cambia con el mes elegido. El que vuelve suma en el momento. El que no volvió recién cuenta a los {DIAS_RECIENTES} días. Es el mismo número que «Nuevos que volvieron» en Clientes.
              </p>
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
