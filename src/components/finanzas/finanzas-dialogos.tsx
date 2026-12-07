import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { simularRetiro, FRECUENCIAS, type FinanzasCalculo, type FrecuenciaGasto, type GastoFijoDef } from "@/lib/finanzas";
import type { Socio } from "@/hooks/use-finanzas";
import { BotonPrimario, avisarRetiro, campoCls, conPuntos, Etiqueta, FilaDato, Importe, Opciones, aNumero, plata } from "./finanzas-ui";
import { cn } from "@/lib/utils";

const sb = supabase as any;
const rpc = (name: string, args: Record<string, unknown>) => sb.rpc(name, args);

type Base = { businessId: string; userName: string; onClose: () => void; onListo: () => void };

function useGuardar() {
  const [guardando, setGuardando] = React.useState(false);
  async function ejecutar(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string): Promise<boolean> {
    if (guardando) return false;
    setGuardando(true);
    const { error } = await fn();
    setGuardando(false);
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success(ok);
    return true;
  }
  return { guardando, ejecutar };
}

const Guardar = ({ guardando, onClick, texto, disabled }: { guardando: boolean; onClick: () => void; texto: string; disabled?: boolean }) => (
  <BotonPrimario onClick={onClick} disabled={guardando || disabled}>
    {guardando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} {texto}
  </BotonPrimario>
);

// ── Configuración inicial ──────────────────────────────────────────────────
export function ConfigInicialDialog({ businessId, userName, onClose, onListo }: Base) {
  const [fecha, setFecha] = React.useState(cajaDateKeyBA());
  const [efectivo, setEfectivo] = React.useState("");
  const [banco, setBanco] = React.useState("");
  const { guardando, ejecutar } = useGuardar();

  async function confirmar() {
    const ok = await ejecutar(async () => {
      const ins = await sb.from("finance_settings").insert({ business_id: businessId, start_date: fecha });
      if (ins.error) return ins;
      for (const [cuenta, valor] of [["efectivo", aNumero(efectivo)], ["banco", aNumero(banco)]] as const) {
        if (valor > 0) {
          const r = await rpc("finanzas_registrar_movimiento_v1", {
            p_business: businessId, p_kind: "saldo_inicial", p_account: cuenta, p_to_account: null, p_amount: valor, p_note: null, p_user_name: userName,
          });
          if (r.error) return r;
        }
      }
      return { error: null };
    }, "Finanzas configurada");
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo="Empezar con Finanzas"
      subtitulo="Cargá con cuánto dinero arranca el negocio"
      onClose={onClose}
      footer={<Guardar guardando={guardando} onClick={confirmar} texto="Empezar" />}
    >
      <p className="text-sm text-white/65">
        Indicá los saldos que tenían <b>antes</b> de la fecha de inicio. Desde ese día, Finanzas suma solo los cierres de Caja y los movimientos que registres acá.
      </p>
      <div>
        <Etiqueta>Fecha de inicio</Etiqueta>
        <input className={campoCls} type="date" value={fecha} max={cajaDateKeyBA()} onChange={(e) => setFecha(e.target.value)} />
      </div>
      <div>
        <Etiqueta>Efectivo guardado</Etiqueta>
        <Importe value={efectivo} onChange={setEfectivo} placeholder="0" />
      </div>
      <div>
        <Etiqueta>Fondos bancarios</Etiqueta>
        <Importe value={banco} onChange={setBanco} placeholder="0" />
      </div>
      <p className="text-xs text-white/50">Los saldos son los que se registran en Clippr: no se consultan al banco. Después podés ajustarlos.</p>
    </VentanaClippr>
  );
}

// ── Aporte, ajuste y movimiento interno ────────────────────────────────────
type ModoMov = "aporte" | "ajuste" | "traspaso";
export function MovimientoFondosDialog({ businessId, userName, calculo, inicial = "aporte", onClose, onListo }: Base & { calculo: FinanzasCalculo; inicial?: ModoMov }) {
  const [modo, setModo] = React.useState<ModoMov>(inicial);
  const [cuenta, setCuenta] = React.useState<"efectivo" | "banco">("efectivo");
  const [importe, setImporte] = React.useState("");
  const [real, setReal] = React.useState("");
  const [nota, setNota] = React.useState("");
  const { guardando, ejecutar } = useGuardar();
  const actual = cuenta === "efectivo" ? calculo.efectivo : calculo.banco;
  const hacia = cuenta === "efectivo" ? "banco" : "efectivo";

  async function confirmar() {
    let monto = aNumero(importe);
    if (modo === "ajuste") monto = aNumero(real) - actual;
    if (!monto) return toast.error(modo === "ajuste" ? "El saldo real es igual al que figura: no hay nada que ajustar." : "Ingresá un importe.");
    const ok = await ejecutar(
      () =>
        rpc("finanzas_registrar_movimiento_v1", {
          p_business: businessId,
          p_kind: modo,
          p_account: cuenta,
          p_to_account: modo === "traspaso" ? hacia : null,
          p_amount: monto,
          p_note: nota.trim() || null,
          p_user_name: userName,
        }),
      modo === "aporte" ? "Aporte registrado" : modo === "ajuste" ? "Saldo ajustado" : "Movimiento interno registrado",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr titulo="Movimiento de fondos" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Registrar" />}>
      <Opciones<ModoMov>
        valor={modo}
        onChange={setModo}
        opciones={[
          { value: "aporte", label: "Aporte" },
          { value: "ajuste", label: "Ajuste" },
          { value: "traspaso", label: "Pasar" },
        ]}
      />
      <p className="text-xs text-white/55">
        {modo === "aporte" && "Dinero que un propietario o socio pone en el negocio. Suma a los fondos; no es un ingreso por ventas."}
        {modo === "ajuste" && "Para igualar el saldo de Clippr con el real (por ejemplo, el del banco). Queda registrado."}
        {modo === "traspaso" && "Mueve dinero entre efectivo y fondos bancarios. No cambia el total del negocio."}
      </p>
      <div>
        <Etiqueta>{modo === "traspaso" ? "Sale de" : "Cuenta"}</Etiqueta>
        <Opciones<"efectivo" | "banco"> valor={cuenta} onChange={setCuenta} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "banco", label: "Fondos bancarios" }]} />
        <div className="mt-1 text-xs text-white/50">Saldo actual: {plata(actual)}</div>
      </div>
      {modo === "ajuste" ? (
        <div>
          <Etiqueta>Saldo real</Etiqueta>
          <Importe value={real} onChange={setReal} placeholder="Lo que realmente hay" />
          {real !== "" && <div className="mt-1 text-xs text-white/60">Se registra un ajuste de {plata(aNumero(real) - actual)}.</div>}
        </div>
      ) : (
        <div>
          <Etiqueta>Importe{modo === "traspaso" ? ` (a ${hacia === "efectivo" ? "efectivo" : "fondos bancarios"})` : ""}</Etiqueta>
          <Importe value={importe} onChange={setImporte} />
        </div>
      )}
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </div>
    </VentanaClippr>
  );
}

// ── Reserva ────────────────────────────────────────────────────────────────
export function ReservaDialog({ businessId, userName, calculo, meses, reservaActual, onClose, onListo }: Base & { calculo: FinanzasCalculo; meses: number; reservaActual: number }) {
  const [monto, setMonto] = React.useState(String(Math.round(reservaActual) || ""));
  const [objetivo, setObjetivo] = React.useState(String(meses));
  const { guardando, ejecutar } = useGuardar();

  async function confirmar() {
    const nuevo = aNumero(monto);
    const m = Math.round(aNumero(objetivo));
    if (m < 3 || m > 12) return toast.error("El objetivo va de 3 a 12 meses.");
    if (nuevo > calculo.total) return toast.error("No podés separar más de lo que hay en los fondos.");
    const ok = await ejecutar(async () => {
      const u = await sb.from("finance_settings").update({ reserve_target_months: m, updated_at: new Date().toISOString() }).eq("business_id", businessId);
      if (u.error) return u;
      return rpc("finanzas_separar_reserva_v1", { p_business: businessId, p_new_amount: nuevo, p_user_name: userName });
    }, "Reserva actualizada");
    if (ok) onListo();
  }

  return (
    <VentanaClippr titulo="Reserva financiera" subtitulo="Dinero que el negocio no toca" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Guardar" />}>
      <p className="text-sm text-white/65">
        Separar dinero no lo saca del negocio: sigue formando parte de los fondos, pero no se tiene en cuenta para el retiro recomendado.
      </p>
      <div>
        <Etiqueta>Dinero separado como reserva</Etiqueta>
        <Importe value={monto} onChange={setMonto} placeholder="0" />
        <div className="mt-1 text-xs text-white/50">Fondos disponibles: {plata(calculo.total)}</div>
      </div>
      <div>
        <Etiqueta>Objetivo (meses de gastos fijos)</Etiqueta>
        <input className={campoCls} type="number" min={3} max={12} value={objetivo} onChange={(e) => setObjetivo(e.target.value)} />
        <div className="mt-1 text-xs text-white/50">Mínimo recomendado: 3 meses. Ideal: 6.</div>
      </div>
    </VentanaClippr>
  );
}

// ── Retirar dinero ─────────────────────────────────────────────────────────
export function RetirarDialog({
  businessId, userName, userId, esPropietario, socios, calculo, caja, onClose, onListo,
}: Base & { userId: string; esPropietario: boolean; socios: Socio[]; calculo: FinanzasCalculo; caja: { efectivo: number; banco: number } }) {
  const elegibles = esPropietario ? socios : socios.filter((s) => s.user_id === userId);
  const [socio, setSocio] = React.useState(elegibles.find((s) => s.user_id === userId)?.user_id ?? elegibles[0]?.user_id ?? "");
  const [importe, setImporte] = React.useState("");
  const [medio, setMedio] = React.useState<"efectivo" | "transferencia">("efectivo");
  const [origen, setOrigen] = React.useState<"caja" | "fondos">("fondos");
  const [nota, setNota] = React.useState("");
  const { guardando, ejecutar } = useGuardar();

  const monto = aNumero(importe);
  const disponible =
    origen === "fondos" ? (medio === "efectivo" ? calculo.efectivo : calculo.banco) : medio === "efectivo" ? caja.efectivo : caja.banco;
  const sim = simularRetiro(calculo, origen === "fondos" ? monto : monto);
  const excede = monto > disponible;
  // Un retiro de la caja del día ya está dentro de los fondos (los cierres suman lo que queda en caja), así que también baja el total.
  const totalAntes = calculo.total;

  async function confirmar() {
    if (!socio) return toast.error("Elegí quién retira.");
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (excede) return toast.error(`No hay tanto disponible en ${origen === "fondos" ? "los fondos del negocio" : "la caja del día"}.`);
    let nuevoId: unknown = null;
    const ok = await ejecutar(async () => {
      const r = await rpc("finanzas_retirar_v1", { p_business: businessId, p_partner: socio, p_amount: monto, p_method: medio, p_origin: origen, p_note: nota.trim() || null, p_user_name: userName });
      nuevoId = r.data;
      return r;
    }, "Retiro registrado");
    if (ok) {
      void avisarRetiro(nuevoId);
      onListo();
    }
  }

  return (
    <VentanaClippr titulo="Retirar dinero" subtitulo="Retiro personal: no es un gasto del negocio" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Confirmar retiro" disabled={!(monto > 0)} />}>
      {elegibles.length > 1 && (
        <div>
          <Etiqueta>Quién retira</Etiqueta>
          <select className={campoCls} value={socio} onChange={(e) => setSocio(e.target.value)}>
            {elegibles.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.full_name || "Sin nombre"} · {s.role === "owner" ? "Propietario" : "Socio"}
              </option>
            ))}
          </select>
        </div>
      )}
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} autoFocus />
      </div>
      <div>
        <Etiqueta>Medio de pago</Etiqueta>
        <Opciones<"efectivo" | "transferencia"> valor={medio} onChange={setMedio} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "transferencia", label: "Transferencia" }]} />
      </div>
      <div>
        <Etiqueta>Origen de los fondos</Etiqueta>
        <Opciones<"caja" | "fondos">
          valor={origen}
          onChange={setOrigen}
          opciones={[
            { value: "fondos", label: "Fondos del negocio", detalle: "Dinero acumulado" },
            { value: "caja", label: "Caja del día", detalle: "Sale de la caja de hoy" },
          ]}
        />
        <div className="mt-1 text-xs text-white/50">
          Disponible: {plata(disponible)}
          {origen === "caja" ? " (caja abierta)" : ""}
        </div>
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
        <FilaDato etiqueta="Saldo actual" valor={plata(totalAntes)} />
        <FilaDato etiqueta="Importe a retirar" valor={`−${plata(monto)}`} tono={monto > 0 ? "neg" : undefined} />
        <div className="my-1 border-t border-white/10" />
        <FilaDato etiqueta="Saldo restante" valor={plata(sim.totalDespues)} fuerte tono={sim.totalDespues < 0 ? "neg" : undefined} />
        <FilaDato
          etiqueta="Reserva financiera después"
          valor={`${plata(sim.reservaDespues)}${sim.mesesReservaDespues != null ? ` · ${sim.mesesReservaDespues.toFixed(1).replace(".", ",")} meses` : ""}`}
        />
      </div>

      {monto > 0 && excede && (
        <Aviso tono="alerta">No podés retirar más de lo disponible en el origen elegido ({plata(disponible)}).</Aviso>
      )}
      {monto > 0 && !excede && sim.superaRecomendado && (
        <Aviso tono="aviso">
          Supera el retiro recomendado ({plata(calculo.retiroRecomendado)}).{" "}
          {sim.dejaSinObligaciones
            ? "Después del retiro no alcanzarían los fondos para pagar las obligaciones pendientes. "
            : `Vas a usar ${plata(sim.excede)} que el asesor sugiere conservar como reserva${sim.mesesReservaDespues != null ? `, que quedaría en ${sim.mesesReservaDespues.toFixed(1).replace(".", ",")} meses de gastos fijos` : ""}. `}
          La decisión es tuya: Podés hacerlo igual.
        </Aviso>
      )}
    </VentanaClippr>
  );
}

export function Aviso({ tono, children }: { tono: "aviso" | "alerta"; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[13px] leading-snug", tono === "alerta" ? "bg-rose-500/12 text-rose-300" : "bg-amber-400/12 text-amber-300")}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

// ── Gastos fijos ───────────────────────────────────────────────────────────
export function GastoFijoDialog({ businessId, userName, gasto, onClose, onListo }: Base & { gasto: GastoFijoDef | null }) {
  const [nombre, setNombre] = React.useState(gasto?.name ?? "");
  const [importe, setImporte] = React.useState(gasto ? String(gasto.amount) : "");
  const [frecuencia, setFrecuencia] = React.useState<FrecuenciaGasto>(gasto?.frequency ?? "mensual");
  const [vence, setVence] = React.useState(gasto?.next_due ?? cajaDateKeyBA());
  const [nota, setNota] = React.useState(gasto?.note ?? "");
  const { guardando, ejecutar } = useGuardar();

  async function confirmar() {
    if (!nombre.trim()) return toast.error("Poné el nombre del gasto.");
    if (!(aNumero(importe) > 0)) return toast.error("Ingresá el importe.");
    const fila = { name: nombre.trim(), amount: aNumero(importe), frequency: frecuencia, next_due: vence, note: nota.trim() || null };
    const ok = await ejecutar(
      () => (gasto ? sb.from("fixed_expense_defs").update(fila).eq("id", gasto.id) : sb.from("fixed_expense_defs").insert({ ...fila, business_id: businessId, created_by: userName })),
      gasto ? "Gasto fijo actualizado" : "Gasto fijo agregado",
    );
    if (ok) onListo();
  }

  async function darDeBaja() {
    if (!gasto) return;
    const ok = await ejecutar(() => sb.from("fixed_expense_defs").update({ active: false }).eq("id", gasto.id), "Gasto fijo dado de baja");
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo={gasto ? "Editar gasto fijo" : "Nuevo gasto fijo"}
      subtitulo="Desde acá podés registrar y administrar los gastos fijos de tu negocio"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {gasto ? (
            <button type="button" onClick={darDeBaja} className="text-sm font-semibold text-rose-400">
              Dar de baja
            </button>
          ) : (
            <span />
          )}
          <Guardar guardando={guardando} onClick={confirmar} texto="Guardar" />
        </div>
      }
    >
      <div>
        <Etiqueta>Nombre</Etiqueta>
        <input className={campoCls} value={nombre} maxLength={120} placeholder="Ej. Alquiler, internet, sueldos" onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} />
        {gasto && <div className="mt-1 text-xs text-white/50">Actualizalo cuando cambie el valor del mes.</div>}
      </div>
      <div>
        <Etiqueta>Frecuencia</Etiqueta>
        <select className={campoCls} value={frecuencia} onChange={(e) => setFrecuencia(e.target.value as FrecuenciaGasto)}>
          {FRECUENCIAS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Etiqueta>Próximo vencimiento</Etiqueta>
        <input className={campoCls} type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </div>
    </VentanaClippr>
  );
}

export function PagarGastoFijoDialog({ businessId: _b, userName, gasto, calculo, caja, onClose, onListo }: Base & { gasto: GastoFijoDef; calculo: FinanzasCalculo; caja: { efectivo: number; banco: number } }) {
  const [importe, setImporte] = React.useState(String(gasto.amount));
  const [medio, setMedio] = React.useState<"efectivo" | "transferencia">("transferencia");
  const [origen, setOrigen] = React.useState<"caja" | "fondos">("fondos");
  const [nota, setNota] = React.useState("");
  const { guardando, ejecutar } = useGuardar();
  const monto = aNumero(importe);
  const disponible = origen === "fondos" ? (medio === "efectivo" ? calculo.efectivo : calculo.banco) : medio === "efectivo" ? caja.efectivo : caja.banco;

  async function confirmar() {
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (monto > disponible) return toast.error(`No hay tanto disponible en ${origen === "fondos" ? "los fondos del negocio" : "la caja del día"}.`);
    const ok = await ejecutar(
      () => rpc("finanzas_pagar_gasto_fijo_v1", { p_def: gasto.id, p_amount: monto, p_method: medio, p_origin: origen, p_note: nota.trim() || null, p_user_name: userName }),
      "Pago registrado",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr titulo="Pagar gasto fijo" subtitulo={gasto.name} onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Registrar el pago" />}>
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} />
      </div>
      <div>
        <Etiqueta>Medio de pago</Etiqueta>
        <Opciones<"efectivo" | "transferencia"> valor={medio} onChange={setMedio} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "transferencia", label: "Transferencia" }]} />
      </div>
      <div>
        <Etiqueta>Origen de los fondos</Etiqueta>
        <Opciones<"caja" | "fondos">
          valor={origen}
          onChange={setOrigen}
          opciones={[
            { value: "fondos", label: "Fondos del negocio", detalle: "No toca la caja del día" },
            { value: "caja", label: "Caja del día", detalle: "Se descuenta de la caja" },
          ]}
        />
        <div className="mt-1 text-xs text-white/50">Disponible: {plata(disponible)}</div>
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </div>
      <p className="text-xs text-white/50">En Caja solo aparece como “Gasto del negocio”, sin el nombre del gasto.</p>
    </VentanaClippr>
  );
}

// ── Socios ─────────────────────────────────────────────────────────────────
export function SociosDialog({ businessId, socios, onClose, onListo }: { businessId: string; socios: Socio[]; onClose: () => void; onListo: () => void }) {
  const [filas, setFilas] = React.useState(
    socios.map((s) => ({ id: s.user_id, nombre: s.full_name, rol: s.role, pct: String(s.share_pct || ""), limite: s.monthly_limit ? String(s.monthly_limit) : "", avisar: s.notify_withdrawals })),
  );
  const { guardando, ejecutar } = useGuardar();
  const suma = filas.reduce((s, f) => s + aNumero(f.pct), 0);

  async function confirmar() {
    if (suma > 100) return toast.error("Las participaciones suman más de 100%.");
    const ok = await ejecutar(
      () =>
        sb.from("finance_partners").upsert(
          filas.map((f) => ({
            business_id: businessId,
            user_id: f.id,
            share_pct: aNumero(f.pct),
            monthly_limit: aNumero(f.limite) > 0 ? aNumero(f.limite) : null,
            notify_withdrawals: f.avisar,
            updated_at: new Date().toISOString(),
          })),
          { onConflict: "business_id,user_id" },
        ),
      "Participaciones guardadas",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr titulo="Propietarios y socios" subtitulo="Participación y límites de retiro" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Guardar" />}>
      {filas.map((f, i) => (
        <div key={f.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
          <div className="mb-2 text-sm font-semibold text-white">
            {f.nombre || "Sin nombre"} <span className="text-xs font-normal text-white/50">· {f.rol === "owner" ? "Propietario" : "Socio"}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-xs text-white/55">Participación %</div>
              <input className={campoCls} inputMode="decimal" value={f.pct} onChange={(e) => setFilas((a) => a.map((x, j) => (j === i ? { ...x, pct: e.target.value.replace(/[^\d.,]/g, "") } : x)))} placeholder="0" />
            </div>
            <div>
              <div className="mb-1 text-xs text-white/55">Límite mensual (opcional)</div>
              <input className={campoCls} inputMode="decimal" value={conPuntos(f.limite)} onChange={(e) => setFilas((a) => a.map((x, j) => (j === i ? { ...x, limite: e.target.value.replace(/\./g, "").replace(/[^\d,]/g, "") } : x)))} placeholder="Sin límite" />
            </div>
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={f.avisar} onChange={(e) => setFilas((a) => a.map((x, j) => (j === i ? { ...x, avisar: e.target.checked } : x)))} />
            Avisar a los demás cuando retira
          </label>
        </div>
      ))}
      <div className={cn("text-sm", suma > 100 ? "text-rose-400" : "text-white/60")}>Suma de participaciones: {suma.toFixed(0)}%</div>
      <p className="text-xs text-white/50">El límite mensual solo frena los retiros de los socios; el propietario puede registrar el retiro igual.</p>
    </VentanaClippr>
  );
}

// ── PIN ────────────────────────────────────────────────────────────────────
export function PinConfigDialog({ businessId, tienePin, onClose, onListo }: { businessId: string; tienePin: boolean; onClose: () => void; onListo: () => void }) {
  const [actual, setActual] = React.useState("");
  const [nuevo, setNuevo] = React.useState("");
  const { guardando, ejecutar } = useGuardar();

  async function guardar(quitar: boolean) {
    const ok = await ejecutar(
      () => rpc("finanzas_set_pin_v1", { p_business: businessId, p_pin: quitar ? null : nuevo, p_current: tienePin ? actual : null }),
      quitar ? "PIN quitado" : "PIN guardado",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo="PIN de Finanzas"
      subtitulo="Protección extra para computadoras compartidas"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {tienePin ? (
            <button type="button" onClick={() => guardar(true)} disabled={guardando} className="text-sm font-semibold text-rose-400">
              Quitar PIN
            </button>
          ) : (
            <span />
          )}
          <Guardar guardando={guardando} onClick={() => guardar(false)} texto="Guardar PIN" disabled={nuevo.length < 4} />
        </div>
      }
    >
      <p className="text-sm text-white/65">Se pide al abrir Finanzas. Es personal: cada propietario o socio tiene el suyo.</p>
      {tienePin && (
        <div>
          <Etiqueta>PIN actual</Etiqueta>
          <input className={campoCls} type="password" inputMode="numeric" maxLength={8} value={actual} onChange={(e) => setActual(e.target.value.replace(/\D/g, ""))} />
        </div>
      )}
      <div>
        <Etiqueta>{tienePin ? "PIN nuevo" : "PIN"} (4 a 8 números)</Etiqueta>
        <input className={campoCls} type="password" inputMode="numeric" maxLength={8} value={nuevo} onChange={(e) => setNuevo(e.target.value.replace(/\D/g, ""))} />
      </div>
    </VentanaClippr>
  );
}

export function PinGate({ businessId, onDesbloqueado, onCancelar }: { businessId: string; onDesbloqueado: () => void; onCancelar: () => void }) {
  const [pin, setPin] = React.useState("");
  const [estado, setEstado] = React.useState<string | null>(null);
  const [probando, setProbando] = React.useState(false);

  async function probar() {
    setProbando(true);
    const { data, error } = await rpc("finanzas_check_pin_v1", { p_business: businessId, p_pin: pin });
    setProbando(false);
    if (error) return toast.error(error.message);
    if (data === "ok" || data === "sin_pin") return onDesbloqueado();
    setEstado(data);
    setPin("");
  }

  return (
    <VentanaClippr titulo="Finanzas" subtitulo="Ingresá tu PIN" onClose={onCancelar} centrada footer={<BotonPrimario onClick={probar} disabled={probando || pin.length < 4}>{probando ? <Loader2 className="size-4 animate-spin" /> : null} Entrar</BotonPrimario>}>
      <input
        className={cn(campoCls, "text-center text-lg tracking-[0.5em]")}
        type="password"
        inputMode="numeric"
        maxLength={8}
        autoFocus
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => e.key === "Enter" && pin.length >= 4 && void probar()}
      />
      {estado === "mal" && <div className="text-center text-sm text-rose-400">PIN incorrecto.</div>}
      {estado === "bloqueado" && <div className="text-center text-sm text-amber-400">Demasiados intentos. Probá de nuevo en 5 minutos.</div>}
    </VentanaClippr>
  );
}

// ── Importar los gastos fijos que ya se cargaron desde Caja ────────────────
const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

type Candidato = { clave: string; nombre: string; monto: number; fecha: string; veces: number; elegido: boolean };

export function ImportarGastosFijosDialog({ businessId, userName, existentes, onClose, onListo }: { businessId: string; userName: string; existentes: GastoFijoDef[]; onClose: () => void; onListo: () => void }) {
  const [lista, setLista] = React.useState<Candidato[] | null>(null);
  const { guardando, ejecutar } = useGuardar();

  React.useEffect(() => {
    const hoy = new Date();
    const desde = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);
    sb.from("expenses").select("name,amount,date").eq("business_id", businessId).eq("type", "fijo").gte("date", desde).order("date", { ascending: false }).then(({ data }: any) => {
      const ya = new Set(existentes.map((d) => normalizar(d.name)));
      const mapa = new Map<string, Candidato>();
      for (const e of (data ?? []) as { name: string; amount: number; date: string }[]) {
        const clave = normalizar(e.name);
        if (!clave || ya.has(clave) || e.name === "Gasto del negocio") continue;
        const prev = mapa.get(clave);
        if (prev) prev.veces += 1;
        else mapa.set(clave, { clave, nombre: e.name.replace(/\s*\d{4,}\s*$/, "").trim() || e.name, monto: Number(e.amount), fecha: e.date, veces: 1, elegido: true });
      }
      setLista(Array.from(mapa.values()));
    });
  }, [businessId, existentes]);

  async function importar() {
    const elegidos = (lista ?? []).filter((c) => c.elegido);
    if (!elegidos.length) return toast.error("Elegí al menos un gasto.");
    const filas = elegidos.map((c) => {
      // Próximo vencimiento: un mes después del último pago. Si ya pasó, queda vencido (hasta pagarlo).
      const d = new Date(`${c.fecha}T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      const vence = d.toISOString().slice(0, 10);
      return { business_id: businessId, name: c.nombre, amount: c.monto, frequency: "mensual", next_due: vence, created_by: userName };
    });
    const ok = await ejecutar(() => sb.from("fixed_expense_defs").insert(filas), `${filas.length} gastos fijos importados`);
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo="Importar gastos fijos"
      subtitulo="Los que ya cargaste como Fijo en Caja"
      onClose={onClose}
      footer={<Guardar guardando={guardando} onClick={importar} texto="Importar" disabled={!lista?.some((c) => c.elegido)} />}
    >
      {lista === null ? (
        <div className="grid place-items-center py-8"><Loader2 className="size-5 animate-spin text-white/60" /></div>
      ) : lista.length === 0 ? (
        <p className="text-sm text-white/65">No hay gastos fijos nuevos para importar.</p>
      ) : (
        <>
          <p className="text-xs text-white/55">Se toma el último importe de cada uno, como gasto mensual. Destildá los que no se repiten cada mes (después podés cambiar importe y frecuencia).</p>
          <div className="space-y-2">
            {lista.map((c, i) => (
              <label key={c.clave} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <input type="checkbox" checked={c.elegido} onChange={(e) => setLista((l) => l!.map((x, j) => (j === i ? { ...x, elegido: e.target.checked } : x)))} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">{c.nombre}</span>
                  <span className="block text-xs text-white/50">{c.veces} {c.veces === 1 ? "vez" : "veces"} · último {c.fecha.split("-").reverse().join("/")}</span>
                </span>
                <span className="text-sm font-bold tabular-nums text-white">{plata(c.monto)}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </VentanaClippr>
  );
}
