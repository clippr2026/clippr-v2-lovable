import * as React from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { ESTADOS_REEMBOLSO, MOTIVOS, errorReembolso, misReembolsos, solicitarReembolso, textoMotivo, type MotivoReembolso, type SolicitudReembolso } from "@/lib/reembolsos";

const FECHA = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" });

/** Ventana para pedir un reembolso: motivo y detalle. Devuelve una referencia para consultar el estado. No se piden datos de tarjetas. */
export function SolicitudReembolso({ negocio, onCerrar, onEnviada }: { negocio: string; onCerrar: () => void; onEnviada: () => void }) {
  const [motivo, setMotivo] = React.useState<MotivoReembolso | null>(null);
  const [detalle, setDetalle] = React.useState("");
  const [ocupado, setOcupado] = React.useState(false);
  const [referencia, setReferencia] = React.useState<string | null>(null);

  async function enviar() {
    if (!motivo) return toast.error("Elegí el motivo.");
    setOcupado(true);
    try {
      const r = await solicitarReembolso(negocio, motivo, detalle.trim());
      setReferencia(r.referencia);
      onEnviada();
    } catch (e) {
      toast.error(errorReembolso((e as Error).message));
    } finally {
      setOcupado(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex items-start justify-center overflow-hidden bg-black/85 p-3 pt-[calc(16px+env(safe-area-inset-top,0px))]">
      <div className="cj-hoja pr-editor flex max-h-[calc(100dvh-32px-env(safe-area-inset-top,0px))] w-full max-w-md flex-col overflow-hidden rounded-3xl shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-3">
          <h3 className="cj-texto min-w-0 flex-1 truncate text-lg font-bold">Solicitar reembolso</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="cj-suave -mr-2 grid h-11 w-11 place-items-center rounded-full">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
          {referencia ? (
            <div className="cj-tarjeta space-y-2 p-4 text-center">
              <span className="pr-campo mx-auto grid h-12 w-12 place-items-center rounded-full"><Check className="cj-verde h-6 w-6" /></span>
              <p className="cj-texto text-lg font-bold">Solicitud recibida</p>
              <p className="cj-suave text-sm">Guardá esta referencia para consultar el estado:</p>
              <p className="cj-texto text-2xl font-extrabold tracking-wider">{referencia}</p>
              <button type="button" onClick={onCerrar} className="pr-guardar mt-2 h-12 w-full rounded-full text-base font-bold">Listo</button>
            </div>
          ) : (
            <>
              <div className="space-y-2" role="radiogroup" aria-label="Motivo">
                {MOTIVOS.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={motivo === m.id} onClick={() => setMotivo(m.id)} className={`pr-opcion flex w-full items-center gap-3 rounded-2xl p-3 text-left ${motivo === m.id ? "ring-2 ring-violet-400/60" : ""}`}>
                    <span className="cj-texto min-w-0 flex-1 text-base font-semibold">{m.texto}</span>
                    {motivo === m.id ? <Check className="cj-violeta h-5 w-5" /> : null}
                  </button>
                ))}
              </div>
              <textarea value={detalle} onChange={(e) => setDetalle(e.target.value.slice(0, 1000))} rows={4} placeholder="Contanos qué pasó (fecha, importe, lo que recuerdes)" className="pr-campo cj-texto w-full rounded-2xl p-3 text-base focus:outline-none" />
              <p className="cj-suave text-xs">No escribas el número de tu tarjeta, contraseñas ni códigos de seguridad: nunca los pedimos.</p>
              <button type="button" disabled={ocupado || !motivo} onClick={() => void enviar()} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
                {ocupado ? "Enviando…" : "Enviar solicitud"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Solicitudes anteriores con su referencia y estado. */
export function MisSolicitudesReembolso({ negocio, version }: { negocio: string; version: number }) {
  const [lista, setLista] = React.useState<SolicitudReembolso[]>([]);
  React.useEffect(() => {
    let vigente = true;
    misReembolsos(negocio).then((l) => vigente && setLista(l ?? [])).catch(() => {});
    return () => {
      vigente = false;
    };
  }, [negocio, version]);
  if (lista.length === 0) return null;
  return (
    <div className="cj-tarjeta space-y-2 p-4">
      <h3 className="cj-texto text-base font-bold">Mis solicitudes de reembolso</h3>
      {lista.map((s) => (
        <div key={s.referencia} className="pr-opcion rounded-2xl p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="cj-texto text-base font-bold tracking-wide">{s.referencia}</span>
            <span className="cj-violeta text-sm font-semibold">{ESTADOS_REEMBOLSO[s.estado]}</span>
          </div>
          <div className="cj-suave text-sm">{textoMotivo(s.motivo)} · {FECHA.format(new Date(s.creado_en))}</div>
        </div>
      ))}
    </div>
  );
}
