import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import QRCode from "qrcode";
import { Calculator, Copy, Download, Gift, Info, Loader2, Minus, Plus, Search, Share2, Stamp, Trash2, Trophy, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Toggle } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { TarjetaSellos } from "@/components/fidelizacion/tarjeta-sellos";
import { cn } from "@/lib/utils";
import {
  COLORES_TARJETA,
  MODALIDADES,
  MODOS_CORREO,
  PROGRAMA_INICIAL,
  TIPOS_RECOMPENSA,
  costoTarjeta,
  descripcionRecompensa,
  problemaRecompensas,
  type RecompensaConfig,
  cargarPanel,
  cargarPrograma,
  enlacePrograma,
  guardarPrograma,
  mensajeError,
  type Negocio,
  type Panel,
  type Programa,
} from "@/lib/fidelizacion";

type Pestana = "panel" | "ajustes" | "compartir";

export function FidelizacionSection() {
  const { businessId } = useAuth();
  const [cargando, setCargando] = React.useState(true);
  const [guardado, setGuardado] = React.useState<Programa | null>(null);
  const [programa, setPrograma] = React.useState<Programa>(PROGRAMA_INICIAL);
  const [puede, setPuede] = React.useState(false);
  const [slug, setSlug] = React.useState<string | null>(null);
  const [negocio, setNegocio] = React.useState<Negocio | null>(null);
  const [pestana, setPestana] = React.useState<Pestana>("panel");
  const [errorCarga, setErrorCarga] = React.useState(false);
  const [intento, setIntento] = React.useState(0);

  React.useEffect(() => {
    if (!businessId) return;
    setErrorCarga(false);
    setCargando(true);
    void cargarPrograma(businessId)
      .then((r) => {
        setGuardado(r.programa);
        if (r.programa) setPrograma({ ...PROGRAMA_INICIAL, ...r.programa, diseno: { ...PROGRAMA_INICIAL.diseno, ...r.programa.diseno } });
        setPuede(r.puede_configurar);
        setSlug(r.slug);
        setNegocio(r.negocio);
        if (!r.programa) setPestana("ajustes");
      })
      .catch(() => setErrorCarga(true))
      .finally(() => setCargando(false));
  }, [businessId, intento]);

  if (cargando)
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="cj-violeta h-6 w-6 animate-spin" />
      </div>
    );
  if (errorCarga)
    return (
      <div className="cj-tarjeta space-y-3 p-6 text-center">
        <p className="cj-texto text-sm font-semibold">No se pudo cargar la fidelización.</p>
        <button type="button" onClick={() => setIntento((n) => n + 1)} className="cj-simulador-boton h-11 rounded-full px-5 text-sm font-semibold">
          Reintentar
        </button>
      </div>
    );
  if (!puede)
    return <p className="cj-tarjeta cj-suave p-6 text-center text-sm">Solo el propietario y la administración general configuran la fidelización.</p>;

  return (
    <div className="pr-editor space-y-4 pb-28">
      <div className="cj-menu grid grid-cols-3 gap-1 rounded-full p-1.5">
        {(
          [
            ["panel", "Panel"],
            ["ajustes", "Ajustes"],
            ["compartir", "QR"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={pestana === id} onClick={() => setPestana(id)} className="cj-chip min-h-10 text-sm!">
            {label}
          </button>
        ))}
      </div>

      {pestana === "panel" ? (
        guardado ? (
          <PanelFidelizacion businessId={businessId!} programa={guardado} onAjustes={() => setPestana("ajustes")} />
        ) : (
          <SinPrograma onAjustes={() => setPestana("ajustes")} />
        )
      ) : null}
      {pestana === "ajustes" ? (
        <AjustesFidelizacion
          businessId={businessId!}
          programa={programa}
          setPrograma={setPrograma}
          negocio={negocio}
          primeraVez={!guardado}
          onGuardado={(p) => {
            setGuardado(p);
            setPrograma({ ...PROGRAMA_INICIAL, ...p, diseno: { ...PROGRAMA_INICIAL.diseno, ...p.diseno } });
          }}
        />
      ) : null}
      {pestana === "compartir" ? (
        guardado && slug ? <CompartirPrograma slug={slug} negocio={negocio} programa={guardado} /> : <SinPrograma onAjustes={() => setPestana("ajustes")} />
      ) : null}
    </div>
  );
}

function SinPrograma({ onAjustes }: { onAjustes: () => void }) {
  return (
    <div className="cj-tarjeta space-y-3 p-5 text-center">
      <Gift className="cj-violeta mx-auto size-8" />
      <p className="cj-texto text-sm font-bold">Todavía no configuraste el programa</p>
      <p className="cj-suave text-sm">Definí las visitas y las recompensas, y Caja suma los sellos sola.</p>
      <button type="button" onClick={onAjustes} className="cj-simulador-boton h-11 rounded-full px-5 text-sm font-semibold">
        Configurar
      </button>
    </div>
  );
}

// ───────────────────────── Panel ─────────────────────────

function PanelFidelizacion({ businessId, programa, onAjustes }: { businessId: string; programa: Programa; onAjustes: () => void }) {
  const navigate = useNavigate();
  const [panel, setPanel] = React.useState<Panel | null>(null);
  const [buscar, setBuscar] = React.useState("");

  React.useEffect(() => {
    let cancelado = false;
    const t = window.setTimeout(() => {
      cargarPanel(businessId, buscar.trim() || undefined)
        .then((p) => !cancelado && setPanel(p))
        .catch(() => toast.error("No se pudo cargar el panel"));
    }, buscar ? 300 : 0);
    return () => {
      cancelado = true;
      window.clearTimeout(t);
    };
  }, [businessId, buscar]);

  if (!panel)
    return (
      <div className="grid place-items-center py-12">
        <Loader2 className="cj-violeta h-6 w-6 animate-spin" />
      </div>
    );

  const proximos = panel.clientes.filter((c) => c.disponibles === 0 && programa.visitas - 1 - c.sellos <= 2 && c.sellos > 0);
  const abrir = (id: string) => void navigate({ to: "/clients", search: { clientId: id } as never });
  const fila = (c: Panel["clientes"][number]) => (
    <button key={c.client_id} type="button" onClick={() => abrir(c.client_id)} className="cj-linea flex w-full items-center gap-3 border-t py-2.5 text-left first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="cj-texto truncate text-sm font-semibold">{c.nombre}</div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-violet-400" style={{ width: `${Math.min(100, (100 * (c.disponibles ? programa.visitas : c.sellos)) / programa.visitas)}%` }} />
        </div>
      </div>
      <div className="shrink-0 text-right">
        {c.disponibles ? (
          <span className="text-xs font-bold text-emerald-400">Recompensa{c.disponibles > 1 ? ` ×${c.disponibles}` : ""}</span>
        ) : (
          <span className="cj-suave text-xs">
            {c.sellos}/{programa.visitas}
          </span>
        )}
      </div>
    </button>
  );

  return (
    <div className="space-y-4">
      {!programa.activo ? (
        <button type="button" onClick={onAjustes} className="cj-tarjeta cj-suave flex w-full items-center gap-2 p-3 text-left text-sm">
          <Info className="cj-violeta size-4 shrink-0" /> El programa está pausado: no suma sellos nuevos. Reactivalo en Ajustes.
        </button>
      ) : null}
      <div className="grid grid-cols-2 gap-2.5">
        {(
          [
            ["Participantes", panel.participantes, Users],
            ["Sellos otorgados", panel.sellos, Stamp],
            ["Recompensas disponibles", panel.disponibles, Gift],
            ["Recompensas canjeadas", panel.canjeadas, Trophy],
          ] as const
        ).map(([titulo, valor, Icono]) => (
          <div key={titulo} className="cj-tarjeta rounded-2xl! px-3.5 py-3">
            <div className="flex items-center gap-1.5">
              <Icono className="cj-violeta size-4 shrink-0" />
              <span className="cj-suave text-[13px] leading-tight">{titulo}</span>
            </div>
            <div className="cj-texto mt-1 text-2xl font-bold">{valor.toLocaleString("es-AR")}</div>
          </div>
        ))}
      </div>

      {!buscar && proximos.length > 0 ? (
        <section className="cj-tarjeta px-3.5 py-2">
          <h3 className="cj-texto py-1.5 text-sm font-bold">Próximos a completar la tarjeta</h3>
          {proximos.slice(0, 10).map(fila)}
        </section>
      ) : null}

      <section className="cj-tarjeta px-3.5 pb-2 pt-3">
        <div className="flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3">
          <Search className="cj-suave size-4" />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar cliente por nombre, teléfono o correo" className="cj-texto min-w-0 flex-1 bg-transparent text-base outline-none" />
        </div>
        <div className="mt-2">
          {panel.clientes.length ? panel.clientes.map(fila) : <p className="cj-suave py-4 text-center text-sm">{buscar ? "Ningún participante coincide." : "Todavía no hay participantes."}</p>}
        </div>
      </section>
      <button type="button" onClick={onAjustes} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">
        Ajustes del programa
      </button>
    </div>
  );
}

// ───────────────────────── Ajustes ─────────────────────────

function Bloque({ titulo, detalle, children }: { titulo: string; detalle?: string; children: React.ReactNode }) {
  return (
    <section className="cj-tarjeta space-y-3 px-3.5 py-3.5">
      <div>
        <h3 className="cj-texto text-base font-bold">{titulo}</h3>
        {detalle ? <p className="cj-suave mt-0.5 text-sm leading-snug">{detalle}</p> : null}
      </div>
      {children}
    </section>
  );
}

function AjustesFidelizacion({
  businessId,
  programa: p,
  setPrograma,
  negocio,
  primeraVez,
  onGuardado,
}: {
  businessId: string;
  programa: Programa;
  setPrograma: React.Dispatch<React.SetStateAction<Programa>>;
  negocio: Negocio | null;
  primeraVez: boolean;
  onGuardado: (p: Programa) => void;
}) {
  const [servicios, setServicios] = React.useState<Array<{ id: string; name: string; price: number | null }>>([]);
  const [guardando, setGuardando] = React.useState(false);
  const cambiar = (c: Partial<Programa>) => setPrograma((x) => ({ ...x, ...c }));
  const disenar = (c: Partial<Programa["diseno"]>) => setPrograma((x) => ({ ...x, diseno: { ...x.diseno, ...c } }));

  React.useEffect(() => {
    void supabase
      .from("price_catalog")
      .select("id,name,price")
      .eq("business_id", businessId)
      .not("duration_min", "is", null)
      .is("deleted_at", null)
      .order("name")
      .then(({ data }) => setServicios((data ?? []) as Array<{ id: string; name: string; price: number | null }>));
  }, [businessId]);

  async function guardar() {
    const problema = problemaRecompensas(p.visitas, p.recompensas);
    if (problema) return toast.error(problema);
    setGuardando(true);
    try {
      const r = await guardarPrograma(businessId, p);
      onGuardado(r);
      toast.success(primeraVez && r.activo ? "Programa activado" : "Guardado");
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  const todos = p.servicios.length === 0;
  return (
    <div className="space-y-4">
      <section className="cj-tarjeta flex items-center gap-3 px-3.5 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="cj-texto text-base font-bold">Programa {p.activo ? "activo" : "pausado"}</div>
          <div className="cj-suave mt-0.5 text-sm leading-snug">
            {p.activo ? "Cada cobro completo de un servicio suma un sello automáticamente." : "Pausado no suma sellos nuevos; las tarjetas y recompensas se conservan."}
          </div>
        </div>
        <Toggle on={p.activo} onChange={(v) => cambiar({ activo: v })} />
      </section>

      <EditorRecompensas programa={p} cambiar={cambiar} servicios={servicios} />

      <Bloque titulo="Servicios que suman sellos" detalle="Los productos nunca suman. Un sello por día, aunque se cobren varios servicios.">
        <div className="flex items-center justify-between gap-3">
          <span className="cj-texto text-sm font-semibold">Todos los servicios</span>
          <Toggle on={todos} onChange={(v) => cambiar({ servicios: v ? [] : servicios.map((s) => s.id) })} />
        </div>
        {!todos ? (
          <div className="space-y-1">
            {servicios.map((s) => {
              const marcado = p.servicios.includes(s.id);
              return (
                <label key={s.id} className="cj-linea flex min-h-11 items-center gap-3 border-t py-1.5">
                  <input
                    type="checkbox"
                    checked={marcado}
                    onChange={() => {
                      const lista = marcado ? p.servicios.filter((x) => x !== s.id) : [...p.servicios, s.id];
                      if (lista.length === 0) return toast.error("Dejá al menos un servicio, o activá «Todos los servicios»");
                      cambiar({ servicios: lista });
                    }}
                    className="size-5 accent-violet-500"
                  />
                  <span className="cj-texto text-sm">{s.name}</span>
                </label>
              );
            })}
          </div>
        ) : null}
      </Bloque>

      <Bloque titulo="Quiénes participan" detalle="Nunca se cuentan visitas anteriores a la activación de cada tarjeta.">
        <div className="space-y-1.5">
          {MODALIDADES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={p.modalidad === m.id}
              onClick={() => cambiar({ modalidad: m.id })}
              className={cn("w-full rounded-2xl border px-3.5 py-2.5 text-left transition", p.modalidad === m.id ? "border-violet-400/70 bg-violet-500/10" : "border-white/10")}
            >
              <div className="cj-texto text-sm font-bold">{m.label}</div>
              <div className="cj-suave text-xs leading-snug">{m.detalle}</div>
            </button>
          ))}
        </div>
      </Bloque>

      <Bloque titulo="Correo al cliente" detalle="Solo a clientes con correo que no se dieron de baja. Sin correo, igual suman sellos.">
        <SelectClippr opciones={MODOS_CORREO.map((m) => ({ id: m.id, label: m.label }))} valor={p.correo} onChange={(v) => cambiar({ correo: v as Programa["correo"] })} />
      </Bloque>

      <Bloque titulo="Diseño de la tarjeta">
        <div className="flex flex-wrap gap-2">
          {COLORES_TARJETA.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              aria-pressed={p.diseno.color === c}
              onClick={() => disenar({ color: c })}
              className={cn("size-9 rounded-full border-2", p.diseno.color === c ? "border-white" : "border-transparent")}
              style={{ background: c }}
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(["oscuro", "claro"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={(p.diseno.fondo ?? "oscuro") === f} onClick={() => disenar({ fondo: f })} className="cj-chip h-10 !text-[0.85rem]">
              Fondo {f}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="cj-texto text-sm font-semibold">Mostrar el logo</span>
          <Toggle on={p.diseno.logo !== false} onChange={(v) => disenar({ logo: v })} />
        </div>
        <input
          value={p.diseno.nombre ?? ""}
          maxLength={40}
          onChange={(e) => disenar({ nombre: e.target.value })}
          placeholder={`Nombre en la tarjeta (${negocio?.nombre ?? "tu negocio"})`}
          className="cj-texto h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base outline-none focus:border-violet-400/60"
        />
        <input
          value={p.diseno.lema ?? ""}
          maxLength={60}
          onChange={(e) => disenar({ lema: e.target.value })}
          placeholder="Frase de la tarjeta (ej.: Tu fidelidad tiene premio)"
          className="cj-texto h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base outline-none focus:border-violet-400/60"
        />
        <TarjetaSellos
          nombre={negocio?.nombre ?? "Tu negocio"}
          logo={negocio?.logo}
          visitas={p.visitas}
          marcados={Math.min(3, p.visitas - 1)}
          recompensas={p.recompensas}
          diseno={p.diseno}
        />
      </Bloque>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 lg:bottom-4">
        <button type="button" disabled={guardando} onClick={() => void guardar()} className="cj-simulador-boton flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-bold shadow-lg disabled:opacity-50">
          {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
          {primeraVez ? (p.activo ? "Guardar y activar" : "Guardar") : "Guardar cambios"}
        </button>
      </div>
    </div>
  );
}

function EditorRecompensas({
  programa: p,
  cambiar,
  servicios,
}: {
  programa: Programa;
  cambiar: (c: Partial<Programa>) => void;
  servicios: Array<{ id: string; name: string; price: number | null }>;
}) {
  const [precio, setPrecio] = React.useState("");
  const precioServicio = servicios.find((s) => (s.price ?? 0) > 0)?.price ?? 0;
  const precioRef = Number(precio) > 0 ? Number(precio) : precioServicio;
  const ordenadas = [...p.recompensas].sort((a, b) => a.visita - b.visita);
  const final = ordenadas.find((r) => r.visita === p.visitas) ?? { visita: p.visitas, tipo: "servicio" as const, valor: null, descripcion: "" };
  const intermedias = ordenadas.filter((r) => r.visita < p.visitas);
  const libres = Array.from({ length: Math.max(0, p.visitas - 2) }, (_, i) => i + 2).filter((n) => !intermedias.some((r) => r.visita === n));

  const guardarLista = (lista: RecompensaConfig[]) => cambiar({ recompensas: lista });
  const setVisitas = (n: number) => {
    const v = Math.max(2, Math.min(30, n));
    guardarLista([...intermedias.filter((r) => r.visita < v), { ...final, visita: v }]);
    cambiar({ visitas: v });
  };
  const editar = (visita: number, c: Partial<RecompensaConfig>) =>
    guardarLista(p.recompensas.map((r) => (r.visita === visita ? { ...r, ...c, valor: (c.tipo ?? r.tipo) === "porcentaje" || (c.tipo ?? r.tipo) === "monto" ? (c.valor !== undefined ? c.valor : r.valor) : null } : r)));
  const costo = costoTarjeta(p.visitas, p.recompensas, precioRef);

  const fila = (r: RecompensaConfig, esFinal: boolean) => (
    <div key={esFinal ? "final" : r.visita} className="cj-linea space-y-2 border-t pt-3">
      <div className="flex items-center gap-2">
        <Gift className={cn("size-4 shrink-0", esFinal ? "text-amber-400" : "text-emerald-400")} />
        <span className="cj-texto flex-1 text-sm font-bold">{esFinal ? "Recompensa final" : "Recompensa intermedia"}</span>
        {!esFinal ? (
          <button type="button" aria-label="Eliminar recompensa" onClick={() => guardarLista(p.recompensas.filter((x) => x.visita !== r.visita))} className="cj-suave grid size-9 place-items-center rounded-full">
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {esFinal ? (
          <div className="cj-texto flex h-11 items-center rounded-xl border border-white/10 px-3 text-sm">Visita {p.visitas}</div>
        ) : (
          <SelectClippr
            opciones={[r.visita, ...libres].sort((a, b) => a - b).map((n) => ({ id: String(n), label: `Visita ${n}` }))}
            valor={String(r.visita)}
            onChange={(v) => editar(r.visita, { visita: Number(v) })}
          />
        )}
        <SelectClippr opciones={TIPOS_RECOMPENSA.map((t) => ({ id: t.id, label: t.label }))} valor={r.tipo} onChange={(v) => editar(r.visita, { tipo: v as RecompensaConfig["tipo"] })} />
      </div>
      {r.tipo === "porcentaje" || r.tipo === "monto" ? (
        <input
          inputMode="decimal"
          value={r.valor ?? ""}
          onChange={(e) => editar(r.visita, { valor: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })}
          placeholder={r.tipo === "porcentaje" ? "Descuento (%)" : "Descuento ($)"}
          className="cj-texto h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base outline-none focus:border-violet-400/60"
        />
      ) : null}
      <input
        value={r.descripcion}
        maxLength={80}
        onChange={(e) => editar(r.visita, { descripcion: e.target.value })}
        placeholder={r.tipo === "otro" ? "Describí el beneficio" : `Texto en la tarjeta (${descripcionRecompensa({ ...r, descripcion: "" })})`}
        className="cj-texto h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base outline-none focus:border-violet-400/60"
      />
    </div>
  );

  return (
    <Bloque titulo="Configurar recompensas" detalle="La recompensa de cada visita se habilita al completar la visita anterior. Usar una intermedia no reinicia la tarjeta; la final la completa y empieza otra.">
      <div className="flex items-center justify-between gap-3">
        <span className="cj-texto text-sm font-semibold">Cantidad de visitas de la tarjeta</span>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Menos" onClick={() => setVisitas(p.visitas - 1)} className="cj-chip grid size-10 place-items-center !p-0">
            <Minus className="size-4" />
          </button>
          <span className="cj-texto w-8 text-center text-lg font-bold">{p.visitas}</span>
          <button type="button" aria-label="Más" onClick={() => setVisitas(p.visitas + 1)} className="cj-chip grid size-10 place-items-center !p-0">
            <Plus className="size-4" />
          </button>
        </div>
      </div>
      {intermedias.map((r) => fila(r, false))}
      {fila(final, true)}
      {libres.length > 0 && intermedias.length < 5 ? (
        <button
          type="button"
          onClick={() => guardarLista([...p.recompensas, { visita: libres[Math.floor(libres.length / 2)], tipo: "porcentaje", valor: 50, descripcion: "" }])}
          className="pr-agregar flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold"
        >
          <Plus className="size-4" /> Agregar recompensa
        </button>
      ) : null}

      <div className="cj-linea space-y-2 border-t pt-3">
        <div className="flex items-center gap-2">
          <Calculator className="cj-violeta size-4" />
          <span className="cj-texto text-sm font-bold">¿Cuánto cuesta una tarjeta completa?</span>
        </div>
        <input
          inputMode="numeric"
          value={precio}
          onChange={(e) => setPrecio(e.target.value.replace(/\D/g, ""))}
          placeholder={precioServicio ? `Precio por visita ($${Math.round(precioServicio).toLocaleString("es-AR")})` : "Precio por visita"}
          className="cj-texto h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base outline-none focus:border-violet-400/60"
        />
        {precioRef > 0 ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["Facturado", `$${costo.facturado.toLocaleString("es-AR")}`],
                ["Descuento", `${costo.descuento}%`],
                ["Por visita", `$${costo.promedio.toLocaleString("es-AR")}`],
              ] as const
            ).map(([t, v]) => (
              <div key={t} className="rounded-xl border border-white/10 px-2 py-2">
                <div className="cj-suave text-[11px]">{t}</div>
                <div className="cj-texto text-sm font-bold">{v}</div>
              </div>
            ))}
          </div>
        ) : null}
        <p className="cj-suave text-xs leading-snug">
          {p.visitas} visitas a ${Math.round(precioRef).toLocaleString("es-AR")}. Antes de comisiones y gastos; los productos de regalo y beneficios personalizados no se valoran.
        </p>
      </div>
    </Bloque>
  );
}

// ───────────────────────── QR ─────────────────────────

function CompartirPrograma({ slug, negocio, programa }: { slug: string; negocio: Negocio | null; programa: Programa }) {
  const enlace = enlacePrograma(slug);
  const resumenPremios = [...programa.recompensas].sort((a, b) => a.visita - b.visita).map((r) => `${r.visita}.ª visita: ${descripcionRecompensa(r)}`).join(" · ");
  const [qr, setQr] = React.useState<string | null>(null);

  React.useEffect(() => {
    void QRCode.toDataURL(enlace, { width: 720, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [enlace]);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(enlace);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar");
    }
  }
  async function compartir() {
    const datos = { title: `Tarjeta de fidelización · ${negocio?.nombre ?? ""}`, text: `Sumá sellos en cada visita: ${resumenPremios}`, url: enlace };
    if (navigator.share) {
      try {
        await navigator.share(datos);
      } catch {
        // Cancelado por el usuario.
      }
    } else void copiar();
  }
  async function descargarCartel() {
    if (!qr) return;
    const c = document.createElement("canvas");
    c.width = 1080;
    c.height = 1350;
    const x = c.getContext("2d")!;
    const color = programa.diseno?.color && /^#[0-9a-f]{6}$/i.test(programa.diseno.color) ? programa.diseno.color : "#7c3aed";
    x.fillStyle = "#0f0d17";
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, 18);
    x.textAlign = "center";
    x.fillStyle = "#ffffff";
    x.font = "800 64px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    x.fillText((programa.diseno?.nombre || negocio?.nombre || "").toUpperCase().slice(0, 28), 540, 170);
    x.fillStyle = "#b9b4c7";
    x.font = "500 40px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    x.fillText((programa.diseno?.lema || "Tarjeta de fidelización").slice(0, 40), 540, 235);
    const img = new Image();
    await new Promise<void>((ok) => {
      img.onload = () => ok();
      img.src = qr;
    });
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.roundRect(250, 300, 580, 580, 36);
    x.fill();
    x.drawImage(img, 275, 325, 530, 530);
    x.fillStyle = "#ffffff";
    x.font = "800 46px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    x.fillText("Cada visita suma un sello", 540, 960);
    x.fillStyle = color;
    x.font = "800 44px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    [...programa.recompensas]
      .sort((a, b) => a.visita - b.visita)
      .slice(-3)
      .forEach((r, i) => x.fillText(`${r.visita}.ª visita: ${descripcionRecompensa(r)}`.slice(0, 40), 540, 1030 + i * 58));
    x.fillStyle = "#b9b4c7";
    x.font = "500 36px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    x.fillText("Escaneá el código para ver tu tarjeta", 540, 1225);
    x.font = "500 28px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    x.fillText("Powered by Clippr", 540, 1290);
    const a = document.createElement("a");
    a.download = `cartel-fidelizacion-${slug}.png`;
    a.href = c.toDataURL("image/png");
    a.click();
  }

  return (
    <div className="space-y-4">
      <section className="cj-tarjeta space-y-3 p-4 text-center">
        <p className="cj-suave text-sm leading-snug">El cliente escanea el QR para ver su tarjeta o inscribirse. Para ver su tarjeta confirma un código que le llega por correo; el QR nunca suma sellos.</p>
        <div className="mx-auto w-56 rounded-2xl bg-white p-3">{qr ? <img src={qr} alt="QR del programa de fidelización" className="w-full" /> : <div className="aspect-square" />}</div>
        <div className="cj-texto break-all text-sm font-semibold">{enlace}</div>
      </section>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["Compartir", Share2, compartir],
            ["Copiar enlace", Copy, copiar],
            ["Cartel con QR", Download, descargarCartel],
          ] as const
        ).map(([label, Icono, fn]) => (
          <button key={label} type="button" onClick={() => void fn()} className="cj-tarjeta flex flex-col items-center gap-1.5 rounded-2xl! px-2 py-3">
            <Icono className="cj-violeta size-5" />
            <span className="cj-texto text-xs font-semibold">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
