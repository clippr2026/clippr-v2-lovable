import * as React from "react";
import { textoUltimaVisita, textoVisitas, profesionalHabitual } from "@/lib/clientes-vista";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import type { ClientListRow } from "@/hooks/use-clients-data";
import { GRUPOS_CLIENTE, type ClientGrupo, type ListaClientes } from "@/components/clientes/grupo-cliente";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { FilaCliente } from "@/components/clientes/fila-cliente";
import type { InfoBarbero } from "@/components/clientes/barbero-cliente";

const TITULO: Record<ListaClientes, string> = {
  fidelizados: "Clientes fidelizados",
  semanal: "Clientes semanales",
  nuevo: "Clientes nuevos",
  una_visita: "Clientes con una visita",
  sin_visitas: "Clientes sin visitas",
  quincenal: "Cada 2 semanas",
  tres_semanas: "Cada 3 semanas",
  mensual: "Clientes mensuales",
  mas_un_mes: "Cada 31 a 60 días",
  dos_meses: "Cada 61 días o más",
  en_riesgo: "Clientes en riesgo",
  perdido: "Clientes perdidos",
};
const SIN = "sin_preferencia";

type DatoGrupo = { grupo: ClientGrupo; dias_visitas: number; ultima_visita: string | null; gasto: number | string | null };

/** Listado de una clasificación, con filtro por profesional habitual. */
export function ListadoGrupo({
  grupo,
  clientes,
  cargando,
  datos,
  barberos,
  onClose,
  onCliente,
}: {
  grupo: ListaClientes | null;
  clientes: ClientListRow[];
  cargando: boolean;
  /** La misma base de las clasificaciones: visitas, última visita y gasto. */
  datos: Map<string, DatoGrupo> | undefined;
  barberos: { info: Map<string, InfoBarbero>; nombres: Map<string, string>; preferidos?: Map<string, string> } | undefined;
  onClose: () => void;
  onCliente: (id: string) => void;
}) {
  const [filtro, setFiltro] = React.useState<string | null>(null);
  React.useEffect(() => setFiltro(null), [grupo]);
  // El título se conserva mientras la pantalla se cierra.
  const ultimo = React.useRef<ListaClientes>("semanal");
  if (grupo) ultimo.current = grupo;
  const hoy = cajaDateKeyBA();

  const filas = clientes
    .map((c) => {
      const d = datos?.get(c.id);
      return {
        c,
        profesional: (barberos && profesionalHabitual(barberos.info.get(c.id), barberos.preferidos?.get(c.id))) || SIN,
        visitas: d?.dias_visitas ?? c.visits,
        ultima: d ? textoUltimaVisita(d.ultima_visita, hoy) : c.lastVisit,
        valor: Number(d?.gasto ?? c.spent),
        // Entre los fidelizados conviven varias frecuencias: ahí sí se muestra la de cada uno.
        clasificacion: grupo === "fidelizados" ? d?.grupo : null,
      };
    })
    .sort((a, b) => b.valor - a.valor);
  const cuenta = new Map<string, number>();
  for (const f of filas) cuenta.set(f.profesional, (cuenta.get(f.profesional) ?? 0) + 1);
  const opciones = [...cuenta].sort((a, b) => Number(a[0] === SIN) - Number(b[0] === SIN) || b[1] - a[1]);
  const nombre = (id: string) => (id === SIN ? "Sin preferencia" : barberos?.nombres.get(id) ?? "Sin nombre");
  const visibles = filas.filter((f) => !filtro || f.profesional === filtro);
  const titulo = TITULO[ultimo.current] ?? GRUPOS_CLIENTE.find((g) => g.key === ultimo.current)?.label ?? "Clientes";

  return (
    <PantallaClientes
      abierta={grupo !== null}
      titulo={titulo}
      detalle={cargando ? "Cargando…" : `${filas.length} ${filas.length === 1 ? "cliente" : "clientes"}`}
      onClose={onClose}
      fijo={
        !cargando && barberos && filas.length > 0 ? (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
            <button type="button" aria-pressed={filtro === null} onClick={() => setFiltro(null)} className="cj-chip cj-linea min-h-10 shrink-0 border">
              Todos {filas.length}
            </button>
            {opciones.map(([id, n]) => (
              <button key={id} type="button" aria-pressed={filtro === id} onClick={() => setFiltro(filtro === id ? null : id)} className="cj-chip cj-linea min-h-10 shrink-0 border">
                {nombre(id)} {n}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      {cargando ? (
        <p className="cj-suave animate-pulse py-10 text-center text-sm">Cargando clientes…</p>
      ) : visibles.length === 0 ? (
        <p className="cj-suave py-10 text-center text-sm">No hay clientes en este grupo.</p>
      ) : (
        visibles.map((f) => (
          <FilaCliente key={f.c.id} nombre={f.c.name} detalle={`${textoVisitas(f.visitas)} · ${f.ultima ?? "sin visitas"}`} grupo={f.clasificacion} valor={f.valor} onClick={() => onCliente(f.c.id)}>
            {barberos && <span className="cj-violeta mt-0.5 block text-[13px] font-semibold">{nombre(f.profesional)}</span>}
          </FilaCliente>
        ))
      )}
    </PantallaClientes>
  );
}
