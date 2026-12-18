// Panel Clippr → Embajadores → Comisiones y liquidaciones. Solo administradores de la plataforma (lo verifica el servidor).
// Saldos por embajador, preparar las liquidaciones del mes (solo quien alcanza el mínimo), marcarlas transferidas o
// anularlas con motivo, y los plazos (retención, día, mínimo, IVA). Todo queda en el historial.
import * as React from "react";
import {
  adminAnularLiquidacion,
  adminComisiones,
  adminConfigComisiones,
  adminPagarLiquidacion,
  adminPrepararLiquidaciones,
  pesos,
  type AdminComisiones as Datos,
} from "@/lib/embajador";

const TARJETA = "rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3";
const CAMPO = "h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base text-white outline-none focus:border-violet-400/60";
const BOTON = "h-11 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-bold text-white disabled:opacity-50";
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function AdminComisiones() {
  const [d, setD] = React.useState<Datos | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [plazos, setPlazos] = React.useState(false);
  const cargar = React.useCallback(() => {
    adminComisiones().then((x) => { setD(x); setError(null); }).catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar."));
  }, []);
  React.useEffect(cargar, [cargar]);
  if (!d) return error ? <p className="text-sm text-rose-300">{error}</p> : null;

  const liquidable = d.embajadores.reduce((s, e) => s + Number(e.saldos.liquidable), 0);
  const preparar = async () => {
    setAviso(null);
    try {
      const n = await adminPrepararLiquidaciones();
      setAviso(n ? `Se prepararon ${n} ${n === 1 ? "liquidación" : "liquidaciones"}.` : `Nadie alcanza el mínimo de ${pesos(d.config.minimo_liquidacion)}.`);
      cargar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo preparar.");
    }
  };

  return (
    <div className="mb-6 space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Comisiones</h2>
          <p className="text-sm text-white/60">
            Retención {d.config.dias_retencion} días · liquidación día {d.config.dia_liquidacion} · mínimo {pesos(d.config.minimo_liquidacion)} · IVA {d.config.iva_pct}%
          </p>
        </div>
        <button type="button" onClick={() => setPlazos(!plazos)} className="h-10 shrink-0 rounded-full bg-white/5 px-4 text-sm font-semibold text-white/80 ring-1 ring-white/10">
          Plazos
        </button>
      </div>
      {plazos && <FormPlazos config={d.config} listo={() => { setPlazos(false); cargar(); }} />}

      <div className={`${TARJETA} flex items-center justify-between gap-3`}>
        <span className="text-sm text-white/60">Disponible para liquidar</span>
        <span className="font-display text-lg font-semibold text-white">{pesos(liquidable)}</span>
      </div>
      <button type="button" onClick={preparar} disabled={liquidable <= 0} className={`${BOTON} w-full`}>
        Preparar liquidaciones del mes
      </button>
      {aviso && <p className="text-sm text-white/70">{aviso}</p>}

      {d.embajadores.length > 0 && (
        <div className="space-y-1.5">
          {d.embajadores.map((e) => (
            <div key={e.id} className={`${TARJETA} py-2.5 text-sm`}>
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-semibold text-white">{e.nombre} · {e.codigo}</span>
                <span className="shrink-0 text-white">{pesos(e.saldos.disponible)}</span>
              </div>
              <div className="mt-0.5 text-xs text-white/50">
                {[
                  `pendiente ${pesos(e.saldos.pendiente)}`,
                  e.saldos.en_revision ? `en revisión ${pesos(e.saldos.en_revision)}` : null,
                  `liquidado ${pesos(e.saldos.liquidado)}`,
                  e.datos_cobro ? null : "sin datos de cobro",
                  e.estado === "suspendido" ? "suspendido (no se liquida)" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
          ))}
        </div>
      )}

      {d.liquidaciones.length > 0 && (
        <>
          <h3 className="pt-2 text-sm font-semibold uppercase tracking-wide text-white/50">Liquidaciones</h3>
          <div className="space-y-1.5">
            {d.liquidaciones.map((l) => (
              <Liquidacion key={l.id} l={l} listo={cargar} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Liquidacion({ l, listo }: { l: Datos["liquidaciones"][number]; listo: () => void }) {
  const [abierto, setAbierto] = React.useState<"pagar" | "anular" | null>(null);
  const [texto, setTexto] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const confirmar = async () => {
    setError(null);
    try {
      if (abierto === "pagar") await adminPagarLiquidacion(l.id, texto);
      else await adminAnularLiquidacion(l.id, texto);
      setAbierto(null);
      listo();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    }
  };
  return (
    <div className={`${TARJETA} py-2.5 text-sm ${l.estado === "anulada" ? "opacity-55" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-semibold text-white">{l.embajador}</span>
        <span className="shrink-0 text-white">{pesos(l.monto)}</span>
      </div>
      <div className="mt-0.5 text-xs text-white/50">
        {l.estado === "pagada"
          ? `Transferida ${FECHA.format(new Date(l.pagada_at ?? l.fecha))}${l.referencia ? ` · ${l.referencia}` : ""}`
          : l.estado === "anulada"
            ? `Anulada · ${l.anulada_motivo ?? ""}`
            : `Preparada ${FECHA.format(new Date(l.fecha))}`}
      </div>
      {l.estado === "preparada" && (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => { setAbierto("pagar"); setTexto(""); }} className="h-9 rounded-full bg-emerald-500/20 px-3 text-xs font-semibold text-emerald-200">
            Marcar transferida
          </button>
          <button type="button" onClick={() => { setAbierto("anular"); setTexto(""); }} className="h-9 rounded-full bg-rose-500/15 px-3 text-xs font-semibold text-rose-200">
            Anular
          </button>
        </div>
      )}
      {abierto && (
        <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={abierto === "pagar" ? "Número de operación (opcional)" : "Motivo (obligatorio)"}
            className={CAMPO}
          />
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <button type="button" onClick={confirmar} disabled={abierto === "anular" && !texto.trim()} className={`${BOTON} w-full`}>
            {abierto === "pagar" ? "Confirmar transferencia" : "Anular liquidación"}
          </button>
        </div>
      )}
    </div>
  );
}

function FormPlazos({ config, listo }: { config: Datos["config"]; listo: () => void }) {
  const [retencion, setRetencion] = React.useState(String(config.dias_retencion));
  const [dia, setDia] = React.useState(String(config.dia_liquidacion));
  const [minimo, setMinimo] = React.useState(String(config.minimo_liquidacion));
  const [iva, setIva] = React.useState(String(config.iva_pct));
  const [motivo, setMotivo] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const guardar = async () => {
    setError(null);
    try {
      await adminConfigComisiones({ retencion: Number(retencion), dia: Number(dia), minimo: Number(minimo), iva: Number(iva), motivo });
      listo();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    }
  };
  const campo = (t: string, v: string, set: (x: string) => void) => (
    <label className="block text-sm text-white/70">
      {t}
      <input value={v} onChange={(e) => set(e.target.value)} inputMode="decimal" className={`${CAMPO} mt-1`} />
    </label>
  );
  return (
    <div className={`${TARJETA} space-y-2`}>
      <div className="grid grid-cols-2 gap-2">
        {campo("Días de retención", retencion, setRetencion)}
        {campo("Día de liquidación", dia, setDia)}
        {campo("Mínimo a liquidar", minimo, setMinimo)}
        {campo("Impuestos aplicables: IVA incluido (%) — 0 si no corresponde", iva, setIva)}
      </div>
      <p className="text-xs text-white/50">Los cambios valen para las comisiones nuevas; las ya generadas conservan su cálculo.</p>
      <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" className={CAMPO} />
      {error && <p className="text-sm text-rose-300">{error}</p>}
      <button type="button" onClick={guardar} disabled={!motivo.trim()} className={`${BOTON} w-full`}>
        Guardar plazos
      </button>
    </div>
  );
}
