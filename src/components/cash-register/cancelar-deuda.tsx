import * as React from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cancelarDeuda, hasCajaAuthorizationPassword } from "@/components/cash-register/caja-authorization";

const MOTIVO_MAX = 50;

/**
 * Botón para perdonar una deuda (dejar de cobrar el saldo sin recibir dinero) o volver a activarla. Pide motivo y la misma contraseña que
 * «Anular venta». Se confirma en el lugar, sin abrir otra ventana: encima de una hoja, el teclado del iPhone no responde.
 */
export function CancelarDeuda({
  businessId,
  ids,
  saldo,
  reactivar = false,
  deshabilitado = false,
  onDone,
}: {
  businessId: string;
  ids: string[];
  saldo: number;
  reactivar?: boolean;
  deshabilitado?: boolean;
  onDone: () => void;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const [pideClave, setPideClave] = React.useState(true);
  const [clave, setClave] = React.useState("");
  const [verClave, setVerClave] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");
  const [enviando, setEnviando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const varias = ids.length > 1;
  const accion = reactivar ? "Reactivar deuda" : varias ? "Perdonar deudas" : "Perdonar deuda";
  const importe = `$${Math.round(saldo).toLocaleString("es-AR")}`;

  function abrir() {
    setAbierto(true);
    setError(null);
    hasCajaAuthorizationPassword(businessId, "void")
      .then(setPideClave)
      .catch(() => setPideClave(true));
  }

  async function confirmar() {
    if (!motivo.trim()) return setError("Escribí el motivo.");
    if (pideClave && !clave.trim()) return setError("Ingresá la contraseña de autorización.");
    setEnviando(true);
    setError(null);
    try {
      await cancelarDeuda({ businessId, paymentIds: ids, password: clave, reason: motivo.trim(), reactivar });
      toast.success(reactivar ? `Deuda reactivada · ${importe}` : `${varias ? "Deudas perdonadas" : "Deuda perdonada"} · ${importe}`);
      setAbierto(false);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setClave("");
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={abrir}
        disabled={deshabilitado}
        className={`${reactivar ? "cj-violeta" : "cj-rojo"} flex h-12 w-full touch-manipulation items-center justify-center rounded-full px-5 text-sm font-bold disabled:opacity-40`}
      >
        {accion}
      </button>
    );
  }

  const campo = "cj-tarjeta cj-texto h-12 w-full rounded-2xl! px-3.5 text-base outline-none";
  return (
    <div className="cj-tarjeta space-y-3 rounded-2xl! p-4">
      <div>
        <p className="cj-texto text-[15px] font-bold">
          {accion} · {importe}
        </p>
        <p className="cj-suave mt-0.5 text-[13px] leading-snug">
          {reactivar
            ? "El saldo vuelve a figurar como pendiente de cobro."
            : "El cliente deja de deber este saldo sin pagarlo. No suma en caja ni genera comisión. Lo que ya pagó no cambia."}
        </p>
      </div>
      <input
        value={motivo}
        onChange={(e) => setMotivo(e.target.value.slice(0, MOTIVO_MAX))}
        placeholder="Motivo"
        aria-label="Motivo"
        className={campo}
      />
      {pideClave && (
        <div className="relative">
          <input
            type={verClave ? "text" : "password"}
            autoComplete="off"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            placeholder="Contraseña de autorización"
            aria-label="Contraseña de autorización"
            className={`${campo} pr-12`}
          />
          <button
            type="button"
            onClick={() => setVerClave((v) => !v)}
            aria-label={verClave ? "Ocultar contraseña" : "Mostrar contraseña"}
            className="cj-suave absolute inset-y-0 right-0 grid w-12 place-items-center"
          >
            {verClave ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      )}
      {error && <p className="cj-rojo text-[13px] font-semibold">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setAbierto(false)} disabled={enviando} className="cj-seccion">
          Volver
        </button>
        <button
          type="button"
          onClick={confirmar}
          disabled={enviando}
          className={`${reactivar ? "cj-cobrar" : "cj-perdida cj-rojo border"} flex h-12 touch-manipulation items-center justify-center gap-2 rounded-full px-3 text-sm font-bold disabled:opacity-50`}
        >
          {enviando && <Loader2 className="size-4 animate-spin" />}
          {accion}
        </button>
      </div>
    </div>
  );
}
