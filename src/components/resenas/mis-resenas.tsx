import * as React from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SelectClippr } from "@/components/ui/select-clippr";
import { TarjetaResena } from "@/components/resenas/tarjeta-resena";
import { ResumenPuntaje } from "@/components/resenas/resumen-puntaje";
import { resumenResenas, type Filtros, type ResenaNegocio } from "@/lib/resenas-negocio";
import { MIS_FILTROS, filtrarMisResenas, type MiResena, type MisFiltros } from "@/lib/mis-resenas";
import { textoCantidad } from "@/lib/texto-resenas";
import { useResenaDestacada } from "@/hooks/use-resena-destacada";

const POR_PAGINA = 20;

/** Las reseñas que recibió la persona que inició sesión, en cualquier negocio. */
export function MisResenas() {
  const [lista, setLista] = React.useState<MiResena[] | null>(null);
  const [error, setError] = React.useState(false);
  const [filtros, setFiltros] = React.useState<MisFiltros>(MIS_FILTROS);
  const [cuantas, setCuantas] = React.useState(POR_PAGINA);
  const destacada = useResenaDestacada();

  React.useEffect(() => {
    let cancelado = false;
    void (async () => {
      const todas: MiResena[] = [];
      // De a mil: el historial completo.
      for (let desde = 0; ; desde += 1000) {
        const { data, error: e } = await (supabase as any).rpc("my_reviews_detail").range(desde, desde + 999);
        if (e) {
          if (!cancelado) setError(true);
          break;
        }
        todas.push(...((data ?? []) as MiResena[]));
        if ((data ?? []).length < 1000) break;
      }
      if (!cancelado) setLista(todas);
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  if (!lista)
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="cj-violeta h-6 w-6 animate-spin" aria-label="Cargando" />
      </div>
    );

  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const una = destacada.id ? lista.filter((r) => r.id === destacada.id) : [];
  const filtradas = una.length ? una : filtrarMisResenas(lista, filtros, hoy);
  const filtrar = (c: Partial<MisFiltros>) => {
    setFiltros((f) => ({ ...f, ...c }));
    setCuantas(POR_PAGINA);
  };
  const cambiar = (id: string, c: Partial<MiResena>) => setLista((l) => (l ?? []).map((x) => (x.id === id ? { ...x, ...c } : x)));

  return (
    <div className="pr-editor space-y-2 pb-6">
      <ResumenPuntaje {...resumenResenas(lista as unknown as ResenaNegocio[])} />
      <div className="grid grid-cols-2 gap-2">
        <SelectClippr className="col-span-2" opciones={[{ id: "todos", label: "Todas las reseñas" }, { id: "actual", label: "Negocio actual" }, { id: "anteriores", label: "Negocios anteriores" }]} valor={filtros.negocio} onChange={(v) => filtrar({ negocio: v as MisFiltros["negocio"] })} />
        <SelectClippr opciones={[{ id: "todo", label: "Todo el período" }, { id: "30", label: "30 días" }, { id: "90", label: "90 días" }, { id: "365", label: "1 año" }]} valor={filtros.periodo} onChange={(v) => filtrar({ periodo: v as Filtros["periodo"] })} />
        <SelectClippr opciones={[{ id: "0", label: "Todas ★" }, ...[5, 4, 3, 2, 1].map((n) => ({ id: String(n), label: n === 1 ? "1 estrella" : `${n} estrellas` }))]} valor={String(filtros.estrellas)} onChange={(v) => filtrar({ estrellas: Number(v) })} />
      </div>
      {una.length ? (
        <button type="button" onClick={destacada.verTodas} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">Ver todas las reseñas</button>
      ) : (
        <p className="cj-suave text-xs">{textoCantidad(filtradas.length)}</p>
      )}
      {filtradas.slice(0, cuantas).map((r) => (
        <TarjetaResena
          key={r.id}
          r={r}
          como="professional"
          detalle={`${r.business_name}${r.service_name ? ` · ${r.service_name}` : ""}`}
          denunciada={r.reported}
          onCambio={(c) => cambiar(r.id, c as Partial<MiResena>)}
          onDenunciada={() => cambiar(r.id, { reported: true })}
        />
      ))}
      {filtradas.length === 0 ? (
        <p className="cj-tarjeta cj-suave p-6 text-center text-sm">
          {error ? "No pudimos cargar tus reseñas. Probá de nuevo." : lista.length === 0 ? "Todavía no tenés reseñas." : "No hay reseñas con esos filtros."}
        </p>
      ) : null}
      {filtradas.length > cuantas ? (
        <button type="button" onClick={() => setCuantas((n) => n + POR_PAGINA)} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">
          Cargar más reseñas
        </button>
      ) : null}
    </div>
  );
}
