import * as React from "react";
import { toast } from "sonner";
import { Gift, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { TarjetaSellos } from "@/components/fidelizacion/tarjeta-sellos";
import { emailValido } from "@/lib/contacto-valido";
import {
  EVENTO_COBRO,
  despacharCorreos,
  enviarTarjeta,
  mensajeError,
  textoProgreso,
  ultimoSello,
  vistaTarjeta,
  type UltimoSello,
} from "@/lib/fidelizacion";

/**
 * Aviso discreto después de un cobro: si el cliente sumó un sello, lo muestra; si no tiene correo, ofrece agregarlo.
 * Se monta una sola vez en la raíz. Nunca bloquea ni demora el cobro: aparece cuando el cobro ya terminó.
 */
export function AvisoSelloFidelizacion() {
  const [aviso, setAviso] = React.useState<(UltimoSello & { clientId: string }) | null>(null);
  const [correo, setCorreo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    const alCobrar = (e: Event) => {
      const clientId = (e as CustomEvent<{ clientId?: string }>).detail?.clientId;
      if (!clientId) return;
      // La base suma el sello junto con el cobro; se espera un momento por si el turno se marca cobrado después.
      window.setTimeout(async () => {
        try {
          const r = await ultimoSello(clientId);
          if (!r) return;
          setCorreo("");
          setAviso({ ...r, clientId });
          if (r.email && r.acepta_correos) despacharCorreos();
        } catch {
          // Sin aviso: el sello igual quedó registrado.
        }
      }, 1500);
    };
    window.addEventListener(EVENTO_COBRO, alCobrar);
    return () => window.removeEventListener(EVENTO_COBRO, alCobrar);
  }, []);

  const cerrar = React.useCallback(() => setAviso(null), []);
  if (!aviso) return null;

  const disponibles = aviso.disponibles?.length ?? 0;
  const vista = vistaTarjeta(aviso.sellos, aviso.visitas, aviso.disponibles ?? [], aviso.usadas ?? []);
  const nombre = (aviso.nombre ?? "").trim().split(/\s+/)[0] || "El cliente";
  const recibeCorreo = aviso.email && aviso.acepta_correos && (aviso.correo === "cada_sello" || (aviso.correo === "hitos" && aviso.completo));

  async function agregarCorreo() {
    const email = correo.trim().toLowerCase();
    if (!emailValido(email)) return toast.error("Revisá el correo");
    setGuardando(true);
    try {
      const { error } = await supabase.from("clients").update({ email }).eq("id", aviso!.clientId);
      if (error) throw error;
      await enviarTarjeta(aviso!.clientId);
      toast.success("Correo guardado. Le enviamos su tarjeta con todos los sellos.");
      setAviso(null);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <VentanaClippr
      conCruz
      ancho="max-w-sm"
      titulo={aviso.completo ? "¡Completó su tarjeta!" : "¡Sumó un sello!"}
      subtitulo={aviso.completo ? `${nombre} habilitó: ${aviso.recompensa}` : `${nombre} · ${aviso.sellos} de ${aviso.visitas}`}
      onClose={cerrar}
    >
      <div className="space-y-3 p-4">
        <TarjetaSellos
          compacta
          nombre={aviso.negocio?.nombre ?? ""}
          sucursal={aviso.negocio?.sucursal}
          logo={aviso.negocio?.logo}
          visitas={aviso.visitas}
          marcados={vista.marcados}
          listas={vista.listas}
          usadas={vista.usadas}
          recompensas={aviso.recompensas ?? []}
          linea={textoProgreso(aviso.sellos, aviso.visitas, aviso.recompensas ?? [], aviso.disponibles ?? [])}
          diseno={aviso.diseno}
        />
        {disponibles > 0 ? (
          <p className="flex items-start gap-2 text-sm text-emerald-300">
            <Gift className="mt-0.5 size-4 shrink-0" /> Tiene una recompensa para su próxima visita: aparece en Caja al cobrarle.
          </p>
        ) : null}
        {aviso.email ? (
          <p className="text-sm text-white/60">{recibeCorreo ? `Le enviamos la tarjeta actualizada a ${aviso.email}.` : "Tiene correo registrado."}</p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-white/70">Cliente sin correo electrónico. Agregalo para enviarle su tarjeta de fidelización.</p>
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
              placeholder="correo@ejemplo.com"
              className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-base text-white outline-none placeholder:text-white/35 focus:border-violet-400/60"
            />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={cerrar} className="h-11 rounded-full border border-white/12 text-sm font-semibold text-white/80">
                Finalizar
              </button>
              <button
                type="button"
                disabled={guardando || !correo.trim()}
                onClick={() => void agregarCorreo()}
                className="flex h-11 items-center justify-center gap-2 rounded-full bg-violet-600 text-sm font-bold text-white disabled:opacity-40"
              >
                {guardando ? <Loader2 className="size-4 animate-spin" /> : null} Agregar correo
              </button>
            </div>
          </div>
        )}
        {aviso.email ? (
          <button type="button" onClick={cerrar} className="h-11 w-full rounded-full bg-violet-600 text-sm font-bold text-white">
            Finalizar
          </button>
        ) : null}
      </div>
    </VentanaClippr>
  );
}
