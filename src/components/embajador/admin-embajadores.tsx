// Panel Clippr → Embajadores. Solo administradores de la plataforma (el servidor lo verifica en cada función).
// Porcentajes por categoría, autorización de influencers, porcentaje individual, suspensión, corrección de atribuciones
// y el historial de cada cambio comercial. Cada cambio pide un motivo.
import * as React from "react";
import {
  adminActualizarEmbajador,
  adminConfigEmbajadores,
  adminConfirmarAtribucion,
  adminCorregirAtribucion,
  adminEmbajadores,
  adminHistorial,
  adminPorcentajeCategoria,
  porcentajeTexto,
  type AdminEmbajador,
  type AdminEmbajadoresDatos,
  type AdminHistorial,
  type AdminNegocio,
} from "@/lib/embajador";
import { AdminComisiones } from "@/components/embajador/admin-comisiones";

const TARJETA = "rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3";
const CAMPO = "h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base text-white outline-none focus:border-violet-400/60";
const BOTON = "h-11 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 text-sm font-bold text-white disabled:opacity-50";
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

const ACCIONES: Record<string, string> = {
  alta: "Se sumó al programa",
  liquidacion_preparada: "Liquidación preparada",
  liquidacion_pagada: "Liquidación transferida",
  liquidacion_anulada: "Liquidación anulada",
  config_comisiones: "Plazos de comisiones",
  embajador_actualizado: "Participante actualizado",
  porcentaje_categoria: "Porcentaje de categoría",
  configuracion: "Configuración del programa",
  atribucion: "Negocio registrado con código",
  atribucion_rechazada: "Código rechazado al registrarse",
  atribucion_corregida: "Atribución corregida",
  atribucion_en_revision: "Se sumó al negocio que recomendó",
  atribucion_confirmada: "Recomendación confirmada",
  datos_cobro_actualizados: "Actualizó sus datos de cobro",
};
const MOTIVOS_RECHAZO: Record<string, string> = {
  es_el_dueno: "autorreferido: es el dueño",
  mismo_correo: "autorreferido: mismo correo",
  integra_el_equipo: "autorreferido: integra el equipo",
  mismo_telefono: "autorreferido: mismo teléfono",
  codigo_inexistente_o_suspendido: "código inexistente o suspendido",
};

function Titulo({ children, detalle }: { children: React.ReactNode; detalle?: string }) {
  return (
    <div className="mb-2 mt-6 first:mt-0">
      <h2 className="font-display text-lg font-semibold text-white">{children}</h2>
      {detalle ? <p className="text-sm text-white/55">{detalle}</p> : null}
    </div>
  );
}

function Motivo({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return <input value={valor} onChange={(e) => onChange(e.target.value)} placeholder="Motivo del cambio (obligatorio)" className={CAMPO} />;
}

export function AdminEmbajadores() {
  const [datos, setDatos] = React.useState<AdminEmbajadoresDatos | null>(null);
  const [historial, setHistorial] = React.useState<AdminHistorial[] | null>(null);
  const [error, setError] = React.useState("");
  const [vista, setVista] = React.useState<"embajadores" | "negocios" | "programa" | "historial">("embajadores");

  const cargar = React.useCallback(() => {
    setError("");
    adminEmbajadores().then(setDatos).catch((e: Error) => setError(e.message));
    adminHistorial().then(setHistorial).catch(() => setHistorial([]));
  }, []);
  React.useEffect(cargar, [cargar]);

  if (error) return <p className="text-sm text-rose-300">No se pudo cargar: {error}</p>;
  if (!datos) return <p className="text-sm text-white/60">Cargando…</p>;

  return (
    <section>
      <AdminComisiones />
      <h1 className="font-display text-2xl font-semibold text-white">Programa de referidos</h1>
      <p className="mt-1 text-sm text-white/60">
        Programa Recomendá y ganá · {datos.embajadores.length} {datos.embajadores.length === 1 ? "embajador" : "embajadores"} ·{" "}
        {datos.negocios.filter((n) => n.embajador_id).length} negocios recomendados
      </p>
      {datos.negocios.some((n) => n.revision === "pendiente") ? (
        <button type="button" onClick={() => setVista("negocios")} className="mt-3 w-full rounded-2xl border border-amber-300/30 bg-amber-400/10 px-4 py-3 text-left text-sm text-amber-200">
          {datos.negocios.filter((n) => n.revision === "pendiente").length} para revisar: quien lo recomendó se sumó al equipo de ese negocio.
        </button>
      ) : null}
      <div className="my-4 grid grid-cols-4 gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1">
        {(["embajadores", "negocios", "programa", "historial"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={vista === v}
            onClick={() => setVista(v)}
            className={`h-9 rounded-full text-xs font-semibold sm:text-sm ${vista === v ? "bg-violet-500/30 text-white" : "text-white/60"}`}
          >
            {v === "embajadores" ? "Personas" : v === "negocios" ? "Negocios" : v === "programa" ? "Programa" : "Historial"}
          </button>
        ))}
      </div>
      {vista === "embajadores" && <Personas datos={datos} onCambio={cargar} />}
      {vista === "negocios" && <Negocios datos={datos} onCambio={cargar} />}
      {vista === "programa" && <Programa datos={datos} onCambio={cargar} />}
      {vista === "historial" && <Historial items={historial} datos={datos} />}
    </section>
  );
}

function Personas({ datos, onCambio }: { datos: AdminEmbajadoresDatos; onCambio: () => void }) {
  const [abierto, setAbierto] = React.useState<string | null>(null);
  const [busca, setBusca] = React.useState("");
  const lista = datos.embajadores.filter((e) =>
    [e.nombre, e.email, e.codigo].some((t) => (t ?? "").toLowerCase().includes(busca.trim().toLowerCase())),
  );
  return (
    <div className="space-y-2">
      <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nombre, correo o código" className={CAMPO} />
      {lista.length === 0 ? <p className="py-4 text-center text-sm text-white/60">No hay participantes.</p> : null}
      {lista.map((e) => (
        <div key={e.id} className={TARJETA}>
          <button type="button" onClick={() => setAbierto(abierto === e.id ? null : e.id)} className="block w-full text-left">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-base font-semibold text-white">{e.nombre}</span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                  e.estado === "suspendido"
                    ? "bg-rose-400/15 text-rose-200 ring-rose-300/30"
                    : e.categoria_id === "influencer"
                      ? "bg-pink-400/15 text-pink-200 ring-pink-300/30"
                      : "bg-violet-400/15 text-violet-200 ring-violet-300/30"
                }`}
              >
                {e.estado === "suspendido" ? "Suspendido" : `${datos.categorias.find((c) => c.id === e.categoria_id)?.nombre ?? e.categoria_id} · ${porcentajeTexto(e.porcentaje)}`}
              </span>
            </div>
            <div className="mt-0.5 truncate text-sm text-white/70">
              {e.codigo} · {e.recomendados} {e.recomendados === 1 ? "recomendado" : "recomendados"}
              {e.porcentaje_individual !== null ? " · % individual" : ""}
            </div>
            <div className="mt-0.5 truncate text-xs text-white/45">
              {[e.email, e.tiene_negocio ? "con negocio o equipo" : "independiente", e.datos_cobro ? "datos de cobro cargados" : "sin datos de cobro"].filter(Boolean).join(" · ")}
            </div>
          </button>
          {abierto === e.id ? <EditarEmbajador e={e} datos={datos} onListo={() => { setAbierto(null); onCambio(); }} /> : null}
        </div>
      ))}
    </div>
  );
}

function EditarEmbajador({ e, datos, onListo }: { e: AdminEmbajador; datos: AdminEmbajadoresDatos; onListo: () => void }) {
  const [categoria, setCategoria] = React.useState(e.categoria_id);
  const [individual, setIndividual] = React.useState(e.porcentaje_individual === null ? "" : String(e.porcentaje_individual));
  const [estado, setEstado] = React.useState(e.estado);
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState("");
  const cat = datos.categorias.find((c) => c.id === categoria);

  async function guardar() {
    const pct = individual.trim() === "" ? null : Number(individual.replace(",", "."));
    if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) return setError("El porcentaje va de 0 a 100.");
    setGuardando(true);
    setError("");
    try {
      await adminActualizarEmbajador({ id: e.id, categoria, porcentajeIndividual: pct, estado, motivo });
      onListo();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
      <label className="block text-sm text-white/70">
        Categoría
        <select value={categoria} onChange={(ev) => setCategoria(ev.target.value)} className={`${CAMPO} mt-1`}>
          {datos.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre} · {porcentajeTexto(c.porcentaje)}
              {c.solo_admin ? " (autorizada por Clippr)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-white/70">
        Porcentaje individual (vacío = el de la categoría{cat ? `, ${porcentajeTexto(cat.porcentaje)}` : ""})
        <input value={individual} onChange={(ev) => setIndividual(ev.target.value)} inputMode="decimal" placeholder="Ej.: 15" className={`${CAMPO} mt-1`} />
      </label>
      <label className="block text-sm text-white/70">
        Estado
        <select value={estado} onChange={(ev) => setEstado(ev.target.value as typeof estado)} className={`${CAMPO} mt-1`}>
          <option value="activo">Activo</option>
          <option value="suspendido">Suspendido (su código deja de valer para registros nuevos)</option>
        </select>
      </label>
      <Motivo valor={motivo} onChange={setMotivo} />
      <p className="text-xs text-white/45">Los cambios de porcentaje valen solo para cobros futuros.</p>
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      <button type="button" disabled={guardando || motivo.trim().length < 3} onClick={() => void guardar()} className={BOTON}>
        {guardando ? "Guardando…" : "Guardar cambios"}
      </button>
    </div>
  );
}

function Negocios({ datos, onCambio }: { datos: AdminEmbajadoresDatos; onCambio: () => void }) {
  const [abierto, setAbierto] = React.useState<string | null>(null);
  const nombreDe = (id: string | null) => datos.embajadores.find((e) => e.id === id);
  return (
    <div className="space-y-2">
      <p className="text-sm text-white/55">La atribución queda fija al registrarse el negocio y vale para todas sus sucursales. Solo se corrige desde acá, con motivo.</p>
      {datos.negocios.map((n) => {
        const emb = nombreDe(n.embajador_id);
        return (
          <div key={n.id} className={TARJETA}>
            <button type="button" onClick={() => setAbierto(abierto === n.id ? null : n.id)} className="block w-full text-left">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-base font-semibold text-white">{n.nombre}</span>
                <span className="shrink-0 text-xs text-white/45">{FECHA.format(new Date(n.registrado))}</span>
              </div>
              <div className="mt-0.5 truncate text-sm text-white/70">
                {emb ? `${emb.nombre} · ${n.codigo}${n.origen === "correccion" ? " · corregido" : ""}${n.revision === "confirmada" ? " · confirmada" : ""}` : "Sin recomendación"}
              </div>
              {n.revision === "pendiente" ? (
                <div className="mt-1 text-xs font-semibold text-amber-300">Para revisar: {emb?.nombre ?? "quien lo recomendó"} se sumó al equipo de este negocio</div>
              ) : null}
            </button>
            {abierto === n.id ? <CorregirAtribucion negocio={n} datos={datos} onListo={() => { setAbierto(null); onCambio(); }} /> : null}
          </div>
        );
      })}
    </div>
  );
}

function CorregirAtribucion({ negocio, datos, onListo }: { negocio: AdminNegocio; datos: AdminEmbajadoresDatos; onListo: () => void }) {
  const [embajador, setEmbajador] = React.useState(negocio.embajador_id ?? "");
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState("");
  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await adminCorregirAtribucion(negocio.id, embajador || null, motivo);
      onListo();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  async function confirmar() {
    setGuardando(true);
    setError("");
    try {
      await adminConfirmarAtribucion(negocio.id, motivo);
      onListo();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
      {negocio.revision === "pendiente" ? (
        <p className="text-sm text-white/60">
          La recomendación se conserva y sus comisiones quedan retenidas hasta que decidas. Si es legítima, confirmala; si fue un
          autorreferido, corregila a «Sin embajador» o a quien corresponda.
        </p>
      ) : null}
      <select value={embajador} onChange={(e) => setEmbajador(e.target.value)} className={CAMPO}>
        <option value="">Sin recomendación</option>
        {datos.embajadores.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nombre} · {e.codigo}
          </option>
        ))}
      </select>
      <Motivo valor={motivo} onChange={setMotivo} />
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      <button type="button" disabled={guardando || motivo.trim().length < 3 || embajador === (negocio.embajador_id ?? "")} onClick={() => void guardar()} className={BOTON}>
        {guardando ? "Guardando…" : "Corregir atribución"}
      </button>
      {negocio.revision === "pendiente" ? (
        <button type="button" disabled={guardando || motivo.trim().length < 3 || embajador !== (negocio.embajador_id ?? "")} onClick={() => void confirmar()} className={`${BOTON} ml-2`}>
          Confirmar recomendación
        </button>
      ) : null}
    </div>
  );
}

function Programa({ datos, onCambio }: { datos: AdminEmbajadoresDatos; onCambio: () => void }) {
  return (
    <div className="space-y-2">
      <Titulo detalle="Porcentaje sobre el neto cobrado. Un cambio vale solo para cobros futuros.">Categorías</Titulo>
      {datos.categorias.map((c) => (
        <EditarCategoria key={c.id} id={c.id} nombre={c.nombre} porcentaje={c.porcentaje} soloAdmin={c.solo_admin} predeterminada={c.es_predeterminada} onListo={onCambio} />
      ))}
      <Titulo detalle="Cuántos días recuerda el navegador el código de quien abrió un enlace de recomendación.">Enlace de recomendación</Titulo>
      <EditarVigencia dias={datos.config.dias_vigencia_enlace} onListo={onCambio} />
    </div>
  );
}

function EditarCategoria(p: { id: string; nombre: string; porcentaje: number; soloAdmin: boolean; predeterminada: boolean; onListo: () => void }) {
  const [valor, setValor] = React.useState(String(p.porcentaje));
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState("");
  const numero = Number(valor.replace(",", "."));
  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await adminPorcentajeCategoria(p.id, numero, motivo);
      setMotivo("");
      p.onListo();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <div className={`${TARJETA} space-y-2`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-semibold text-white">{p.nombre}</span>
        <span className="text-xs text-white/45">{p.predeterminada ? "Al sumarse" : p.soloAdmin ? "Solo la asignás vos" : ""}</span>
      </div>
      <div className="flex gap-2">
        <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" aria-label={`Porcentaje de ${p.nombre}`} className={`${CAMPO} w-28`} />
        <span className="self-center text-white/60">%</span>
      </div>
      <Motivo valor={motivo} onChange={setMotivo} />
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      <button
        type="button"
        disabled={guardando || motivo.trim().length < 3 || !Number.isFinite(numero) || numero === Number(p.porcentaje)}
        onClick={() => void guardar()}
        className={BOTON}
      >
        {guardando ? "Guardando…" : "Guardar porcentaje"}
      </button>
    </div>
  );
}

function EditarVigencia({ dias, onListo }: { dias: number; onListo: () => void }) {
  const [valor, setValor] = React.useState(String(dias));
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);
  const [error, setError] = React.useState("");
  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await adminConfigEmbajadores(Number(valor), motivo);
      setMotivo("");
      onListo();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <div className={`${TARJETA} space-y-2`}>
      <div className="flex gap-2">
        <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="numeric" aria-label="Días de vigencia del enlace" className={`${CAMPO} w-28`} />
        <span className="self-center text-white/60">días</span>
      </div>
      <Motivo valor={motivo} onChange={setMotivo} />
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      <button type="button" disabled={guardando || motivo.trim().length < 3 || Number(valor) === dias} onClick={() => void guardar()} className={BOTON}>
        {guardando ? "Guardando…" : "Guardar"}
      </button>
    </div>
  );
}

function Historial({ items, datos }: { items: AdminHistorial[] | null; datos: AdminEmbajadoresDatos }) {
  if (!items) return <p className="text-sm text-white/60">Cargando…</p>;
  if (items.length === 0) return <p className="py-4 text-center text-sm text-white/60">Todavía no hay cambios registrados.</p>;
  const cat = (id: unknown) => datos.categorias.find((c) => c.id === id)?.nombre ?? String(id ?? "");
  const detalle = (h: AdminHistorial) => {
    const a = h.antes ?? {};
    const d = h.despues ?? {};
    if (h.accion === "embajador_actualizado") {
      const partes: string[] = [];
      if (a.categoria !== d.categoria) partes.push(`${cat(a.categoria)} → ${cat(d.categoria)}`);
      if (a.porcentaje_individual !== d.porcentaje_individual)
        partes.push(`% individual ${a.porcentaje_individual ?? "—"} → ${d.porcentaje_individual ?? "—"}`);
      if (a.estado !== d.estado) partes.push(`${a.estado} → ${d.estado}`);
      return partes.join(" · ");
    }
    if (h.accion === "porcentaje_categoria") return `${cat(h.categoria_id)}: ${a.porcentaje}% → ${d.porcentaje}%`;
    if (h.accion === "configuracion") return `Vigencia del enlace: ${a.dias_vigencia_enlace} → ${d.dias_vigencia_enlace} días`;
    if (h.accion === "atribucion_rechazada") return `${String(d.codigo ?? "")} · ${MOTIVOS_RECHAZO[h.motivo ?? ""] ?? h.motivo ?? ""}`;
    if (h.accion === "atribucion_corregida") return `${String(a.codigo ?? "sin recomendación")} → ${String(d.codigo ?? "sin recomendación")}`;
    if (h.accion === "atribucion") return String(d.codigo ?? "");
    if (h.accion === "atribucion_en_revision") return `rol: ${String(d.rol ?? "")}`;
    return "";
  };
  return (
    <div className="space-y-2">
      {items.map((h) => (
        <div key={h.id} className={TARJETA}>
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-sm font-semibold text-white">{ACCIONES[h.accion] ?? h.accion}</span>
            <span className="shrink-0 text-xs text-white/45">{FECHA.format(new Date(h.creado_en))}</span>
          </div>
          <div className="mt-0.5 text-sm text-white/70">{[h.embajador, h.negocio, detalle(h)].filter(Boolean).join(" · ")}</div>
          {h.motivo && h.accion !== "atribucion_rechazada" && h.accion !== "atribucion_en_revision" ? <div className="mt-0.5 text-xs text-white/50">Motivo: {h.motivo}</div> : null}
          {h.actor ? <div className="mt-0.5 text-xs text-white/40">Por {h.actor}</div> : null}
        </div>
      ))}
    </div>
  );
}
