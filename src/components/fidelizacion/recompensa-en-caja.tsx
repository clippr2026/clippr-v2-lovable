import * as React from "react";
import { Gift } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { cargarFicha, type Recompensa } from "@/lib/fidelizacion";

/**
 * Caja: muestra las recompensas disponibles del cliente elegido y permite aplicarlas al cobro, con confirmación.
 * Aplicar solo arma el descuento; el canje se registra (unido al cobro) cuando el cobro se confirma.
 * Si no se aplica, la recompensa queda guardada para otra visita.
 */
export function RecompensaEnCaja({
  clientId,
  appointmentId,
  aplicada,
  onAplicar,
  onQuitar,
}: {
  clientId: string | null;
  /** Cobro de un turno: el cliente sale del turno. */
  appointmentId?: string | null;
  aplicada: string | null;
  onAplicar: (r: Recompensa) => boolean;
  onQuitar: () => void;
}) {
  const [disponibles, setDisponibles] = React.useState<Recompensa[]>([]);

  React.useEffect(() => {
    setDisponibles([]);
    if (!clientId && !appointmentId) return;
    let cancelado = false;
    void (async () => {
      let id = clientId;
      if (!id && appointmentId) {
        const { data } = await supabase.from("appointments").select("client_id").eq("id", appointmentId).maybeSingle();
        id = (data as { client_id?: string | null } | null)?.client_id ?? null;
      }
      if (!id || cancelado) return;
      const f = await cargarFicha(id).catch(() => null);
      if (!cancelado) setDisponibles(f?.tarjeta?.disponibles ?? []);
    })();
    return () => {
      cancelado = true;
    };
  }, [clientId, appointmentId]);

  if (!disponibles.length) return null;

  async function aplicar(r: Recompensa) {
    const texto =
      r.tipo === "producto" || r.tipo === "otro"
        ? `${r.descripcion}. Se marca como canjeada cuando confirmes el cobro.`
        : `${r.descripcion} sobre el servicio. Se marca como canjeada cuando confirmes el cobro.${r.final ? " Es la recompensa final: completa la tarjeta y esta visita no suma sello en la nueva." : " La tarjeta sigue sumando."}`;
    if (!(await confirmarClippr({ titulo: "¿Aplicar la recompensa?", texto, confirmar: "Aplicar" }))) return;
    onAplicar(r);
  }

  return (
    <div className="space-y-2">
      {disponibles.map((r) => {
        const esta = aplicada === r.id;
        return (
          <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-400/[0.07] px-3.5 py-3">
            <Gift className="size-5 shrink-0 text-emerald-300" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-white">{r.descripcion}</div>
              <div className="truncate text-xs text-white/60">
                {esta ? "Aplicada en este cobro" : `Recompensa ${r.final ? "final" : `de la ${r.posicion}.ª visita`} · puede guardarla para otra visita`}
              </div>
            </div>
            {esta ? (
              <button type="button" onClick={onQuitar} className="h-9 shrink-0 rounded-full border border-white/20 px-4 text-sm font-semibold text-white/80">
                Quitar
              </button>
            ) : (
              <button
                type="button"
                disabled={!!aplicada}
                onClick={() => void aplicar(r)}
                className="h-9 shrink-0 rounded-full bg-emerald-500 px-4 text-sm font-bold text-[#04130c] disabled:opacity-40"
              >
                Aplicar
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
