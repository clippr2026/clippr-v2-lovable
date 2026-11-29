import * as React from "react";
import { CircleHelp, ChevronRight } from "lucide-react";
import { useClientsData } from "@/hooks/use-clients-data";
import { ACQUISITION_CHANNELS, acquisitionChannelLabel } from "@/lib/acquisition-channels";
import { AcquisitionChannelIcon } from "@/components/acquisition-channel-icon";
import { DateRangePicker, type DateRange } from "@/components/date-range-picker";
import { ordenarCanales, textoVisitas } from "@/lib/clientes-vista";
import { useClientGroups } from "@/components/clientes/grupo-cliente";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { FilaCliente } from "@/components/clientes/fila-cliente";

const dinero = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

function rangoInicial(): DateRange {
  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 6);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/** Por qué canal llegaron los clientes registrados en el período elegido, y cuánto gastaron en total. */
export function ComoNosConocieron({ businessId, abierta, onClose, onCliente }: { businessId: string | null; abierta: boolean; onClose: () => void; onCliente: (id: string) => void }) {
  const [rango, setRango] = React.useState<DateRange>(rangoInicial);
  const [canal, setCanal] = React.useState<string | null>(null);
  const [orden, setOrden] = React.useState<"clientes" | "valor">("clientes");
  const { data: clientes, isLoading } = useClientsData(abierta ? businessId : null);
  const { data: grupos } = useClientGroups(businessId);

  // Una sola pasada: el conteo de cada canal y su listado salen de los mismos datos.
  const { porCanal, resumen } = React.useMemo(() => {
    const porCanal = new Map<string, Array<{ id: string; nombre: string; desde: string; visitas: number; valor: number }>>();
    const desde = new Date(`${rango.from}T00:00:00`).getTime();
    const hasta = new Date(`${rango.to}T23:59:59`).getTime();
    for (const c of clientes ?? []) {
      // La ficha genérica («Sin agendar») no es un cliente.
      if (grupos?.genericos.has(c.id)) continue;
      const cuando = c.acquisitionCapturedAt ?? c.created_at;
      const t = new Date(cuando).getTime();
      if (Number.isNaN(t) || t < desde || t > hasta) continue;
      const k = c.acquisitionSource ?? "sin_dato";
      const g = grupos?.porCliente.get(c.id);
      const lista = porCanal.get(k) ?? [];
      lista.push({ id: c.id, nombre: c.name, desde: cuando, visitas: g?.dias_visitas ?? c.visits, valor: Number(g?.gasto ?? c.spent) });
      porCanal.set(k, lista);
    }
    for (const lista of porCanal.values()) lista.sort((a, b) => new Date(b.desde).getTime() - new Date(a.desde).getTime());
    const resumen = [...porCanal].map(([id, lista]) => ({
      id,
      nombre: id === "sin_dato" ? "Sin dato" : acquisitionChannelLabel(id),
      clientes: lista.length,
      valor: lista.reduce((s, x) => s + x.valor, 0),
    }));
    return { porCanal, resumen };
  }, [clientes, grupos, rango]);

  const lista = canal ? porCanal.get(canal) ?? [] : [];
  const filas = ordenarCanales(resumen, orden);
  const cerrar = () => {
    setCanal(null);
    onClose();
  };

  return (
    <PantallaClientes
      abierta={abierta}
      titulo={canal ? (canal === "sin_dato" ? "Sin dato" : acquisitionChannelLabel(canal)) : "Cómo nos conocieron"}
      detalle={canal ? `${lista.length} ${lista.length === 1 ? "cliente" : "clientes"} en el período` : "Clientes registrados en el período"}
      onClose={cerrar}
      onVolver={canal ? () => setCanal(null) : undefined}
      fijo={
        <div className="space-y-2">
          <div className="cli-fecha cj-tarjeta flex min-h-11 items-center justify-center rounded-2xl!">
            <DateRangePicker from={rango.from} to={rango.to} onChange={setRango} />
          </div>
          {!canal && (
            <div className="cj-menu grid grid-cols-2 gap-1.5 rounded-full p-1.5">
              {([["clientes", "Por clientes"], ["valor", "Por importe"]] as const).map(([id, nombre]) => (
                <button key={id} type="button" aria-pressed={orden === id} onClick={() => setOrden(id)} className="cj-chip min-h-10 touch-manipulation">
                  {nombre}
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
      {isLoading ? (
        <p className="cj-suave py-10 text-center text-sm">Cargando clientes…</p>
      ) : canal ? (
        lista.map((c) => (
          <FilaCliente key={c.id} nombre={c.nombre} detalle={`Desde ${fechaCorta(c.desde)} · ${textoVisitas(c.visitas)}`} valor={c.valor} onClick={() => { cerrar(); onCliente(c.id); }} />
        ))
      ) : filas.length === 0 ? (
        <p className="cj-suave py-10 text-center text-sm">No hay clientes registrados en ese rango de fechas.</p>
      ) : (
        <>
          <p className="cj-suave text-[12.5px] leading-snug">
            El importe es el valor histórico: todo lo que gastaron esos clientes, no solo en el período. El porcentaje es su participación
            {orden === "clientes" ? " en la cantidad de clientes." : " en el importe."}
          </p>
          <div className="cj-tarjeta rounded-2xl! px-3.5">
            {filas.map((f) => {
              const info = ACQUISITION_CHANNELS.find((c) => c.id === f.id);
              return (
                <button key={f.id} type="button" onClick={() => setCanal(f.id)} className="cj-linea block w-full touch-manipulation border-b py-3 text-left last:border-b-0">
                  <span className="flex items-center gap-3">
                    <span className="grid size-7 shrink-0 place-items-center">
                      {info ? <AcquisitionChannelIcon channel={info} className="h-5 w-5" /> : <CircleHelp className="cj-violeta size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="cj-texto block text-[15px] font-semibold leading-snug">{f.nombre}</span>
                      <span className="cj-suave block text-[13px]">{f.clientes} {f.clientes === 1 ? "cliente" : "clientes"}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="cj-texto block text-[15px] font-bold tabular-nums">{dinero(f.valor)}</span>
                      <span className="cj-suave block text-[13px] tabular-nums">{(f.parte * 100).toFixed(1).replace(".", ",")}%</span>
                    </span>
                    <ChevronRight className="cj-suave size-4 shrink-0" />
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-violet-500/15">
                    <span className="block h-full rounded-full bg-violet-500" style={{ width: `${f.parte * 100}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </PantallaClientes>
  );
}
