import * as React from "react";
import { ChevronDown, Coffee, Copy } from "lucide-react";
import { Toggle } from "@/components/settings/shared";
import { cn } from "@/lib/utils";
import { SelectClippr } from "@/components/ui/select-clippr";

export type DiaHorario = { enabled: boolean; start: string; end: string; breakStart?: string; breakEnd?: string };
export const DIAS_SEMANA = [
  ["mon", "Lunes", "Lun"],
  ["tue", "Martes", "Mar"],
  ["wed", "Miércoles", "Mié"],
  ["thu", "Jueves", "Jue"],
  ["fri", "Viernes", "Vie"],
  ["sat", "Sábado", "Sáb"],
  ["sun", "Domingo", "Dom"],
] as const;
export type ClaveDia = (typeof DIAS_SEMANA)[number][0];
export type HorarioSemanal = Record<ClaveDia, DiaHorario>;

// Horas cada 15 minutos; si el horario guardado tiene otra, también aparece.
const HORAS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
function HoraClippr({ value, onChange, ariaLabel }: { value: string; onChange: (v: string) => void; ariaLabel: string }) {
  const lista = value && !HORAS.includes(value) ? [...HORAS, value].sort() : HORAS;
  return (
    <SelectClippr
      className="w-[70px] shrink-0"
      ariaLabel={ariaLabel}
      botonClassName="flex h-10 w-full items-center justify-center rounded-xl bg-white/5 px-1 text-center text-[15px] font-semibold text-white ring-1 ring-white/10 [&>svg]:hidden"
      opciones={lista.map((h) => ({ id: h, label: h }))}
      valor={value}
      onChange={onChange}
    />
  );
}

/** ¿Hay al menos un día con horario válido? (para exigirlo, por ejemplo, con el fichaje obligatorio) */
export const tieneDiasValidos = (h: HorarioSemanal) => DIAS_SEMANA.some(([k]) => h[k]?.enabled && h[k].start && h[k].end && h[k].end > h[k].start);

/**
 * Horario de la semana en filas compactas: cada día con inicio, fin y su interruptor; el descanso se edita tocando
 * el día («Sin descanso»), y «Copiar a otros días» lo pasa a otros días. Lo usan el profesional y quien ficha con su usuario.
 */
export function HorariosSemanales({ value, onChange, conDescanso: admiteDescanso = true }: { value: HorarioSemanal; onChange: (next: HorarioSemanal) => void; conDescanso?: boolean }) {
  const [abierto, setAbierto] = React.useState<ClaveDia | null>(null);
  const [copiando, setCopiando] = React.useState(false);
  const [origen, setOrigen] = React.useState<ClaveDia>("mon");
  const [destinos, setDestinos] = React.useState<Set<ClaveDia>>(new Set());

  const setDia = (k: ClaveDia, patch: Partial<DiaHorario>) => onChange({ ...value, [k]: { ...value[k], ...patch } });

  function copiar() {
    const fuente = value[origen];
    const next = { ...value };
    for (const k of destinos) next[k] = { ...fuente };
    onChange(next);
    setCopiando(false);
    setDestinos(new Set());
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <div className="text-xs font-semibold uppercase tracking-wider text-white/55">Horarios semanales</div>
        <button type="button" onClick={() => setCopiando((v) => !v)} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-300">
          <Copy className="h-3.5 w-3.5" /> Copiar a otros días
        </button>
      </div>

      {copiando ? (
        <div className="mb-2 space-y-2 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10">
          <div className="flex items-center gap-2 text-sm text-white/80">
            Copiar el horario del
            <SelectClippr
              className="w-36"
              botonClassName="flex h-9 w-full items-center justify-between gap-1 rounded-lg bg-black/30 px-2.5 text-sm font-semibold text-white ring-1 ring-white/10"
              opciones={DIAS_SEMANA.map(([k, n]) => ({ id: k, label: n }))}
              valor={origen}
              onChange={(v) => setOrigen(v as ClaveDia)}
            />
            a:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DIAS_SEMANA.filter(([k]) => k !== origen).map(([k, , corto]) => {
              const on = destinos.has(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDestinos((d) => {
                    const s = new Set(d);
                    if (on) s.delete(k);
                    else s.add(k);
                    return s;
                  })}
                  className={cn("h-9 rounded-full px-3 text-sm font-semibold ring-1", on ? "bg-violet-600 text-white ring-violet-400/60" : "bg-white/[0.04] text-white/70 ring-white/10")}
                >
                  {corto}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={destinos.size === 0} onClick={copiar} className="h-10 flex-1 rounded-full bg-violet-600 text-sm font-bold text-white disabled:opacity-40">Copiar</button>
            <button type="button" onClick={() => setCopiando(false)} className="h-10 rounded-full px-4 text-sm font-semibold text-white/70">Cancelar</button>
          </div>
        </div>
      ) : null}

      <div>
        {DIAS_SEMANA.map(([k, nombre, corto]) => {
          const d = value[k];
          const conDescanso = Boolean(d.breakStart && d.breakEnd);
          const subtitulo = !d.enabled ? "No trabaja" : !admiteDescanso ? "" : conDescanso ? `Descanso ${d.breakStart}\u2060–\u2060${d.breakEnd}` : "Sin descanso";
          return (
            <div key={k} className="border-t border-white/10 py-2 first:border-t-0">
              <div className="flex items-center gap-2">
                <button type="button" disabled={!d.enabled || !admiteDescanso} onClick={() => setAbierto(abierto === k ? null : k)} aria-label={`${nombre}${subtitulo ? `: ${subtitulo}` : ""}`} aria-expanded={d.enabled && admiteDescanso ? abierto === k : undefined} className="min-w-0 flex-1 text-left disabled:cursor-default">
                  <span className="flex items-center gap-1 text-base font-semibold leading-tight">
                    {corto}
                    {d.enabled && admiteDescanso ? <ChevronDown className={cn("h-4 w-4 shrink-0 text-white/50 transition-transform", abierto === k && "rotate-180")} /> : null}
                  </span>
                  {/* Nunca se corta: si no entra en una línea, sigue en la de abajo. */}
                  {subtitulo ? <span className={cn("block text-xs leading-tight", d.enabled ? "text-white/55" : "text-white/40")}>{subtitulo}</span> : null}
                </button>
                {d.enabled ? (
                  <>
                    <HoraClippr ariaLabel={`${nombre}: inicio`} value={d.start ?? ""} onChange={(v) => setDia(k, { start: v })} />
                    <span className="text-white/40">–</span>
                    <HoraClippr ariaLabel={`${nombre}: fin`} value={d.end ?? ""} onChange={(v) => setDia(k, { end: v })} />
                  </>
                ) : null}
                <Toggle on={d.enabled} onChange={(v) => { setDia(k, { enabled: v }); if (!v && abierto === k) setAbierto(null); }} />
              </div>
              {admiteDescanso && abierto === k && d.enabled ? (
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
                  <Coffee className="h-4 w-4 shrink-0 text-amber-300" />
                  <span className="min-w-0 flex-1 text-sm font-semibold">Descanso</span>
                  {conDescanso ? (
                    <>
                      <HoraClippr ariaLabel={`${nombre}: inicio del descanso`} value={d.breakStart ?? ""} onChange={(v) => setDia(k, { breakStart: v })} />
                      <span className="text-white/40">–</span>
                      <HoraClippr ariaLabel={`${nombre}: fin del descanso`} value={d.breakEnd ?? ""} onChange={(v) => setDia(k, { breakEnd: v })} />
                    </>
                  ) : null}
                  <Toggle on={conDescanso} onChange={(v) => setDia(k, v ? { breakStart: "13:00", breakEnd: "14:00" } : { breakStart: undefined, breakEnd: undefined })} />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
