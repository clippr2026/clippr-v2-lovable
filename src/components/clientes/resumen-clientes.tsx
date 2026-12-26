import * as React from "react";
import { ArrowRight, ChevronRight, Clock, Info, MapPin, Megaphone, Repeat, UserMinus, Users } from "lucide-react";
import { FRECUENCIAS, GRUPOS_CLIENTE, type ClientGrupo, type ListaClientes, type RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { Recorrido, pasosVisibles, type PasoRecorrido } from "@/components/ui/recorrido";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { pasosClasificacion, textoRegreso } from "@/lib/clientes-explicacion";

// Dos secciones: en qué estado está cada cliente (con color) y cada cuánto viene (neutro). En riesgo y Perdidos van aparte.
const ESTADO: ClientGrupo[] = ["nuevo", "una_visita", "sin_visitas"];

const colorDe = (rgb: string) => ({ "--cli": rgb }) as React.CSSProperties;

/** Encabezado y clasificaciones de Clientes. Cada tarjeta abre el listado de su grupo. */
export function ResumenClientes({
  registrados,
  counts,
  regreso,
  seleccionado,
  onGrupo,
  onOrigen,
  onZona,
}: {
  /** Total de clientes registrados; null mientras carga. */
  registrados: number | null;
  counts: Record<string, number>;
  /** Nuevos que volvieron por segunda vez; null si no se puede medir. */
  regreso: RegresoNuevos | null;
  /** Grupo cuyo listado está abierto. */
  seleccionado: ListaClientes | null;
  onGrupo: (label: string, grupo: ListaClientes) => void;
  onOrigen: () => void;
  onZona: () => void;
}) {
  const cargados = registrados != null;
  const raiz = React.useRef<HTMLDivElement>(null);
  const [pasos, setPasos] = React.useState<PasoRecorrido[] | null>(null);
  const explicar = () => {
    const visibles = pasosVisibles(raiz.current, pasosClasificacion(registrados, counts, regreso));
    if (visibles.length) setPasos(visibles);
  };
  const tarjeta = (k: ListaClientes, label: string, rgb?: string) => (
    <button
      key={k}
      type="button"
      data-guia={k}
      aria-pressed={seleccionado === k}
      onClick={() => onGrupo(label, k)}
      style={rgb ? colorDe(rgb) : undefined}
      className="cli-cuadro flex min-w-0 touch-manipulation flex-col justify-between gap-1.5 rounded-2xl px-3 py-2.5 text-left active:scale-[0.98]"
    >
      <span className="cj-suave text-[13px] font-medium leading-tight">{label}</span>
      <span className={`${rgb ? "cli-color" : "cj-texto"} font-display text-2xl font-semibold leading-none tabular-nums`}>{cargados ? (counts[k] ?? 0).toLocaleString("es-AR") : "—"}</span>
    </button>
  );
  const info = (k: ClientGrupo) => GRUPOS_CLIENTE.find((x) => x.key === k)!;
  const fidelizados = counts.fidelizados ?? 0;
  const vuelta = regreso ? textoRegreso(regreso, cajaDateKeyBA()) : null;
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
      <section className="cj-tarjeta rounded-2xl! p-3.5">
        <h2 className="cj-texto text-[15px] font-bold">Estado de clientes</h2>
        <div className="mt-2 grid grid-cols-3 gap-2">{ESTADO.map((k) => tarjeta(k, info(k).label, info(k).rgb))}</div>
        <h2 className="cj-texto mt-4 text-[15px] font-bold">Frecuencia de visita</h2>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {FRECUENCIAS.map((k) => tarjeta(k, info(k).label))}
        </div>
        <button
          type="button"
          data-guia="fidelizados"
          aria-pressed={seleccionado === "fidelizados"}
          onClick={() => onGrupo("Clientes fidelizados", "fidelizados")}
          className="cj-linea mt-3.5 flex w-full touch-manipulation items-center gap-3 border-t pt-3 text-left"
        >
          <Users className="cj-verde size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="cj-texto block text-[15px] font-semibold leading-tight">Total fidelizados</span>
            {registrados ? (
              <span className="cj-suave block text-[13px] leading-snug">
                {((fidelizados / registrados) * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}% de los registrados
              </span>
            ) : null}
          </span>
          <span className="cj-verde shrink-0 font-display text-2xl font-semibold tabular-nums">{cargados ? fidelizados.toLocaleString("es-AR") : "—"}</span>
        </button>
        {vuelta && (
          <div data-guia="regreso" className="cj-linea mt-3.5 flex items-center gap-3 border-t pt-3">
            <Repeat className="cj-violeta size-5 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="cj-texto block text-[15px] font-semibold leading-tight">Nuevos que volvieron</span>
              <span className="cj-suave block text-[13px] leading-snug">{vuelta.detalle}</span>
            </span>
            <span className="cj-texto shrink-0 font-display text-2xl font-semibold tabular-nums">{vuelta.valor}</span>
          </div>
        )}
      </section>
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
        <span className="cj-texto flex-1 text-[15px] font-semibold">Ubicación de clientes</span>
        <ChevronRight className="cj-suave size-5" />
      </button>
    </div>
  );
}
