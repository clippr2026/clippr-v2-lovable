import * as React from "react";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { useFinanzasAcceso } from "@/hooks/use-finanzas";
import { Aviso } from "@/components/finanzas/finanzas-dialogos";
import { BotonPrimario, campoCls, Etiqueta, FilaDato, Importe, Opciones, aNumero, avisarRetiro, plata } from "@/components/finanzas/finanzas-ui";

type Modo = "aporte" | "retiro";
type Destino = "fondos" | "externo" | "personal";

/**
 * Caja → Movimientos de efectivo. Aporte (suma efectivo a la caja) y Retiro (lo saca): ninguno es una venta ni un gasto.
 * Propietarios y socios además eligen de dónde viene / a dónde va el dinero (fondos del negocio, capital externo o retiro personal).
 */
export function MovimientosEfectivoDialog({
  businessId, branchId, userName, efectivo, onClose, onListo,
}: {
  businessId: string; branchId: string | null; userName: string; efectivo: number; onClose: () => void; onListo: () => void | Promise<void>;
}) {
  const conFinanzas = useFinanzasAcceso(businessId) === true;
  const [modo, setModo] = React.useState<Modo>("aporte");
  const [destino, setDestino] = React.useState<Destino>("fondos");
  const [importe, setImporte] = React.useState("");
  const [nota, setNota] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);

  const monto = aNumero(importe);
  const signo = modo === "aporte" ? 1 : -1;
  const despues = efectivo + signo * monto;
  const excede = modo === "retiro" && monto > Math.max(efectivo, 0);
  const destinoValido: Destino = modo === "aporte" ? (destino === "externo" ? "externo" : "fondos") : destino === "personal" ? "personal" : "fondos";

  function cambiarModo(m: Modo) {
    setModo(m);
    setDestino("fondos");
  }

  async function registrar() {
    if (guardando) return;
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (excede) return toast.error(`No hay tanto efectivo en la caja (${plata(efectivo)}).`);
    setGuardando(true);
    const { data, error } = await (supabase as any).rpc("caja_movimiento_efectivo_v1", {
      p_business: businessId, p_branch: branchId, p_tipo: modo, p_destino: conFinanzas ? destinoValido : "fondos", p_amount: monto, p_note: nota.trim() || null, p_user_name: userName,
    });
    setGuardando(false);
    if (error) return toast.error(error.message);
    if (conFinanzas && destinoValido === "personal") void avisarRetiro(data);
    toast.success(modo === "aporte" ? "Aporte registrado" : "Retiro registrado");
    await onListo();
    onClose();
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

      {conFinanzas && (
        <div>
          <Etiqueta>{modo === "aporte" ? "¿De dónde viene el dinero?" : "¿A dónde va el dinero?"}</Etiqueta>
          <Opciones<Destino>
            valor={destinoValido}
            onChange={setDestino}
            opciones={
              modo === "aporte"
                ? [
                    { value: "fondos", label: "Fondos del negocio", detalle: "Cambio guardado" },
                    { value: "externo", label: "Aporte de capital", detalle: "Lo pone un propietario o socio" },
                  ]
                : [
                    { value: "fondos", label: "Fondos del negocio", detalle: "Caja fuerte, banco" },
                    { value: "personal", label: "Retiro personal", detalle: "Propietario o socio" },
                  ]
            }
          />
          <p className="mt-1.5 text-xs text-white/50">
            {destinoValido === "fondos" && "Movimiento interno: el dinero sigue siendo del negocio y los fondos totales de Finanzas no cambian."}
            {destinoValido === "externo" && "Suma a los fondos del negocio como aporte de capital; no es un ingreso por ventas."}
            {destinoValido === "personal" && "Baja los fondos del negocio y queda en tu historial de retiros personales. No es un gasto."}
          </p>
        </div>
      )}

      <div>
        <Etiqueta>Medio</Etiqueta>
        <div className="rounded-xl border border-violet-400/50 bg-gradient-to-br from-sky-500/15 to-violet-500/15 px-3 py-2.5 text-center text-sm font-semibold text-foreground">Efectivo</div>
        <div className="mt-1.5 text-xs text-white/60">Efectivo en caja: <b className="text-white">{plata(efectivo)}</b></div>
      </div>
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
