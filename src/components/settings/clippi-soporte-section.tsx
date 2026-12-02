import * as React from "react";
import { MessageCircle, RotateCcw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { abrirClippi, cambiarBurbujaDesdeFuera, leerBurbuja } from "@/lib/clippi-burbuja";
import { miConsulta, type MiConsulta } from "@/lib/soporte";
import { Toggle } from "@/components/settings/shared";

const ESTADO: Record<string, string> = { abierta: "Esperando respuesta de soporte", respondida: "Soporte respondió", cerrada: "Cerrada" };

/**
 * Asistente Clippi: primera instancia de ayuda. Si no alcanza, desde la conversación se pide hablar con una persona
 * y soporte recibe todo el historial (ver lib/soporte.ts). Acá se maneja el asistente flotante y se ve la solicitud.
 */
export function ClippiSoporteSection() {
  const { user } = useAuth();
  const cuenta = user?.id ?? "";
  const [visible, setVisible] = React.useState(true);
  const [consulta, setConsulta] = React.useState<MiConsulta | null>(null);
  const [cargando, setCargando] = React.useState(true);

  React.useEffect(() => setVisible(!leerBurbuja(cuenta).guardada), [cuenta]);
  React.useEffect(() => {
    let vigente = true;
    miConsulta()
      .then((c) => vigente && setConsulta(c))
      .catch(() => {})
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, []);

  const fila = "flex items-center gap-3 px-1 py-3";
  return (
    <div className="space-y-4">
      <div className="hidden lg:block">
        <h2 className="text-xl font-display font-semibold">Asistente Clippi</h2>
        <p className="mt-1 text-sm text-muted-foreground">Ayuda y soporte de Clippr, en un solo lugar.</p>
      </div>

      <div className="cj-tarjeta flex items-center gap-4 p-4">
        <img src="/clippi-v4.webp" alt="Clippi" className="no-invert h-16 w-16 shrink-0 rounded-full border-2 border-violet-400/70 bg-white object-cover shadow-[0_0_20px_-4px_rgba(139,92,246,0.9)]" />
        <div className="min-w-0 flex-1">
          <div className="cj-texto text-lg font-bold">Clippi</div>
          <p className="cj-suave text-sm">Resuelve tus dudas al instante. Si no alcanza, te pasa con una persona de soporte con todo lo que ya contaste.</p>
        </div>
      </div>

      <button type="button" onClick={() => { cambiarBurbujaDesdeFuera({ guardada: false }); setVisible(true); abrirClippi(); }} className="pr-guardar flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-bold">
        <MessageCircle className="h-5 w-5" /> Iniciar una conversación
      </button>

      <div className="cj-tarjeta divide-y divide-white/10 px-3 [html.modo-claro_&]:divide-[#eeedf5]">
        <div className={fila}>
          <span className="cj-texto min-w-0 flex-1 text-base font-semibold">Mostrar el asistente flotante</span>
          <Toggle
            on={visible}
            onChange={(v) => {
              setVisible(v);
              cambiarBurbujaDesdeFuera(v ? { guardada: false } : { guardada: true, posicion: null });
            }}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            cambiarBurbujaDesdeFuera({ posicion: null });
          }}
          className={`${fila} w-full text-left`}
        >
          <RotateCcw className="cj-violeta h-5 w-5 shrink-0" />
          <span className="cj-texto min-w-0 flex-1 text-base font-semibold">Restablecer su posición</span>
        </button>
      </div>

      <div className="cj-tarjeta space-y-2 p-4">
        <h3 className="cj-texto text-base font-bold">Conversaciones y solicitudes de soporte</h3>
        {cargando ? (
          <p className="cj-suave text-sm">Cargando…</p>
        ) : consulta ? (
          <button type="button" onClick={() => abrirClippi()} className="pr-opcion flex w-full items-center gap-3 rounded-2xl p-3 text-left">
            <span className="min-w-0 flex-1">
              <span className="cj-texto block text-base font-semibold">{ESTADO[consulta.estado] ?? consulta.estado}</span>
              <span className="cj-suave block text-sm">{consulta.sin_leer > 0 ? `${consulta.sin_leer} respuesta${consulta.sin_leer === 1 ? "" : "s"} sin leer` : "Tocá para ver la conversación"}</span>
            </span>
            {consulta.sin_leer > 0 ? <span className="h-3 w-3 shrink-0 rounded-full bg-rose-500" aria-hidden /> : null}
          </button>
        ) : (
          <p className="cj-suave text-sm">No tenés solicitudes abiertas. Si necesitás a una persona, pedíselo a Clippi en la conversación.</p>
        )}
      </div>
    </div>
  );
}
