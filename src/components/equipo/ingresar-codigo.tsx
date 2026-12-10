import * as React from "react";
import { createPortal } from "react-dom";
import jsQR from "jsqr";
import { Building2, KeyRound, ScanLine, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { NOMBRE_ROL } from "@/lib/puestos";
import { codigoDeTexto, ESTADO_INVITACION, type EstadoInvitacion } from "@/lib/invitaciones";

export const tarjetaSolida = "cj-tarjeta !rounded-3xl";
export const botonPrincipal = "pr-guardar h-12 w-full rounded-full text-base font-bold transition active:scale-[0.99] disabled:opacity-50";
export const botonSecundario = "pr-opcion cj-texto flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-semibold";

const irA = (codigo: string) => window.location.assign(`/unirme?c=${codigo}`);

/** Cámara que busca un QR de invitación. */
function Escaner({ onCodigo, onCerrar }: { onCodigo: (c: string) => void; onCerrar: () => void }) {
  const video = React.useRef<HTMLVideoElement | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [otro, setOtro] = React.useState(false);

  React.useEffect(() => {
    let stream: MediaStream | null = null;
    let cuadro = 0;
    let terminado = false;
    const lienzo = document.createElement("canvas");
    function mirar() {
      if (terminado) return;
      const v = video.current;
      if (v && v.readyState === v.HAVE_ENOUGH_DATA) {
        lienzo.width = v.videoWidth;
        lienzo.height = v.videoHeight;
        const ctx = lienzo.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(v, 0, 0);
          const imagen = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
          const leido = jsQR(imagen.data, imagen.width, imagen.height)?.data;
          if (leido) {
            const codigo = codigoDeTexto(leido);
            if (codigo) {
              terminado = true;
              return onCodigo(codigo);
            }
            setOtro(true);
          }
        }
      }
      cuadro = requestAnimationFrame(mirar);
    }
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (terminado) return stream.getTracks().forEach((t) => t.stop());
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
        mirar();
      } catch {
        setError("No se pudo abrir la cámara. Escribí el código o abrí el enlace que te compartieron.");
      }
    })();
    return () => {
      terminado = true;
      cancelAnimationFrame(cuadro);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[10050] grid place-items-center bg-black/90 p-4">
      <div className={`${tarjetaSolida} w-full max-w-sm space-y-3 p-4 cj-texto`}>
        <div className="flex items-center justify-between">
          <span className="text-lg font-bold cj-texto">Escanear QR</span>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="-mr-2 grid h-11 w-11 place-items-center rounded-full cj-texto">
            <X className="h-6 w-6" />
          </button>
        </div>
        {error ? (
          <p className="rounded-2xl bg-violet-400/10 p-4 text-base cj-texto">{error}</p>
        ) : (
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={video} muted playsInline className="aspect-square w-full object-cover" />
            <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/60" />
          </div>
        )}
        {otro ? <p className="text-center text-sm cj-amarillo">Ese QR no es una invitación de Clippr.</p> : null}
      </div>
    </div>,
    document.body,
  );
}

export function IngresarCodigo() {
  const [texto, setTexto] = React.useState("");
  const [escaneando, setEscaneando] = React.useState(false);
  const codigo = codigoDeTexto(texto);
  return (
    <div className="space-y-4">
      <form
        className={`${tarjetaSolida} space-y-3 p-5 cj-texto`}
        onSubmit={(e) => {
          e.preventDefault();
          if (codigo) irA(codigo);
        }}
      >
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl pr-campo cj-violeta">
            <KeyRound className="h-6 w-6" />
          </span>
          <h2 className="text-xl font-bold">Unirme a un negocio</h2>
        </div>
        <p className="text-base cj-suave">Ingresá el código de invitación que recibiste.</p>
        <input
          value={texto}
          // También se puede pegar el enlace entero. Lo que no sea un código queda tal cual, sin recortar.
          onChange={(e) => setTexto(codigoDeTexto(e.target.value) ?? e.target.value.toUpperCase().slice(0, 200))}
          placeholder="Código de invitación"
          aria-label="Código de invitación"
          autoCapitalize="characters"
          autoComplete="off"
          className="h-14 w-full rounded-full pr-campo px-5 text-center text-xl font-bold tracking-[0.18em] cj-texto placeholder:text-base placeholder:font-semibold placeholder:tracking-normal  focus:border-violet-400/60 focus:outline-none"
        />
        {!codigo && texto.replace(/[\s-]/g, "").length > 10 ? (
          <p className="text-center text-sm font-semibold cj-amarillo">Eso no es un código de invitación. Son 10 caracteres, o pegá el enlace.</p>
        ) : null}
        <button type="submit" disabled={!codigo} className={botonPrincipal}>Continuar</button>
        <div className="flex items-center gap-3 text-sm font-semibold cj-suave">
          <span className="h-px flex-1 bg-violet-400/20" />o<span className="h-px flex-1 bg-violet-400/20" />
        </div>
        <button type="button" onClick={() => setEscaneando(true)} className={botonSecundario}>
          <ScanLine className="h-5 w-5 cj-violeta" /> Escanear QR
        </button>
      </form>
      <p className="px-4 text-center text-sm cj-suave">¿Todavía no tenés una invitación? Solicitásela al negocio al que querés unirte.</p>
      <MisSolicitudes />
      {escaneando ? <Escaner onCodigo={irA} onCerrar={() => setEscaneando(false)} /> : null}
    </div>
  );
}

type Solicitud = { code: string; status: EstadoInvitacion; business_name: string; logo_url: string | null; branch_name: string | null; role: string; acceso?: "left" | "removed" | null };

/** Estado de las solicitudes propias. No muestra nada si no hay ninguna. */
function MisSolicitudes() {
  const [filas, setFilas] = React.useState<Solicitud[]>([]);
  React.useEffect(() => {
    void (async () => {
      const { data, error } = await (supabase as unknown as { rpc: (n: string) => Promise<{ data: unknown; error: unknown }> }).rpc("my_team_invitations");
      if (!error) setFilas((data as Solicitud[] | null) ?? []);
    })();
  }, []);
  if (filas.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-lg font-semibold cj-texto">Movimientos</h3>
      {filas.map((f) => (
        <button key={f.code} type="button" onClick={() => irA(f.code)} className={`${tarjetaSolida} flex w-full items-center gap-3 p-3.5 text-left cj-texto`}>
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl pr-campo cj-violeta">
            {f.logo_url ? <img src={f.logo_url} alt="" className="h-full w-full object-cover" /> : <Building2 className="h-6 w-6" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-semibold">{f.business_name}</span>
            <span className="block truncate text-sm cj-suave">{[NOMBRE_ROL[f.role], f.branch_name].filter(Boolean).join(" · ")}</span>
            <span className={`block text-sm font-semibold ${f.acceso ? "cj-rojo" : "cj-amarillo"}`}>
              {f.acceso === "left" ? "Te desvinculaste" : f.acceso === "removed" ? "Te desvincularon" : (ESTADO_INVITACION[f.status] ?? f.status)}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
