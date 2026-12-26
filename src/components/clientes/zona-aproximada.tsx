import * as React from "react";
import { ChevronRight, MapPin } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DateRangePicker, type DateRange } from "@/components/date-range-picker";
import { ordenarCanales, textoVisitas } from "@/lib/clientes-vista";
import { useClientGroups } from "@/components/clientes/grupo-cliente";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { FilaCliente } from "@/components/clientes/fila-cliente";

const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

function rangoInicial(): DateRange {
  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 6);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

type Fila = { id: string; nombre: string; desde: string; visitas: number; valor: number };

/**
 * Desde qué zona aproximada reservan online los clientes (la da la conexión, puede no ser exacta).
 * Cada cliente suma una sola vez por zona, aunque reserve muchas veces desde ahí.
 */
export function ZonaAproximada({ businessId, abierta, onClose, onCliente }: { businessId: string | null; abierta: boolean; onClose: () => void; onCliente: (id: string) => void }) {
  const { activeBranchId } = useAuth();
  const [rango, setRango] = React.useState<DateRange>(rangoInicial);
  const [zona, setZona] = React.useState<string | null>(null);
  const { data: grupos, isLoading: cargandoGrupos } = useClientGroups(businessId);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["zona-reservas", businessId, activeBranchId, rango.from, rango.to],
    enabled: abierta && !!businessId,
    queryFn: async () => {
      let q = supabase
        .from("appointments")
        .select("client_id,zona_reserva,created_at" as "*")
        .eq("business_id", businessId!)
        .not("zona_reserva" as never, "is", null)
        .not("client_id", "is", null)
        .gte("created_at", new Date(`${rango.from}T00:00:00`).toISOString())
        .lte("created_at", new Date(`${rango.to}T23:59:59`).toISOString())
        .order("created_at", { ascending: false })
        .limit(5000);
      if (activeBranchId) q = q.eq("branch_id", activeBranchId);
      const { data, error } = await q;
      if (error) throw error;
      const turnos = (data ?? []) as unknown as Array<{ client_id: string; zona_reserva: string; created_at: string }>;
      // Solo los nombres de quienes reservaron: traer todos los clientes con su historial demoraba varios segundos.
      const ids = [...new Set(turnos.map((t) => t.client_id))];
      const tandas = Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, (i + 1) * 150));
      const respuestas = await Promise.all(
        tandas.map((tanda) => supabase.from("clients").select("id,full_name").eq("business_id", businessId!).eq("es_generico" as never, false as never).in("id", tanda)),
      );
      const nombres = new Map<string, string>();
      for (const res of respuestas) {
        if (res.error) throw res.error;
        for (const c of res.data ?? []) nombres.set(c.id, c.full_name ?? "Sin nombre");
      }
      return { turnos, nombres };
    },
  });

  const { porZona, resumen } = React.useMemo(() => {
    const porZona = new Map<string, Map<string, Fila>>();
    // Ordenados del más nuevo al más viejo: la primera vez que aparece un cliente en una zona queda su última reserva.
    for (const t of data?.turnos ?? []) {
      const id = t.client_id;
      const nombre = data?.nombres.get(id);
      if (!nombre || grupos?.genericos.has(id)) continue;
      const lista = porZona.get(t.zona_reserva) ?? new Map<string, Fila>();
      if (!lista.has(id)) {
        const g = grupos?.porCliente.get(id);
        lista.set(id, { id, nombre, desde: t.created_at, visitas: g?.dias_visitas ?? 0, valor: Number(g?.gasto ?? 0) });
      }
      porZona.set(t.zona_reserva, lista);
    }
    const resumen = [...porZona].map(([id, lista]) => ({ id, nombre: id, clientes: lista.size, valor: [...lista.values()].reduce((s, x) => s + x.valor, 0) }));
    return { porZona, resumen };
  }, [data, grupos]);

  const lista = zona ? [...(porZona.get(zona)?.values() ?? [])] : [];
  const filas = ordenarCanales(resumen, "clientes");
  const cerrar = () => {
    setZona(null);
    onClose();
  };

  return (
    <PantallaClientes
      abierta={abierta}
      titulo={zona ?? "Ubicación de clientes"}
      detalle={zona ? `${lista.length} ${lista.length === 1 ? "cliente" : "clientes"} en el período` : "Desde dónde reservan online"}
      onClose={cerrar}
      onVolver={zona ? () => setZona(null) : undefined}
      fijo={
        <div className="cli-fecha cj-tarjeta flex min-h-11 items-center justify-center rounded-2xl!">
          <DateRangePicker from={rango.from} to={rango.to} onChange={setRango} />
        </div>
      }
    >
      {isLoading || cargandoGrupos ? (
        <p className="cj-suave py-10 text-center text-sm">Cargando zonas…</p>
      ) : isError ? (
        <div className="py-10 text-center">
          <p className="cj-suave text-sm">No se pudieron cargar las zonas.</p>
          <button type="button" onClick={() => void refetch()} className="cj-violeta mt-2 min-h-11 px-4 text-sm font-semibold">Reintentar</button>
        </div>
      ) : zona ? (
        lista.map((c) => (
          <FilaCliente key={c.id} nombre={c.nombre} detalle={`Reservó ${fechaCorta(c.desde)} · ${textoVisitas(c.visitas)}`} valor={c.valor} onClick={() => { cerrar(); onCliente(c.id); }} />
        ))
      ) : filas.length === 0 ? (
        <p className="cj-suave py-10 text-center text-sm">Todavía no hay reservas online con zona {activeBranchId ? "en esta sucursal " : ""}para esas fechas. Aparecen cuando un cliente reserva desde tu página.</p>
      ) : (
        <>
          <p className="cj-suave text-[12.5px] leading-snug">
            Zona aproximada según la conexión de quien reservó online; puede no ser exacta. Cada cliente cuenta una sola vez por zona, aunque reserve varias veces.
          </p>
          <div className="cj-tarjeta rounded-2xl! px-3.5">
            {filas.map((f) => (
              <button key={f.id} type="button" onClick={() => setZona(f.id)} className="cj-linea block w-full touch-manipulation border-b py-3 text-left last:border-b-0">
                <span className="flex items-center gap-3">
                  <span className="grid size-7 shrink-0 place-items-center">
                    <MapPin className="cj-violeta size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="cj-texto block text-[15px] font-semibold leading-snug">{f.nombre}</span>
                    <span className="cj-suave block text-[13px]">{f.clientes} {f.clientes === 1 ? "cliente" : "clientes"}</span>
                  </span>
                  <span className="cj-suave shrink-0 text-[13px] tabular-nums">{(f.parte * 100).toFixed(1).replace(".", ",")}%</span>
                  <ChevronRight className="cj-suave size-4 shrink-0" />
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-violet-500/15">
                  <span className="block h-full rounded-full bg-violet-500" style={{ width: `${f.parte * 100}%` }} />
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </PantallaClientes>
  );
}
