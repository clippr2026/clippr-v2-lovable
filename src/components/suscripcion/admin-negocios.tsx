// Panel Clippr → Negocios. Solo administradores de la plataforma (el servidor lo verifica en cada función).
// Lista de todas las barberías con el estado de su suscripción, filtros y búsqueda; ficha comercial de cada una
// (cobro manual, extender prueba, sin cargo, descuento, precio especial, suspender) y precios generales.
// Todo cambio pide motivo y queda en el historial; nada se borra.
import * as React from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { ResumenSucursales } from "@/components/suscripcion/resumen-sucursales";
import {
  ESTADO_SUS,
  MEDIOS,
  TIPO_CONDICION,
  adminAgregarCondicion,
  adminAvisosPago,
  adminDatosTransferencia,
  adminDescartarAviso,
  adminRegistrarAviso,
  PLANES,
  urlComprobante,
  type AvisoPago,
  type DatosTransferencia,
  adminAnularCobro,
  adminBajaCondicion,
  adminConfigPlanes,
  adminNegocioDetalle,
  adminNegocios,
  adminRegistrarCobro,
  fechaCorta,
  textoError,
  type ConfigComercial,
  type DetalleNegocio,
  type EstadoSus,
  type NegocioAdmin,
  type TipoCondicion,
} from "@/lib/suscripcion-admin";
import { pesos } from "@/lib/suscripcion";

const TARJETA = "rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3";
const CAMPO = "h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base text-white outline-none focus:border-violet-400/60";
const BOTON = "h-11 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-bold text-white disabled:opacity-50";
const BOTON_SUAVE = "h-10 rounded-full bg-white/5 px-4 text-sm font-semibold text-white/80 ring-1 ring-white/10 disabled:opacity-50";
const ACCIONES: Record<string, string> = {
  cobro_registrado: "Cobro registrado",
  cobro_anulado: "Cobro anulado",
  aviso_pago: "El negocio avisó una transferencia",
  aviso_descartado: "Aviso de pago descartado",
  aviso_rechazado: "Comprobante rechazado",
  condicion_sin_cargo: "Bonificada",
  condicion_extension_prueba: "Prueba extendida",
  condicion_descuento_pct: "Descuento %",
  condicion_descuento_monto: "Descuento fijo",
  condicion_precio_especial: "Precio especial",
  condicion_suspension: "Suspendido",
  baja_sin_cargo: "Fin de bonificación",
  baja_extension_prueba: "Extensión quitada",
  baja_descuento_pct: "Descuento quitado",
  baja_descuento_monto: "Descuento quitado",
  baja_precio_especial: "Precio especial quitado",
  baja_suspension: "Reactivado",
};

function Chip({ estado }: { estado: EstadoSus }) {
  const e = ESTADO_SUS[estado];
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${e.clase}`}>{e.texto}</span>;
}

function vencimientoTexto(n: NegocioAdmin["suscripcion"]) {
  if (n.estado === "sin_cargo") return "Bonificada";
  if (n.estado === "suspendida") return "Suspendido";
  if (n.estado === "prueba") return `Prueba hasta ${fechaCorta(n.prueba_hasta)} · ${n.dias_restantes + 1} días`;
  if (n.estado === "activa") return `Pagado hasta ${fechaCorta(n.vence)}`;
  if (n.estado === "gracia") return `Venció el ${fechaCorta(n.vence)} · gracia hasta ${fechaCorta(n.gracia_hasta)}`;
  return `Venció el ${fechaCorta(n.vence)}`;
}

export function AdminNegocios() {
  const [datos, setDatos] = React.useState<{ config: ConfigComercial; negocios: NegocioAdmin[] } | null>(null);
  const [error, setError] = React.useState(false);
  const [pestana, setPestana] = React.useState<"resumen" | "negocios" | "pagos">("resumen");
  const [avisos, setAvisos] = React.useState<AvisoPago[]>([]);
  const [busca, setBusca] = React.useState("");
  const [filtro, setFiltro] = React.useState<{ t: string; estados: string[] } | null>(null);
  const [abierto, setAbierto] = React.useState<string | null>(null);
  const [verPrecios, setVerPrecios] = React.useState(false);

  const cargar = React.useCallback(() => {
    adminNegocios().then((d) => { setDatos(d); setError(false); }).catch(() => setError(true));
    adminAvisosPago().then((d) => setAvisos(d.avisos)).catch(() => {});
  }, []);
  React.useEffect(cargar, [cargar]);
  const enRevision = React.useMemo(() => new Set(avisos.map((a) => a.business_id)), [avisos]);

  const elegido = datos?.negocios.find((n) => n.id === abierto);
  if (elegido) return <FichaNegocio negocio={elegido} volver={() => { setAbierto(null); cargar(); }} />;
  if (verPrecios && datos) return <Precios config={datos.config} volver={() => { setVerPrecios(false); cargar(); }} />;

  const negocios = datos?.negocios ?? [];
  const estado = (n: NegocioAdmin) => n.suscripcion?.estado;
  const q = busca.trim().toLowerCase();
  const lista = negocios.filter((n) => (!filtro || filtro.estados.includes(estado(n) ?? "")) && (!q || `${n.nombre} ${n.dueno_email ?? ""} ${n.slug ?? ""}`.toLowerCase().includes(q)));
  // Cobrado: solo cobros aprobados este mes (los comprobantes en revisión no cuentan hasta aprobarlos).
  const mes = new Date().toISOString().slice(0, 7);
  const cobrado = negocios.reduce((s, n) => {
    const c = n.suscripcion?.ultimo_cobro;
    return c && String(c.fecha).slice(0, 7) === mes ? s + Number(c.monto || 0) : s;
  }, 0);
  // Historial: último pago aprobado de cada negocio; el detalle completo está en la ficha del negocio.
  const ultimosPagos = negocios
    .filter((n) => n.suscripcion?.ultimo_cobro)
    .sort((a, b) => String(b.suscripcion.ultimo_cobro!.fecha).localeCompare(String(a.suscripcion.ultimo_cobro!.fecha)));

  // Cada estado cuenta solo sus negocios (los estados no se superponen). Los exentos de pago (sin cargo) no entran en
  // Vencidos ni Suspendidos. Vencidos = dentro de los 7 días de gracia; Suspendidos = servicio bloqueado.
  const kpis = [
    { t: "En prueba", estados: ["prueba"], c: "text-violet-300" },
    { t: "Al día", estados: ["activa"], c: "text-emerald-300" },
    { t: "Vencidos", estados: ["gracia"], c: "text-amber-300" },
    { t: "Suspendidos", estados: ["solo_lectura", "suspendida"], c: "text-rose-300" },
  ];
  const cuenta = (estados: string[]) => negocios.filter((n) => estados.includes(estado(n) ?? "")).length;

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-white">Suscripciones</h1>
        {datos && (
          <button type="button" onClick={() => setVerPrecios(true)} className={BOTON_SUAVE}>
            Precios
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-rose-300">No se pudieron cargar los negocios.</p>}

      <div className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-white/10">
        {([
          { v: "resumen", t: "Resumen" },
          { v: "negocios", t: "Negocios" },
          { v: "pagos", t: `Pagos (${avisos.length})` },
        ] as const).map((x) => (
          <button
            key={x.v}
            type="button"
            aria-pressed={pestana === x.v}
            onClick={() => { setPestana(x.v); if (x.v === "negocios") setFiltro(null); }}
            className={`h-10 rounded-full px-2 text-sm font-semibold ${pestana === x.v ? "bg-violet-600 text-white" : "text-white/70"}`}
          >
            {x.t}
          </button>
        ))}
      </div>

      {pestana === "resumen" ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className={`${TARJETA} col-span-2`}>
            <div className="text-xs text-white/55">Negocios registrados</div>
            <div className="font-display text-2xl font-semibold text-white">{datos ? negocios.length : "…"}</div>
          </div>
          {kpis.map((k) => (
            <button
              key={k.t}
              type="button"
              onClick={() => { setFiltro({ t: k.t, estados: k.estados }); setBusca(""); setPestana("negocios"); }}
              className={`${TARJETA} text-left`}
            >
              <div className="text-xs text-white/55">{k.t}</div>
              <div className={`font-display text-2xl font-semibold ${k.c}`}>{datos ? cuenta(k.estados) : "…"}</div>
            </button>
          ))}
          <div className={`${TARJETA} col-span-2`}>
            <div className="text-xs text-white/55">Ingresos cobrados este mes</div>
            <div className="font-display text-2xl font-semibold text-white">{pesos(cobrado)}</div>
          </div>
          {avisos.length ? (
            <button
              type="button"
              onClick={() => setPestana("pagos")}
              className="col-span-2 flex items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-400/10 px-4 py-3 text-left"
            >
              <span className="text-base font-semibold text-amber-100">
                {avisos.length} {avisos.length === 1 ? "pago pendiente" : "pagos pendientes"} de revisión
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-amber-200/80" />
            </button>
          ) : null}
        </div>
      ) : null}

      {pestana === "negocios" ? (
        <>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar negocio…" className={`${CAMPO} mt-3`} />
          {filtro ? (
            <div className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span className="text-white/70">Mostrando: <span className="font-semibold text-white">{filtro.t}</span></span>
              <button type="button" onClick={() => setFiltro(null)} className="font-semibold text-violet-300">Ver todos</button>
            </div>
          ) : null}
          <div className="mt-3 space-y-2">
            {datos && lista.length === 0 && <p className="py-4 text-center text-sm text-white/60">No hay negocios para mostrar.</p>}
            {lista.map((n) => (
              <button key={n.id} type="button" onClick={() => setAbierto(n.id)} className={`${TARJETA} flex w-full items-center gap-3 text-left`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-base font-semibold text-white">{n.nombre || "Sin nombre"}</span>
                    <span className="shrink-0 text-base font-semibold tabular-nums text-white">
                      {estado(n) === "sin_cargo" ? "Bonificada" : `${pesos(n.suscripcion?.monto_mensual ?? 0)}/mes`}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="text-sm text-white/60">
                      {n.suscripcion?.sucursales ?? 1} {n.suscripcion?.sucursales === 1 ? "sucursal" : "sucursales"}
                    </span>
                    {enRevision.has(n.id) ? (
                      <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-300/30">Pago en revisión</span>
                    ) : n.suscripcion ? (
                      <Chip estado={n.suscripcion.estado} />
                    ) : null}
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-white/40" />
              </button>
            ))}
          </div>
        </>
      ) : null}

      {pestana === "pagos" ? (
        <div className="mt-3 space-y-2">
          {avisos.length === 0 ? <p className="py-4 text-center text-sm text-white/60">No hay pagos pendientes de revisión.</p> : null}
          {avisos.map((a) => (
            <AvisoFila key={a.id} a={a} listo={cargar} />
          ))}
          {ultimosPagos.length ? (
            <div className="pt-3">
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-white/55">Historial de pagos</div>
              {ultimosPagos.map((n) => (
                <button key={n.id} type="button" onClick={() => setAbierto(n.id)} className={`${TARJETA} mb-2 flex w-full items-center gap-3 text-left`}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold text-white">{n.nombre || "Sin nombre"}</div>
                    <div className="text-sm text-white/60">
                      Último pago {fechaCorta(n.suscripcion.ultimo_cobro!.fecha)} · {pesos(n.suscripcion.ultimo_cobro!.monto)}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-white/40" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function FichaNegocio({ negocio, volver }: { negocio: NegocioAdmin; volver: () => void }) {
  const [d, setD] = React.useState<DetalleNegocio | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [panel, setPanel] = React.useState<"cobro" | "condicion" | null>(null);
  const cargar = React.useCallback(() => {
    adminNegocioDetalle(negocio.id).then(setD).catch((e) => setError(textoError(e)));
  }, [negocio.id]);
  React.useEffect(cargar, [cargar]);
  const s = d?.suscripcion ?? negocio.suscripcion;
  const listo = () => { setPanel(null); cargar(); };

  return (
    <section>
      <button type="button" onClick={volver} className="mb-3 flex items-center gap-1.5 text-sm text-white/70">
        <ArrowLeft className="h-4 w-4" /> Negocios
      </button>
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate font-display text-2xl font-semibold text-white">{negocio.nombre}</h1>
        {s && <Chip estado={s.estado} />}
      </div>
      <p className="mt-1 text-sm text-white/60">{[negocio.dueno_email, `alta ${fechaCorta(negocio.registrado)}`, `${negocio.integrantes} integrantes`].filter(Boolean).join(" · ")}</p>
      {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}

      {s && (
        <div className={`${TARJETA} mt-4 space-y-1.5 text-sm`}>
          <Fila t="Estado" v={vencimientoTexto(s)} />
          <ResumenSucursales sus={s} />
          {s.estado === "sin_cargo" && <Fila t="Cobro" v="Bonificada (100%)" fuerte />}
          <Fila t="Prueba hasta" v={fechaCorta(s.prueba_hasta)} />
          <Fila t="Pagado hasta" v={fechaCorta(s.pagado_hasta)} />
          {s.ultimo_cobro && <Fila t="Último cobro" v={`${pesos(s.ultimo_cobro.monto)} · ${fechaCorta(s.ultimo_cobro.fecha)}`} />}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setPanel(panel === "cobro" ? null : "cobro")} className={BOTON}>
          Registrar cobro
        </button>
        <button type="button" onClick={() => setPanel(panel === "condicion" ? null : "condicion")} className={BOTON_SUAVE + " h-11"}>
          Condición comercial
        </button>
      </div>
      {panel === "cobro" && s && <FormCobro negocio={negocio.id} sugerido={s.monto_mensual} listo={listo} />}
      {panel === "condicion" && <FormCondicion negocio={negocio.id} listo={listo} />}

      {d && (
        <>
          <Titulo>Sucursales</Titulo>
          <div className="space-y-1.5">
            {d.sucursales.map((b) => (
              <div key={b.id} className={`${TARJETA} flex items-center justify-between gap-3 py-2.5 text-sm`}>
                <span className="min-w-0 truncate text-white">{b.nombre}{b.principal ? " · principal" : ""}</span>
                <span className="shrink-0 text-xs text-white/45">{b.activa ? `desde ${fechaCorta(b.desde)}` : "inactiva"}</span>
              </div>
            ))}
          </div>

          <Titulo>Condiciones comerciales</Titulo>
          {d.condiciones.length === 0 && <p className="text-sm text-white/55">Ninguna.</p>}
          <div className="space-y-1.5">
            {d.condiciones.map((c) => (
              <CondicionFila key={c.id} c={c} listo={cargar} />
            ))}
          </div>

          <Titulo>Cobros</Titulo>
          {d.cobros.length === 0 && <p className="text-sm text-white/55">Todavía no hay cobros.</p>}
          <div className="space-y-1.5">
            {d.cobros.map((c) => (
              <CobroFila key={c.id} c={c} listo={cargar} />
            ))}
          </div>

          <Titulo>Historial</Titulo>
          {d.historial.length === 0 && <p className="text-sm text-white/55">Sin cambios todavía.</p>}
          <div className="space-y-1.5">
            {d.historial.map((h) => (
              <div key={h.id} className={`${TARJETA} py-2.5 text-sm`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-white">{ACCIONES[h.accion] ?? h.accion}</span>
                  <span className="shrink-0 text-xs text-white/45">{fechaCorta(h.created_at)}</span>
                </div>
                {h.motivo && <div className="mt-0.5 text-white/60">{h.motivo}</div>}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Titulo({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-white/50">{children}</h2>;
}

function Fila({ t, v, fuerte }: { t: string; v: string; fuerte?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/60">{t}</span>
      <span className={fuerte ? "font-semibold text-white" : "text-white/85"}>{v}</span>
    </div>
  );
}

function FormCobro({ negocio, sugerido, listo }: { negocio: string; sugerido: number; listo: () => void }) {
  const [meses, setMeses] = React.useState("1");
  const [monto, setMonto] = React.useState(String(sugerido || ""));
  const [medio, setMedio] = React.useState("transferencia");
  const [referencia, setReferencia] = React.useState("");
  const [notas, setNotas] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const cambiarMeses = (v: string) => {
    setMeses(v);
    const n = Number(v);
    if (n >= 1) setMonto(String(Math.round(sugerido * n)));
  };
  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await adminRegistrarCobro({ negocio, meses: Number(meses), monto: Number(monto), medio, referencia, notas });
      listo();
    } catch (e) {
      setError(textoError(e));
    } finally {
      setGuardando(false);
    }
  };
  return (
    <div className={`${TARJETA} mt-3 space-y-2`}>
      <p className="text-sm text-white/60">El período empieza el día siguiente al vencimiento actual (o hoy, si el servicio ya está suspendido).</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm text-white/70">
          Meses
          <input value={meses} onChange={(e) => cambiarMeses(e.target.value)} inputMode="numeric" className={`${CAMPO} mt-1`} />
        </label>
        <label className="block text-sm text-white/70">
          Monto
          <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" className={`${CAMPO} mt-1`} />
        </label>
      </div>
      <select value={medio} onChange={(e) => setMedio(e.target.value)} className={CAMPO}>
        {MEDIOS.map((m) => (
          <option key={m.valor} value={m.valor} className="bg-zinc-900">
            {m.texto}
          </option>
        ))}
      </select>
      <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Referencia o número de operación (opcional)" className={CAMPO} />
      <input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Notas (opcional)" className={CAMPO} />
      {error && <p className="text-sm text-rose-300">{error}</p>}
      <button type="button" disabled={guardando || !(Number(meses) >= 1) || !(Number(monto) >= 0) || monto === ""} onClick={guardar} className={`${BOTON} w-full`}>
        {guardando ? "Guardando…" : "Registrar cobro"}
      </button>
    </div>
  );
}

const TIPOS_FORM: TipoCondicion[] = ["extension_prueba", "sin_cargo", "descuento_pct", "descuento_monto", "precio_especial", "suspension"];

function FormCondicion({ negocio, listo }: { negocio: string; listo: () => void }) {
  const [tipo, setTipo] = React.useState<TipoCondicion>("extension_prueba");
  const [valor, setValor] = React.useState("");
  const [hasta, setHasta] = React.useState("");
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const conValor = tipo !== "sin_cargo" && tipo !== "suspension";
  const conHasta = tipo !== "extension_prueba";
  const etiqueta = tipo === "extension_prueba" ? "Días extra" : tipo === "descuento_pct" ? "Porcentaje" : "Monto";
  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await adminAgregarCondicion({ negocio, tipo, valor: conValor ? Number(valor) : null, hasta: conHasta ? hasta || null : null, motivo });
      listo();
    } catch (e) {
      setError(textoError(e));
    } finally {
      setGuardando(false);
    }
  };
  return (
    <div className={`${TARJETA} mt-3 space-y-2`}>
      <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoCondicion)} className={CAMPO}>
        {TIPOS_FORM.map((t) => (
          <option key={t} value={t} className="bg-zinc-900">
            {TIPO_CONDICION[t]}
          </option>
        ))}
      </select>
      {conValor && (
        <label className="block text-sm text-white/70">
          {etiqueta}
          <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className={`${CAMPO} mt-1`} />
        </label>
      )}
      {conHasta && (
        <label className="block text-sm text-white/70">
          Hasta (vacío = sin fecha de fin)
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={`${CAMPO} mt-1`} />
        </label>
      )}
      <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" className={CAMPO} />
      {error && <p className="text-sm text-rose-300">{error}</p>}
      <button type="button" disabled={guardando || !motivo.trim() || (conValor && valor === "")} onClick={guardar} className={`${BOTON} w-full`}>
        {guardando ? "Guardando…" : "Aplicar"}
      </button>
    </div>
  );
}

function useBaja(accion: (motivo: string) => Promise<void>, listo: () => void) {
  const [abierto, setAbierto] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);
  const confirmar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await accion(motivo);
      setAbierto(false);
      listo();
    } catch (e) {
      setError(textoError(e));
    } finally {
      setGuardando(false);
    }
  };
  return { abierto, setAbierto, motivo, setMotivo, error, guardando, confirmar };
}

function FormBaja({ b, texto }: { b: ReturnType<typeof useBaja>; texto: string }) {
  if (!b.abierto) return null;
  return (
    <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
      <input value={b.motivo} onChange={(e) => b.setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" className={CAMPO} />
      {b.error && <p className="text-sm text-rose-300">{b.error}</p>}
      <button type="button" disabled={b.guardando || !b.motivo.trim()} onClick={b.confirmar} className={`${BOTON} w-full`}>
        {b.guardando ? "Guardando…" : texto}
      </button>
    </div>
  );
}

function CondicionFila({ c, listo }: { c: DetalleNegocio["condiciones"][number]; listo: () => void }) {
  const b = useBaja((m) => adminBajaCondicion(c.id, m), listo);
  const valor =
    c.tipo === "extension_prueba" ? `+${c.valor} días` : c.tipo === "descuento_pct" ? `${c.valor}%` : c.valor != null ? pesos(Number(c.valor)) : "";
  return (
    <div className={`${TARJETA} py-2.5 text-sm ${c.baja_at ? "opacity-55" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-white">
          {TIPO_CONDICION[c.tipo]} {valor}
        </span>
        {c.baja_at ? (
          <span className="shrink-0 text-xs text-white/45">dada de baja</span>
        ) : (
          <button type="button" onClick={() => b.setAbierto(!b.abierto)} className="shrink-0 text-xs font-semibold text-rose-300">
            {c.tipo === "suspension" ? "Reactivar" : "Quitar"}
          </button>
        )}
      </div>
      <div className="mt-0.5 text-white/60">
        {c.tipo === "extension_prueba" ? `desde ${fechaCorta(c.desde)}` : `${fechaCorta(c.desde)} → ${c.hasta ? fechaCorta(c.hasta) : "sin fin"}`} · {c.motivo}
      </div>
      {c.baja_motivo && <div className="mt-0.5 text-xs text-white/45">Baja: {c.baja_motivo}</div>}
      <FormBaja b={b} texto={c.tipo === "suspension" ? "Reactivar" : "Quitar condición"} />
    </div>
  );
}

function CobroFila({ c, listo }: { c: DetalleNegocio["cobros"][number]; listo: () => void }) {
  const b = useBaja((m) => adminAnularCobro(c.id, m), listo);
  const medio = MEDIOS.find((m) => m.valor === c.medio)?.texto ?? c.medio;
  return (
    <div className={`${TARJETA} py-2.5 text-sm ${c.estado === "anulado" ? "opacity-55" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-white">{pesos(Number(c.monto))}</span>
        {c.estado === "anulado" ? (
          <span className="shrink-0 text-xs text-white/45">anulado</span>
        ) : (
          <button type="button" onClick={() => b.setAbierto(!b.abierto)} className="shrink-0 text-xs font-semibold text-rose-300">
            Anular
          </button>
        )}
      </div>
      <div className="mt-0.5 text-white/60">
        {fechaCorta(c.periodo_desde)} → {fechaCorta(c.periodo_hasta)} · {c.meses} {c.meses === 1 ? "mes" : "meses"} · {medio}
      </div>
      <div className="mt-0.5 text-xs text-white/45">
        {[`cargado ${fechaCorta(c.created_at)}`, c.referencia, c.notas, c.anulado_motivo ? `anulado: ${c.anulado_motivo}` : null].filter(Boolean).join(" · ")}
      </div>
      <FormBaja b={b} texto="Anular cobro" />
    </div>
  );
}

function Precios({ config, volver }: { config: ConfigComercial; volver: () => void }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const [v, setV] = React.useState({
    individual: String(config.precio_individual),
    equipo: String(config.precio_equipo),
    negocio: String(config.precio_negocio),
    maxIndividual: String(config.max_individual),
    maxEquipo: String(config.max_equipo),
    prueba: String(config.dias_prueba),
    gracia: String(config.dias_gracia),
  });
  const [desde, setDesde] = React.useState(hoy);
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const campo = (k: keyof typeof v, titulo: string, modo: "decimal" | "numeric" = "decimal") => (
    <label className="block text-sm text-white/70">
      {titulo}
      <input value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} inputMode={modo} className={`${CAMPO} mt-1`} />
    </label>
  );
  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await adminConfigPlanes({
        individual: Number(v.individual),
        equipo: Number(v.equipo),
        negocio: Number(v.negocio),
        maxIndividual: Number(v.maxIndividual),
        maxEquipo: Number(v.maxEquipo),
        prueba: Number(v.prueba),
        gracia: Number(v.gracia),
        desde,
        motivo,
      });
      volver();
    } catch (e) {
      setError(textoError(e));
    } finally {
      setGuardando(false);
    }
  };
  return (
    <section>
      <button type="button" onClick={volver} className="mb-3 flex items-center gap-1.5 text-sm text-white/70">
        <ArrowLeft className="h-4 w-4" /> Negocios
      </button>
      <h1 className="font-display text-2xl font-semibold text-white">Precios</h1>
      <DatosTransferenciaForm />
      <p className="mt-4 text-sm text-white/60">
        Planes por sucursal por mes, vigentes desde el {fechaCorta(config.vigente_desde)}. El plan de cada sucursal sale de sus integrantes
        activos. Un cambio rige desde la fecha que elijas y no modifica cobros ya hechos.
      </p>
      <div className={`${TARJETA} mt-3 space-y-2`}>
        <div className="grid grid-cols-2 gap-2">
          {campo("individual", "Individual $")}
          {campo("maxIndividual", "Hasta integrantes", "numeric")}
          {campo("equipo", "Equipo $")}
          {campo("maxEquipo", "Hasta integrantes", "numeric")}
        </div>
        {campo("negocio", "Negocio $ (integrantes ilimitados)")}
        <div className="grid grid-cols-2 gap-2">
          {campo("prueba", "Días de prueba", "numeric")}
          {campo("gracia", "Días de gracia", "numeric")}
        </div>
        <label className="block text-sm text-white/70">
          Rige desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={`${CAMPO} mt-1`} />
        </label>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" className={CAMPO} />
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <button type="button" disabled={guardando || !motivo.trim()} onClick={guardar} className={`${BOTON} w-full`}>
          {guardando ? "Guardando…" : "Guardar precios"}
        </button>
      </div>
    </section>
  );
}

/** Avisos «Ya transferí» de los negocios: registrar como cobro (se puede ajustar meses e importe) o descartar con motivo. */
function AvisoFila({ a, listo }: { a: AvisoPago; listo: () => void }) {
  const [modo, setModo] = React.useState<"registrar" | "descartar" | null>(null);
  const [meses, setMeses] = React.useState(String(a.meses));
  const [monto, setMonto] = React.useState(String(a.monto));
  const [motivo, setMotivo] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const confirmar = async () => {
    setError(null);
    try {
      if (modo === "registrar") await adminRegistrarAviso(a.id, Number(meses), Number(monto));
      else await adminDescartarAviso(a.id, motivo);
      setModo(null);
      listo();
    } catch (e) {
      setError(textoError(e));
    }
  };
  return (
    <div className="rounded-2xl border border-amber-300/30 bg-amber-400/[0.06] px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-semibold text-white">{a.negocio}</span>
        <span className="shrink-0 font-semibold text-white">{pesos(a.monto)}</span>
      </div>
      <div className="mt-0.5 text-white/60">
        {[`${a.meses} ${a.meses === 1 ? "mes" : "meses"}`, fechaCorta(a.fecha), a.referencia ? `op. ${a.referencia}` : null].filter(Boolean).join(" · ")}
      </div>
      {a.detalle?.sucursales?.length ? (
        <div className="mt-1.5 space-y-0.5 text-white/70">
          {a.detalle.sucursales.map((d) => (
            <div key={d.id ?? d.nombre} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">
                {d.nombre} · {PLANES[d.plan]}
              </span>
              <span className="shrink-0 tabular-nums">{pesos(d.precio)}</span>
            </div>
          ))}
          {a.detalle.descuento > 0 && <div className="text-right">Descuento − {pesos(a.detalle.descuento)}</div>}
        </div>
      ) : null}
      {!modo && (
        <div className="mt-2 flex flex-wrap gap-2">
          {a.comprobante_path && (
            <button
              type="button"
              onClick={() => {
                const w = window.open("", "_blank");
                urlComprobante(a.comprobante_path!)
                  .then((u) => (w ? (w.location.href = u) : window.location.assign(u)))
                  .catch((e) => {
                    w?.close();
                    setError(textoError(e));
                  });
              }}
              className="h-9 rounded-full bg-white/10 px-3 text-xs font-semibold text-white"
            >
              Ver comprobante
            </button>
          )}
          <button type="button" onClick={() => setModo("registrar")} className="h-9 rounded-full bg-emerald-500/20 px-3 text-xs font-semibold text-emerald-200">
            Aprobar
          </button>
          <button type="button" onClick={() => setModo("descartar")} className="h-9 rounded-full bg-rose-500/15 px-3 text-xs font-semibold text-rose-200">
            Rechazar
          </button>
        </div>
      )}
      {!modo && error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      {modo && (
        <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
          {modo === "registrar" ? (
            <div className="grid grid-cols-2 gap-2">
              <input value={meses} onChange={(e) => setMeses(e.target.value)} inputMode="numeric" aria-label="Meses" className={CAMPO} />
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" aria-label="Monto recibido" className={CAMPO} />
            </div>
          ) : (
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" className={CAMPO} />
          )}
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <button
            type="button"
            onClick={confirmar}
            disabled={modo === "descartar" ? !motivo.trim() : !(Number(meses) >= 1) || !(Number(monto) > 0)}
            className={`${BOTON} w-full`}
          >
            {modo === "registrar" ? "Aprobar y renovar" : "Rechazar comprobante"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Datos de transferencia de Clippr que ven los negocios en Mi suscripción. */
function DatosTransferenciaForm() {
  const [d, setD] = React.useState<DatosTransferencia | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  React.useEffect(() => {
    adminAvisosPago().then((x) => setD(x.transferencia)).catch(() => {});
  }, []);
  if (!d) return null;
  const set = (k: keyof DatosTransferencia) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });
  const guardar = async () => {
    setAviso(null);
    try {
      await adminDatosTransferencia(d);
      setAviso("Guardado. Los negocios ya los ven en Mi suscripción.");
    } catch (e) {
      setAviso(textoError(e));
    }
  };
  return (
    <div className={`${TARJETA} mt-4 space-y-2`}>
      <div className="text-sm font-semibold text-white">Datos para transferir</div>
      <input value={d.alias ?? ""} onChange={set("alias")} placeholder="Alias" className={CAMPO} />
      <input value={d.cbu ?? ""} onChange={set("cbu")} placeholder="CBU / CVU" inputMode="numeric" className={CAMPO} />
      <input value={d.titular ?? ""} onChange={set("titular")} placeholder="Titular" className={CAMPO} />
      <div className="grid grid-cols-2 gap-2">
        <input value={d.cuit ?? ""} onChange={set("cuit")} placeholder="CUIT" className={CAMPO} />
        <input value={d.banco ?? ""} onChange={set("banco")} placeholder="Banco o billetera" className={CAMPO} />
      </div>
      <input value={d.instrucciones ?? ""} onChange={set("instrucciones")} placeholder="Indicación extra (opcional)" className={CAMPO} />
      {aviso && <p className="text-sm text-white/70">{aviso}</p>}
      <button type="button" onClick={guardar} className={`${BOTON} w-full`}>
        Guardar datos
      </button>
    </div>
  );
}
