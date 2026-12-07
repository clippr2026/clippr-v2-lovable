import * as React from "react";
import { Banknote, ChevronDown, ListFilter, MapPin } from "lucide-react";

export type SortKey = "relevantes" | "cercanos" | "puntuados";
const SORTS: Array<[SortKey, string]> = [
  ["relevantes", "Más relevantes"],
  ["cercanos", "Más cercanos"],
  ["puntuados", "Mejor puntuados"],
];
const DISTANCES: Array<[number | null, string]> = [
  [null, "Cualquiera"],
  [2, "2 km"],
  [5, "5 km"],
  [10, "10 km"],
  [16, "16 km"],
  [30, "30 km"],
];

/** Período del precio de un alquiler ("$150.000 por mes"): filtro del subtab Alquileres. */
export type PeriodoKey = "dia" | "semana" | "mes";
const PERIODOS: Array<[PeriodoKey | null, string]> = [
  [null, "Todos"],
  ["dia", "Por día"],
  ["semana", "Por semana"],
  ["mes", "Por mes"],
];

/** Período guardado en el texto del precio; null si no lo dice. */
export function periodoDePrecio(price: string | null | undefined): PeriodoKey | null {
  const m = (price ?? "").trim().match(/por\s+(d[ií]a|semana|mes)$/i);
  if (!m) return null;
  const p = m[1].toLowerCase();
  return p === "semana" ? "semana" : p === "mes" ? "mes" : "dia";
}

function Dropdown({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-12 w-full items-center justify-between gap-2 rounded-full border border-white/15 bg-[#14122a] px-3 text-[15px] font-semibold text-white shadow-[0_0_22px_-4px_rgba(79,125,255,.45),0_8px_20px_-10px_rgba(139,92,246,.55)]"
      >
        <Icon className="h-5 w-5 shrink-0 text-violet-300" />
        <span className="min-w-0 flex-1 whitespace-nowrap text-left">{label}</span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-white/60 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Cerrar" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 top-14 z-50 overflow-hidden rounded-2xl border border-white/10 bg-[#0d0b18] py-1 shadow-2xl">{children(() => setOpen(false))}</div>
        </>
      )}
    </div>
  );
}

// Filtros de orden y distancia (iguales para Servicios y Bolsa de trabajo).
export function FilterBar({
  sort,
  onSort,
  maxKm,
  onMaxKm,
  hasPlace,
  onNeedPlace,
  periodo,
  onPeriodo,
}: {
  /** Solo en Alquileres: filtro de dinero por período del precio. */
  periodo?: PeriodoKey | null;
  onPeriodo?: (p: PeriodoKey | null) => void;
  sort: SortKey;
  onSort: (s: SortKey) => void;
  maxKm: number | null;
  onMaxKm: (k: number | null) => void;
  hasPlace: boolean;
  onNeedPlace: () => void;
}) {
  return (
    <div className="mt-5">
    <div className="flex gap-2">
      <Dropdown icon={ListFilter} label={{ relevantes: "Relevantes", cercanos: "Cercanos", puntuados: "Puntuados" }[sort]}>
        {(close) =>
          SORTS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                if (k === "cercanos" && !hasPlace) onNeedPlace();
                else onSort(k);
                close();
              }}
              className={`block w-full px-4 py-3 text-left text-base font-semibold ${sort === k ? "text-violet-300" : "text-white/85"}`}
            >
              {l}
            </button>
          ))
        }
      </Dropdown>
      <Dropdown icon={MapPin} label={maxKm ? `Hasta ${maxKm} km` : "Distancia"}>
        {(close) =>
          DISTANCES.map(([k, l]) => (
            <button
              key={String(k)}
              type="button"
              onClick={() => {
                if (k !== null && !hasPlace) onNeedPlace();
                else onMaxKm(k);
                close();
              }}
              className={`block w-full px-4 py-3 text-left text-base font-semibold ${maxKm === k ? "text-violet-300" : "text-white/85"}`}
            >
              {l}
            </button>
          ))
        }
      </Dropdown>
    </div>
    {onPeriodo && (
      <div className="mt-2 flex">
        <Dropdown icon={Banknote} label={periodo ? PERIODOS.find(([k]) => k === periodo)![1] : "Dinero"}>
          {(close) =>
            PERIODOS.map(([k, l]) => (
              <button
                key={String(k)}
                type="button"
                onClick={() => {
                  onPeriodo(k);
                  close();
                }}
                className={`block w-full px-4 py-3 text-left text-base font-semibold ${(periodo ?? null) === k ? "text-violet-300" : "text-white/85"}`}
              >
                {l}
              </button>
            ))
          }
        </Dropdown>
      </div>
    )}
    </div>
  );
}
