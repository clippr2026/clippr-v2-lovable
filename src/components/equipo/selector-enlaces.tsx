import * as React from "react";
import { Check, ChevronDown, Copy, ExternalLink, Globe, Megaphone, Share2, X } from "lucide-react";
import { SiFacebook, SiGoogle, SiInstagram, SiTiktok, SiWhatsapp } from "react-icons/si";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enlaceConCanal, type CanalReserva } from "@/lib/canal-reserva";

export type EnlaceReserva = { id: string; titulo: string; descripcion: string; url: string };

const accion =
  "inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-white/[0.07] px-1 py-2.5 max-[360px]:gap-1 max-[360px]:text-xs text-sm font-semibold text-white/90 ring-1 ring-white/12 transition hover:bg-white/[0.1] active:scale-95 disabled:cursor-not-allowed disabled:opacity-45";

/** Lugares donde se comparte: cada uno copia el enlace con su marca, para saber desde dónde llegó cada reserva. */
const LUGARES: { canal: CanalReserva; nombre: string; icono: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; color?: string }[] = [
  { canal: "whatsapp", nombre: "WhatsApp", icono: SiWhatsapp, color: "#25D366" },
  { canal: "instagram", nombre: "Instagram", icono: SiInstagram, color: "#E4405F" },
  { canal: "facebook", nombre: "Facebook", icono: SiFacebook, color: "#1877F2" },
  { canal: "tiktok", nombre: "TikTok", icono: SiTiktok },
  { canal: "google", nombre: "Google", icono: SiGoogle, color: "#4285F4" },
  { canal: "anuncio", nombre: "Publicidad", icono: Megaphone, color: "#8B5CF6" },
];

/** Globo de la cabecera y su ventana de enlaces: el mismo para quien administra y para cada profesional. */
export function VentanaEnlaces({ boton, aviso, children }: { boton: React.ReactElement; aviso?: React.ReactNode; children: React.ReactNode }) {
  const [abierta, setAbierta] = React.useState(false);
  return (
    <DropdownMenu open={abierta} onOpenChange={setAbierta}>
      <DropdownMenuTrigger asChild>{boton}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        className="menu-tema w-[calc(100vw-2rem)] rounded-3xl border-violet-300/20 bg-[oklch(0.2_0.045_280/0.98)] p-5 shadow-2xl shadow-black/40 backdrop-blur-xl sm:w-[430px]"
      >
        <div className="flex items-center gap-2">
          <Globe className="h-6 w-6 shrink-0 text-white/80" />
          <div className="min-w-0 flex-1 truncate text-lg font-semibold leading-tight text-white">Enlaces de reserva</div>
          <button type="button" aria-label="Cerrar" onClick={() => setAbierta(false)} className="-my-2 -mr-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/70 transition hover:bg-white/[0.08]">
            <X className="h-5 w-5" />
          </button>
        </div>
        {aviso}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Interruptor de las reservas online, separado de los enlaces. Apagado, la página pública muestra el aviso de mantenimiento. */
export function EstadoReservas({ nombre, activas, disabled, onCambiar }: { nombre: string; activas: boolean; disabled: boolean; onCambiar: () => void }) {
  return (
    <div className="mt-5 border-t border-white/10 pt-4">
      <p className="text-base font-semibold text-white">Reservas online</p>
      <button
        type="button"
        role="switch"
        aria-checked={activas}
        aria-label={`Reservas online de ${nombre}`}
        disabled={disabled}
        onClick={onCambiar}
        className={[
          "mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-3 py-2 text-sm font-semibold ring-1 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45",
          activas ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40" : "bg-yellow-400/12 text-yellow-300 ring-yellow-400/40",
        ].join(" ")}
      >
        <span className="min-w-0 truncate text-left">{nombre}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="whitespace-nowrap">{activas ? "Activas" : "Desactivadas"}</span>
          <span className={["relative h-6 w-11 shrink-0 rounded-full ring-1 transition", activas ? "bg-emerald-500/30 ring-emerald-400/40" : "bg-yellow-400/25 ring-yellow-300/40"].join(" ")}>
            <span className={["absolute top-0.5 h-5 w-5 rounded-full shadow-lg transition-all", activas ? "left-[22px] bg-emerald-400" : "left-0.5 bg-yellow-300"].join(" ")} />
          </span>
        </span>
      </button>
    </div>
  );
}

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
        <div className="mt-3 rounded-2xl p-3.5 ring-1 ring-white/15">
          <div className="break-all text-base font-semibold text-white">{url ? url.replace(/^https?:\/\//, "") : "Todavía no hay enlace disponible."}</div>
          <p className="mt-1 text-sm text-white/60">{actual.descripcion}</p>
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
      <div className="mt-5 border-t border-white/10 pt-4">
        <p className="text-base font-semibold text-white">¿Dónde vas a compartirlo?</p>
        <p className="mt-0.5 text-sm text-white/60">Copiá un enlace específico para identificar de dónde llegan tus reservas.</p>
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
