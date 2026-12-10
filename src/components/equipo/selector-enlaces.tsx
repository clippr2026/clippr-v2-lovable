import * as React from "react";
import { Copy, ExternalLink, Share2 } from "lucide-react";
import { toast } from "sonner";
import { SelectClippr } from "@/components/ui/select-clippr";

export type EnlaceReserva = { id: string; titulo: string; descripcion: string; url: string };

const accion =
  "inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-white/[0.07] px-2 py-2.5 text-sm font-semibold text-white/90 ring-1 ring-white/12 transition hover:bg-white/[0.1] active:scale-95 disabled:cursor-not-allowed disabled:opacity-45";

/**
 * Cuerpo de la ventana del globo: un solo selector con los enlaces que le corresponden a la persona,
 * el enlace elegido con su descripción y una única fila de acciones. No crece con la cantidad de sucursales.
 */
export function SelectorEnlaces({ enlaces, inicial, pie }: { enlaces: EnlaceReserva[]; inicial?: string; pie?: React.ReactNode }) {
  const [id, setId] = React.useState(inicial ?? enlaces[0]?.id ?? "");
  // Si la lista cambia (carga tardía), se mantiene lo elegido o se vuelve al enlace por defecto.
  React.useEffect(() => {
    if (!enlaces.some((e) => e.id === id)) setId(inicial && enlaces.some((e) => e.id === inicial) ? inicial : (enlaces[0]?.id ?? ""));
  }, [enlaces, id, inicial]);
  const actual = enlaces.find((e) => e.id === id) ?? enlaces[0];
  const url = actual?.url ?? "";

  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("No se pudo copiar el link");
    }
  }
  async function compartir() {
    const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
    if (typeof nav.share !== "function") return copiar();
    try {
      await nav.share({ title: "Reservá tu turno", url });
    } catch {
      /* canceló */
    }
  }

  return (
    <div>
      <p className="mt-1 pl-8 text-sm text-white/60">Elegí qué enlace querés compartir.</p>
      {enlaces.length > 1 ? (
        <div className="mt-3 rounded-2xl bg-gradient-to-br from-violet-500/20 via-violet-400/10 to-sky-400/10 p-1.5 ring-1 ring-white/10">
          <SelectClippr ariaLabel="Enlace de reservas" opciones={enlaces.map((e) => ({ id: e.id, label: e.titulo }))} valor={actual?.id ?? ""} onChange={setId} />
        </div>
      ) : null}
      {actual ? (
        <div className="mt-3 rounded-2xl bg-gradient-to-br from-violet-500/15 via-white/[0.03] to-sky-400/10 p-3.5 ring-1 ring-white/10">
          <div className="text-base font-semibold text-white">{actual.titulo}</div>
          <p className="mt-0.5 text-sm text-white/60">{actual.descripcion}</p>
          <div className="mt-1.5 break-all text-base font-semibold text-violet-200">{url ? url.replace(/^https?:\/\//, "") : "Todavía no hay enlace disponible."}</div>
        </div>
      ) : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button type="button" disabled={!url} onClick={() => void copiar()} className={accion}>
          <Copy className="h-4 w-4 shrink-0" /> Copiar
        </button>
        <button type="button" disabled={!url} onClick={() => void compartir()} className={accion}>
          <Share2 className="h-4 w-4 shrink-0" /> Compartir
        </button>
        <button type="button" disabled={!url} onClick={() => window.open(url, "_blank", "noopener,noreferrer")} className={accion}>
          <ExternalLink className="h-4 w-4 shrink-0" /> Abrir
        </button>
      </div>
      {pie}
    </div>
  );
}
