import * as React from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";

/** Ventana de un horario bloqueado en Mi Panel. Liberarlo requiere «Cambiar su horario». */
export function BloqueoDialog({
  horario,
  motivo,
  puedeLiberar,
  onClose,
  onLiberar,
}: {
  horario: string;
  motivo: string | null;
  puedeLiberar: boolean;
  onClose: () => void;
  onLiberar: () => Promise<void>;
}) {
  const [ocupado, setOcupado] = React.useState(false);
  useBodyScrollLock(true);
  return createPortal(
    <div className="fixed inset-0 z-[130] grid place-items-center bg-black/70 p-4" onClick={ocupado ? undefined : onClose}>
      <div role="dialog" aria-label="Horario bloqueado" onClick={(e) => e.stopPropagation()} className="cj-hoja pr-editor w-full max-w-sm rounded-3xl p-5 shadow-2xl">
        <h3 className="cj-texto text-xl font-bold">Horario bloqueado</h3>
        <p className="cj-texto mt-1 text-lg tabular-nums">{horario}</p>
        {motivo ? <p className="cj-suave mt-1 text-base">{motivo}</p> : null}
        {!puedeLiberar ? <p className="cj-suave mt-3 text-sm">Para liberarlo, pedíselo al negocio.</p> : null}
        <div className={puedeLiberar ? "mt-5 grid grid-cols-2 gap-2" : "mt-5"}>
          <button type="button" disabled={ocupado} onClick={onClose} className="pr-opcion h-12 w-full rounded-full text-base font-semibold disabled:opacity-50">Cerrar</button>
          {puedeLiberar ? (
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                setOcupado(true);
                void onLiberar().finally(() => setOcupado(false));
              }}
              className="pr-guardar h-12 rounded-full text-base font-bold disabled:opacity-50"
            >
              {ocupado ? "Liberando…" : "Liberar horario"}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
