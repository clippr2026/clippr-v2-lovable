import * as React from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Clock, Upload, ChevronRight, CreditCard, FileText, LayoutGrid, MessageCircle, Receipt, SlidersHorizontal, Undo2, X, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { abrirClippi } from "@/lib/clippi-burbuja";
import { MisSolicitudesReembolso, SolicitudReembolso } from "@/components/settings/solicitud-reembolso";
import { ResumenSucursales, TablaPlanes } from "@/components/suscripcion/resumen-sucursales";
import { enviarComprobante, miSuscripcion, miSuscripcionPago, textoError, urlComprobante, type PagoHistorial, type PagoNegocio, type Suscripcion } from "@/lib/suscripcion-admin";
import {
  DIAS_PRUEBA,
  PRECIO_BASE,
  PRECIO_PROFESIONAL_EXTRA,
  PRECIO_SUCURSAL_EXTRA,
  estadoSuscripcion,
  importeMensual,
  pesos,
  prorrateo,
  type EstadoSuscripcion,
  type SuscripcionPagada,
} from "@/lib/suscripcion";

const FECHA = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" });

const FUNCIONES = [
  "Agenda y turnos",
  "Reservas en línea",
  "Caja y cierres",
  "Liquidaciones y comisiones",
  "Clientes",
  "Equipo, roles y permisos",
  "Catálogo e inventario",
  "Señas",
  "Perfil público y reseñas",
  "Reportes",
  "Asesor IA",
  "Asistente Clippi",
];

type Ventana = "personalizar" | "funciones" | "medio" | "pagos" | "politica" | "activar" | "cancelar";

function Fila({ icono: Icono, titulo, resumen, onClick, peligro }: { icono: React.ComponentType<{ className?: string }>; titulo: string; resumen?: string; onClick: () => void; peligro?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 border-t border-white/10 py-3 text-left first:border-t-0">
      <Icono className={`h-5 w-5 shrink-0 ${peligro ? "text-rose-300" : "text-violet-300"}`} />
      <span className="min-w-0 flex-1">
        <span className={`block text-base font-semibold leading-tight ${peligro ? "text-rose-300" : ""}`}>{titulo}</span>
        {resumen ? <span className="block truncate text-sm text-white/55">{resumen}</span> : null}
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-white/45" />
    </button>
  );
}

function Dato({ titulo, valor, destacado }: { titulo: string; valor: React.ReactNode; destacado?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0">
      <span className="text-base text-white/70">{titulo}</span>
      <span className={`text-right text-base font-semibold tabular-nums ${destacado ? "text-emerald-300" : ""}`}>{valor}</span>
    </div>
  );
}

function VentanaSuscripcion({ titulo, onCerrar, pie, children }: { titulo: string; onCerrar: () => void; pie?: React.ReactNode; children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
      onClick={onCerrar}
    >
      <div
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-violet-400/45 bg-[#08070f] text-white shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_30px_90px_-20px_rgba(0,0,0,0.9),0_0_60px_-18px_rgba(139,92,246,0.55)] [background-image:radial-gradient(120%_45%_at_85%_0%,rgba(79,125,255,0.20),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.22),transparent_62%)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-white/5 px-5 py-3.5">
          <h3 className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{titulo}</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="-mr-2 grid h-10 w-10 place-items-center rounded-full text-white/70">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {pie ? <div className="shrink-0 space-y-2 border-t border-white/5 px-5 py-4">{pie}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

function Contador({ titulo, detalle, valor, onCambiar }: { titulo: string; detalle: string; valor: number; onCambiar: (n: number) => void }) {
  return (
    <div className="flex items-center gap-3 border-t border-white/10 py-3 first:border-t-0">
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{titulo}</span>
        <span className="block text-sm text-white/55">{detalle}</span>
      </span>
      <button type="button" aria-label={`Quitar ${titulo.toLowerCase()}`} disabled={valor <= 1} onClick={() => onCambiar(valor - 1)} className="grid h-10 w-10 place-items-center rounded-full bg-white/[0.06] text-xl font-semibold ring-1 ring-white/10 disabled:opacity-35">
        −
      </button>
      <span className="w-8 text-center font-display text-2xl font-bold tabular-nums">{valor}</span>
      <button type="button" aria-label={`Agregar ${titulo.toLowerCase()}`} onClick={() => onCambiar(valor + 1)} className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-xl font-semibold text-white">
        +
      </button>
    </div>
  );
}

const BOTON = "h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50";

/**
 * Mi suscripción (solo el propietario). Reemplaza a «Cuenta» y «Mi plan»: una sola fuente de datos real.
 * Hoy no hay proveedor de pagos conectado, así que no hay pagos, medio de pago ni renovaciones: el estado sale de la
 * fecha de alta del negocio (prueba de 30 días) y el importe, del equipo y las sucursales reales. Las acciones que no
 * corresponden al estado (reembolso sin pagos, cancelar sin suscripción paga) no se muestran.
 */
export function MiSuscripcionSection() {
  const { businessId, branches } = useAuth();
  const navigate = useNavigate();
  const [creado, setCreado] = React.useState<Date | null>(null);
  const [profesionalesActivos, setProfesionalesActivos] = React.useState<number | null>(null);
  const [ventana, setVentana] = React.useState<Ventana | null>(null);
  const [pidiendoReembolso, setPidiendoReembolso] = React.useState(false);
  const [versionReembolsos, setVersionReembolsos] = React.useState(0);
  // Sin proveedor de pagos todavía: no hay suscripción paga guardada ni pagos registrados.
  const pagada: SuscripcionPagada | null = null;
  // Estado, importe y vencimientos: los calcula el servidor (precio por sucursal, condiciones y cobros registrados).
  const [sus, setSus] = React.useState<Suscripcion | null>(null);
  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    miSuscripcion(businessId).then((d) => { if (vigente) setSus(d); }).catch(() => {});
    miSuscripcionPago(businessId).then((d) => { if (vigente) setPagoInfo(d); }).catch(() => {});
    return () => { vigente = false; };
  }, [businessId]);
  const [pagoInfo, setPagoInfo] = React.useState<PagoNegocio | null>(null);
  const historial = pagoInfo?.pagos ?? [];
  const hayPagos = Boolean(sus?.ultimo_cobro);
  const transf = pagoInfo?.transferencia;

  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    void supabase
      .from("businesses")
      .select("created_at")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const c = (data as { created_at?: string } | null)?.created_at;
        if (vigente && c) setCreado(new Date(c));
      });
    void supabase
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("is_active", true)
      .then(({ count }) => {
        if (vigente) setProfesionalesActivos(count ?? 0);
      });
    return () => {
      vigente = false;
    };
  }, [businessId]);

  const sucursalesActivas = Math.max(1, branches.length);
  const profesionalesEnUso = Math.max(1, profesionalesActivos ?? 1);
  const estado: EstadoSuscripcion | null = creado ? estadoSuscripcion(creado, new Date(), pagada) : null;
  const contratado = estado && (estado.tipo === "activa" || estado.tipo === "cancelada") ? { profesionales: estado.profesionales, sucursales: estado.sucursales } : null;
  const base = contratado ?? { profesionales: profesionalesEnUso, sucursales: sucursalesActivas };
  const importeActual = importeMensual(base.profesionales, base.sucursales);

  // Personalizar: arranca con lo contratado (o, sin suscripción, con lo que se usa hoy).
  const [profesionales, setProfesionales] = React.useState(1);
  const [sucursales, setSucursales] = React.useState(1);
  const abrirPersonalizar = () => {
    setProfesionales(base.profesionales);
    setSucursales(base.sucursales);
    setVentana("personalizar");
  };
  const nuevo = importeMensual(profesionales, sucursales);

  const enPrueba = estado?.tipo === "prueba" || estado?.tipo === "prueba_vencida";
  const textoEstado = !estado
    ? "—"
    : estado.tipo === "prueba"
      ? "Prueba gratuita"
      : estado.tipo === "prueba_vencida"
        ? "Prueba finalizada"
        : estado.tipo === "activa"
          ? "Activa"
          : "Cancelada";
  const colorEstado = estado?.tipo === "prueba_vencida" || estado?.tipo === "cancelada" ? "text-amber-300" : "text-emerald-300";
  const avance = estado?.tipo === "prueba" ? ((DIAS_PRUEBA - estado.diasRestantes) / DIAS_PRUEBA) * 100 : 100;

  const pedirActivacion = () => {
    setVentana(null);
    abrirClippi();
  };

  return (
    <div className="space-y-4 pb-24">
      <div className="hidden lg:block">
        <h2 className="font-display text-xl font-semibold">Mi suscripción</h2>
        <p className="mt-1 text-sm text-muted-foreground">Estado, importe y facturación de tu suscripción a Clippr.</p>
      </div>

      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Suscripción actual</div>
        <EstadoActual sus={sus} onActivar={() => setVentana("activar")} />
      </section>

      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Suscripción</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <Fila icono={LayoutGrid} titulo="Funciones incluidas" resumen="Todo Clippr en una sola suscripción" onClick={() => setVentana("funciones")} />
        </div>
      </section>

      <section>
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">Facturación</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <Fila icono={CreditCard} titulo="Medio de pago" resumen="Transferencia bancaria" onClick={() => setVentana("medio")} />
          <Fila
            icono={Receipt}
            titulo="Pagos y comprobantes"
            resumen={historial.length ? `${historial.length} ${historial.length === 1 ? "registro" : "registros"}` : "Todavía no hay pagos"}
            onClick={() => setVentana("pagos")}
          />
          {hayPagos ? <Fila icono={Undo2} titulo="Solicitar reembolso" onClick={() => setPidiendoReembolso(true)} /> : null}
          <Fila icono={FileText} titulo="Política de reembolsos y cancelaciones" onClick={() => setVentana("politica")} />
        </div>
      </section>

      {sus?.estado === "activa" ? (
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <Fila icono={XCircle} titulo="Cancelar suscripción" resumen="Sin hablar con soporte" onClick={() => setVentana("cancelar")} peligro />
        </div>
      ) : null}

      <p className="flex items-center gap-2 px-1 text-xs text-white/55">
        <MessageCircle className="h-4 w-4 shrink-0" /> ¿Dudas con tu suscripción? Clippi te ayuda y, si hace falta, te pasa con una persona de soporte.
      </p>

      {ventana === "activar" && businessId && sus ? (
        <PagarPorTransferencia negocio={businessId} sus={sus} onCerrar={() => setVentana(null)} />
      ) : null}

      {ventana === "personalizar" ? (
        <VentanaSuscripcion
          titulo="Personalizar suscripción"
          onCerrar={() => setVentana(null)}
          pie={
            enPrueba ? (
              <button type="button" onClick={() => setVentana("activar")} className={BOTON}>
                Activar suscripción
              </button>
            ) : null
          }
        >
          <div className="cj-tarjeta rounded-2xl px-3.5">
            <Contador titulo="Profesionales" detalle={`Incluye 1 · ${pesos(PRECIO_PROFESIONAL_EXTRA)} cada adicional`} valor={profesionales} onCambiar={setProfesionales} />
            <Contador titulo="Sucursales" detalle={`Incluye 1 · ${pesos(PRECIO_SUCURSAL_EXTRA)} cada adicional`} valor={sucursales} onCambiar={setSucursales} />
          </div>
          <div className="cj-tarjeta rounded-2xl px-3.5 py-1">
            <Dato titulo="Plan base" valor={pesos(PRECIO_BASE)} />
            <Dato titulo={`${nuevo.extraProfesionales} ${nuevo.extraProfesionales === 1 ? "profesional adicional" : "profesionales adicionales"}`} valor={pesos(nuevo.profesionalesTotal)} />
            <Dato titulo={`${nuevo.extraSucursales} ${nuevo.extraSucursales === 1 ? "sucursal adicional" : "sucursales adicionales"}`} valor={pesos(nuevo.sucursalesTotal)} />
            <Dato titulo="Nuevo importe mensual" valor={pesos(nuevo.total)} destacado />
          </div>
          {estado?.tipo === "activa" && contratado ? (
            (() => {
              const p = prorrateo(contratado, { profesionales, sucursales }, estado.renovacion, new Date());
              return (
                <p className="text-sm text-white/65">
                  {p.hoy > 0
                    ? `Hoy pagarías ${pesos(p.hoy)}, proporcional a los ${p.dias} días que faltan para la renovación. Desde el ${FECHA.format(estado.renovacion)} se cobra ${pesos(nuevo.total)} por mes.`
                    : `Sin cobro hoy. El nuevo importe rige desde la renovación del ${FECHA.format(estado.renovacion)}.`}
                </p>
              );
            })()
          ) : (
            <p className="text-sm text-white/65">
              Este es el importe que pagarías por mes al activar. Al ampliar una suscripción activa, solo se cobra la diferencia proporcional a los días que faltan para la renovación.
            </p>
          )}
        </VentanaSuscripcion>
      ) : null}

      {ventana === "funciones" ? (
        <VentanaSuscripcion titulo="Funciones incluidas" onCerrar={() => setVentana(null)}>
          <div className="cj-tarjeta grid gap-x-3 rounded-2xl px-3.5 py-2 sm:grid-cols-2">
            {FUNCIONES.map((f) => (
              <div key={f} className="flex items-center gap-2 py-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                <span className="text-base">{f}</span>
              </div>
            ))}
          </div>
          <p className="text-sm text-white/65">
            El importe depende solo de la cantidad de profesionales y sucursales: no se cobra aparte por turnos, clientes ni ventas. El uso se rige por los Términos y condiciones.
          </p>
        </VentanaSuscripcion>
      ) : null}

      {ventana === "medio" ? (
        <VentanaSuscripcion titulo="Medio de pago" onCerrar={() => setVentana(null)}>
          <div className="flex items-center gap-3">
            <CreditCard className="h-6 w-6 shrink-0 text-violet-300" />
            <span className="text-base font-semibold">Transferencia bancaria</span>
          </div>
          {transf?.cargados ? (
            <div className="cj-tarjeta rounded-2xl px-3.5 py-1">
              {transf.banco ? <Dato titulo="Entidad" valor={transf.banco} /> : null}
              {transf.titular ? <Dato titulo="Titular" valor={transf.titular} /> : null}
              {transf.alias ? <Dato titulo="Alias" valor={transf.alias} destacado /> : null}
              {transf.cbu ? <Dato titulo="CBU / CVU" valor={transf.cbu} /> : null}
            </div>
          ) : null}
          <p className="text-sm text-white/65">
            Pagás un único importe mensual por todas tus sucursales y adjuntás el comprobante en «Renovar suscripción». Clippr lo revisa y te avisa. Nunca te pedimos datos de tarjeta por chat ni por correo.
          </p>
        </VentanaSuscripcion>
      ) : null}

      {ventana === "pagos" ? (
        <VentanaSuscripcion titulo="Pagos y comprobantes" onCerrar={() => setVentana(null)}>
          {historial.length ? (
            <div className="cj-tarjeta rounded-2xl px-3.5">
              {historial.map((p) => <FilaPago key={p.id} p={p} />)}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Receipt className="h-6 w-6 shrink-0 text-violet-300" />
                <span className="text-base font-semibold">Todavía no hay pagos</span>
              </div>
              <p className="text-sm text-white/65">Cuando pagues tu suscripción, acá vas a ver cada pago con su estado y su comprobante.</p>
            </>
          )}
          {businessId ? <MisSolicitudesReembolso negocio={businessId} version={versionReembolsos} /> : null}
        </VentanaSuscripcion>
      ) : null}

      {ventana === "politica" ? (
        <VentanaSuscripcion
          titulo="Reembolsos y cancelaciones"
          onCerrar={() => setVentana(null)}
          pie={
            <button type="button" onClick={() => void navigate({ to: "/reembolsos" })} className={BOTON}>
              Ver política completa
            </button>
          }
        >
          <ul className="list-disc space-y-2 pl-5 text-base text-white/80">
            <li>{DIAS_PRUEBA} días de prueba gratuita, sin cobros automáticos al terminar.</li>
            <li>Podés cancelar la renovación desde acá en cualquier momento, sin hablar con soporte.</li>
            <li>Al cancelar seguís usando Clippr hasta el final del período pagado. Tus datos no se borran.</li>
            <li>Se analizan reembolsos por cobros duplicados, importes incorrectos, cobros posteriores a una cancelación o fallas graves.</li>
          </ul>
        </VentanaSuscripcion>
      ) : null}

      {ventana === "cancelar" && estado?.tipo === "activa" ? (
        <VentanaSuscripcion titulo="Cancelar suscripción" onCerrar={() => setVentana(null)}>
          <p className="text-base text-white/80">Se detiene la renovación. Seguís usando Clippr hasta el {FECHA.format(estado.renovacion)} y tus datos no se borran.</p>
        </VentanaSuscripcion>
      ) : null}

      {pidiendoReembolso && businessId ? (
        <SolicitudReembolso negocio={businessId} onCerrar={() => setPidiendoReembolso(false)} onEnviada={() => setVersionReembolsos((n) => n + 1)} />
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

const FECHA_ISO = (iso: string) => FECHA.format(new Date(`${iso.slice(0, 10)}T12:00:00`));

/** Tarjeta del estado actual: sale de mi_suscripcion_v1 (servidor), igual para todo negocio y sucursal. */
function EstadoActual({ sus, onActivar }: { sus: Suscripcion | null; onActivar: () => void }) {
  if (!sus) return <div className="cj-tarjeta rounded-2xl px-3.5 py-3 text-sm text-white/55">Cargando…</div>;
  const restantes = sus.dias_restantes + 1;
  const titulo = {
    sin_cargo: "Sin cargo",
    prueba: "Prueba gratuita",
    activa: "Activa",
    gracia: "Suscripción vencida",
    solo_lectura: "Solo lectura",
    suspendida: "Suspendida",
  }[sus.estado];
  const color = sus.estado === "prueba" || sus.estado === "activa" || sus.estado === "sin_cargo" ? "text-emerald-300" : sus.estado === "gracia" ? "text-amber-300" : "text-rose-300";
  const avance = sus.estado === "prueba" ? Math.min(100, Math.max(0, ((sus.dias_prueba - restantes) / Math.max(1, sus.dias_prueba)) * 100)) : 100;
  const pagar = sus.estado === "prueba" || sus.estado === "gracia" || sus.estado === "solo_lectura" || sus.estado === "activa";
  return (
    <div className="cj-tarjeta space-y-3 rounded-2xl px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className={`text-xl font-bold ${color}`}>{titulo}</div>
          {sus.estado === "prueba" ? <div className="text-sm text-white/55">Vence el {FECHA_ISO(sus.vence)}</div> : null}
          {sus.estado === "activa" ? <div className="text-sm text-white/55">Pagada hasta el {FECHA_ISO(sus.vence)}</div> : null}
          {sus.estado === "gracia" ? <div className="text-sm text-white/55">Venció el {FECHA_ISO(sus.vence)}</div> : null}
          {sus.estado === "solo_lectura" ? <div className="text-sm text-white/55">Venció el {FECHA_ISO(sus.vence)}</div> : null}
        </div>
        {sus.estado === "prueba" ? (
          <div className="text-right">
            <div className="font-display text-3xl font-bold tabular-nums">{restantes}</div>
            <div className="text-xs text-white/55">{restantes === 1 ? "día restante" : "días restantes"}</div>
          </div>
        ) : null}
      </div>
      {sus.estado === "prueba" ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-violet-400/15">
          <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500" style={{ width: `${avance}%` }} />
        </div>
      ) : null}
      {sus.estado !== "sin_cargo" ? (
        <div className="space-y-3">
          <ResumenSucursales sus={sus} />
          <TablaPlanes sus={sus} />
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-white/55">Tu negocio usa Clippr sin cargo. Este es el plan que le corresponde a cada sucursal, solo como referencia.</p>
          <ResumenSucursales sus={sus} sinCargo />
        </div>
      )}
      {sus.estado === "prueba" ? <p className="text-sm text-white/55">Durante la prueba no se cobra nada y no hay cobros automáticos al terminar.</p> : null}
      {sus.estado === "gracia" ? (
        <p className="text-sm text-amber-200/90">
          Podés seguir usando Clippr con normalidad hasta el {FECHA_ISO(sus.gracia_hasta)}. Después la cuenta pasa a solo lectura: vas a ver tus datos pero no vas a poder cargar turnos ni cobros. No se borra nada.
        </p>
      ) : null}
      {sus.estado === "solo_lectura" ? (
        <p className="text-sm text-rose-200/90">Tus datos están guardados. Renová la suscripción para volver a operar con normalidad.</p>
      ) : null}
      {sus.estado === "suspendida" ? <p className="text-sm text-white/55">Escribinos por Clippi para reactivarla.</p> : null}
      {pagar ? (
        <button type="button" onClick={onActivar} className={BOTON}>
          {sus.estado === "activa" ? "Pagar por adelantado" : sus.estado === "prueba" ? "Activar suscripción" : "Renovar suscripción"}
        </button>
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
            <span className="text-xs text-white/50">{archivo ? "Tocá para cambiarlo" : "Imagen o PDF · obligatorio"}</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            />
          </label>
          <input
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Número de operación (opcional)"
            className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-base text-white outline-none"
          />
          <p className="text-xs text-white/45">
            Hacé una sola transferencia por el total y adjuntá el comprobante. Clippr lo revisa y recién entonces se renueva tu suscripción.
            Nunca te pedimos datos de tarjeta ni contraseñas.
          </p>
        </>
      ) : null}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </VentanaSuscripcion>
  );
}
