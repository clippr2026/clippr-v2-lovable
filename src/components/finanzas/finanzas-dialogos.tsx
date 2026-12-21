import { pedirAutorizacionFondos } from "@/lib/autorizaciones";
import { BUCKET_COMPROBANTES_FINANZAS, comprimirFotoChica } from "@/lib/comprobante";
import { OrigenDinero, PREGUNTA_ORIGEN } from "@/components/cash-register/origen-caja";
import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Camera, Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { cajaDateKeyBA } from "@/lib/caja-cierre";
import { RESERVA_MESES_DEFECTO, RESERVA_RECOMENDADA, simularRetiro, textoMeses, FRECUENCIAS, type FinanzasCalculo, type FrecuenciaGasto, type GastoFijoDef } from "@/lib/finanzas";
import type { Socio } from "@/hooks/use-finanzas";
import { BotonPrimario, avisarRetiro, campoCls, campoFechaCls, conPuntos, Etiqueta, FilaDato, Importe, Opciones, aNumero, plata } from "./finanzas-ui";
import { cn } from "@/lib/utils";

const sb = supabase as any;
const rpc = (name: string, args: Record<string, unknown>) => sb.rpc(name, args);

type Base = { businessId: string; branchId?: string | null; userName: string; onClose: () => void; onListo: () => void };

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
export function ConfigInicialDialog({ businessId, branchId = null, userName, onClose, onListo }: Base) {
  const [fecha, setFecha] = React.useState(cajaDateKeyBA());
  const [efectivo, setEfectivo] = React.useState("");
  const [banco, setBanco] = React.useState("");
  const { guardando, ejecutar } = useGuardar();

  async function confirmar() {
    const ok = await ejecutar(async () => {
      const ins = await sb.from("finance_settings").insert({ business_id: businessId, branch_id: branchId, start_date: fecha, reserve_target_months: RESERVA_MESES_DEFECTO });
      if (ins.error) return ins;
      for (const [cuenta, valor] of [["efectivo", aNumero(efectivo)], ["banco", aNumero(banco)]] as const) {
        if (valor > 0) {
          const r = await rpc("finanzas_registrar_movimiento_v1", {
            p_business: businessId, p_kind: "saldo_inicial", p_account: cuenta, p_to_account: null, p_amount: valor, p_note: null, p_user_name: userName, p_branch: branchId,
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
        <input className={campoFechaCls} type="date" value={fecha} max={cajaDateKeyBA()} onChange={(e) => setFecha(e.target.value)} />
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
export function MovimientoFondosDialog({ businessId, branchId = null, userName, calculo, inicial = "aporte", onClose, onListo }: Base & { calculo: FinanzasCalculo; inicial?: ModoMov }) {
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
    // El ajuste cambia un saldo sin un movimiento real: siempre queda el motivo.
    if (modo === "ajuste" && !nota.trim()) return toast.error("Escribí el motivo del ajuste.");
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
          p_branch: branchId,
        }),
      modo === "aporte" ? "Aporte registrado" : modo === "ajuste" ? "Saldo ajustado" : "Movimiento registrado",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo="Gestionar fondos"
      onClose={onClose}
      footer={<Guardar guardando={guardando} onClick={confirmar} texto={modo === "aporte" ? "Registrar aporte" : modo === "ajuste" ? "Registrar ajuste" : "Registrar movimiento"} />}
    >
      <Opciones<ModoMov>
        valor={modo}
        onChange={setModo}
        opciones={[
          { value: "aporte", label: "Aportar" },
          { value: "ajuste", label: "Ajustar" },
          { value: "traspaso", label: "Mover" },
        ]}
      />
      <p className="text-xs text-white/55">
        {modo === "aporte" && "Agregá dinero personal al negocio. No cuenta como ingreso por ventas. Los fondos totales aumentan."}
        {modo === "ajuste" && "Corregí un saldo incorrecto para que coincida con el real. Los fondos totales aumentan o disminuyen."}
        {modo === "traspaso" && "Pasá dinero entre efectivo y banco, por ejemplo al depositar efectivo. Los fondos totales no cambian."}
      </p>
      <div>
        <Etiqueta>{modo === "aporte" ? "¿Dónde ingresa el dinero?" : modo === "ajuste" ? "¿Qué saldo corregís?" : "¿De dónde sale el dinero?"}</Etiqueta>
        <Opciones<"efectivo" | "banco"> valor={cuenta} onChange={setCuenta} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "banco", label: "Banco" }]} />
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
          <Etiqueta>{modo === "aporte" ? "Importe del aporte" : `Importe a mover (pasa a ${hacia === "efectivo" ? "efectivo" : "banco"})`}</Etiqueta>
          <Importe value={importe} onChange={setImporte} />
        </div>
      )}
      <div>
        <Etiqueta>{modo === "ajuste" ? "Motivo del ajuste" : "Nota (opcional)"}</Etiqueta>
        <input
          className={campoCls}
          value={nota}
          maxLength={500}
          placeholder={modo === "ajuste" ? "Por qué cambia el saldo" : "Escribí acá"}
          onChange={(e) => setNota(e.target.value)}
        />
      </div>
    </VentanaClippr>
  );
}

// ── Reserva ────────────────────────────────────────────────────────────────
export function ReservaDialog({ businessId, branchId = null, calculo, meses, onClose, onListo }: Base & { calculo: FinanzasCalculo; meses: number; reservaActual?: number }) {
  const [objetivo, setObjetivo] = React.useState(String(meses));
  const { guardando, ejecutar } = useGuardar();

  async function confirmar() {
    const m = Math.round(aNumero(objetivo));
    if (m < 1 || m > 12) return toast.error("La reserva va de 1 a 12 meses.");
    const ok = await ejecutar(
      async () => sb.from("finance_settings").update({ reserve_target_months: m, updated_at: new Date().toISOString() }).eq("business_id", businessId).eq("branch_id", branchId as string),
      "Objetivo actualizado",
    );
    if (ok) onListo();
  }

  return (
    <VentanaClippr titulo="Objetivo de reserva" subtitulo="Es una guía, no te impide retirar" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Guardar" />}>
      <p className="text-sm text-white/65">
        Elegí cuántos meses de gastos fijos querés dejar guardados. Se tienen en cuenta para calcular cuánto podés retirar.
      </p>
      <div>
        <Etiqueta>Meses de gastos fijos</Etiqueta>
        <input className={campoCls} type="number" min={1} max={12} value={objetivo} onChange={(e) => setObjetivo(e.target.value)} />
        <div className="mt-1 text-xs text-white/50">Recomendamos entre {RESERVA_RECOMENDADA.desde} y {RESERVA_RECOMENDADA.hasta} meses</div>
      </div>
    </VentanaClippr>
  );
}

// ── Retirar dinero ─────────────────────────────────────────────────────────
export function RetirarDialog({
  businessId, branchId = null, userName, userId, esPropietario, socios, calculo, caja, onClose, onListo,
}: Base & { userId: string; esPropietario: boolean; socios: Socio[]; calculo: FinanzasCalculo; caja: { efectivo: number; banco: number } }) {
  // `socios` ya viene filtrado por sucursal (useFinanzas → sociosQueRetiran), cargado antes de abrir la ventana.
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

  async function confirmar() {
    // En iPhone un teclado que queda abierto deja la pantalla desplazada y el botón sin responder: se suelta el foco primero.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const quien = elegibles.some((e) => e.user_id === socio) ? socio : (elegibles.find((e) => e.user_id === userId)?.user_id ?? elegibles[0]?.user_id ?? "");
    if (!quien) return toast.error("Elegí quién retira.");
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (excede) return toast.error(`No hay tanto disponible en ${origen === "fondos" ? "los fondos acumulados" : "la caja del día"}.`);
    if (origen === "fondos" && !(await pedirAutorizacionFondos({ businessId, concepto: "Retiro de socio", importe: monto, branchId }))) return;
    let nuevoId: unknown = null;
    const ok = await ejecutar(async () => {
      const r = await rpc("finanzas_retirar_v1", { p_business: businessId, p_partner: quien, p_amount: monto, p_method: medio, p_origin: origen, p_note: nota.trim() || null, p_user_name: userName, p_branch: branchId });
      nuevoId = r.data;
      return r;
    }, "Retiro registrado");
    if (ok) {
      void avisarRetiro(nuevoId);
      onListo();
    }
  }

  return (
    <VentanaClippr titulo="Retirar dinero" subtitulo="Retiro personal · No es un gasto del negocio" onClose={onClose} footer={<Guardar guardando={guardando} onClick={confirmar} texto="Confirmar retiro" disabled={!(monto > 0)} />}>
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
        <div className="text-[13px] text-white/60">Retiro recomendado</div>
        <div className={cn("text-2xl font-extrabold tabular-nums", !calculo.faltanGastosFijos && calculo.disponibleRetirar > 0 ? "text-emerald-300" : "text-white")}>
          {calculo.faltanGastosFijos ? "Sin datos suficientes" : plata(calculo.disponibleRetirar)}
        </div>
      </div>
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
        <Etiqueta>¿Cuánto querés retirar?</Etiqueta>
        <Importe value={importe} onChange={setImporte} autoFocus />
      </div>
      <div>
        <Etiqueta>Medio de retiro</Etiqueta>
        <Opciones<"efectivo" | "transferencia"> valor={medio} onChange={setMedio} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "transferencia", label: "Transferencia" }]} />
      </div>
      <div>
        <Etiqueta>{PREGUNTA_ORIGEN}</Etiqueta>
        <OrigenDinero titulo={null} fondos={origen === "fondos"} onChange={(f) => setOrigen(f ? "fondos" : "caja")} />
        <div className="mt-1 text-xs text-white/50">
          {origen === "fondos"
            ? `Saldo registrado ${medio === "efectivo" ? "en efectivo" : "en cuentas bancarias"}: `
            : `Disponible en la caja del día (${medio === "efectivo" ? "efectivo" : "transferencias"}): `}
          {plata(disponible)}
        </div>
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} placeholder="Motivo del retiro" onChange={(e) => setNota(e.target.value)} />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
        <div className="pb-1 text-[15px] font-bold text-white">Después del retiro</div>
        <FilaDato etiqueta="Fondos restantes" valor={plata(sim.totalDespues)} fuerte tono={sim.totalDespues < 0 ? "neg" : undefined} />
        <FilaDato etiqueta="Reserva restante" valor={plata(sim.reservaDespues)} />
        {sim.mesesReservaDespues != null && <FilaDato etiqueta="Cobertura" valor={textoMeses(sim.mesesReservaDespues)} />}
      </div>

      {monto > 0 && excede && (
        <Aviso tono="alerta">No podés retirar más de lo disponible en el origen elegido ({plata(disponible)}).</Aviso>
      )}
      {monto > 0 && !excede && sim.superaDisponible && (
        <Aviso tono="aviso" titulo="Superás el retiro recomendado">
          {sim.dejaSinObligaciones
            ? "Después del retiro no alcanzarían los fondos para cubrir tus pagos pendientes."
            : "Este retiro reduce los fondos destinados a tu reserva."}
        </Aviso>
      )}
    </VentanaClippr>
  );
}

export function Aviso({ tono, titulo, children }: { tono: "aviso" | "alerta"; titulo?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[13px] leading-snug", tono === "alerta" ? "bg-rose-500/12 text-rose-300" : "bg-amber-400/12 text-amber-300")}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        {titulo ? <span className="block text-[14px] font-bold">{titulo}</span> : null}
        {children}
      </span>
    </div>
  );
}

// ── Gastos fijos ───────────────────────────────────────────────────────────
export function GastoFijoDialog({ businessId, branchId = null, userName, gasto, onClose, onListo }: Base & { gasto: GastoFijoDef | null }) {
  // Recurrente: se repite (gastos fijos de Finanzas; el importe se actualiza en cada vencimiento).
  // Puntual: por única vez; queda en «Gastos a pagar» (Caja) hasta que se pague. Ninguno descuenta de los fondos al
  // anotarlo, y solo los recurrentes cuentan para el objetivo mensual de la reserva.
  const [tipo, setTipo] = React.useState<"recurrente" | "puntual">("recurrente");
  const [nombre, setNombre] = React.useState(gasto?.name ?? "");
  const [importe, setImporte] = React.useState(gasto ? String(gasto.amount) : "");
  const [frecuencia, setFrecuencia] = React.useState<FrecuenciaGasto>(gasto?.frequency ?? "mensual");
  const [vence, setVence] = React.useState(gasto?.next_due ?? cajaDateKeyBA());
  const [nota, setNota] = React.useState(gasto?.note ?? "");
  const { guardando, ejecutar } = useGuardar();
  const puntual = !gasto && tipo === "puntual";

  async function confirmar() {
    if (!nombre.trim()) return toast.error("Escribí el concepto del gasto.");
    if (!(aNumero(importe) > 0)) return toast.error("Ingresá el importe.");
    if (!vence) return toast.error("Elegí la fecha de vencimiento.");
    if (puntual) {
      const ok = await ejecutar(
        () =>
          sb.from("payable_expenses").insert({
            business_id: businessId,
            branch_id: branchId,
            name: nombre.trim(),
            amount: aNumero(importe),
            kind: "ocasional",
            due_date: vence,
            note: nota.trim() || null,
            created_by: userName,
          }),
        "Gasto puntual agregado. Queda pendiente hasta que lo pagues.",
      );
      if (ok) onListo();
      return;
    }
    const fila = { name: nombre.trim(), amount: aNumero(importe), frequency: frecuencia, next_due: vence, note: nota.trim() || null };
    const ok = await ejecutar(
      () => (gasto ? sb.from("fixed_expense_defs").update(fila).eq("id", gasto.id) : sb.from("fixed_expense_defs").insert({ ...fila, business_id: businessId, branch_id: branchId, created_by: userName })),
      gasto ? "Gasto recurrente actualizado" : "Gasto recurrente agregado",
    );
    if (ok) onListo();
  }

  async function darDeBaja() {
    if (!gasto) return;
    const ok = await ejecutar(() => sb.from("fixed_expense_defs").update({ active: false }).eq("id", gasto.id), "Gasto recurrente dado de baja");
    if (ok) onListo();
  }

  return (
    <VentanaClippr
      titulo={gasto ? "Editar gasto recurrente" : "Agregar gasto"}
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
          <Guardar guardando={guardando} onClick={confirmar} texto="Guardar gasto" />
        </div>
      }
    >
      {!gasto && (
        <div>
          <Etiqueta>Tipo de gasto</Etiqueta>
          <Opciones<"recurrente" | "puntual">
            valor={tipo}
            onChange={setTipo}
            opciones={[
              { value: "recurrente", label: "Recurrente", detalle: "Se repite periódicamente" },
              { value: "puntual", label: "Puntual", detalle: "Por única vez" },
            ]}
          />
        </div>
      )}
      <div>
        <Etiqueta>Concepto</Etiqueta>
        <input
          className={campoCls}
          value={nombre}
          maxLength={120}
          placeholder={puntual ? "Ej. Reparación del aire acondicionado" : "Ej. Alquiler, internet, luz"}
          onChange={(e) => setNombre(e.target.value)}
        />
      </div>
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} />
        {!puntual && <div className="mt-1 text-xs text-white/50">Si cambia cada mes (como la luz), actualizalo en cada vencimiento.</div>}
      </div>
      {!puntual && (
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
      )}
      <div>
        <Etiqueta>{gasto ? "Próximo vencimiento" : "Fecha de vencimiento"}</Etiqueta>
        <input className={campoFechaCls} type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} placeholder="Agregar aclaración" onChange={(e) => setNota(e.target.value)} />
      </div>
      <p className="text-xs text-white/50">
        {puntual
          ? "Se registra como pendiente hasta que confirmes su pago en Caja → Gastos a pagar."
          : "Se registra como pendiente en cada vencimiento hasta que confirmes su pago."}
      </p>
    </VentanaClippr>
  );
}

export function PagarGastoFijoDialog({ businessId, userName, gasto, calculo, caja, onClose, onListo }: Base & { gasto: GastoFijoDef; calculo: FinanzasCalculo; caja: { efectivo: number; banco: number } }) {
  const [importe, setImporte] = React.useState(String(gasto.amount));
  const [medio, setMedio] = React.useState<"efectivo" | "transferencia">("transferencia");
  const [origen, setOrigen] = React.useState<"caja" | "fondos">("fondos");
  const [nota, setNota] = React.useState("");
  // Comprobante opcional: se comprime al elegirlo (foto chica) y se sube después de registrar el pago.
  const [foto, setFoto] = React.useState<{ blob: Blob; url: string } | null>(null);
  const [subiendo, setSubiendo] = React.useState(false);
  React.useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.url); }, [foto]);
  const { guardando, ejecutar } = useGuardar();

  async function elegirFoto(file: File | undefined) {
    if (!file) return;
    try {
      const blob = await comprimirFotoChica(file);
      setFoto({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const monto = aNumero(importe);
  const disponible = origen === "fondos" ? (medio === "efectivo" ? calculo.efectivo : calculo.banco) : medio === "efectivo" ? caja.efectivo : caja.banco;

  async function confirmar() {
    if (!(monto > 0)) return toast.error("Ingresá el importe.");
    if (monto > disponible) return toast.error(`No hay tanto disponible en ${origen === "fondos" ? "los fondos acumulados" : "la caja del día"}.`);
    if (origen === "fondos" && !(await pedirAutorizacionFondos({ businessId, concepto: `Gasto fijo: ${gasto.name ?? ""}`, importe: monto }))) return;
    let pagoId: string | null = null;
    const ok = await ejecutar(
      () =>
        rpc("finanzas_pagar_gasto_fijo_v1", { p_def: gasto.id, p_amount: monto, p_method: medio, p_origin: origen, p_note: nota.trim() || null, p_user_name: userName }).then(
          (r: { data: string | null; error: { message: string } | null }) => {
            pagoId = r.data;
            return r;
          },
        ),
      "Pago registrado",
    );
    if (!ok) return;
    if (foto && pagoId) {
      // El pago ya quedó registrado; si el comprobante falla, se avisa sin deshacer el pago.
      setSubiendo(true);
      const path = `${businessId}/${pagoId}.jpg`;
      const subida = await sb.storage.from(BUCKET_COMPROBANTES_FINANZAS).upload(path, foto.blob, { contentType: "image/jpeg", upsert: true });
      const union = subida.error ? subida : await rpc("finanzas_comprobante_gasto_fijo_v1", { p_pago: pagoId, p_path: path });
      setSubiendo(false);
      if (union.error) toast.error("El pago quedó registrado, pero no se pudo guardar el comprobante.");
    }
    onListo();
  }

  return (
    <VentanaClippr titulo="Pagar gasto fijo" subtitulo={gasto.name} onClose={onClose} footer={<Guardar guardando={guardando || subiendo} onClick={confirmar} texto="Registrar el pago" />}>
      <div>
        <Etiqueta>Importe</Etiqueta>
        <Importe value={importe} onChange={setImporte} />
      </div>
      <div>
        <Etiqueta>Medio de pago</Etiqueta>
        <Opciones<"efectivo" | "transferencia"> valor={medio} onChange={setMedio} opciones={[{ value: "efectivo", label: "Efectivo" }, { value: "transferencia", label: "Transferencia" }]} />
      </div>
      <div>
        <Etiqueta>{PREGUNTA_ORIGEN}</Etiqueta>
        <OrigenDinero titulo={null} fondos={origen === "fondos"} onChange={(f) => setOrigen(f ? "fondos" : "caja")} />
        <div className="mt-1 text-xs text-white/50">Disponible: {plata(disponible)}</div>
      </div>
      <div>
        <Etiqueta>Nota (opcional)</Etiqueta>
        <input className={campoCls} value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </div>
      <div>
        <Etiqueta>Comprobante (opcional)</Etiqueta>
        {foto ? (
          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2">
            <img src={foto.url} alt="Comprobante" className="size-14 rounded-lg object-cover" />
            <div className="min-w-0 flex-1 text-xs text-white/60">Foto lista · {Math.max(1, Math.round(foto.blob.size / 1024))} KB</div>
            <button type="button" onClick={() => setFoto(null)} className="px-2 text-sm font-semibold text-rose-400">Quitar</button>
          </div>
        ) : (
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 px-3 py-3 text-sm font-semibold text-white/70">
            <Camera className="size-4" /> Agregar foto del comprobante
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { void elegirFoto(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
      </div>
      <p className="text-xs text-white/50">{origen === "caja" ? "En Caja solo aparece como “Gasto del negocio”, sin el nombre del gasto." : "Queda solo en Finanzas: no aparece en Caja."}</p>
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
