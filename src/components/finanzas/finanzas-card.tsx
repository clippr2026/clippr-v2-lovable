import { AlertCircle, ChevronRight, Clock, Eye, EyeOff, Wallet } from "lucide-react";
import { SuperficieClippr } from "@/components/settings/shared";
import { MONTO_OCULTO, useMontosOcultos } from "@/hooks/use-montos-ocultos";
import type { FinanzasDatos } from "@/hooks/use-finanzas";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { avisoVencimientos } from "@/lib/finanzas";
import { cn } from "@/lib/utils";
import { plata } from "./finanzas-ui";

/**
 * Resumen de Inicio (solo propietarios y socios): cuánto hay y cuánto falta pagar. La gestión está en Caja → Finanzas.
 * El aviso de vencimientos se ve aunque los montos estén ocultos.
 */
export function FinanzasCard({
  datos,
  onVerTodo,
  onVerPagos,
}: {
  datos: FinanzasDatos;
  onVerTodo: () => void;
  onVerPagos: () => void;
}) {
  const [ocultos, alternar] = useMontosOcultos({
    clave: "clippr_finanzas_montos_ocultos",
    ocultoPorDefecto: true,
  });
  const c = datos.calculo;
  const m = (n: number) => (datos.loading ? "…" : ocultos ? MONTO_OCULTO : plata(n));
  const neutro = ocultos || datos.loading;
  const aviso = datos.loading ? null : avisoVencimientos(datos.defs, cajaDateKeyBA());
  const vencido = aviso?.tono === "vencido";
  const color = vencido ? "cj-rojo" : "cj-naranja";
  const Icono = vencido ? AlertCircle : Clock;
  return (
    <SuperficieClippr className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="cj-texto flex items-center gap-2.5 text-lg font-semibold">
          <Wallet className="cj-violeta size-5 shrink-0" />
          Finanzas
        </div>
        <button
          type="button"
          onClick={alternar}
          aria-label={ocultos ? "Mostrar montos" : "Ocultar montos"}
          className="cj-suave -mr-2 grid size-10 shrink-0 touch-manipulation place-items-center rounded-full active:scale-95"
        >
          {ocultos ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>

      {!datos.configurado && !datos.loading ? (
        <button
          type="button"
          onClick={onVerTodo}
          className="cj-texto mt-3 w-full touch-manipulation rounded-2xl bg-white/[0.06] px-4 py-3 text-left text-sm font-semibold"
        >
          Cargá los saldos iniciales para empezar con Finanzas
        </button>
      ) : (
        <>
          <div className="cj-suave mt-1 text-sm">Fondos del negocio</div>
          <div
            className={cn(
              "mt-0.5 font-display text-3xl font-semibold tracking-tight tabular-nums",
              neutro ? "cj-texto" : c.total > 0 ? "cj-verde" : "cj-rojo",
            )}
          >
            {m(c.total)}
          </div>
          <div className="cj-linea mt-3.5 flex items-baseline justify-between gap-3 border-t pt-3">
            <span className="cj-suave text-[15px]">Pendiente de pago</span>
            <span
              className={cn(
                "text-lg font-semibold tabular-nums",
                neutro || c.obligaciones <= 0 ? "cj-texto" : "cj-naranja",
              )}
            >
              {m(c.obligaciones)}
            </span>
          </div>
          {aviso ? (
            <button
              type="button"
              onClick={onVerPagos}
              className={cn(
                vencido ? "cj-perdida" : "cli-riesgo",
                "mt-3 flex min-h-12 w-full touch-manipulation items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left active:scale-[0.99]",
              )}
            >
              <Icono className={cn(color, "size-5 shrink-0")} />
              <span className={cn(color, "min-w-0 flex-1 text-[15px] font-semibold leading-tight")}>
                {aviso.texto}
              </span>
              <ChevronRight className={cn(color, "size-5 shrink-0")} />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onVerTodo}
            className="cj-violeta -mb-2 mt-1.5 flex min-h-11 w-full touch-manipulation items-center justify-center gap-1 text-[15px] font-semibold"
          >
            Ver finanzas <ChevronRight className="size-4" />
          </button>
        </>
      )}
    </SuperficieClippr>
  );
}
