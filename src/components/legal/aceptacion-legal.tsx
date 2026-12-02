import * as React from "react";

/** Dos casillas SIN marcar: aceptar los Términos y haber leído la Política de privacidad. Los documentos se abren antes de aceptar. */
export function AceptacionLegal({ terminos, privacidad, onTerminos, onPrivacidad }: { terminos: boolean; privacidad: boolean; onTerminos: (v: boolean) => void; onPrivacidad: (v: boolean) => void }) {
  const caja = "mt-0.5 h-5 w-5 shrink-0 accent-violet-500";
  const enlace = "cj-violeta font-semibold underline underline-offset-2";
  return (
    <div className="space-y-2.5 text-sm cj-texto">
      <label className="flex items-start gap-3">
        <input type="checkbox" checked={terminos} onChange={(e) => onTerminos(e.target.checked)} className={caja} />
        <span>
          Acepto los{" "}
          <a href="/terminos" target="_blank" rel="noopener noreferrer" className={enlace}>
            Términos y condiciones
          </a>
          .
        </span>
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" checked={privacidad} onChange={(e) => onPrivacidad(e.target.checked)} className={caja} />
        <span>
          Leí la{" "}
          <a href="/privacidad" target="_blank" rel="noopener noreferrer" className={enlace}>
            Política de privacidad
          </a>
          .
        </span>
      </label>
    </div>
  );
}
