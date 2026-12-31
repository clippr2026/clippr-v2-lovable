import * as React from "react";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { Aviso } from "@/components/finanzas/finanzas-dialogos";
import { BotonPrimario, campoCls, Etiqueta, FilaDato, Importe, Opciones, aNumero, plata } from "@/components/finanzas/finanzas-ui";

type Modo = "aporte" | "retiro";

/**
 * Caja → Movimientos de efectivo. Aporte (suma efectivo a la caja) y Retiro (lo saca): ninguno es una venta ni un gasto.
 * Propietarios y socios además eligen de dónde viene / a dónde va el dinero (fondos del negocio, capital externo o retiro personal).
 */
export function MovimientosEfectivoDialog({
  businessId, branchId, userName, efectivo, onClose, onListo,
}: {
  businessId: string; branchId: string | null; userName: string; efectivo: number; onClose: () => void; onListo: () => void | Promise<void>;
}) {
    const [modo, setModo] = React.useState<Modo>("aporte");
  const [importe, setImporte] = React.useState("");
  const [nota, setNota] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  // Un solo registro por ventana: se toma al instante y, si salió bien, no se suelta más.
  const enCurso = React.useRef(false);

  const monto = aNumero(importe);
  const signo = modo === "aporte" ? 1 : -1;
  const despues = efectivo + signo * monto;
  const excede = modo === "retiro" && monto > Math.max(efectivo, 0);
  // Es siempre un movimiento interno de los fondos del negocio; los retiros personales se registran desde Finanzas.
  const cambiarModo = (m: Modo) => setModo(m);

  async function registrar() {
    if (enCurso.current) return;
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (excede) return toast.error(`No hay tanto efectivo en la caja (${plata(efectivo)}).`);
    enCurso.current = true;
    setGuardando(true);
    const { error } = await (supabase as any).rpc("caja_movimiento_efectivo_v1", {
      p_business: businessId, p_branch: branchId, p_tipo: modo, p_destino: "fondos", p_amount: monto, p_note: nota.trim() || null, p_user_name: userName,
    });
    if (error) {
      enCurso.current = false;
      setGuardando(false);
      return toast.error(error.message);
    }
    toast.success(modo === "aporte" ? "Aporte registrado" : "Retiro registrado");
    // Se cierra antes de actualizar la caja: con la ventana abierta y el botón libre, un segundo toque registraba otro igual.
    onClose();
    await onListo();
  }

  return (
    <VentanaClippr
      titulo="Movimientos de efectivo"
      subtitulo="No son ventas ni gastos del negocio"
      onClose={onClose}
      footer={
        <BotonPrimario onClick={registrar} disabled={guardando || !(monto > 0)}>
          {guardando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} {modo === "aporte" ? "Registrar aporte" : "Registrar retiro"}
        </BotonPrimario>
      }
    >
      <Opciones<Modo> valor={modo} onChange={cambiarModo} opciones={[{ value: "aporte", label: "Aporte" }, { value: "retiro", label: "Retiro" }]} />
      <p className="text-sm leading-snug text-white/65">
        {modo === "aporte"
          ? "Dinero que se ingresa para disponer de cambio en caja. No se contabiliza como ingreso por ventas."
          : "Dinero que se retira del efectivo de caja. No afecta los ingresos ni se contabiliza como gasto."}
      </p>

      <div className="text-sm text-white/60">Efectivo en caja: <b className="text-white">{plata(efectivo)}</b></div>
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} autoFocus />
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} placeholder="Agregá un detalle..." onChange={(e) => setNota(e.target.value)} />
      </div>

      {monto > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2">
          <FilaDato etiqueta="Efectivo en caja antes" valor={plata(efectivo)} />
          <FilaDato etiqueta={modo === "aporte" ? "Aporte" : "Retiro"} valor={`${modo === "aporte" ? "+" : "−"}${plata(monto)}`} tono={modo === "aporte" ? "pos" : "neg"} />
          <FilaDato etiqueta="Nuevo saldo" valor={plata(despues)} fuerte tono={despues < 0 ? "neg" : undefined} />
        </div>
      )}
      {excede && <Aviso tono="alerta">No podés retirar más efectivo del que hay en la caja ({plata(efectivo)}).</Aviso>}
    </VentanaClippr>
  );
}
