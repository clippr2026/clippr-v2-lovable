import * as React from "react";
import { createPortal } from "react-dom";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { MODOS_PAGO, PERIODOS, pesos } from "@/lib/bolsa";
import { filtrosActivos, SIN_FILTROS, type Categoria, type Filtros, type Orden } from "@/lib/bolsa-publica";

const ORDENES: Array<[Orden, string]> = [["relevantes", "Más relevantes"], ["cercanos", "Más cercanos"], ["puntuados", "Mejor puntuados"]];
const KM: Array<[number | null, string]> = [[null, "Cualquiera"], [2, "2 km"], [5, "5 km"], [10, "10 km"], [16, "16 km"], [30, "30 km"]];
const ANIOS: Array<[number | null, string]> = [[null, "Cualquiera"], [1, "1 año o más"], [3, "3 años o más"], [5, "5 años o más"], [10, "10 años o más"]];

function Grupo<T extends string | number | null>({ titulo, opciones, valor, onChange }: { titulo: string; opciones: ReadonlyArray<readonly [T, string]>; valor: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={titulo}>
      <div className="cj-texto mb-2 text-base font-semibold">{titulo}</div>
      <div className="flex flex-wrap gap-2">
        {opciones.map(([id, label]) => (
          <button key={String(id)} type="button" aria-pressed={valor === id} onClick={() => onChange(id)} className="cj-chip bolsa-opcion min-h-10">
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Buscador y un único botón de filtros; cada categoría muestra solo los suyos.
export function BuscadorFiltros({
  categoria,
  busqueda,
  onBusqueda,
  placeholder,
  filtros,
  onFiltros,
  especialidades,
  resultados,
  hayZona,
  pedirZona,
}: {
  /** null = Servicios. */
  categoria: Categoria | null;
  busqueda: string;
  onBusqueda: (t: string) => void;
  placeholder: string;
  filtros: Filtros;
  onFiltros: (f: Filtros) => void;
  especialidades: string[];
  resultados: number;
  hayZona: boolean;
  pedirZona: () => void;
}) {
  const [abierto, setAbierto] = React.useState(false);
  useBodyScrollLock(abierto);
  const activos = filtrosActivos(filtros, categoria);
  const poner = (x: Partial<Filtros>) => onFiltros({ ...filtros, ...x });
  const conZona = (x: Partial<Filtros>) => {
    if (hayZona) return poner(x);
    setAbierto(false);
    pedirZona();
  };
  const todas = (lista: ReadonlyArray<readonly [string, string]>) => [[null, "Todas"] as const, ...lista];

  return (
    <div className="mt-3 flex gap-2">
      <label className="relative min-w-0 flex-1">
        <Search className="cj-suave pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
        <input
          type="search"
          enterKeyHint="search"
          value={busqueda}
          onChange={(e) => onBusqueda(e.target.value.slice(0, 60))}
          placeholder={placeholder}
          aria-label={placeholder}
          className="bolsa-campo h-11 w-full rounded-xl pl-10 pr-3 text-base font-medium focus:outline-none"
        />
      </label>
      <button type="button" onClick={() => setAbierto(true)} aria-haspopup="dialog" className="bolsa-campo inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[15px] font-semibold">
        <SlidersHorizontal className="cj-violeta h-4 w-4" />
        Filtros
        {activos > 0 && <span className="pr-guardar grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-bold">{activos}</span>}
      </button>

      {abierto &&
        createPortal(
          <div className="bolsa-panel fixed inset-0 z-[9999] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={() => setAbierto(false)}>
            <div role="dialog" aria-modal="true" aria-label="Filtros" className="bolsa-hoja flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-3xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between py-2 pl-5 pr-2">
                <h2 className="cj-texto font-display text-lg font-semibold">Filtros</h2>
                <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="cj-suave grid h-11 w-11 place-items-center rounded-full">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-4">
                <Grupo titulo="Distancia" opciones={KM} valor={filtros.km} onChange={(km) => (km === null ? poner({ km }) : conZona({ km }))} />
                {(categoria === "empleos" || categoria === "profesionales") && especialidades.length > 0 && (
                  <Grupo titulo="Especialidad" opciones={todas(especialidades.map((e) => [e, e] as const))} valor={filtros.especialidad} onChange={(especialidad) => poner({ especialidad })} />
                )}
                {categoria === "empleos" && (
                  <Grupo titulo="Modalidad de pago" opciones={todas(MODOS_PAGO.filter((m) => m.id !== "ninguno").map((m) => [m.id, m.label] as const))} valor={filtros.pago} onChange={(pago) => poner({ pago: pago as Filtros["pago"] })} />
                )}
                {categoria === "alquileres" && (
                  <>
                    <label className="block">
                      <span className="cj-texto mb-2 block text-base font-semibold">Precio</span>
                      <input
                        inputMode="numeric"
                        value={pesos(filtros.precioMax)}
                        onChange={(e) => poner({ precioMax: e.target.value.replace(/\D/g, "").slice(0, 9) })}
                        placeholder="Hasta $…"
                        className="bolsa-campo h-11 w-full rounded-xl px-3.5 text-base font-semibold focus:outline-none"
                      />
                    </label>
                    <Grupo titulo="Tipo de alquiler" opciones={[[null, "Todos"] as const, ...PERIODOS.map((p) => [p.id, p.label] as const)]} valor={filtros.periodo} onChange={(periodo) => poner({ periodo })} />
                  </>
                )}
                {categoria === "profesionales" && <Grupo titulo="Experiencia" opciones={ANIOS} valor={filtros.experiencia} onChange={(experiencia) => poner({ experiencia })} />}
                <Grupo titulo="Ordenar por" opciones={ORDENES} valor={filtros.orden} onChange={(orden) => (orden === "cercanos" ? conZona({ orden }) : poner({ orden }))} />
              </div>
              <div className="flex gap-2 px-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3">
                <button type="button" onClick={() => onFiltros({ ...SIN_FILTROS, orden: hayZona ? "cercanos" : "relevantes" })} className="bolsa-campo h-12 flex-1 rounded-full text-base font-semibold">
                  Limpiar
                </button>
                <button type="button" onClick={() => setAbierto(false)} className="pr-guardar h-12 flex-[2] rounded-full text-base font-bold">
                  {resultados === 0 ? "Sin resultados" : `Ver ${resultados} ${resultados === 1 ? "resultado" : "resultados"}`}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
