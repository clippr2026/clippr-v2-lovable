// Panel único de «Embajador Clippr» (programa «Recomendá y ganá»). Es el mismo componente en los tres accesos:
// registro público (bienvenida), Configuración y Mi Panel. No depende del rol ni de los permisos de la persona en un negocio.
import * as React from "react";
import { createPortal } from "react-dom";
import { Banknote, Check, ChevronRight, Copy, FileText, Gift, History, Link2, ListChecks, Share2, Sparkles, X } from "lucide-react";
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
  type PanelEmbajadorDatos,
} from "@/lib/embajador";

const BOTON = "h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50";
const SECUNDARIO = "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-violet-400/45 bg-violet-500/15 text-sm font-semibold";
const CAMPO = "h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base outline-none focus:border-violet-400/60";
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

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-white/55">{titulo}</div>
      {children}
    </section>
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

function Sumarse({ onListo }: { onListo: () => void }) {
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
    <div className="cj-tarjeta space-y-4 rounded-2xl px-4 py-5">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-3xl bg-violet-500/20 text-violet-300 ring-1 ring-violet-300/25">
        <Gift className="h-7 w-7" />
      </div>
      <div className="text-center">
        <div className="font-display text-2xl font-bold leading-tight">Recomendá y ganá</div>
        <p className="mt-1 text-base text-white/65">Recomendá Clippr y ganá dinero todos los meses.</p>
      </div>
      {porcentaje != null ? (
        <div className="text-center">
          <div className="font-display text-5xl font-bold text-emerald-300 tabular-nums">{porcentajeTexto(porcentaje)}</div>
          <p className="mt-1 text-sm text-white/65">Sobre cada suscripción neta abonada por los negocios que recomiendes.</p>
        </div>
      ) : null}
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
      {condiciones ? <Condiciones porcentaje={porcentaje ?? undefined} onCerrar={() => setCondiciones(false)} /> : null}
    </div>
  );
}

function Condiciones({ onCerrar, porcentaje }: { onCerrar: () => void; porcentaje?: number }) {
  return (
    <Ventana titulo="Condiciones del programa" onCerrar={onCerrar}>
      <ul className="list-disc space-y-2 pl-5 text-base text-white/80">
        <li>Cada persona tiene un único código y un enlace de recomendación personales.</li>
        <li>Un negocio queda asociado a tu código solo si lo ingresa al registrarse (o entra con tu enlace). Vale para todas sus sucursales, actuales y futuras.</li>
        <li>No se puede recomendar un negocio propio ni uno del que formes parte.</li>
        <li>
          La comisión es un porcentaje{porcentaje !== undefined ? ` (hoy ${porcentajeTexto(porcentaje)})` : ""} del importe efectivamente cobrado a cada sucursal recomendada. Solo se descuentan el costo real del medio de pago y los impuestos directamente aplicables, si corresponden; nunca gastos operativos de Clippr. Si no hay descuentos, se calcula sobre el total abonado. Cada comisión muestra su desglose.
        </li>
        <li>No hay comisión por períodos de prueba, pagos pendientes ni rechazados. Las devoluciones ajustan la comisión.</li>
        <li>Usás tu misma cuenta. Participar no te da acceso a la información de los negocios que recomendás ni cambia tu trabajo ni tus permisos.</li>
        <li>Conservás tu código y tus recomendados aunque después crees un negocio o te sumes a un equipo.</li>
        <li>Cada comisión queda retenida un plazo antes de estar disponible. Clippr liquida una vez por mes, por transferencia, cuando el saldo disponible alcanza el mínimo; lo inferior se acumula.</li>
      </ul>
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
      titulo="Mis datos de cobro"
      onCerrar={onCerrar}
      pie={
        <button type="button" disabled={guardando || !titular.trim() || !cuenta.trim()} onClick={() => void guardar()} className={BOTON}>
          {guardando ? "Guardando…" : datos ? "Actualizar datos" : "Guardar datos"}
        </button>
      }
    >
      {datos ? (
        <div className="cj-tarjeta rounded-2xl px-3.5 py-3 text-base">
          <div className="font-semibold">{datos.titular}</div>
          <div className="text-sm text-white/55">{datos.cuenta}{datos.cuit_cargado ? " · CUIT/CUIL cargado" : ""}</div>
        </div>
      ) : null}
      <p className="text-sm text-white/65">Son privados: solo vos los cargás y actualizás. Clippr los usa únicamente para transferirte tus comisiones. Por seguridad, no se vuelven a mostrar completos.</p>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Titular de la cuenta</span>
        <input value={titular} onChange={(e) => setTitular(e.target.value)} autoComplete="name" className={CAMPO} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">CBU, CVU o alias</span>
        <input value={cuenta} onChange={(e) => setCuenta(e.target.value)} autoComplete="off" placeholder={datos ? "Escribilo de nuevo para cambiarlo" : "22 números o alias"} className={CAMPO} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">CUIT/CUIL (opcional)</span>
        <input value={cuit} onChange={(e) => setCuit(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="11 números" className={CAMPO} />
      </label>
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </Ventana>
  );
}

type VentanaId = null | "comisiones" | "liquidaciones" | "cobro" | "condiciones";

export function PanelEmbajador({ titulo = true }: { titulo?: boolean }) {
  const [datos, setDatos] = React.useState<PanelEmbajadorDatos | null | undefined>(undefined);
  const [error, setError] = React.useState("");
  const [ventana, setVentana] = React.useState<VentanaId>(null);
  const [aviso, setAviso] = React.useState("");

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
  async function compartir(enlace: string, codigo: string) {
    const texto = `Te recomiendo Clippr para gestionar tu negocio. Registrate con mi código ${codigo}: ${enlace}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Clippr", text: texto, url: enlace });
        return;
      } catch {
        return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  }

  const encabezado = titulo ? (
    <div className="hidden lg:block">
      <h2 className="font-display text-xl font-semibold">{datos ? "Mis recomendaciones" : "Recomendá y ganá"}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{datos ? "Tu código, tus recomendados y tus comisiones." : "Recomendá Clippr y ganá dinero todos los meses."}</p>
    </div>
  ) : null;

  if (error) {
    return (
      <div className="space-y-4 pb-24">
        {encabezado}
        <div className="cj-tarjeta space-y-3 rounded-2xl px-3.5 py-4 text-center">
          <p className="text-base">No se pudo cargar el programa.</p>
          <button type="button" onClick={cargar} className={BOTON}>Reintentar</button>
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
        <Sumarse onListo={cargar} />
      </div>
    );
  }

  const enlace = enlaceDeCodigo(datos.codigo);
  const enlaceVisible = enlace.replace(/^https?:\/\//, "");

  return (
    <div className="space-y-4 pb-24">
      {encabezado}

      {datos.estado === "suspendido" ? (
        <div className="rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200 ring-1 ring-rose-400/30">
          Tu código está suspendido: los negocios nuevos no pueden registrarse con él. Escribinos para más información.
        </div>
      ) : null}

      <Seccion titulo="Mi código de recomendación">
        <div className="cj-tarjeta space-y-3 rounded-2xl px-3.5 py-3">
          {/* El código nunca se corta: si no entra al lado, la categoría pasa abajo. */}
          <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
            <div className="min-w-0">
              <div className="whitespace-nowrap font-display text-2xl font-bold tracking-wide sm:text-3xl">{datos.codigo}</div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-500/15 px-3 py-1 text-sm font-semibold text-violet-300 ring-1 ring-violet-300/30">
              <Sparkles className="h-4 w-4" /> {datos.categoria.id === "comun" ? "Común" : datos.categoria.nombre} · {porcentajeTexto(datos.porcentaje)}
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm">
            <Link2 className="h-4 w-4 shrink-0 text-violet-300" />
            <span className="min-w-0 flex-1 truncate">{enlaceVisible}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void copiar(enlace)} className={SECUNDARIO}>
              <Copy className="h-4 w-4" /> {aviso || "Copiar"}
            </button>
            <button type="button" onClick={() => void compartir(enlace, datos.codigo)} className={SECUNDARIO}>
              <Share2 className="h-4 w-4" /> Compartir
            </button>
          </div>
        </div>
      </Seccion>

      <Seccion titulo="Tus comisiones">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["Pendiente", datos.saldos.pendiente, "text-amber-300"],
              ["Disponible", datos.saldos.disponible, "text-emerald-300"],
              ["Liquidado", datos.saldos.liquidado, "text-sky-300"],
            ] as const
          ).map(([t, v, c]) => (
            <div key={t} className="cj-tarjeta rounded-2xl px-2.5 py-3 text-center">
              <div className="text-xs text-white/55">{t}</div>
              <div className={`mt-0.5 font-display text-lg font-bold tabular-nums ${c}`}>{pesos(v)}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 px-1 text-sm text-white/55">Pendiente: en plazo de retención. Disponible: lista para tu próxima liquidación mensual.</p>
      </Seccion>

      <Seccion titulo="Tus recomendados">
        <div className="cj-tarjeta rounded-2xl px-3.5">
          {datos.recomendados.length === 0 ? (
            <p className="py-3 text-sm text-white/55">Todavía no se registró ningún negocio con tu código. Compartí tu enlace para empezar.</p>
          ) : (
            datos.recomendados.map((r, i) => {
              const est = ESTADO_RECOMENDADO[r.estado] ?? ESTADO_RECOMENDADO.sin_suscripcion;
              return (
                <div key={`${r.nombre}-${i}`} className="flex items-center gap-3 border-t border-white/10 py-3 first:border-t-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold leading-tight">{r.nombre}</span>
                    <span className="block truncate text-sm text-white/55">
                      {r.sucursales} {r.sucursales === 1 ? "sucursal" : "sucursales"} ·{" "}
                      {r.estado === "en_prueba" ? `Prueba hasta el ${FECHA.format(new Date(r.prueba_hasta))}` : `Desde el ${FECHA.format(new Date(r.registrado))}`}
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
      </Seccion>

      <Seccion titulo="Detalle">
        <div className="cj-tarjeta rounded-2xl px-3.5">
          <Fila icono={ListChecks} titulo="Detalle de comisiones" resumen="Cada cobro y cada ajuste" onClick={() => setVentana("comisiones")} />
          <Fila icono={History} titulo="Historial de liquidaciones" resumen="Todavía no hay liquidaciones" onClick={() => setVentana("liquidaciones")} />
          <Fila
            icono={Banknote}
            titulo="Mis datos de cobro"
            resumen={datos.datos_cobro ? datos.datos_cobro.cuenta : "Para transferirte tus comisiones"}
            onClick={() => setVentana("cobro")}
          />
          <Fila icono={FileText} titulo="Condiciones del programa" onClick={() => setVentana("condiciones")} />
        </div>
      </Seccion>

      {ventana === "comisiones" || ventana === "liquidaciones" ? (
        <DetalleDinero vista={ventana} onCerrar={() => setVentana(null)} />
      ) : null}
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
      {ventana === "condiciones" ? <Condiciones porcentaje={datos.porcentaje} onCerrar={() => setVentana(null)} /> : null}
    </div>
  );
}

const FECHA_CORTA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
const ESTADO_COMISION: Record<ComisionEmbajador["estado"], string> = { en_revision: "En revisión", retenida: "Retenida", liquidada: "Liquidada" };

/** Detalle de comisiones (cobrado, IVA, medio de pago, neto, %, comisión) y liquidaciones. Datos del servidor. */
function DetalleDinero({ vista, onCerrar }: { vista: "comisiones" | "liquidaciones"; onCerrar: () => void }) {
  const [d, setD] = React.useState<Awaited<ReturnType<typeof misComisiones>> | undefined>(undefined);
  React.useEffect(() => {
    misComisiones().then(setD).catch(() => setD(null));
  }, []);
  const hoy = new Date().toISOString().slice(0, 10);
  if (vista === "comisiones") {
    return (
      <Ventana titulo="Detalle de comisiones" onCerrar={onCerrar}>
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
                <div className="flex justify-between"><span>Importe cobrado</span><span>{pesos(c.bruto)}</span></div>
                {c.costo_medio !== 0 ? <div className="flex justify-between"><span>− Costo del medio de pago</span><span>{pesos(c.costo_medio)}</span></div> : null}
                {c.iva !== 0 ? <div className="flex justify-between"><span>− Impuestos aplicables (IVA)</span><span>{pesos(c.iva)}</span></div> : null}
                <div className="flex justify-between border-t border-white/10 pt-0.5"><span>Base de cálculo</span><span>{pesos(c.neto)}</span></div>
                <div className="flex justify-between font-semibold text-white/80"><span>Comisión {porcentajeTexto(c.porcentaje)}</span><span>{pesos(c.monto)}</span></div>
              </div>
            </div>
          );
        })}
      </Ventana>
    );
  }
  return (
    <Ventana titulo="Historial de liquidaciones" onCerrar={onCerrar}>
      {d === undefined ? <p className="text-sm text-white/65">Cargando…</p> : null}
      {d && d.liquidaciones.length === 0 ? (
        <>
          <div className="flex items-center gap-3">
            <History className="h-6 w-6 shrink-0 text-violet-300" />
            <span className="text-base font-semibold">Todavía no hay liquidaciones</span>
          </div>
          <p className="text-sm text-white/65">Cuando Clippr te transfiera tus comisiones, acá vas a ver cada liquidación.</p>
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
