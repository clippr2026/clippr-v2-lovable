// Panel único de «Embajador Clippr» (programa «Recomendá y ganá»). Es el mismo componente en los tres accesos:
// registro público (bienvenida), Configuración y Mi Panel. No depende del rol ni de los permisos de la persona en un negocio.
import * as React from "react";
import { createPortal } from "react-dom";
import { Banknote, Calculator, Check, ChevronRight, Copy, Gift, History, Info, ListChecks, MessageCircle, Share2, Store, WalletMinimal, X } from "lucide-react";
import {
  enlaceDeCodigo,
  guardarDatosCobro,
  miPanelEmbajador,
  pesos,
  porcentajeTexto,
  porcentajePredeterminado,
  misComisiones,
  type ComisionEmbajador,
  sumarmeComoEmbajador,
  comisionEstimada,
  programaEmbajador,
  type PanelEmbajadorDatos,
  type ProgramaEmbajador,
} from "@/lib/embajador";

const BOTON = "h-12 w-full rounded-full pr-guardar text-base font-semibold disabled:opacity-50";
const CAMPO = "h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base outline-none focus:border-violet-400/60";
/** Una fecha sin hora se lee al mediodía: así no retrocede un día. */
const aFecha = (f: string) => new Date(f.length === 10 ? `${f}T12:00:00` : f);
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit" });
const ESTADO_RECOMENDADO = {
  en_prueba: { texto: "En prueba", clase: "bg-sky-400/15 text-sky-300 ring-sky-300/30" },
  activa: { texto: "Suscripto", clase: "bg-emerald-400/15 text-emerald-300 ring-emerald-300/30" },
  sin_suscripcion: { texto: "Sin suscripción", clase: "bg-white/5 text-white/55 ring-white/10" },
} as const;

function Fila({ icono: Icono, titulo, resumen, onClick }: { icono: React.ComponentType<{ className?: string }>; titulo: string; resumen?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 border-t border-white/10 py-3 text-left first:border-t-0">
      <Icono className="h-5 w-5 shrink-0 text-violet-300" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold leading-tight">{titulo}</span>
        {resumen ? <span className="block truncate text-sm text-white/55">{resumen}</span> : null}
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-white/45" />
    </button>
  );
}

// Misma ventana que Mi suscripción.
function Ventana({ titulo, onCerrar, pie, children }: { titulo: string; onCerrar: () => void; pie?: React.ReactNode; children: React.ReactNode }) {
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
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">{children}</div>
        {pie ? <div className="shrink-0 space-y-2 border-t border-white/5 px-5 py-4">{pie}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

const PLANES_SIM = [
  ["individual", "Individual"],
  ["equipo", "Equipo"],
  ["negocio", "Negocio"],
] as const;

/** ¿Cuánto podrías ganar?: con los precios, el porcentaje y los impuestos vigentes. */
function Simulador({ programa, porcentaje }: { programa: ProgramaEmbajador; porcentaje: number }) {
  const [negocios, setNegocios] = React.useState(5);
  const [plan, setPlan] = React.useState<(typeof PLANES_SIM)[number][0]>("negocio");
  const mes = comisionEstimada(negocios, programa.planes[plan], porcentaje, programa.iva_pct);
  return (
    <section className="cj-tarjeta rounded-2xl px-4 py-4">
      <h3 className="flex items-center gap-2 font-display text-lg font-bold">
        <Calculator className="h-5 w-5 shrink-0 text-violet-300" /> ¿Cuánto podrías ganar?
      </h3>
      <label className="mt-3 block">
        <span className="flex items-baseline justify-between text-base">
          <span>Negocios recomendados</span>
          <span className="font-display text-xl font-bold tabular-nums">{negocios}</span>
        </span>
        <input type="range" min={1} max={30} value={negocios} onChange={(e) => setNegocios(Number(e.target.value))} className="mt-2 h-8 w-full accent-[#6d3fd1]" />
      </label>
      <div className="mt-1 text-sm text-white/60">Plan contratado por negocio</div>
      <div role="radiogroup" aria-label="Plan contratado por negocio" className="mt-1.5 grid grid-cols-3 gap-2">
        {PLANES_SIM.map(([clave, nombre]) => (
          <button
            key={clave}
            type="button"
            role="radio"
            aria-checked={plan === clave}
            onClick={() => setPlan(clave)}
            className={`rounded-2xl border px-1 py-2 text-center ${plan === clave ? "su-ubicacion border-violet-400" : "border-white/10"}`}
          >
            <span className="block text-sm font-semibold">{nombre}</span>
            <span className="block text-sm tabular-nums text-white/60">{pesos(programa.planes[clave])}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 rounded-2xl bg-emerald-400/10 px-3 py-3 text-center">
        <div className="text-sm text-white/60">Comisión mensual estimada</div>
        <div className="font-display text-4xl font-bold tabular-nums text-emerald-300">{pesos(mes)}</div>
        <div className="text-base font-semibold tabular-nums text-emerald-300">Al año: {pesos(mes * 12)}</div>
      </div>
      <p className="mt-2 text-sm text-white/60">
        Con una sucursal por negocio que paga todos los meses.{programa.iva_pct > 0 ? " Ya descuenta el IVA." : ""} Puede variar por el costo del medio de pago.
      </p>
    </section>
  );
}

function Sumarse({ programa, onListo }: { programa: ProgramaEmbajador | null; onListo: () => void }) {
  const [acepto, setAcepto] = React.useState(false);
  const [enviando, setEnviando] = React.useState(false);
  const [error, setError] = React.useState("");
  const [condiciones, setCondiciones] = React.useState(false);
  const [porcentaje, setPorcentaje] = React.useState<number | null>(null);

  React.useEffect(() => {
    void porcentajePredeterminado().then(setPorcentaje);
  }, []);

  async function sumarme() {
    setEnviando(true);
    setError("");
    try {
      await sumarmeComoEmbajador({ acepto });
      onListo();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  // Corta y vendedora: cuánto se gana y sumarse en segundos. Las aclaraciones quedan en las condiciones.
  return (
    <div className="space-y-4">
      <div className="cj-tarjeta space-y-4 rounded-2xl px-4 py-5">
        <Beneficio porcentaje={porcentaje} />
        <ul className="space-y-2 border-t border-white/10 pt-4 text-base">
          {["Tu propio código de recomendación.", "Comisiones mensuales recurrentes.", "Sin costo y con tu misma cuenta."].map((t) => (
            <li key={t} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        <label className="flex items-start gap-2 text-sm text-white/65">
          <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-1" />
          <span>
            Acepto las{" "}
            <button type="button" onClick={() => setCondiciones(true)} className="font-semibold text-violet-300 underline">
              condiciones del programa
            </button>
            .
          </span>
        </label>
        {error ? <p className="text-sm text-rose-300">{error}</p> : null}
        <button type="button" disabled={!acepto || enviando} onClick={() => void sumarme()} className={BOTON}>
          {enviando ? "Activando…" : "Quiero participar"}
        </button>
        {condiciones ? <Condiciones porcentaje={porcentaje ?? undefined} programa={programa} onCerrar={() => setCondiciones(false)} /> : null}
      </div>
      {programa && porcentaje ? <Simulador programa={programa} porcentaje={porcentaje} /> : null}
    </div>
  );
}

/** Lo primero que se ve: cuánto se gana. */
function Beneficio({ porcentaje }: { porcentaje: number | null }) {
  return (
    <div className="text-center">
      <Gift className="mx-auto h-9 w-9 text-violet-300" />
      <div className="text-balance mt-2 font-display text-3xl font-bold leading-tight text-violet-300">
        {porcentaje != null ? `Ganá un ${porcentajeTexto(porcentaje)} cada mes` : "Ganá todos los meses"}
      </div>
      <p className="mx-auto mt-1.5 max-w-xs text-base text-white/70">Recomendá Clippr y ganá una comisión mientras los negocios que invites sigan pagando su suscripción.</p>
    </div>
  );
}

/** Resumen en tres pasos y los plazos vigentes; las condiciones completas quedan a un toque. */
function ComoFunciona({
  porcentaje,
  programa,
  onCondiciones,
  onCerrar,
}: {
  porcentaje: number;
  programa: ProgramaEmbajador | null;
  onCondiciones: () => void;
  onCerrar: () => void;
}) {
  const pasos = [
    [Share2, "Compartí tu enlace", "Invitá a otros negocios a usar Clippr."],
    [Store, "Se suscriben", "El negocio se registra con tu código y paga su suscripción."],
    [WalletMinimal, "Ganás todos los meses", `Recibís el ${porcentajeTexto(porcentaje)} del importe neto mientras siga pagando.`],
  ] as const;
  return (
    <Ventana
      titulo="¿Cómo funciona?"
      onCerrar={onCerrar}
      pie={
        <button type="button" onClick={onCondiciones} className="h-12 w-full rounded-full border border-violet-400/45 text-base font-semibold">
          Ver condiciones completas
        </button>
      }
    >
      <div>
        {pasos.map(([Icono, titulo, texto]) => (
          <div key={titulo} className="flex items-start gap-3 border-t border-white/10 py-3 first:border-t-0 first:pt-0">
            <Icono className="mt-0.5 h-6 w-6 shrink-0 text-violet-300" />
            <div>
              <div className="text-base font-semibold">{titulo}</div>
              <p className="text-sm text-white/65">{texto}</p>
            </div>
          </div>
        ))}
      </div>
      {programa ? (
        <div className="cj-tarjeta rounded-2xl px-3.5 py-1">
          {[
            ["Se libera", `A los ${programa.dias_retencion} días del pago`],
            ["Transferencias", `El día ${programa.dia_pago} de cada mes`],
            ["Mínimo para cobrar", pesos(programa.minimo)],
          ].map(([t, v]) => (
            <div key={t} className="flex items-baseline justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0">
              <span className="text-sm text-white/65">{t}</span>
              <span className="text-right text-base font-semibold">{v}</span>
            </div>
          ))}
        </div>
      ) : null}
    </Ventana>
  );
}

function Condiciones({ onCerrar, porcentaje, programa }: { onCerrar: () => void; porcentaje?: number; programa?: ProgramaEmbajador | null }) {
  const apartados: [string, string[]][] = [
    [
      "Cómo participar",
      [
        "Participás con tu misma cuenta y tenés un único código y enlace de recomendación.",
        "Participar no te da acceso a la información de los negocios que recomendás ni cambia tu trabajo ni tus permisos.",
        "Conservás tu código y tus recomendados aunque después crees un negocio o te sumes a un equipo.",
      ],
    ],
    [
      "Cómo funcionan las recomendaciones",
      [
        "Un negocio queda asociado a tu código solo si lo ingresa al registrarse o entra con tu enlace.",
        "La recomendación vale para todas sus sucursales, actuales y futuras.",
        "No podés recomendar un negocio propio ni uno del que formes parte. Si después te sumás a su equipo, la recomendación queda en revisión.",
      ],
    ],
    [
      "Cómo se calculan las comisiones",
      [
        `Ganás un porcentaje${porcentaje !== undefined ? ` (hoy ${porcentajeTexto(porcentaje)})` : ""} de lo que paga cada negocio recomendado por su suscripción, todos los meses mientras siga suscripto.`,
        `Se calcula sobre el importe neto: lo que pagó el negocio${programa && programa.iva_pct > 0 ? " sin el IVA incluido y" : ","} sin el costo real del medio de pago. Nunca se descuentan gastos de Clippr.`,
        "Cada comisión muestra su desglose en Mis comisiones.",
      ],
    ],
    [
      "Cuándo y cómo cobrás",
      [
        programa
          ? `Cada comisión queda pendiente ${programa.dias_retencion} días desde el pago y después está disponible para cobrar.`
          : "Cada comisión queda pendiente un plazo antes de estar disponible para cobrar.",
        programa
          ? `Clippr transfiere el día ${programa.dia_pago} de cada mes a tus datos para cobrar, si lo disponible llega a ${pesos(programa.minimo)}. Si no llega, se acumula para el mes siguiente.`
          : "Clippr transfiere una vez por mes a tus datos para cobrar cuando lo disponible alcanza el mínimo. Si no llega, se acumula para el mes siguiente.",
        "Los datos para cobrar los podés cargar cuando quieras: no hacen falta para empezar a recomendar.",
      ],
    ],
    [
      "Devoluciones y ajustes",
      [
        "No hay comisión por períodos de prueba, suscripciones bonificadas al 100% ni pagos pendientes o rechazados.",
        "Si un pago se anula o se devuelve, se descuenta la comisión correspondiente.",
      ],
    ],
    [
      "Privacidad y restricciones",
      [
        "De tus recomendados solo ves el nombre del negocio, la cantidad de sucursales y el estado de su suscripción.",
        "Tus datos para cobrar son privados y se usan solo para transferirte.",
        "Clippr puede corregir recomendaciones y suspender códigos ante errores, fraude o abuso.",
      ],
    ],
  ];
  return (
    <Ventana titulo="Condiciones del programa" onCerrar={onCerrar}>
      {apartados.map(([titulo, items]) => (
        <section key={titulo}>
          <h4 className="mb-1 text-base font-bold text-white">{titulo}</h4>
          <ul className="list-disc space-y-1 pl-5 text-sm text-white/75">
            {items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      ))}
    </Ventana>
  );
}

function DatosCobro({ datos, onCerrar, onGuardado }: { datos: PanelEmbajadorDatos["datos_cobro"]; onCerrar: () => void; onGuardado: () => void }) {
  const [titular, setTitular] = React.useState(datos?.titular ?? "");
  const [cuenta, setCuenta] = React.useState("");
  const [cuit, setCuit] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState("");

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await guardarDatosCobro({ titular, cuenta, cuit });
      onGuardado();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana
      titulo="Datos para cobrar"
      onCerrar={onCerrar}
      pie={
        <button type="button" disabled={guardando || !titular.trim() || !cuenta.trim()} onClick={() => void guardar()} className={BOTON}>
          {guardando ? "Guardando…" : "Guardar datos"}
        </button>
      }
    >
      {datos ? (
        <div className="cj-tarjeta rounded-2xl px-3.5 py-3 text-base">
          <div className="font-semibold">{datos.titular}</div>
          <div className="text-sm text-white/55">
            {datos.cuenta}
            {datos.cuit_cargado ? " · CUIT/CUIL cargado" : ""}
          </div>
        </div>
      ) : null}
      <p className="text-sm text-white/65">Utilizamos estos datos únicamente para transferirte tus comisiones.</p>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Titular de la cuenta</span>
        <input value={titular} onChange={(e) => setTitular(e.target.value)} autoComplete="name" className={CAMPO} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">CBU, CVU o alias</span>
        <input
          value={cuenta}
          onChange={(e) => setCuenta(e.target.value)}
          autoComplete="off"
          placeholder={datos ? "Escribilo de nuevo para cambiarlo" : "22 números o alias"}
          className={CAMPO}
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">CUIT/CUIL (opcional)</span>
        <input value={cuit} onChange={(e) => setCuit(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="11 números" className={CAMPO} />
      </label>
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

type VentanaId = null | "comisiones" | "liquidaciones" | "cobro" | "como" | "condiciones";

export function PanelEmbajador({ titulo = true }: { titulo?: boolean }) {
  const [datos, setDatos] = React.useState<PanelEmbajadorDatos | null | undefined>(undefined);
  const [error, setError] = React.useState("");
  const [ventana, setVentana] = React.useState<VentanaId>(null);
  const [aviso, setAviso] = React.useState("");
  const [programa, setPrograma] = React.useState<ProgramaEmbajador | null>(null);
  React.useEffect(() => {
    void programaEmbajador().then(setPrograma);
  }, []);

  const cargar = React.useCallback(() => {
    setError("");
    miPanelEmbajador()
      .then(setDatos)
      .catch((e: Error) => setError(e.message));
  }, []);
  React.useEffect(cargar, [cargar]);

  const avisar = (t: string) => {
    setAviso(t);
    window.setTimeout(() => setAviso(""), 2200);
  };

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      avisar("Copiado");
    } catch {
      avisar("No se pudo copiar");
    }
  }
  function compartir(enlace: string, codigo: string) {
    const texto = `Te recomiendo Clippr para gestionar tu negocio. Registrate con mi código ${codigo}: ${enlace}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  }

  const encabezado = titulo ? (
    <div className="hidden lg:block">
      <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
        <Gift className="h-6 w-6 text-violet-300" /> Recomendá y ganá
      </h2>
    </div>
  ) : null;

  if (error) {
    return (
      <div className="space-y-4 pb-24">
        {encabezado}
        <div className="cj-tarjeta space-y-3 rounded-2xl px-3.5 py-4 text-center">
          <p className="text-base">No se pudo cargar el programa.</p>
          <button type="button" onClick={cargar} className={BOTON}>
            Reintentar
          </button>
        </div>
      </div>
    );
  }
  if (datos === undefined) {
    return (
      <div className="space-y-4 pb-24">
        {encabezado}
        <p className="px-1 text-sm text-white/55">Cargando…</p>
      </div>
    );
  }
  if (datos === null) {
    return (
      <div className="space-y-4 pb-24">
        {encabezado}
        <Sumarse programa={programa} onListo={cargar} />
      </div>
    );
  }

  const enlace = enlaceDeCodigo(datos.codigo);
  const simulador = programa ? <Simulador programa={programa} porcentaje={datos.porcentaje} /> : null;
  const sinRecomendados = datos.recomendados.length === 0;

  return (
    <div className="space-y-4 pb-24">
      {encabezado}

      {datos.estado === "suspendido" ? (
        <div className="rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200 ring-1 ring-rose-400/30">
          Tu código está suspendido: los negocios nuevos no pueden registrarse con él. Escribinos para más información.
        </div>
      ) : null}

      {/* 1. El beneficio y el código para compartir */}
      <div className="cj-tarjeta space-y-4 rounded-2xl px-4 py-5">
        <Beneficio porcentaje={datos.porcentaje} />
        <div className="text-center">
          <div className="text-sm text-white/60">Mi código</div>
          <div className="whitespace-nowrap font-display text-3xl font-bold tracking-wide">{datos.codigo}</div>
        </div>
        <div className="space-y-2">
          <button type="button" onClick={() => compartir(enlace, datos.codigo)} className={`inline-flex items-center justify-center gap-2 ${BOTON}`}>
            <MessageCircle className="h-5 w-5" /> Compartir por WhatsApp
          </button>
          <button
            type="button"
            onClick={() => void copiar(enlace)}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-violet-400/45 text-base font-semibold"
          >
            <Copy className="h-4 w-4" /> {aviso || "Copiar enlace"}
          </button>
        </div>
      </div>

      {/* Quien recién empieza ve primero cuánto podría ganar; con recomendados, primero lo que ya ganó. */}
      {sinRecomendados ? simulador : null}

      {/* 2. Mis ganancias: tocar un saldo abre el detalle. */}
      <div className="cj-tarjeta rounded-2xl px-4 py-4">
        <div className="font-display text-lg font-bold">Mis ganancias</div>
        <button type="button" onClick={() => setVentana("comisiones")} className="mt-2 block w-full text-center">
          <span className="block text-sm text-white/60">Disponible para cobrar</span>
          <span className="block font-display text-4xl font-bold tabular-nums text-emerald-300">{pesos(datos.saldos.disponible)}</span>
        </button>
        <div className="mt-3 grid grid-cols-2 border-t border-white/10 pt-3 text-center">
          <button type="button" onClick={() => setVentana("comisiones")}>
            <span className="block text-sm text-white/60">Pendiente de liberación</span>
            <span className="block font-display text-2xl font-bold tabular-nums text-amber-300">{pesos(datos.saldos.pendiente)}</span>
          </button>
          <button type="button" onClick={() => setVentana("liquidaciones")}>
            <span className="block text-sm text-white/60">Total cobrado</span>
            <span className="block font-display text-2xl font-bold tabular-nums text-sky-300">{pesos(datos.saldos.liquidado)}</span>
          </button>
        </div>
        {!datos.datos_cobro && datos.saldos.disponible > 0 ? (
          <button
            type="button"
            onClick={() => setVentana("cobro")}
            className="mt-3 block w-full rounded-2xl bg-amber-400/10 px-3 py-2.5 text-left text-sm font-semibold text-amber-300"
          >
            Cargá tus datos para cobrar y te transferimos lo disponible.
          </button>
        ) : null}
      </div>

      {/* 3. Negocios recomendados */}
      <div className="cj-tarjeta rounded-2xl px-4 py-3">
        <div className="flex items-center gap-2">
          <Store className="h-5 w-5 shrink-0 text-violet-300" />
          <span className="flex-1 font-display text-lg font-bold">Negocios recomendados</span>
          <span className="font-display text-xl font-bold tabular-nums">{datos.recomendados.length}</span>
        </div>
        {datos.recomendados.length === 0 ? (
          <p className="mt-1 text-sm text-white/55">Todavía no tenés negocios recomendados.</p>
        ) : (
          datos.recomendados.map((r, i) => {
            const est = ESTADO_RECOMENDADO[r.estado] ?? ESTADO_RECOMENDADO.sin_suscripcion;
            return (
              <div key={`${r.nombre}-${i}`} className="mt-2 flex items-center gap-3 border-t border-white/10 pt-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold leading-tight">{r.nombre}</span>
                  <span className="block truncate text-sm text-white/55">
                    {r.sucursales} {r.sucursales === 1 ? "sucursal" : "sucursales"} ·{" "}
                    {r.estado === "en_prueba" ? `Prueba hasta el ${FECHA.format(aFecha(r.prueba_hasta))}` : `Desde el ${FECHA.format(aFecha(r.registrado))}`}
                  </span>
                </span>
                {r.en_revision ? (
                  // Se sumó al equipo de este negocio: la recomendación sigue, a la espera de que Clippr la confirme.
                  <span className="shrink-0 rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-300/30">En revisión</span>
                ) : (
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${est.clase}`}>{est.texto}</span>
                )}
              </div>
            );
          })
        )}
      </div>

      {sinRecomendados ? null : simulador}

      {/* 4. Accesos */}
      <div className="cj-tarjeta rounded-2xl px-4">
        <Fila icono={ListChecks} titulo="Mis comisiones" onClick={() => setVentana("comisiones")} />
        <Fila icono={History} titulo="Historial de cobros" onClick={() => setVentana("liquidaciones")} />
        <Fila icono={Banknote} titulo="Datos para cobrar" onClick={() => setVentana("cobro")} />
        <Fila icono={Info} titulo="Cómo funciona" onClick={() => setVentana("como")} />
      </div>

      {ventana === "comisiones" || ventana === "liquidaciones" ? <DetalleDinero vista={ventana} onCerrar={() => setVentana(null)} /> : null}
      {ventana === "cobro" ? (
        <DatosCobro
          datos={datos.datos_cobro}
          onCerrar={() => setVentana(null)}
          onGuardado={() => {
            setVentana(null);
            cargar();
          }}
        />
      ) : null}
      {ventana === "como" ? (
        <ComoFunciona porcentaje={datos.porcentaje} programa={programa} onCondiciones={() => setVentana("condiciones")} onCerrar={() => setVentana(null)} />
      ) : null}
      {ventana === "condiciones" ? <Condiciones porcentaje={datos.porcentaje} programa={programa} onCerrar={() => setVentana("como")} /> : null}
    </div>
  );
}

const FECHA_CORTA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
const ESTADO_COMISION: Record<ComisionEmbajador["estado"], string> = { en_revision: "En revisión", retenida: "Retenida", liquidada: "Cobrada" };

/** Detalle de comisiones (cobrado, IVA, medio de pago, neto, %, comisión) y liquidaciones. Datos del servidor. */
function DetalleDinero({ vista, onCerrar }: { vista: "comisiones" | "liquidaciones"; onCerrar: () => void }) {
  const [d, setD] = React.useState<Awaited<ReturnType<typeof misComisiones>> | undefined>(undefined);
  React.useEffect(() => {
    misComisiones()
      .then(setD)
      .catch(() => setD(null));
  }, []);
  const hoy = new Date().toISOString().slice(0, 10);
  if (vista === "comisiones") {
    return (
      <Ventana titulo="Mis comisiones" onCerrar={onCerrar}>
        {d === undefined ? <p className="text-sm text-white/65">Cargando…</p> : null}
        {d && d.comisiones.length === 0 ? (
          <div className="flex items-center gap-3">
            <ListChecks className="h-6 w-6 shrink-0 text-violet-300" />
            <span className="text-base font-semibold">Todavía no hay comisiones</span>
          </div>
        ) : null}
        {d?.comisiones.map((c) => {
          const estado =
            c.estado === "retenida" && !c.en_liquidacion && c.disponible_desde > hoy
              ? `Retenida hasta el ${FECHA_CORTA.format(new Date(`${c.disponible_desde}T12:00:00`))}`
              : c.estado === "retenida"
                ? "Disponible"
                : ESTADO_COMISION[c.estado];
          return (
            <div key={c.id} className="cj-tarjeta space-y-1 rounded-2xl px-3.5 py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-semibold">{c.tipo === "ajuste" ? `Ajuste · ${c.negocio}` : c.negocio}</span>
                <span className={`shrink-0 font-display text-base font-bold tabular-nums ${c.monto < 0 ? "text-rose-300" : "text-emerald-300"}`}>{pesos(c.monto)}</span>
              </div>
              <div className="text-white/55">
                {FECHA_CORTA.format(new Date(c.fecha))} · {estado}
              </div>
              {/* Desglose completo del cálculo, siempre visible. */}
              <div className="space-y-0.5 rounded-lg bg-white/[0.03] px-2.5 py-2 text-xs text-white/60 tabular-nums">
                <div className="flex justify-between">
                  <span>Importe cobrado</span>
                  <span>{pesos(c.bruto)}</span>
                </div>
                {c.costo_medio !== 0 ? (
                  <div className="flex justify-between">
                    <span>− Costo del medio de pago</span>
                    <span>{pesos(c.costo_medio)}</span>
                  </div>
                ) : null}
                {c.iva !== 0 ? (
                  <div className="flex justify-between">
                    <span>− Impuestos aplicables (IVA)</span>
                    <span>{pesos(c.iva)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-white/10 pt-0.5">
                  <span>Base de cálculo</span>
                  <span>{pesos(c.neto)}</span>
                </div>
                <div className="flex justify-between font-semibold text-white/80">
                  <span>Comisión {porcentajeTexto(c.porcentaje)}</span>
                  <span>{pesos(c.monto)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </Ventana>
    );
  }
  return (
    <Ventana titulo="Historial de cobros" onCerrar={onCerrar}>
      {d === undefined ? <p className="text-sm text-white/65">Cargando…</p> : null}
      {d && d.liquidaciones.length === 0 ? (
        <>
          <div className="flex items-center gap-3">
            <History className="h-6 w-6 shrink-0 text-violet-300" />
            <span className="text-base font-semibold">Todavía no cobraste comisiones</span>
          </div>
          <p className="text-sm text-white/65">Cuando Clippr te transfiera tus comisiones, acá vas a ver cada transferencia.</p>
        </>
      ) : null}
      {d?.liquidaciones.map((l) => (
        <div key={l.id} className="cj-tarjeta flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm">
          <span>
            <span className="block font-semibold">{l.estado === "pagada" ? "Transferida" : "En preparación"}</span>
            <span className="block text-white/55">{FECHA_CORTA.format(new Date(l.pagada_at ?? l.fecha))}</span>
          </span>
          <span className="font-display text-base font-bold tabular-nums text-sky-300">{pesos(l.monto)}</span>
        </div>
      ))}
    </Ventana>
  );
}
