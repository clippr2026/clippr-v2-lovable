import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck, Clock, Receipt, Store, TriangleAlert, Upload } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { MisSolicitudesReembolso } from "@/components/settings/solicitud-reembolso";
import { ResumenSucursales } from "@/components/suscripcion/resumen-sucursales";
import { SelectorPlanes } from "@/components/suscripcion/selector-planes";
import { VentanaSuscripcion } from "@/components/suscripcion/ventana";
import { nombreCortoSucursal } from "@/lib/sucursales";
import { PLANES, enviarComprobante, miSuscripcion, miSuscripcionPago, textoError, urlComprobante, type EstadoSus, type PagoHistorial, type PagoNegocio, type Suscripcion } from "@/lib/suscripcion-admin";
import { pesos } from "@/lib/suscripcion";

const FECHA = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" });
const FECHA_ISO = (iso: string) => FECHA.format(new Date(`${iso.slice(0, 10)}T12:00:00`));

type Ventana = "pagos" | "activar" | "planes";

const BOTON = "h-12 w-full rounded-full pr-guardar text-base font-semibold disabled:opacity-50";
const BOTON_SUAVE = "h-12 w-full rounded-full border border-violet-400/45 text-base font-semibold text-white";

/**
 * Mi suscripción (solo el propietario). Estado, importes y vencimientos los calcula el servidor (mi_suscripcion_v1) según
 * el plan de cada sucursal, las condiciones del negocio y los cobros registrados. Acá solo se muestran.
 */
export function MiSuscripcionSection() {
  const { businessId } = useAuth();
  const [ventana, setVentana] = React.useState<Ventana | null>(null);
  const [sus, setSus] = React.useState<Suscripcion | null>(null);
  const [fallo, setFallo] = React.useState(false);
  const [pagoInfo, setPagoInfo] = React.useState<PagoNegocio | null>(null);
  const cargar = React.useCallback(() => {
    if (!businessId) return () => {};
    let vigente = true;
    setFallo(false);
    miSuscripcion(businessId).then((d) => { if (vigente) { setSus(d); setFallo(!d); } }).catch(() => { if (vigente) setFallo(true); });
    miSuscripcionPago(businessId).then((d) => { if (vigente) setPagoInfo(d); }).catch(() => {});
    return () => { vigente = false; };
  }, [businessId]);
  React.useEffect(() => cargar(), [cargar]);
  // El cartel de arriba («Renovar suscripción») pide abrir directamente la ventana de pago.
  React.useEffect(() => {
    const abrir = () => {
      try { sessionStorage.removeItem("clippr:abrir-pago"); } catch { /* sin almacenamiento */ }
      setVentana("activar");
    };
    let pedido = false;
    try { pedido = sessionStorage.getItem("clippr:abrir-pago") === "1"; } catch { /* sin almacenamiento */ }
    if (pedido) abrir();
    window.addEventListener("clippr:abrir-pago", abrir);
    return () => window.removeEventListener("clippr:abrir-pago", abrir);
  }, []);
  const pagos = pagoInfo?.pagos ?? [];

  return (
    <div className="space-y-3 pb-24">
      <div className="hidden lg:block">
        <h2 className="font-display text-xl font-semibold">Mi suscripción</h2>
      </div>

      {sus ? (
        <EstadoActual sus={sus} enRevision={Boolean(pagoInfo?.aviso)} onActivar={() => setVentana("activar")} onPlanes={() => setVentana("planes")} />
      ) : fallo ? (
        <div className="cj-tarjeta space-y-3 rounded-2xl px-4 py-4">
          <p className="text-base text-white/80">No se pudo cargar tu suscripción.</p>
          <button type="button" onClick={() => cargar()} className={BOTON_SUAVE}>Reintentar</button>
        </div>
      ) : (
        <div className="cj-tarjeta rounded-2xl px-4 py-4 text-sm text-white/55">Cargando…</div>
      )}

      {/* Bonificada y sin pagos: no hay nada para mostrar en el historial. */}
      {sus && (sus.estado !== "sin_cargo" || pagos.length > 0) ? (
        <button type="button" data-libre onClick={() => setVentana("pagos")} className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left">
          <Receipt className="h-5 w-5 shrink-0 text-violet-300" />
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold leading-tight text-white">Historial de pagos</span>
            <span className="block truncate text-sm text-white/60">{pagos.length ? `Último: ${pesos(pagos[0].monto)} · ${FECHA_ISO(pagos[0].fecha)}` : "Todavía no hay pagos"}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-white/45" />
        </button>
      ) : null}

      {ventana === "activar" && businessId && sus ? <PagarPorTransferencia negocio={businessId} sus={sus} onCerrar={() => { setVentana(null); cargar(); }} /> : null}

      {ventana === "pagos" ? (
        <VentanaSuscripcion titulo="Historial de pagos" onCerrar={() => setVentana(null)}>
          {pagos.length ? (
            <div className="cj-tarjeta rounded-2xl px-3.5">
              {pagos.map((p) => <FilaPago key={p.id} p={p} />)}
            </div>
          ) : (
            <p className="text-base text-white/70">Cuando pagues tu suscripción, acá vas a ver cada pago con su estado y su comprobante.</p>
          )}
          {businessId ? <MisSolicitudesReembolso negocio={businessId} version={0} /> : null}
          <Link to="/reembolsos" className="block text-sm font-semibold text-violet-300">Política de reembolsos y cancelaciones</Link>
        </VentanaSuscripcion>
      ) : null}

      {ventana === "planes" && sus && businessId ? (
        <SelectorPlanes negocio={businessId} sus={sus} onCerrar={() => setVentana(null)} onGuardado={(s) => { setSus(s); setVentana(null); }} />
      ) : null}
    </div>
  );
}

const ESTADO_PAGO: Record<PagoHistorial["estado"], { texto: string; color: string }> = {
  aprobado: { texto: "Aprobado", color: "text-emerald-300" },
  en_revision: { texto: "En revisión", color: "text-amber-300" },
  rechazado: { texto: "Rechazado", color: "text-rose-300" },
  anulado: { texto: "Anulado", color: "text-white/50" },
};

/** Un pago del historial: estado, período cubierto, motivo y comprobante (link temporal, solo el negocio dueño o Clippr). */
function FilaPago({ p }: { p: PagoHistorial }) {
  const [abriendo, setAbriendo] = React.useState(false);
  const e = ESTADO_PAGO[p.estado];
  const ver = async () => {
    if (!p.comprobante) return;
    setAbriendo(true);
    try { window.open(await urlComprobante(p.comprobante), "_blank", "noopener"); } catch { /* sin acceso */ } finally { setAbriendo(false); }
  };
  return (
    <div className="border-t border-white/10 py-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-base font-semibold tabular-nums text-white">{new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(p.monto)}</span>
        <span className={`text-sm font-semibold ${e.color}`}>{e.texto}</span>
      </div>
      <div className="text-sm text-white/60">
        {FECHA_ISO(p.fecha)} · {p.medio === "transferencia" ? "Transferencia" : p.medio === "efectivo" ? "Efectivo" : "Otro medio"}
        {p.desde && p.hasta ? ` · cubre del ${FECHA_ISO(p.desde)} al ${FECHA_ISO(p.hasta)}` : ""}
      </div>
      {p.motivo && (p.estado === "rechazado" || p.estado === "anulado") ? <div className="text-sm text-rose-200/90">Motivo: {p.motivo}</div> : null}
      {p.comprobante ? (
        <button type="button" disabled={abriendo} onClick={() => void ver()} className="mt-1 text-sm font-semibold text-violet-300 disabled:opacity-50">
          {abriendo ? "Abriendo…" : "Ver comprobante"}
        </button>
      ) : null}
    </div>
  );
}

const ESTADO: Record<EstadoSus, { texto: string; tono: "bien" | "aviso" | "mal" }> = {
  sin_cargo: { texto: "Activa", tono: "bien" },
  activa: { texto: "Activa", tono: "bien" },
  prueba: { texto: "Prueba gratuita", tono: "bien" },
  gracia: { texto: "Vencida", tono: "aviso" },
  solo_lectura: { texto: "Servicio suspendido", tono: "mal" },
  suspendida: { texto: "Suspendida", tono: "mal" },
};
const TONO = { bien: "bg-emerald-400/15 text-emerald-300", aviso: "bg-amber-400/15 text-amber-300", mal: "bg-rose-400/15 text-rose-300" };

/** Estado, importe mensual y plan de cada sucursal. Igual para todo negocio. */
function EstadoActual({ sus, enRevision, onActivar, onPlanes }: { sus: Suscripcion; enRevision: boolean; onActivar: () => void; onPlanes: () => void }) {
  const bonificada = sus.estado === "sin_cargo";
  const restantes = sus.dias_restantes + 1;
  const estado = ESTADO[sus.estado];
  const Icono = estado.tono === "bien" ? CircleCheck : TriangleAlert;
  const hayDescuento = !bonificada && sus.descuento > 0;
  const beneficio = bonificada ? "100% bonificada" : hayDescuento && sus.descuento_pct ? `${sus.descuento_pct}% de descuento` : sus.estado === "prueba" ? `${restantes} ${restantes === 1 ? "día restante" : "días restantes"}` : null;
  const fecha = {
    sin_cargo: sus.bonificada_hasta ? `Bonificada hasta el ${FECHA_ISO(sus.bonificada_hasta)}. Después pagás ${pesos(sus.monto_mensual)} por mes.` : "Bonificación sin fecha de vencimiento.",
    prueba: `Tu prueba termina el ${FECHA_ISO(sus.vence)}. Hasta entonces no pagás nada y no hay cobros automáticos.`,
    activa: `Próximo vencimiento: ${FECHA_ISO(sus.vence)}.`,
    gracia: `Venció el ${FECHA_ISO(sus.vence)}. Podés seguir usando Clippr hasta el ${FECHA_ISO(sus.gracia_hasta)}.`,
    solo_lectura: `Venció el ${FECHA_ISO(sus.vence)}. Al aprobarse tu pago se habilita de nuevo.`,
    suspendida: "Escribinos por Clippi para reactivarla.",
  }[sus.estado];
  const pagar = sus.estado === "prueba" || sus.estado === "gracia" || sus.estado === "solo_lectura";
  return (
    <div className="cj-tarjeta rounded-2xl px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${TONO[estado.tono]}`}>
          <Icono className="h-4 w-4" /> {estado.texto}
        </span>
        {beneficio ? <span className={`rounded-full px-3 py-1 text-sm font-semibold ${TONO.bien}`}>{beneficio}</span> : null}
      </div>
      <div className="mt-3 text-sm text-white/60">{sus.estado === "prueba" ? "Total mensual al terminar la prueba" : "Total mensual"}</div>
      <div className="flex items-baseline gap-2.5">
        <span className={`font-display text-4xl font-bold tabular-nums ${bonificada ? "text-emerald-300" : "text-white"}`}>{pesos(bonificada ? 0 : sus.monto_mensual)}</span>
        {bonificada || hayDescuento ? <span className="text-lg tabular-nums text-white/50 line-through">{pesos(bonificada ? sus.monto_mensual : sus.bruto)}</span> : null}
      </div>
      <p className="mt-1 text-sm text-white/60">{fecha}</p>
      {hayDescuento && sus.descuento_hasta ? <p className="text-sm text-white/60">Descuento hasta el {FECHA_ISO(sus.descuento_hasta)}.</p> : null}
      {enRevision ? <p className="mt-1 text-sm font-semibold text-amber-300">Tu pago está en revisión.</p> : null}

      <div className="mt-3">
        {sus.detalle.map((d, i) => (
          <div key={d.id ?? `r${i}`} className="flex items-center gap-3 border-t border-white/10 py-3">
            <Store className="h-5 w-5 shrink-0 text-violet-300" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold leading-tight text-white">{nombreCortoSucursal(d.nombre)}</div>
              <div className="text-sm text-white/60">
                Plan {PLANES[d.plan]} · {d.reservado ? "para tu próxima sucursal" : `${d.integrantes} ${d.integrantes === 1 ? "integrante" : "integrantes"}`}
              </div>
              {d.excede ? <div className="text-sm text-amber-300">Tiene más integrantes de los que permite su plan</div> : null}
              {d.nueva && !bonificada ? <div className="text-sm text-emerald-300">Nueva: sin cargo hasta el {FECHA_ISO(sus.vence)}</div> : null}
            </div>
            <div className="shrink-0 text-right text-base font-semibold tabular-nums text-white">{pesos(d.precio)}</div>
          </div>
        ))}
      </div>

      {sus.estado !== "suspendida" ? (
        <div className="space-y-2 border-t border-white/10 pt-4">
          {pagar ? (
            <button type="button" data-libre onClick={onActivar} className={BOTON}>{sus.estado === "prueba" ? "Activar suscripción" : "Renovar suscripción"}</button>
          ) : null}
          <button type="button" onClick={onPlanes} className={pagar ? BOTON_SUAVE : BOTON}>Cambiar planes</button>
          {sus.estado === "activa" ? (
            <button type="button" data-libre onClick={onActivar} className={BOTON_SUAVE}>Pagar por adelantado</button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Pagar por transferencia: datos de Clippr para copiar, importe y aviso «Ya transferí» (Clippr lo confirma y acredita). */
function PagarPorTransferencia({ negocio, sus, onCerrar }: { negocio: string; sus: Suscripcion; onCerrar: () => void }) {
  const [pago, setPago] = React.useState<PagoNegocio | null>(null);
  const [referencia, setReferencia] = React.useState("");
  const [archivo, setArchivo] = React.useState<File | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copiado, setCopiado] = React.useState<string | null>(null);
  const cargar = React.useCallback(() => {
    miSuscripcionPago(negocio).then(setPago).catch((e) => setError(textoError(e)));
  }, [negocio]);
  React.useEffect(cargar, [cargar]);
  const t = pago?.transferencia;
  const copiar = (valor: string) => {
    void navigator.clipboard?.writeText(valor).then(() => {
      setCopiado(valor);
      window.setTimeout(() => setCopiado(null), 1500);
    });
  };
  const enviar = async () => {
    if (!archivo) return;
    setEnviando(true);
    setError(null);
    try {
      await enviarComprobante({ negocio, archivo, referencia });
      cargar();
    } catch (e) {
      setError(textoError(e));
    } finally {
      setEnviando(false);
    }
  };
  const fila = (titulo: string, valor: string | null | undefined, copiable = false) =>
    valor ? (
      <div className="flex items-center justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0">
        <span className="text-sm text-white/60">{titulo}</span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-right text-base font-semibold">{valor}</span>
          {copiable ? (
            <button type="button" onClick={() => copiar(valor)} className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold">
              {copiado === valor ? "Copiado" : "Copiar"}
            </button>
          ) : null}
        </span>
      </div>
    ) : null;
  const aviso = pago?.aviso;
  const rechazo = !aviso ? pago?.rechazo : null;
  return (
    <VentanaSuscripcion
      titulo={sus.estado === "prueba" ? "Activar suscripción" : "Renovar suscripción"}
      onCerrar={onCerrar}
      pie={
        !aviso && t?.cargados ? (
          <button type="button" onClick={enviar} disabled={enviando || !archivo} className={BOTON}>
            {enviando ? "Enviando…" : "Enviar comprobante"}
          </button>
        ) : null
      }
    >
      {!pago && !error ? <p className="text-sm text-white/65">Cargando…</p> : null}
      {aviso ? (
        <div className="cj-tarjeta space-y-1 rounded-2xl px-3.5 py-4 text-center">
          <Clock className="mx-auto h-7 w-7 text-amber-300" />
          <div className="text-lg font-semibold">Tu pago está en revisión</div>
          <p className="text-sm text-white/65">
            Recibimos tu comprobante por {pesos(aviso.monto)}. Te avisamos cuando hayamos verificado el pago.
          </p>
        </div>
      ) : null}
      {rechazo ? (
        <div className="rounded-2xl border border-rose-300/30 bg-rose-400/10 px-3.5 py-3 text-sm text-rose-100">
          <div className="font-semibold">Comprobante rechazado</div>
          <div className="text-rose-100/80">{rechazo.motivo}. Podés adjuntar uno nuevo.</div>
        </div>
      ) : null}
      {pago && !t?.cargados ? (
        <p className="text-sm text-white/65">Todavía no hay datos de transferencia cargados. Escribinos por Clippi y te los pasamos.</p>
      ) : null}
      {pago && t?.cargados && !aviso ? (
        <>
          <div className="cj-tarjeta rounded-2xl px-3.5 py-1">
            <ResumenSucursales sus={sus} />
          </div>
          <div className="cj-tarjeta rounded-2xl px-3.5 py-1">
            {fila("Entidad", t.banco)}
            {fila("Titular", t.titular)}
            {fila("Alias", t.alias, true)}
            {fila("CBU / CVU", t.cbu, true)}
            {fila("CUIT", t.cuit)}
          </div>
          {t.instrucciones ? <p className="text-sm text-white/65">{t.instrucciones}</p> : null}
          <label className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border border-dashed border-violet-300/40 px-3 py-4 text-center">
            <Upload className="h-5 w-5 text-violet-300" />
            <span className="text-base font-semibold">{archivo ? archivo.name : "Adjuntar comprobante"}</span>
            {archivo ? <span className="text-xs text-white/50">Tocá para cambiarlo</span> : null}
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            />
          </label>
        </>
      ) : null}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </VentanaSuscripcion>
  );
}
