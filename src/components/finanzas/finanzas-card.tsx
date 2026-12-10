import * as React from "react";
import { ChevronRight, Eye, EyeOff, Wallet } from "lucide-react";
import { SuperficieClippr } from "@/components/settings/shared";
import { MONTO_OCULTO, useMontosOcultos } from "@/hooks/use-montos-ocultos";
import type { FinanzasDatos } from "@/hooks/use-finanzas";
import { cn } from "@/lib/utils";
import { TONO_SEMAFORO, plata } from "./finanzas-ui";

/** Tarjeta de Inicio (solo propietarios y socios): reemplaza a "Caja de hoy". */
export function FinanzasCard({ datos, onVerTodo, sucursal }: { datos: FinanzasDatos; onVerTodo: () => void; sucursal?: string | null }) {
  const [ocultos, alternar] = useMontosOcultos({ clave: "clippr_finanzas_montos_ocultos", ocultoPorDefecto: true });
  const c = datos.calculo;
  const m = (n: number) => (ocultos ? MONTO_OCULTO : plata(n));
  const tono = TONO_SEMAFORO[c.semaforo];
  return (
    <SuperficieClippr className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-lg font-semibold text-white">
          <Wallet className="h-5 w-5 text-violet-300" />
          Finanzas
          {sucursal ? <span className="text-sm font-medium text-white/55">· {sucursal}</span> : null}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onVerTodo} className="inline-flex items-center gap-0.5 text-sm font-semibold text-primary transition hover:text-primary/80">
            Ver todo <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={alternar} aria-label={ocultos ? "Mostrar montos" : "Ocultar montos"} className="grid h-10 w-10 touch-manipulation place-items-center rounded-full text-white/70 transition active:scale-95 hover:text-white">
            {ocultos ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {!datos.configurado && !datos.loading ? (
        <button type="button" onClick={onVerTodo} className="mt-3 w-full rounded-2xl bg-white/[0.06] px-4 py-3 text-left text-sm font-semibold text-white">
          Cargá los saldos iniciales para empezar con Finanzas
        </button>
      ) : (
        <>
          <div className="mt-2">
            <div className="text-sm text-muted-foreground">Fondos del negocio</div>
            <div className="mt-0.5 font-display text-3xl font-semibold tracking-tight">{datos.loading ? "…" : m(c.total)}</div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-muted-foreground">Efectivo</div>
              <div className="text-lg font-semibold tabular-nums">{datos.loading ? "…" : m(c.efectivo)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Fondos bancarios</div>
              <div className="text-lg font-semibold tabular-nums">{datos.loading ? "…" : m(c.banco)}</div>
            </div>
          </div>
          <button type="button" onClick={onVerTodo} className={cn("mt-3 flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left ring-1", tono.fondo, tono.anillo)}>
            <img src="/alan-asesor.jpg" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full object-cover ring-2 ring-violet-400/50" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold leading-tight text-white">Alan</span>
              <span className="block text-xs leading-tight text-white/65">Asesor financiero virtual</span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-[11px] leading-tight text-white/60">Recomendado para retirar</span>
              <span className={cn("block text-lg font-bold tabular-nums", tono.texto)}>{datos.loading ? "…" : m(c.retiroRecomendado)}</span>
            </span>
          </button>
        </>
      )}
    </SuperficieClippr>
  );
}
