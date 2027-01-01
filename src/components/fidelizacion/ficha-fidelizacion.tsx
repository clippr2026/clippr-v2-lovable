import * as React from "react";
import { toast } from "sonner";
import { ChevronDown, Gift, History, Loader2, Mail, Share2 } from "lucide-react";
import { Toggle } from "@/components/settings/shared";
import { SeccionPlegable } from "@/components/advisor/seccion-plegable";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { TarjetaSellos } from "@/components/fidelizacion/tarjeta-sellos";
import {
  activarTarjeta,
  avisoCancelar,
  cambiarCorreos,
  cancelarTarjeta,
  canjearRecompensa,
  cargarFicha,
  enlaceTarjeta,
  enviarTarjeta,
  mensajeError,
  textoMovimiento,
  textoProgreso,
  vistaTarjeta,
  type FichaFidelizacion,
} from "@/lib/fidelizacion";

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });

/** El enlace personal abre la tarjeta sin código: sirve para los clientes que no tienen correo. Solo muestra, nunca suma sellos. */
async function compartir(url: string) {
  if (navigator.share) {
    await navigator.share({ title: "Tu tarjeta de fidelización", url }).catch(() => undefined);
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Enlace copiado");
  } catch {
    toast.error("No se pudo copiar");
  }
}

/** Tarjeta de fidelización dentro de la ficha del cliente (Resumen). No se muestra si el negocio no tiene programa. */
export function FichaFidelizacionCliente({ clientId }: { clientId: string }) {
  const [ficha, setFicha] = React.useState<FichaFidelizacion | null>(null);
  const [abierta, setAbierta] = React.useState(false);
  const [ocupado, setOcupado] = React.useState<string | null>(null);

  const cargar = React.useCallback(async () => {
    try {
      setFicha(await cargarFicha(clientId));
    } catch {
      setFicha(null);
    }
  }, [clientId]);

  React.useEffect(() => {
    void cargar();
    // Al volver de Caja con un sello nuevo, la ficha se actualiza sola.
    const alCobrar = () => window.setTimeout(() => void cargar(), 2500);
    window.addEventListener("clippr:cobro-terminado", alCobrar);
    return () => window.removeEventListener("clippr:cobro-terminado", alCobrar);
  }, [cargar]);

  async function accion(clave: string, fn: () => Promise<FichaFidelizacion | void>, ok?: string) {
    setOcupado(clave);
    try {
      const r = await fn();
      if (r) setFicha(r);
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setOcupado(null);
    }
  }

  const p = ficha?.programa;
  if (!ficha || !p || ficha.generico) return null;
  const t = ficha.tarjeta;
  if (!t && !p.activo) return null;

  if (!t)
    return (
      <div className="cj-tarjeta flex items-center gap-3 rounded-2xl! px-3.5 py-3">
        <Gift className="cj-violeta size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="cj-texto text-sm font-bold">Sin tarjeta de fidelización</div>
          <div className="cj-suave text-xs leading-snug">
            Las visitas cuentan desde que se activa.
          </div>
        </div>
        <button
          type="button"
          disabled={!!ocupado}
          onClick={() => void accion("activar", () => activarTarjeta(clientId), "Tarjeta activada")}
          className="cj-simulador-boton h-10 shrink-0 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
        >
          {ocupado === "activar" ? <Loader2 className="size-4 animate-spin" /> : "Activar"}
        </button>
      </div>
    );

  const historial = (
    <SeccionPlegable
      titulo={`Historial de la tarjeta · ${t.total_sellos} ${t.total_sellos === 1 ? "sello" : "sellos"}${t.canjeadas ? ` · ${t.canjeadas} canjeada${t.canjeadas === 1 ? "" : "s"}` : ""}`}
      Icon={History}
    >
      <ul className="space-y-1.5 py-1.5">
        {(t.historial ?? []).map((m, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
            <span
              className={
                m.tipo === "sello_anulado" || m.tipo === "recompensa_revocada"
                  ? "cj-suave line-through decoration-1"
                  : "cj-texto"
              }
            >
              {textoMovimiento(m)}
              {m.detalle && m.tipo !== "activada" ? (
                <span className="cj-suave"> · {m.detalle}</span>
              ) : null}
            </span>
            <span className="cj-suave shrink-0 text-xs">{fecha(m.fecha)}</span>
          </li>
        ))}
      </ul>
    </SeccionPlegable>
  );

  if (t.cancelada_at) {
    const conserva = [
      `${t.sellos} ${t.sellos === 1 ? "sello" : "sellos"}`,
      ...(t.guardadas
        ? [`${t.guardadas} ${t.guardadas === 1 ? "recompensa" : "recompensas"} sin usar`]
        : []),
    ].join(" y ");
    return (
      <div className="space-y-2.5">
        <div className="cj-tarjeta flex items-center gap-3 rounded-2xl! px-3.5 py-3">
          <Gift className="cj-suave size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="cj-texto text-sm font-bold">Tarjeta de fidelización cancelada</div>
            <div className="cj-suave text-xs leading-snug">
              {fecha(t.cancelada_at)}
              {t.cancelada_por ? ` · ${t.cancelada_por}` : ""}.{" "}
              {t.sellos || t.guardadas ? `Conserva ${conserva}.` : "No tenía sellos."}
            </div>
          </div>
          {ficha.puede_cancelar ? (
            <button
              type="button"
              disabled={!!ocupado}
              onClick={() =>
                void accion(
                  "reactivar",
                  () => cancelarTarjeta(clientId, false),
                  "Tarjeta reactivada",
                )
              }
              className="cj-simulador-boton h-10 shrink-0 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
            >
              {ocupado === "reactivar" ? <Loader2 className="size-4 animate-spin" /> : "Reactivar"}
            </button>
          ) : null}
        </div>
        {historial}
      </div>
    );
  }

  const vista = vistaTarjeta(t.sellos, p.visitas, t.disponibles, t.usadas ?? []);
  // Programa pausado: un renglón alcanza; la tarjeta se abre si hace falta.
  const completa = p.activo || abierta;
  return (
    <div className="space-y-2.5">
      {!p.activo ? (
        <button
          type="button"
          aria-expanded={abierta}
          onClick={() => setAbierta((v) => !v)}
          className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl! px-3.5 py-3 text-left"
        >
          <Gift className="cj-violeta size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="cj-texto block text-sm font-bold">
              Tarjeta de fidelización · {t.sellos}/{p.visitas}
            </span>
            <span className="cj-suave block text-xs leading-snug">
              Programa pausado: no suma sellos nuevos.
            </span>
          </span>
          <ChevronDown
            className={`cj-suave size-4 shrink-0 transition ${abierta ? "rotate-180" : ""}`}
          />
        </button>
      ) : null}
      {completa ? (
        <TarjetaSellos
          compacta
          nombre={ficha.negocio?.nombre || "Tu negocio"}
          sucursal={ficha.negocio?.sucursal}
          logo={ficha.negocio?.logo}
          visitas={p.visitas}
          marcados={vista.marcados}
          listas={vista.listas}
          usadas={vista.usadas}
          recompensas={p.recompensas}
          linea={textoProgreso(t.sellos, p.visitas, p.recompensas, t.disponibles)}
          diseno={p.diseno}
        />
      ) : null}
      {completa && t.profesional ? (
        <p className="cj-suave px-1 text-xs">
          Tarjeta con {t.profesional}: solo suman las visitas con este profesional.
        </p>
      ) : null}

      {t.disponibles.map((r) => (
        <div
          key={r.id}
          className="cj-tarjeta flex items-center gap-3 rounded-2xl! border-emerald-400/40! px-3.5 py-3"
        >
          <Gift className="size-5 shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <div className="cj-texto text-sm font-bold">{r.descripcion}</div>
            <div className="cj-suave truncate text-xs">
              {r.final ? "Recompensa final" : `Para la ${r.posicion}.ª visita`} · desde el{" "}
              {fecha(r.ganada_at)}
            </div>
          </div>
          <button
            type="button"
            disabled={!!ocupado}
            onClick={async () => {
              const texto = r.final
                ? `${r.descripcion}. Cierra esta tarjeta: la visita del canje no suma sello en la nueva. Si la cobrás en Caja, aplicala desde ahí.`
                : `${r.descripcion}. La tarjeta sigue igual. Si la cobrás en Caja, aplicala desde ahí así queda unida al cobro.`;
              if (
                !(await confirmarClippr({
                  titulo: "¿Canjear la recompensa?",
                  texto,
                  confirmar: "Canjear",
                }))
              )
                return;
              await accion(r.id, () => canjearRecompensa(r.id), "Recompensa canjeada");
            }}
            className="cj-simulador-boton h-10 shrink-0 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
          >
            {ocupado === r.id ? <Loader2 className="size-4 animate-spin" /> : "Canjear"}
          </button>
        </div>
      ))}

      {completa ? (
        <>
          <div className="cj-tarjeta rounded-2xl! px-3.5 py-1">
            {ficha.email ? (
              <>
                <div className="flex items-center gap-3 py-2.5">
                  <Mail className="cj-violeta size-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="cj-texto text-sm font-bold">Recibe su tarjeta por correo</div>
                    <div className="cj-suave truncate text-xs">{ficha.email}</div>
                  </div>
                  <Toggle
                    on={ficha.acepta_correos}
                    onChange={(v) =>
                      void accion("correos", async () => {
                        await cambiarCorreos(clientId, v);
                        setFicha((f) => (f ? { ...f, acepta_correos: v } : f));
                      })
                    }
                  />
                </div>
                {/* Pausado no sale ningún correo: no se ofrece un envío que no va a llegar. */}
                {p.activo ? (
                  <button
                    type="button"
                    disabled={!!ocupado}
                    onClick={() =>
                      void accion(
                        "enviar",
                        async () => {
                          await enviarTarjeta(clientId);
                          setFicha((f) => (f ? { ...f, acepta_correos: true } : f));
                        },
                        "Tarjeta enviada",
                      )
                    }
                    className="pr-agregar mb-2.5 h-10 w-full rounded-xl text-sm font-bold disabled:opacity-50"
                  >
                    {ocupado === "enviar" ? "Enviando…" : "Enviar tarjeta por correo"}
                  </button>
                ) : null}
              </>
            ) : (
              <div className="flex items-center gap-3 py-2.5">
                <Mail className="cj-suave size-5 shrink-0" />
                <div className="cj-suave text-xs leading-snug">
                  Sin correo electrónico: compartile el enlace y abre su tarjeta sin ningún código.
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => void compartir(enlaceTarjeta(t.token))}
              className="pr-agregar mb-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold"
            >
              <Share2 className="size-4" /> Compartir su tarjeta
            </button>
          </div>

          {historial}
          {ficha.puede_cancelar ? (
            <button
              type="button"
              disabled={!!ocupado}
              onClick={async () => {
                if (
                  !(await confirmarClippr({
                    titulo: "¿Cancelar la tarjeta?",
                    texto: avisoCancelar(t),
                    confirmar: "Cancelar tarjeta",
                    cancelar: "Volver",
                    destructivo: true,
                  }))
                )
                  return;
                await accion(
                  "cancelar",
                  () => cancelarTarjeta(clientId, true),
                  "Tarjeta cancelada",
                );
              }}
              className="cj-rojo mx-auto flex h-11 items-center justify-center px-4 text-sm font-semibold disabled:opacity-50"
            >
              {ocupado === "cancelar" ? "Cancelando…" : "Cancelar tarjeta"}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
