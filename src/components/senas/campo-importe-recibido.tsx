import { conPuntos, soloDigitos } from "@/lib/monto-input";

/** Importe que figura en el comprobante. Es obligatorio para aprobar una seña, desde la Agenda o desde Caja. */
export function CampoImporteRecibido({ solicitado, value, onChange }: { solicitado: number; value: string; onChange: (digitos: string) => void }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-bold text-white">Importe recibido</span>
        <span className="text-[11px] text-white/55">
          Seña solicitada: <span className="tabular-nums">${Math.round(Number(solicitado) || 0).toLocaleString("es-AR")}</span>
        </span>
      </span>
      <span className="flex h-12 items-center gap-1.5 rounded-xl bg-white/5 px-3 ring-1 ring-white/15 focus-within:ring-violet-400/60">
        <span className="text-lg font-bold text-white/60">$</span>
        <input
          type="text"
          inputMode="numeric"
          placeholder="0"
          value={conPuntos(value)}
          onChange={(e) => onChange(soloDigitos(e.target.value))}
          className="h-full w-full min-w-0 bg-transparent text-lg font-bold tabular-nums text-white outline-none placeholder:text-white/30"
        />
      </span>
    </label>
  );
}
