import * as React from "react";
import { ArrowRight, ChevronRight, Clock, Info, MapPin, Megaphone, UserMinus } from "lucide-react";
import { GRUPOS_CLIENTE, type ClientGrupo } from "@/components/clientes/grupo-cliente";
import { Recorrido, pasosVisibles, type PasoRecorrido } from "@/components/ui/recorrido";
import { pasosClasificacion } from "@/lib/clientes-explicacion";

// Orden de las tarjetas: Semanal y los de una sola vez arriba, las frecuencias en el medio y Perdidos aparte.
const ORDEN_TARJETAS: ClientGrupo[] = ["semanal", "nuevo", "una_visita", "sin_visitas", "quincenal", "tres_semanas", "mensual", "dos_meses"];

const colorDe = (rgb: string) => ({ "--cli": rgb }) as React.CSSProperties;

/** Encabezado y clasificaciones de Clientes. Cada tarjeta abre el listado de su grupo. */
export function ResumenClientes({
  registrados,
  counts,
  seleccionado,
  onGrupo,
  onOrigen,
  onZona,
}: {
  /** Total de clientes registrados; null mientras carga. */
  registrados: number | null;
  counts: Record<string, number>;
  /** Grupo cuyo listado está abierto. */
  seleccionado: ClientGrupo | null;
  onGrupo: (label: string, grupo: ClientGrupo) => void;
  onOrigen: () => void;
  onZona: () => void;
}) {
  const cargados = registrados != null;
  const raiz = React.useRef<HTMLDivElement>(null);
  const [pasos, setPasos] = React.useState<PasoRecorrido[] | null>(null);
  const explicar = () => {
    const visibles = pasosVisibles(raiz.current, pasosClasificacion(registrados, counts));
    if (visibles.length) setPasos(visibles);
  };
  return (
    <div ref={raiz} className="flex shrink-0 flex-col gap-2">
      {pasos ? <Recorrido raiz={raiz} pasos={pasos} onCerrar={() => setPasos(null)} /> : null}
      <div className="flex items-center justify-between gap-3 px-1">
        <h1 className="cj-texto text-2xl font-bold">Clientes</h1>
        <div className="flex items-center gap-1">
          <span className="cj-suave text-sm tabular-nums">{registrados == null ? "" : `${registrados.toLocaleString("es-AR")} registrados`}</span>
          <button type="button" aria-label="Qué significa cada grupo de clientes" onClick={explicar} className="grid size-11 shrink-0 touch-manipulation place-items-center">
            <Info className="cj-violeta size-5" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {ORDEN_TARJETAS.map((k) => {
          const g = GRUPOS_CLIENTE.find((x) => x.key === k)!;
          return (
            <button
              key={k}
              type="button"
              data-guia={k}
              aria-pressed={seleccionado === k}
              onClick={() => onGrupo(g.label, k)}
              style={colorDe(g.rgb)}
              className="cj-tarjeta cli-tarjeta flex min-w-0 touch-manipulation flex-col justify-between gap-1 rounded-2xl! px-2 py-2 text-left active:scale-[0.98] sm:px-3.5"
            >
              <span className="cli-color text-[11.5px] font-semibold leading-tight sm:text-sm">{g.label}</span>
              <span className="cj-texto font-display text-2xl font-semibold leading-none tabular-nums">{cargados ? counts[k] ?? 0 : "—"}</span>
            </button>
          );
        })}
      </div>
      {/* Los dos momentos para actuar: antes de perderlos y para recuperarlos. */}
      {(
        [
          ["en_riesgo", "Clientes en riesgo", "Contactar", "cli-riesgo", "cj-naranja", Clock],
          ["perdido", "Clientes perdidos", "Reconquistar", "cj-perdida", "cj-rojo", UserMinus],
        ] as const
      ).map(([k, titulo, accion, fondo, color, Icono]) => (
        <button
          key={k}
          type="button"
          data-guia={k}
          aria-pressed={seleccionado === k}
          onClick={() => onGrupo(titulo, k)}
          className={`${fondo} flex touch-manipulation items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left active:scale-[0.99]`}
        >
          <Icono className={`${color} size-5 shrink-0`} />
          <span className="min-w-0 flex-1">
            <span className={`${color} block text-sm font-semibold leading-tight`}>{titulo}</span>
            <span className="cj-texto block font-display text-2xl font-semibold leading-tight tabular-nums">{cargados ? counts[k] ?? 0 : "—"}</span>
          </span>
          <span className={`${color} flex shrink-0 items-center gap-1 text-sm font-semibold`}>
            {accion} <ArrowRight className="size-4" />
          </span>
        </button>
      ))}
      <button type="button" onClick={onOrigen} className="cj-tarjeta flex min-h-12 touch-manipulation items-center gap-3 rounded-2xl! px-3.5 text-left active:scale-[0.99]">
        <Megaphone className="cj-violeta size-5 shrink-0" />
        <span className="cj-texto flex-1 text-[15px] font-semibold">Cómo nos conocieron</span>
        <ChevronRight className="cj-suave size-5" />
      </button>
      <button type="button" onClick={onZona} className="cj-tarjeta flex min-h-12 touch-manipulation items-center gap-3 rounded-2xl! px-3.5 text-left active:scale-[0.99]">
        <MapPin className="cj-violeta size-5 shrink-0" />
        <span className="cj-texto flex-1 text-[15px] font-semibold">Zona aprox.</span>
        <ChevronRight className="cj-suave size-5" />
      </button>
    </div>
  );
}
