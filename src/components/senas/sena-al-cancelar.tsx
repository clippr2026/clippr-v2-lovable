import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DevolucionSenaForm, devolverSena, ROLES_DEVOLUCION, type DevolucionSena } from "@/components/senas/devolucion-sena";
import { CampoImporteRecibido } from "@/components/senas/campo-importe-recibido";
import { decisionLista, type DecisionSena, type OpcionSena } from "@/lib/sena-al-cancelar";

export type SenaEnRevision = { id: string; amount: number };

/**
 * Seña con comprobante enviado y sin revisar del turno que se está por cancelar. Solo para quien puede resolverla:
 * el profesional cancela como siempre y la seña queda en «Señas por revisar» del local.
 */
export function useSenaEnRevision(turnoId: string | null | undefined, activo: boolean) {
  const { profile } = useAuth();
  const consultar = activo && Boolean(turnoId) && ROLES_DEVOLUCION.includes(String(profile?.role ?? ""));
  const [estado, setEstado] = React.useState<{ id: string; sena: SenaEnRevision | null } | null>(null);
  React.useEffect(() => {
    setEstado(null);
    if (!consultar || !turnoId) return;
    let vigente = true;
    void (async () => {
      let sena: SenaEnRevision | null = null;
      try {
        const { data } = await (supabase.from("appointment_deposits" as never) as any)
          .select("id,amount,status")
          .eq("appointment_id", turnoId)
          .eq("status", "review")
          .maybeSingle();
        if (data?.id) sena = { id: data.id, amount: Number(data.amount) || 0 };
      } catch {
        // Sin respuesta: se cancela como siempre y la seña queda por revisar.
      }
      if (vigente) setEstado({ id: turnoId, sena });
    })();
    return () => {
      vigente = false;
    };
  }, [turnoId, consultar]);
  const listo = !consultar || estado?.id === turnoId;
  return { sena: consultar && listo ? (estado?.sena ?? null) : null, cargando: !listo };
}

const OPCIONES: Array<{ id: OpcionSena; titulo: string; detalle: string }> = [
  { id: "rechazar", titulo: "No llegó o es repetida", detalle: "Se rechaza y no suma en la caja." },
  { id: "llego", titulo: "Llegó la plata", detalle: "Se acepta y elegís si la retenés o la devolvés." },
  { id: "despues", titulo: "Revisar después", detalle: "Queda en «Señas por revisar»." },
];

/** Pregunta qué hacer con la seña por revisar al cancelar el turno, y confirma la cancelación. */
export function SenaAlCancelar({
  sena,
  motivo,
  onConfirm,
  onVolver,
}: {
  sena: SenaEnRevision;
  motivo: string;
  onConfirm: (d: DecisionSena) => void;
  onVolver: () => void;
}) {
  const [opcion, setOpcion] = React.useState<OpcionSena | null>(null);
  const [recibido, setRecibido] = React.useState("");
  const [devolver, setDevolver] = React.useState(false);
  const importe = Number(recibido) || 0;
  const sinMotivo = !motivo.trim();
  const confirmar = (d: DecisionSena) => {
    if (!sinMotivo && decisionLista(d)) onConfirm(d);
  };
  const boton = "h-11 rounded-full text-sm font-semibold transition active:scale-[0.99] disabled:opacity-40";

  return (
    <div className="space-y-2.5">
      <div className="cj-texto text-sm font-semibold">
        El cliente envió un comprobante de ${Math.round(sena.amount).toLocaleString("es-AR")}. ¿Qué hacemos con la seña?
      </div>
      <div role="radiogroup" aria-label="Qué hacer con la seña" className="space-y-1.5">
        {OPCIONES.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={opcion === o.id}
            onClick={() => {
              setOpcion(o.id);
              setDevolver(false);
            }}
            className={`pr-opcion flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left ${opcion === o.id ? "ring-2 ring-violet-500" : ""}`}
          >
            <span className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${opcion === o.id ? "border-violet-500" : "border-current opacity-40"}`}>
              {opcion === o.id && <span className="size-2 rounded-full bg-violet-500" />}
            </span>
            <span className="min-w-0">
              <span className="cj-texto block text-sm font-semibold">{o.titulo}</span>
              <span className="cj-suave block text-xs">{o.detalle}</span>
            </span>
          </button>
        ))}
      </div>

      {opcion === "llego" && (
        <>
          <CampoImporteRecibido solicitado={sena.amount} value={recibido} onChange={setRecibido} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={sinMotivo || importe <= 0} onClick={() => confirmar({ tipo: "retener", importe })} className={`pr-opcion cj-rojo ${boton}`}>
              Cancelar y retener
            </button>
            <button type="button" disabled={sinMotivo || importe <= 0} onClick={() => setDevolver((v) => !v)} className={`pr-opcion ${boton}`}>
              Cancelar y devolver
            </button>
          </div>
          {devolver && importe > 0 && (
            <DevolucionSenaForm
              monto={importe}
              motivoExterno={motivo}
              onConfirm={(devolucion: DevolucionSena) => confirmar({ tipo: "devolver", importe, devolucion })}
            />
          )}
        </>
      )}

      {(opcion === "rechazar" || opcion === "despues") && (
        <button type="button" disabled={sinMotivo} onClick={() => confirmar({ tipo: opcion })} className={`pr-opcion cj-rojo w-full ${boton}`}>
          {opcion === "rechazar" ? "Cancelar turno y rechazar seña" : "Cancelar turno"}
        </button>
      )}
      {opcion && sinMotivo && <p className="cj-suave text-center text-xs">Escribí el motivo arriba para poder cancelar.</p>}
      <button type="button" onClick={onVolver} className="cj-suave w-full py-1 text-center text-xs">
        Volver
      </button>
    </div>
  );
}

/**
 * Aplica la decisión sobre la seña con el turno YA cancelado (así el cliente no recibe «seña confirmada»).
 * Devuelve el texto para mostrar; si algo falla, lanza un error que aclara que el turno sí quedó cancelado.
 */
export async function resolverSenaDeTurnoCancelado(senaId: string, d: DecisionSena, motivo: string): Promise<string> {
  const llamar = async (fn: string, params: Record<string, unknown>) => {
    const { data, error } = await (supabase.rpc as any)(fn, params);
    if (error) throw new Error(error.message);
    if (!data?.ok) throw new Error(data?.error ?? "No se pudo completar la acción.");
  };
  if (d.tipo === "despues") return "Turno cancelado. La seña quedó en «Señas por revisar».";
  if (d.tipo === "rechazar") {
    try {
      await llamar("review_deposit_v1", { p_deposit_id: senaId, p_approve: false, p_amount: null, p_note: motivo });
    } catch (e) {
      throw new Error(`El turno quedó cancelado, pero la seña sigue por revisar: ${(e as Error).message}`);
    }
    return "Turno cancelado. Seña rechazada.";
  }
  try {
    await llamar("review_deposit_v1", { p_deposit_id: senaId, p_approve: true, p_amount: d.importe, p_note: null });
  } catch (e) {
    throw new Error(`El turno quedó cancelado, pero la seña sigue por revisar: ${(e as Error).message}`);
  }
  try {
    if (d.tipo === "devolver") {
      const r = await devolverSena(senaId, d.devolucion);
      if (!r.ok) throw new Error(r.error);
      return "Turno cancelado. Seña devuelta.";
    }
    await llamar("decide_deposit_v1", { p_deposit_id: senaId, p_action: "retain", p_prof_pct: null, p_local_pct: null, p_note: motivo });
    return "Turno cancelado. Seña retenida.";
  } catch (e) {
    throw new Error(`El turno quedó cancelado y la seña aceptada, pero falta decidir si se devuelve o se retiene: ${(e as Error).message} Resolvelo desde el turno.`);
  }
}
