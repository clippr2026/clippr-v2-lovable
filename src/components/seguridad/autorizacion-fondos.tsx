import * as React from "react";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import { Ventana, CampoClave } from "@/components/seguridad/ventanas-seguridad";
import { hasCajaAuthorizationPassword } from "@/components/cash-register/caja-authorization";
import { exentoDeClaveFondos, llamarFondos, registrarAnfitrionFondos, type SolicitudFondos } from "@/lib/autorizaciones";

const pesos = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;

/** Se monta una sola vez en la app: atiende los pedidos de pedirAutorizacionFondos (pide la contraseña si hace falta). */
export function AutorizacionFondosAnfitrion() {
  const [actual, setActual] = React.useState<SolicitudFondos | null>(null);
  const [clave, setClave] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [validando, setValidando] = React.useState(false);
  const cola = React.useRef<SolicitudFondos[]>([]);
  const actualRef = React.useRef<SolicitudFondos | null>(null);
  actualRef.current = actual;

  const mostrar = React.useCallback((s: SolicitudFondos | null) => {
    actualRef.current = s;
    setActual(s);
    setClave("");
    setError(null);
  }, []);

  const atender = React.useCallback(
    async (s: SolicitudFondos) => {
      actualRef.current = s; // reserva el turno mientras se consulta
      try {
        const activa = await hasCajaAuthorizationPassword(s.pedido.businessId, "fondos");
        if (!activa || (await exentoDeClaveFondos(s.pedido.businessId))) {
          // Sin protección, o es el dueño o un socio: solo queda el registro de la operación; si ese registro falla no se frena el movimiento.
          void llamarFondos(s.pedido, null).catch(() => undefined);
          s.resolver(true);
          const otra = cola.current.shift();
          if (otra) void atender(otra);
          else actualRef.current = null;
          return;
        }
        mostrar(s);
      } catch {
        toast.error("No se pudo verificar la autorización. Probá de nuevo.");
        s.resolver(false);
        const otra = cola.current.shift();
        if (otra) void atender(otra);
        else actualRef.current = null;
      }
    },
    [mostrar],
  );

  React.useEffect(() => {
    registrarAnfitrionFondos((s) => {
      if (actualRef.current) cola.current.push(s);
      else void atender(s);
    });
    return () => registrarAnfitrionFondos(null);
  }, [atender]);

  function siguiente() {
    const otra = cola.current.shift();
    if (otra) void atender(otra);
    else mostrar(null);
  }

  if (!actual) return null;
  const { pedido, resolver } = actual;

  async function confirmar() {
    if (!clave.trim()) return setError("Ingresá la contraseña.");
    setValidando(true);
    setError(null);
    try {
      await llamarFondos(pedido, clave);
      resolver(true);
      siguiente();
    } catch (e) {
      setError((e as Error).message || "No se pudo validar la contraseña.");
    } finally {
      setValidando(false);
    }
  }
  function cancelar() {
    resolver(false);
    siguiente();
  }

  return (
    <Ventana titulo="Usar fondos del negocio" onCerrar={cancelar} onGuardar={() => void confirmar()} guardando={validando} textoGuardar="Confirmar">
      <p className="flex items-start gap-2 text-sm text-white/70">
        <Lock className="mt-0.5 size-4 shrink-0 text-violet-300" />
        <span>
          {pedido.concepto} · <b className="text-white">{pesos(pedido.importe)}</b>. Ingresá la contraseña para usar los fondos del negocio.
        </span>
      </p>
      <CampoClave placeholder="Contraseña de autorización" icono={Lock} valor={clave} onChange={setClave} autoComplete="off" />
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
    </Ventana>
  );
}
