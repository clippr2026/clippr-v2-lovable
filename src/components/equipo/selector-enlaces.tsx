import * as React from "react";
import { Check, ChevronDown, Copy, ExternalLink, Megaphone, Share2 } from "lucide-react";
import { SiFacebook, SiGoogle, SiInstagram, SiTiktok, SiWhatsapp } from "react-icons/si";
import { toast } from "sonner";
import { enlaceConCanal, type CanalReserva } from "@/lib/canal-reserva";

export type EnlaceReserva = { id: string; titulo: string; descripcion: string; url: string };

const accion =
  "inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-white/[0.07] px-2 py-2.5 text-sm font-semibold text-white/90 ring-1 ring-white/12 transition hover:bg-white/[0.1] active:scale-95 disabled:cursor-not-allowed disabled:opacity-45";

/** Lugares donde se comparte: cada uno copia el enlace con su marca, para saber desde dónde llegó cada reserva. */
const LUGARES: { canal: CanalReserva; nombre: string; icono: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; color?: string }[] = [
  { canal: "whatsapp", nombre: "WhatsApp", icono: SiWhatsapp, color: "#25D366" },
  { canal: "instagram", nombre: "Instagram", icono: SiInstagram, color: "#E4405F" },
  { canal: "facebook", nombre: "Facebook", icono: SiFacebook, color: "#1877F2" },
  { canal: "tiktok", nombre: "TikTok", icono: SiTiktok },
  { canal: "google", nombre: "Google", icono: SiGoogle, color: "#4285F4" },
  { canal: "anuncio", nombre: "Publicidad", icono: Megaphone },
];

/**
 * Cuerpo de la ventana del globo: un solo selector con los enlaces que le corresponden a la persona,
 * el enlace elegido con su descripción y una única fila de acciones. No crece con la cantidad de sucursales.
 */
export function SelectorEnlaces({ enlaces, inicial, pie }: { enlaces: EnlaceReserva[]; inicial?: string; pie?: React.ReactNode }) {
  const [id, setId] = React.useState(inicial ?? enlaces[0]?.id ?? "");
  const [abierto, setAbierto] = React.useState(false);
  // Si la lista cambia (carga tardía), se mantiene lo elegido o se vuelve al enlace por defecto.
  React.useEffect(() => {
    if (!enlaces.some((e) => e.id === id)) setId(inicial && enlaces.some((e) => e.id === inicial) ? inicial : (enlaces[0]?.id ?? ""));
  }, [enlaces, id, inicial]);
  const actual = enlaces.find((e) => e.id === id) ?? enlaces[0];
  const url = actual?.url ?? "";

  async function copiar(lugar?: (typeof LUGARES)[number]) {
    try {
      await navigator.clipboard.writeText(lugar ? enlaceConCanal(url, lugar.canal) : url);
      toast.success(lugar ? `Link para ${lugar.nombre} copiado` : "Link copiado");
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
          {/* Lista dentro de la misma ventana: un desplegable flotante cerraría el menú al tocarlo. */}
          <button
            type="button"
            aria-expanded={abierto}
            aria-label="Enlace de reservas"
            onClick={() => setAbierto((v) => !v)}
            className="flex h-12 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-base font-semibold text-white"
          >
            <span className="min-w-0 truncate">{actual?.titulo}</span>
            <ChevronDown className={"h-5 w-5 shrink-0 transition " + (abierto ? "rotate-180" : "")} />
          </button>
          {abierto ? (
            <div role="listbox" className="mt-1 space-y-1">
              {enlaces.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="option"
                  aria-selected={e.id === actual?.id}
                  onClick={() => {
                    setId(e.id);
                    setAbierto(false);
                  }}
                  className={"flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-base font-semibold " + (e.id === actual?.id ? "bg-violet-500/25 text-white" : "text-white/80 hover:bg-white/[0.06]")}
                >
                  <Check className={"h-4 w-4 shrink-0 " + (e.id === actual?.id ? "" : "opacity-0")} />
                  <span className="min-w-0 truncate">{e.titulo}</span>
                </button>
              ))}
            </div>
          ) : null}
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
      <div className="mt-4">
        <p className="text-base font-semibold text-white">¿Dónde lo vas a compartir?</p>
        <p className="mt-0.5 text-sm text-white/60">Tocá uno para copiar su link y saber de dónde llega cada reserva.</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {LUGARES.map((l) => (
            <button key={l.canal} type="button" disabled={!url} aria-label={`Copiar link para ${l.nombre}`} onClick={() => void copiar(l)} className={accion + " flex-col"}>
              <l.icono className="h-5 w-5 shrink-0" style={l.color ? { color: l.color } : undefined} /> {l.nombre}
            </button>
          ))}
        </div>
      </div>
      {pie}
    </div>
  );
}
