import * as React from "react";
import { ChevronDown, Coffee, Copy } from "lucide-react";
import { Toggle } from "@/components/settings/shared";
import { cn } from "@/lib/utils";

export type DiaHorario = { enabled: boolean; start: string; end: string; breakStart?: string; breakEnd?: string };
export const DIAS_SEMANA = [
  ["mon", "Lunes"],
  ["tue", "Martes"],
  ["wed", "Miércoles"],
  ["thu", "Jueves"],
  ["fri", "Viernes"],
  ["sat", "Sábado"],
  ["sun", "Domingo"],
] as const;
export type ClaveDia = (typeof DIAS_SEMANA)[number][0];
export type HorarioSemanal = Record<ClaveDia, DiaHorario>;

const hora = "h-10 w-[74px] shrink-0 appearance-none rounded-xl bg-white/5 px-1 text-center text-[15px] font-semibold text-white ring-1 ring-white/10 focus:outline-none disabled:opacity-40 [color-scheme:dark]";

/** ¿Hay al menos un día con horario válido? (para exigirlo, por ejemplo, con el fichaje obligatorio) */
export const tieneDiasValidos = (h: HorarioSemanal) => DIAS_SEMANA.some(([k]) => h[k]?.enabled && h[k].start && h[k].end && h[k].end > h[k].start);

/**
 * Horario de la semana en filas compactas: cada día con inicio, fin y su interruptor; el descanso se edita tocando
 * el día («Sin descanso»), y «Copiar horario» lo pasa a otros días. Lo usan el profesional y quien ficha con su usuario.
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
          <Copy className="h-3.5 w-3.5" /> Copiar horario
        </button>
      </div>

      {copiando ? (
        <div className="mb-2 space-y-2 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10">
          <div className="flex items-center gap-2 text-sm text-white/80">
            Copiar el horario del
            <select value={origen} onChange={(e) => setOrigen(e.target.value as ClaveDia)} className="h-9 rounded-lg bg-black/30 px-2 text-sm font-semibold text-white ring-1 ring-white/10">
              {DIAS_SEMANA.map(([k, n]) => (
                <option key={k} value={k}>{n}</option>
              ))}
            </select>
            a:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DIAS_SEMANA.filter(([k]) => k !== origen).map(([k, n]) => {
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
                  {n.slice(0, 3)}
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
        {DIAS_SEMANA.map(([k, nombre]) => {
          const d = value[k];
          const conDescanso = Boolean(d.breakStart && d.breakEnd);
          const subtitulo = !d.enabled ? "No trabaja" : !admiteDescanso ? "" : conDescanso ? `Descanso ${d.breakStart}–${d.breakEnd}` : "Sin descanso";
          return (
            <div key={k} className="border-t border-white/10 py-2 first:border-t-0">
              <div className="flex items-center gap-2">
                <button type="button" disabled={!d.enabled || !admiteDescanso} onClick={() => setAbierto(abierto === k ? null : k)} className="flex min-w-0 flex-1 items-center gap-1 text-left disabled:cursor-default">
                  <span className="min-w-0">
                    <span className="block text-base font-semibold leading-tight">{nombre}</span>
                    {subtitulo ? <span className={cn("block truncate text-xs", d.enabled ? "text-white/55" : "text-white/40")}>{subtitulo}</span> : null}
                  </span>
                  {d.enabled && admiteDescanso ? <ChevronDown className={cn("h-4 w-4 shrink-0 text-white/50 transition-transform", abierto === k && "rotate-180")} /> : null}
                </button>
                {d.enabled ? (
                  <>
                    <input type="time" aria-label={`${nombre}: inicio`} value={d.start} onChange={(e) => setDia(k, { start: e.target.value })} className={hora} />
                    <span className="text-white/40">–</span>
                    <input type="time" aria-label={`${nombre}: fin`} value={d.end} onChange={(e) => setDia(k, { end: e.target.value })} className={hora} />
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
                      <input type="time" aria-label={`${nombre}: inicio del descanso`} value={d.breakStart} onChange={(e) => setDia(k, { breakStart: e.target.value })} className={hora} />
                      <span className="text-white/40">–</span>
                      <input type="time" aria-label={`${nombre}: fin del descanso`} value={d.breakEnd} onChange={(e) => setDia(k, { breakEnd: e.target.value })} className={hora} />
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
