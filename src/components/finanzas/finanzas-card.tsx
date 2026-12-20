import { AlertCircle, ChevronRight, Clock, Eye, EyeOff, Wallet } from "lucide-react";
import { SuperficieClippr } from "@/components/settings/shared";
import { MONTO_OCULTO, useMontosOcultos } from "@/hooks/use-montos-ocultos";
import type { FinanzasDatos } from "@/hooks/use-finanzas";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { avisoVencimientos } from "@/lib/finanzas";
import { cn } from "@/lib/utils";
import { plata } from "./finanzas-ui";

/**
 * Tarjeta de Inicio (solo propietarios y socios): reemplaza a "Caja de hoy". Responde cuánto hay, cuánto se debe y
 * cuánto se puede retirar. El aviso de vencimientos se ve aunque los montos estén ocultos; el detalle está adentro.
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
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onVerTodo}
            className="cj-violeta inline-flex min-h-10 touch-manipulation items-center gap-0.5 whitespace-nowrap px-1 text-sm font-semibold"
          >
            Ver todo <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            onClick={alternar}
            aria-label={ocultos ? "Mostrar montos" : "Ocultar montos"}
            className="cj-suave -mr-2 grid size-10 touch-manipulation place-items-center rounded-full active:scale-95"
          >
            {ocultos ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>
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
          <button
            type="button"
            onClick={onVerTodo}
            className="mt-1 block w-full touch-manipulation text-left"
          >
            <span className="cj-suave block text-sm">Fondos del negocio</span>
            <span className="cj-texto mt-0.5 block font-display text-3xl font-semibold tracking-tight tabular-nums">
              {m(c.total)}
            </span>
            <span className="mt-3 grid grid-cols-2 gap-3">
              <span className="min-w-0">
                <span className="cj-suave block text-[13px]">Por pagar</span>
                <span className="cj-texto block text-lg font-semibold tabular-nums">
                  {m(c.obligaciones)}
                </span>
              </span>
              <span className="min-w-0">
                <span className="cj-suave block text-[13px]">Podés retirar</span>
                <span
                  className={cn(
                    "block text-lg font-semibold tabular-nums",
                    !ocultos && !datos.loading && c.retiroRecomendado > 0 ? "cj-verde" : "cj-texto",
                  )}
                >
                  {m(c.retiroRecomendado)}
                </span>
              </span>
            </span>
          </button>
          {aviso ? (
            <button
              type="button"
              onClick={onVerPagos}
              className={cn(
                vencido ? "cj-perdida" : "cli-riesgo",
                "mt-3.5 flex min-h-12 w-full touch-manipulation items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left active:scale-[0.99]",
              )}
            >
              <Icono className={cn(color, "size-5 shrink-0")} />
              <span className={cn(color, "min-w-0 flex-1 text-[15px] font-semibold leading-tight")}>
                {aviso.texto}
              </span>
              <span className={cn(color, "flex shrink-0 items-center text-sm font-semibold")}>
                Ver <ChevronRight className="size-4" />
              </span>
            </button>
          ) : null}
        </>
      )}
    </SuperficieClippr>
  );
}
