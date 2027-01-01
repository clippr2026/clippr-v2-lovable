import * as React from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import QRCode from "qrcode";
import {
  ArrowLeft,
  BarChart3,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Gift,
  Info,
  Loader2,
  Mail,
  Minus,
  Palette,
  Plus,
  Power,
  QrCode,
  ListChecks,
  Search,
  Settings2,
  Share2,
  Stamp,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Toggle } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { TarjetaSellos } from "@/components/fidelizacion/tarjeta-sellos";
import { cn } from "@/lib/utils";
import {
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
  nombreRecompensa,
  ordinal,
  type Negocio,
  type Panel,
  type Programa,
} from "@/lib/fidelizacion";
import { computeStandardEffectivePrice } from "@/lib/service-pricing";
import { ESTILOS_TARJETA, conEstilo, estiloDeDiseno } from "@/lib/fidelizacion-disenos";

// Fidelización en Configuración: sin programa se muestra una presentación y la creación guiada;
// con programa, tres pestañas (Panel, Ajustes, Compartir). Toda la lógica de sellos y recompensas
// vive en la base: acá solo se lee y se guarda la configuración.

type Pestana = "panel" | "ajustes" | "compartir";
type Servicio = { id: string; name: string; price: number | null; cash_discount: number | null };
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

const completo = (p: Partial<Programa>): Programa => ({ ...PROGRAMA_INICIAL, ...p, diseno: { ...PROGRAMA_INICIAL.diseno, ...p.diseno } });
const inputCls = "cj-texto h-11 w-full rounded-xl border border-violet-400/35 bg-transparent px-3 text-base outline-none focus:border-violet-400/60";

export function FidelizacionSection() {
  // Cada sucursal tiene su propio programa: al cambiar de sucursal se vuelve a cargar el de la elegida.
  const { businessId, activeBranchId } = useAuth();
  const [cargando, setCargando] = React.useState(true);
  const [guardado, setGuardado] = React.useState<Programa | null>(null);
  const [puede, setPuede] = React.useState(false);
  const [slug, setSlug] = React.useState<string | null>(null);
  const [negocio, setNegocio] = React.useState<Negocio | null>(null);
  const [vista, setVista] = React.useState<"inicio" | "crear" | "listo" | "programa">("inicio");
  const [pestana, setPestana] = React.useState<Pestana>("panel");
  const [errorCarga, setErrorCarga] = React.useState(false);
  const [intento, setIntento] = React.useState(0);
  const [cabecera, setCabecera] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setCabecera(document.getElementById("ajuste-accion")), []);

  React.useEffect(() => {
    if (!businessId) return;
    setErrorCarga(false);
    setCargando(true);
    void cargarPrograma(businessId, activeBranchId)
      .then((r) => {
        setGuardado(r.programa ? completo(r.programa) : null);
        setPuede(r.puede_configurar);
        setSlug(r.slug);
        setNegocio(r.negocio);
        setVista(r.programa ? "programa" : "inicio");
      })
      .catch(() => setErrorCarga(true))
      .finally(() => setCargando(false));
  }, [businessId, activeBranchId, intento]);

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

  const nombre = negocio?.nombre ?? "Tu negocio";

  if (vista === "inicio")
    return (
      <div className="pr-editor mx-auto max-w-lg space-y-5 pb-36 lg:pb-10">
        <h2 className="cj-texto text-[1.65rem] font-extrabold leading-tight">Premiá a tus clientes por volver.</h2>
        <TarjetaSellos nombre={nombre} sucursal={negocio?.sucursal} logo={negocio?.logo} visitas={PROGRAMA_INICIAL.visitas} marcados={3} recompensas={PROGRAMA_INICIAL.recompensas} diseno={PROGRAMA_INICIAL.diseno} />
        <p className="cj-suave flex items-center justify-center gap-2 text-center text-sm">
          <Wallet className="cj-violeta size-4 shrink-0" /> Los sellos se suman automáticamente desde Caja.
        </p>
        <button type="button" onClick={() => setVista("crear")} className="cj-simulador-boton h-13 w-full rounded-full text-base font-bold">
          Crear mi programa
        </button>
      </div>
    );

  if (vista === "crear")
    return (
      <CrearPrograma
        businessId={businessId!}
        negocio={negocio}
        onVolver={() => setVista("inicio")}
        onActivado={(p) => {
          setGuardado(completo(p));
          setVista("listo");
        }}
      />
    );

  if (vista === "listo" && guardado)
    return (
      <div className="pr-editor mx-auto max-w-lg space-y-4 pb-36 lg:pb-10 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-500/15">
          <Check className="size-7 text-emerald-400" strokeWidth={3} />
        </div>
        <div>
          <h2 className="cj-texto text-2xl font-extrabold">¡Tu programa está activo!</h2>
          <p className="cj-suave mt-1 text-sm">Desde ahora, cada cobro completo en Caja suma un sello. Compartí el QR para que tus clientes vean su tarjeta.</p>
        </div>
        {slug ? <Compartir slug={slug} negocio={negocio} programa={guardado} /> : null}
        <button
          type="button"
          onClick={() => {
            setPestana("panel");
            setVista("programa");
          }}
          className="pr-agregar h-12 w-full rounded-full text-base font-bold"
        >
          Ir a Fidelización
        </button>
      </div>
    );

  if (!guardado) return null;

  const estado = (
    <span className={cn("cj-tarjeta flex items-center gap-1.5 rounded-full! px-3 py-1 text-sm font-semibold", guardado.activo ? "cj-verde" : "cj-suave")}>
      <span className={cn("size-2.5 rounded-full", guardado.activo ? "bg-emerald-500" : "bg-zinc-400")} />
      {guardado.activo ? "Activo" : "Pausado"}
    </span>
  );

  return (
    <div className="pr-editor mx-auto max-w-lg space-y-4 pb-36 lg:pb-10">
      {/* En el celular el título ya está en la cabecera de la pantalla: ahí mismo va el estado. */}
      {cabecera ? createPortal(estado, cabecera) : null}
      <div className="hidden items-center justify-between gap-3 lg:flex">
        <h2 className="cj-texto text-xl font-extrabold">Fidelización</h2>
        {estado}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["panel", "Panel", BarChart3],
            ["ajustes", "Ajustes", Settings2],
            ["compartir", "Compartir", QrCode],
          ] as const
        ).map(([id, label, Icono]) => (
          <button
            key={id}
            type="button"
            aria-pressed={pestana === id}
            onClick={() => setPestana(id)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-2xl border py-2.5 text-sm font-semibold transition",
              pestana === id ? "cj-violeta border-transparent opcion-clippr-activa bg-gradient-to-r from-sky-500/25 to-violet-500/25" : "cj-tarjeta cj-suave",
            )}
          >
            <Icono className="size-[18px]" />
            {label}
          </button>
        ))}
      </div>

      {pestana === "panel" ? <PanelFidelizacion businessId={businessId!} programa={guardado} onAjustes={() => setPestana("ajustes")} /> : null}
      {pestana === "ajustes" ? <AjustesFidelizacion businessId={businessId!} guardado={guardado} negocio={negocio} onGuardado={(p) => setGuardado(completo(p))} /> : null}
      {pestana === "compartir" ? (
        slug ? (
          <Compartir slug={slug} negocio={negocio} programa={guardado} />
        ) : (
          <p className="cj-tarjeta cj-suave p-5 text-center text-sm">Configurá el enlace de reservas del negocio para generar el QR.</p>
        )
      ) : null}
    </div>
  );
}

// ───────────────────────── Crear ─────────────────────────

function useServicios(businessId: string) {
  const { activeBranchId } = useAuth();
  const [servicios, setServicios] = React.useState<Servicio[]>([]);
  React.useEffect(() => {
    // Servicios de la sucursal elegida (el programa es de esa sucursal).
    void supabase
      .from("price_catalog")
      .select("id,name,price,cash_discount")
      .eq("business_id", businessId)
      .match(activeBranchId ? { branch_id: activeBranchId } : {})
      .not("duration_min", "is", null)
      .is("deleted_at", null)
      .order("name")
      .then(({ data }) => setServicios((data ?? []) as unknown as Servicio[]));
  }, [businessId, activeBranchId]);
  return servicios;
}

function CrearPrograma({ businessId, negocio, onVolver, onActivado }: { businessId: string; negocio: Negocio | null; onVolver: () => void; onActivado: (p: Programa) => void }) {
  // Arranca solo con la recompensa final: la intermedia se agrega con su botón.
  const [p, setP] = React.useState<Programa>(() => completo({ recompensas: PROGRAMA_INICIAL.recompensas.filter((r) => r.visita === PROGRAMA_INICIAL.visitas) }));
  const [guardando, setGuardando] = React.useState(false);
  const servicios = useServicios(businessId);
  const cambiar = (c: Partial<Programa>) => setP((x) => ({ ...x, ...c }));

  async function activar() {
    const problema = problemaRecompensas(p.visitas, p.recompensas);
    if (problema) return toast.error(problema);
    setGuardando(true);
    try {
      const r = await guardarPrograma(businessId, { ...p, activo: true });
      toast.success("Programa activado");
      onActivado(r);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="pr-editor mx-auto max-w-lg space-y-5 pb-36 lg:pb-10">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onVolver} aria-label="Volver" className="cj-texto -ml-2 grid size-11 place-items-center rounded-full">
          <ArrowLeft className="size-5" />
        </button>
        <h2 className="cj-texto text-xl font-extrabold">Crear programa</h2>
      </div>
      <SelectorDiseno programa={p} negocio={negocio} onDiseno={(d) => cambiar({ diseno: d })} />
      <div className="cj-linea border-t" />
      <EditorRecompensas programa={p} cambiar={cambiar} servicios={servicios} />
      <p className="cj-suave text-center text-xs leading-snug">Participan los clientes nuevos y suman todos los servicios. Lo cambiás después en Ajustes.</p>
      <button type="button" disabled={guardando} onClick={() => void activar()} className="cj-simulador-boton flex h-13 w-full items-center justify-center gap-2 rounded-full text-base font-bold disabled:opacity-50">
        {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
        Activar mi programa
      </button>
    </div>
  );
}

function VistaPrevia({ programa: p, negocio }: { programa: Programa; negocio: Negocio | null }) {
  return (
    <div className="space-y-2">
      <div className="cj-suave text-sm font-semibold">Vista previa de la tarjeta</div>
      <TarjetaSellos
        nombre={negocio?.nombre ?? "Tu negocio"}
        sucursal={negocio?.sucursal}
        logo={negocio?.logo}
        visitas={p.visitas}
        marcados={Math.min(3, p.visitas - 1)}
        recompensas={p.recompensas}
        diseno={p.diseno}
        compacta
      />
    </div>
  );
}

/** Vista previa y todos los diseños a la vista, en dos filas. */
function SelectorDiseno({ programa: p, negocio, onDiseno }: { programa: Programa; negocio: Negocio | null; onDiseno: (d: Programa["diseno"]) => void }) {
  const actual = estiloDeDiseno(p.diseno);
  return (
    <div className="space-y-3">
      <VistaPrevia programa={p} negocio={negocio} />
      <div className="grid grid-cols-3 gap-2">
        {ESTILOS_TARJETA.map((e) => {
          const elegido = e.id === actual?.id;
          return (
            <button
              key={e.id}
              type="button"
              aria-pressed={elegido}
              onClick={() => onDiseno(conEstilo(p.diseno, e))}
              className={cn("flex touch-manipulation flex-col items-center gap-1 rounded-2xl border px-2 py-2.5", elegido ? "border-violet-400 bg-violet-500/10" : "cj-linea")}
            >
              <span className="size-9 shrink-0 rounded-full border-2" style={{ background: e.fondoCss, borderColor: e.color }} />
              <span className={cn("text-sm leading-tight", elegido ? "cj-texto font-bold" : "cj-suave")}>{e.nombre}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ───────────────────────── Recompensas ─────────────────────────

function EditorRecompensas({
  programa: p,
  cambiar,
  servicios,
  conCalculadora = false,
}: {
  programa: Programa;
  cambiar: (c: Partial<Programa>) => void;
  servicios: Servicio[];
  conCalculadora?: boolean;
}) {
  const ordenadas = [...p.recompensas].sort((a, b) => a.visita - b.visita);
  const final = ordenadas.find((r) => r.visita === p.visitas) ?? { visita: p.visitas, tipo: "servicio" as const, valor: null, descripcion: "" };
  const intermedias = ordenadas.filter((r) => r.visita < p.visitas);
  const libres = Array.from({ length: Math.max(0, p.visitas - 2) }, (_, i) => i + 2).filter((n) => !intermedias.some((r) => r.visita === n));

  const setLista = (lista: RecompensaConfig[]) => cambiar({ recompensas: lista });
  const setVisitas = (n: number) => {
    const v = Math.max(2, Math.min(30, n));
    cambiar({ visitas: v, recompensas: [...intermedias.filter((r) => r.visita < v), { ...final, visita: v }] });
  };
  const nombreServicio = (id?: string | null) => servicios.find((x) => x.id === id)?.name ?? null;
  const editar = (visita: number, c: Partial<RecompensaConfig>) =>
    setLista(
      p.recompensas.map((r) => {
        if (r.visita !== visita) return r;
        const n: RecompensaConfig = { ...r, ...c };
        if (c.tipo && c.tipo !== r.tipo) {
          n.valor = c.tipo === "porcentaje" ? 50 : null;
          n.descripcion = "";
          n.servicio_id = null;
        }
        // El nombre sale solo de lo elegido (menos el beneficio personalizado, que se escribe).
        return { ...n, descripcion: nombreRecompensa(n, nombreServicio(n.servicio_id)) };
      }),
    );

  const fila = (r: RecompensaConfig, esFinal: boolean) => {
    const borrado = r.servicio_id && servicios.length > 0 && !nombreServicio(r.servicio_id);
    return (
      <div key={esFinal ? "final" : `i${intermedias.indexOf(r)}`} className="cj-linea space-y-2 border-t pt-4">
        <div className="flex min-h-9 items-center gap-2">
          <span className="cj-texto flex-1 text-base font-bold">{esFinal ? `Recompensa final · Visita ${p.visitas}` : "Recompensa intermedia"}</span>
          {!esFinal ? (
            <button type="button" aria-label="Quitar recompensa" onClick={() => setLista(p.recompensas.filter((x) => x.visita !== r.visita))} className="cj-suave -mr-1 grid size-11 place-items-center rounded-full">
              <Trash2 className="size-4" />
            </button>
          ) : null}
        </div>
        {!esFinal ? (
          <div className="flex items-center gap-3">
            <span className="cj-suave shrink-0 text-sm">Se aplica en la</span>
            <SelectClippr
              className="min-w-0 flex-1"
              ariaLabel="Visita de la recompensa intermedia"
              opciones={[r.visita, ...libres].sort((a, b) => a - b).map((n) => ({ id: String(n), label: ordinal(n) }))}
              valor={String(r.visita)}
              onChange={(v) => editar(r.visita, { visita: Number(v) })}
            />
          </div>
        ) : null}
        <SelectClippr
          ariaLabel="Tipo de recompensa"
          opciones={TIPOS_RECOMPENSA.map((t) => ({ id: t.id, label: t.label }))}
          valor={r.tipo}
          onChange={(v) => editar(r.visita, { tipo: v as RecompensaConfig["tipo"] })}
        />
        {r.tipo === "servicio" ? (
          <div className="space-y-1">
            <div className="cj-suave text-sm">Servicio de regalo</div>
            <SelectClippr
              ariaLabel="Servicio de regalo"
              opciones={[
                { id: "", label: "Cualquier servicio" },
                ...(borrado ? [{ id: r.servicio_id!, label: `${r.descripcion.replace(/ gratis$/, "")} (ya no está)` }] : []),
                ...servicios.map((x) => ({ id: x.id, label: x.name })),
              ]}
              valor={r.servicio_id ?? ""}
              onChange={(v) => editar(r.visita, { servicio_id: v || null })}
            />
            {!r.servicio_id ? <p className="cj-suave text-xs leading-snug">Regala el servicio más caro de esa visita. Elegí uno para limitarlo.</p> : null}
          </div>
        ) : null}
        {r.tipo === "porcentaje" || r.tipo === "monto" ? (
          <div className="flex items-center gap-3">
            {r.tipo === "monto" ? <span className="cj-texto text-base font-bold">$</span> : null}
            <input
              inputMode="numeric"
              aria-label={r.tipo === "porcentaje" ? "Porcentaje de descuento" : "Importe del descuento"}
              value={r.valor == null ? "" : r.valor.toLocaleString("es-AR")}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ""));
                editar(r.visita, { valor: n > 0 ? (r.tipo === "porcentaje" ? Math.min(100, n) : n) : null });
              }}
              className={cn(inputCls, r.tipo === "porcentaje" ? "w-24!" : "w-36!")}
            />
            <span className="cj-texto text-base font-bold">{r.tipo === "porcentaje" ? "% de descuento" : "de descuento"}</span>
          </div>
        ) : null}
        {r.tipo === "otro" ? (
          <input value={r.descripcion} maxLength={80} aria-label="Beneficio personalizado" onChange={(e) => editar(r.visita, { descripcion: e.target.value })} placeholder="Escribí el beneficio" className={inputCls} />
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="cj-texto text-base font-bold">Cantidad de visitas</div>
        <div className="mt-2 flex items-center justify-center gap-6">
          <button type="button" aria-label="Menos visitas" onClick={() => setVisitas(p.visitas - 1)} className="cj-tarjeta cj-texto grid size-12 place-items-center rounded-full!">
            <Minus className="size-5" />
          </button>
          <span className="cj-texto w-14 text-center text-4xl font-extrabold tabular-nums">{p.visitas}</span>
          <button type="button" aria-label="Más visitas" onClick={() => setVisitas(p.visitas + 1)} className="cj-tarjeta cj-texto grid size-12 place-items-center rounded-full!">
            <Plus className="size-5" />
          </button>
        </div>
      </div>
      {fila(final, true)}
      {intermedias.map((r) => fila(r, false))}
      {libres.length > 0 && intermedias.length < 5 ? (
        <button
          type="button"
          onClick={() => setLista([...p.recompensas, { visita: libres[Math.floor(libres.length / 2)], tipo: "porcentaje", valor: 50, descripcion: "50% de descuento" }])}
          className="pr-agregar flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold"
        >
          <Plus className="size-4" /> Agregar recompensa intermedia
        </button>
      ) : null}
      <p className="cj-suave text-xs leading-snug">La intermedia no reinicia la tarjeta; la final la completa y empieza otra. Quien ya empezó su tarjeta conserva las recompensas que tenía.</p>
      {conCalculadora ? <Calculadora programa={p} servicios={servicios} /> : null}
    </div>
  );
}

function Calculadora({ programa: p, servicios }: { programa: Programa; servicios: Servicio[] }) {
  const [abierta, setAbierta] = React.useState(true);
  const [precio, setPrecio] = React.useState<string | null>(null);
  // Arranca con el precio en efectivo del servicio de regalo (o del primero de la lista).
  const regalo = p.recompensas.find((r) => r.visita === p.visitas)?.servicio_id;
  const servicio = servicios.find((x) => x.id === regalo && (x.price ?? 0) > 0) ?? servicios.find((x) => (x.price ?? 0) > 0);
  const inicial = servicio ? Math.round(computeStandardEffectivePrice(servicio.price, servicio.cash_discount) ?? Number(servicio.price)) : 0;
  const precioRef = precio == null ? inicial : Number(precio.replace(/\D/g, "")) || 0;
  const costo = costoTarjeta(p.visitas, p.recompensas, precioRef);
  const sinValor = p.recompensas.some((r) => r.tipo === "producto" || r.tipo === "otro");
  const linea = (t: string, v: string, cls = "cj-texto") => (
    <div key={t} className="flex items-baseline justify-between gap-3">
      <span className="cj-suave text-sm">{t}</span>
      <span className={cn(cls, "shrink-0 whitespace-nowrap text-base font-bold tabular-nums")}>{v}</span>
    </div>
  );
  return (
    <div className="cj-tarjeta rounded-2xl! px-3.5">
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)} className="flex min-h-12 w-full items-center gap-2 text-left">
        <Calculator className="cj-violeta size-4 shrink-0" />
        <span className="cj-texto flex-1 text-base font-bold">Costo de una tarjeta completa</span>
        <ChevronDown className={cn("cj-suave size-4 transition", abierta && "rotate-180")} />
      </button>
      {abierta ? (
        <div className="space-y-3 pb-3.5">
          <label className="block space-y-1">
            <span className="cj-suave text-sm">Precio del servicio</span>
            <span className="relative block">
              <span className="cj-suave absolute left-3 top-1/2 -translate-y-1/2 text-base">$</span>
              <input
                inputMode="numeric"
                value={precio ?? (inicial ? inicial.toLocaleString("es-AR") : "")}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/\D/g, ""));
                  setPrecio(n ? n.toLocaleString("es-AR") : "");
                }}
                className={cn(inputCls, "pl-7!")}
              />
            </span>
          </label>
          {precioRef > 0 ? (
            <>
              <div className="cj-linea space-y-1.5 border-t pt-3">
                {linea(`${p.visitas} visitas sin recompensas`, pesos(costo.deLista))}
                {costo.lineas.map((l) => linea(`${ordinal(l.visita)} · ${l.texto}`, `−${pesos(l.monto)}`, "cj-rojo"))}
              </div>
              <div className="cj-linea border-t pt-3">
                <div className="cj-suave text-sm">Ingresos con fidelización</div>
                <div className="cj-texto text-2xl font-extrabold tabular-nums">{pesos(costo.facturado)}</div>
              </div>
              <div className="rounded-xl bg-violet-500/10 px-3 py-2.5">
                <div className="cj-suave text-sm">Valor total de las recompensas</div>
                <div className="cj-texto text-xl font-extrabold tabular-nums">{pesos(costo.valor)}</div>
                <div className="cj-texto text-sm leading-snug">
                  Equivale a un descuento promedio del {costo.descuento.toLocaleString("es-AR")}% sobre las {p.visitas} visitas.
                </div>
              </div>
            </>
          ) : null}
          <p className="cj-suave text-xs leading-snug">
            Estimación para visitas del mismo valor. No contempla comisiones ni otros gastos{sinValor ? ", ni el costo del producto o beneficio personalizado" : ""}.
          </p>
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────── Ventana ─────────────────────────

function Ventana({
  titulo,
  onCerrar,
  onGuardar,
  guardando,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  onGuardar?: () => void;
  guardando?: boolean;
  children: React.ReactNode;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-sm"
      onClick={() => !guardando && onCerrar()}
    >
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl cj-hoja cj-texto shadow-2xl ring-1 ring-violet-400/30" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between cj-linea border-b py-2 pl-5 pr-2">
          <h3 className="text-lg font-semibold">{titulo}</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full cj-suave">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {onGuardar ? (
          <div className="flex shrink-0 items-center gap-2 cj-linea border-t px-5 py-4">
            <button type="button" disabled={guardando} onClick={onCerrar} className="h-12 flex-1 rounded-full cj-tarjeta cj-suave rounded-full! px-4 text-base disabled:opacity-50">
              Cancelar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={onGuardar}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

// ───────────────────────── Panel ─────────────────────────

function PanelFidelizacion({ businessId, programa, onAjustes }: { businessId: string; programa: Programa; onAjustes: () => void }) {
  const navigate = useNavigate();
  const [panel, setPanel] = React.useState<Panel | null>(null);
  const [buscar, setBuscar] = React.useState("");
  const [lista, setLista] = React.useState(false);

  React.useEffect(() => {
    let cancelado = false;
    const t = window.setTimeout(
      () => {
        cargarPanel(businessId, buscar.trim() || undefined)
          .then((p) => !cancelado && setPanel(p))
          .catch(() => toast.error("No se pudo cargar el panel"));
      },
      buscar ? 300 : 0,
    );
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

  const visitasDe = (c: Panel["clientes"][number]) => c.visitas ?? programa.visitas;
  const proximos = panel.clientes.filter((c) => c.disponibles === 0 && visitasDe(c) - 1 - c.sellos <= 2 && c.sellos > 0);
  const abrir = (id: string) => void navigate({ to: "/clients", search: { clientId: id } as never });
  const fila = (c: Panel["clientes"][number]) => (
    <button key={c.client_id} type="button" onClick={() => abrir(c.client_id)} className="flex w-full items-center gap-3 cj-linea border-t py-2.5 text-left first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{c.nombre}</div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-violet-500/15">
          <div className="h-full rounded-full bg-violet-400" style={{ width: `${Math.min(100, (100 * (c.disponibles ? visitasDe(c) : c.sellos)) / visitasDe(c))}%` }} />
        </div>
      </div>
      <div className="shrink-0 text-right">
        {c.disponibles ? (
          <span className="text-xs font-bold text-emerald-400">Recompensa{c.disponibles > 1 ? ` ×${c.disponibles}` : ""}</span>
        ) : (
          <span className="text-xs cj-suave">
            {c.sellos}/{visitasDe(c)}
          </span>
        )}
      </div>
    </button>
  );

  return (
    <div className="space-y-3">
      {!programa.activo ? (
        <button type="button" onClick={onAjustes} className="cj-tarjeta cj-suave flex w-full items-center gap-2 rounded-2xl! p-3 text-left text-sm">
          <Info className="cj-violeta size-4 shrink-0" /> El programa está pausado. No se entregan nuevos sellos.
        </button>
      ) : null}
      <div className="grid grid-cols-2 gap-2.5">
        {(
          [
            ["Clientes con tarjeta", panel.participantes, Users],
            ["Sellos entregados", panel.sellos, Stamp],
            ["Recompensas disponibles", panel.disponibles, Gift],
            ["Recompensas canjeadas", panel.canjeadas, Trophy],
          ] as const
        ).map(([titulo, valor, Icono]) => (
          <div key={titulo} className="cj-tarjeta rounded-2xl! px-3.5 py-3">
            <div className="flex items-start gap-1.5">
              <Icono className="cj-violeta mt-0.5 size-4 shrink-0" />
              <span className="cj-suave text-[13px] leading-tight">{titulo}</span>
            </div>
            <div className={cn("mt-1.5 text-2xl font-bold", titulo === "Recompensas disponibles" ? "cj-verde" : "cj-texto")}>{valor.toLocaleString("es-AR")}</div>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setLista(true)} className="cj-tarjeta flex w-full items-center gap-3 rounded-2xl! px-3.5 py-3.5 text-left">
        <Users className="cj-violeta size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-base font-semibold">Ver clientes con tarjeta</span>
          {proximos.length ? <span className="cj-suave block text-sm">{proximos.length === 1 ? "1 cerca de su recompensa" : `${proximos.length} cerca de su recompensa`}</span> : null}
        </span>
        <ChevronRight className="cj-suave size-5 shrink-0" />
      </button>

      {lista ? (
        <Ventana titulo="Clientes con tarjeta" onCerrar={() => setLista(false)}>
          <div className="flex h-11 items-center gap-2 rounded-xl cj-linea border px-3">
            <Search className="size-4 cj-suave" />
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre, teléfono o correo" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
          </div>
          {!buscar && proximos.length > 0 ? (
            <section>
              <h4 className="pb-1 pt-1 text-xs font-semibold uppercase tracking-wider cj-suave">Cerca de su recompensa</h4>
              {proximos.slice(0, 10).map(fila)}
            </section>
          ) : null}
          <section>
            {!buscar && proximos.length > 0 ? <h4 className="pb-1 pt-2 text-xs font-semibold uppercase tracking-wider cj-suave">Todos</h4> : null}
            {panel.clientes.length ? panel.clientes.map(fila) : <p className="py-4 text-center text-sm cj-suave">{buscar ? "Ningún cliente coincide." : "Todavía no hay clientes con tarjeta."}</p>}
          </section>
        </Ventana>
      ) : null}
    </div>
  );
}

// ───────────────────────── Ajustes ─────────────────────────

type VentanaAjuste = "recompensas" | "servicios" | "profesional" | "participan" | "correo" | "diseno";
const TITULOS: Record<VentanaAjuste, string> = {
  recompensas: "Recompensas",
  servicios: "Servicios que suman sellos",
  profesional: "Profesionales",
  participan: "Quiénes participan",
  correo: "Notificaciones por correo",
  diseno: "Diseño de la tarjeta",
};

function AjustesFidelizacion({ businessId, guardado, negocio, onGuardado }: { businessId: string; guardado: Programa; negocio: Negocio | null; onGuardado: (p: Programa) => void }) {
  const servicios = useServicios(businessId);
  const [ventana, setVentana] = React.useState<VentanaAjuste | null>(null);
  const [borrador, setBorrador] = React.useState<Programa>(guardado);
  const [guardando, setGuardando] = React.useState(false);
  const cambiar = (c: Partial<Programa>) => setBorrador((x) => ({ ...x, ...c }));

  async function guardar(datos: Programa, ok?: string) {
    const problema = problemaRecompensas(datos.visitas, datos.recompensas);
    if (problema) {
      toast.error(problema);
      return false;
    }
    setGuardando(true);
    try {
      // El nombre del negocio sin cambios no se copia: si mañana cambia, la tarjeta lo sigue.
      const nombre = datos.diseno.nombre?.trim();
      const r = await guardarPrograma(businessId, { ...datos, diseno: { ...datos.diseno, nombre: nombre === negocio?.nombre ? undefined : nombre } });
      onGuardado(r);
      toast.success(ok ?? "Guardado");
      return true;
    } catch (e) {
      toast.error(mensajeError(e));
      return false;
    } finally {
      setGuardando(false);
    }
  }

  const abrir = (v: VentanaAjuste) => {
    setBorrador(guardado);
    setVentana(v);
  };

  const nServicios = guardado.servicios.length;
  const estilo = estiloDeDiseno(guardado.diseno);
  const filas: Array<{ id: VentanaAjuste; icono: typeof Gift; resumen: string }> = [
    { id: "recompensas", icono: Gift, resumen: `${guardado.visitas} visitas · ${guardado.recompensas.length === 1 ? "1 recompensa" : `${guardado.recompensas.length} recompensas`}` },
    { id: "servicios", icono: ListChecks, resumen: nServicios === 0 ? "Todos los servicios" : nServicios === 1 ? "1 servicio" : `${nServicios} servicios` },
    { id: "profesional", icono: UserCheck, resumen: guardado.profesional_tarjeta === "mismo" ? "Siempre el mismo profesional" : "Cualquier profesional" },
    { id: "participan", icono: Users, resumen: MODALIDADES.find((m) => m.id === guardado.modalidad)?.label ?? "" },
    { id: "correo", icono: Mail, resumen: MODOS_CORREO.find((m) => m.id === guardado.correo)?.label ?? "" },
    { id: "diseno", icono: Palette, resumen: estilo ? estilo.nombre : "Color propio" },
  ];
  const todos = borrador.servicios.length === 0;

  return (
    <div className="cj-tarjeta rounded-2xl! px-3.5">
      <div className="flex items-center gap-3 py-3">
        <Power className={cn("size-5 shrink-0", guardado.activo ? "text-emerald-400" : "cj-suave")} />
        <div className="min-w-0 flex-1">
          <div className="cj-texto text-base font-semibold leading-tight">{guardado.activo ? "Programa activo" : "Activar programa"}</div>
          <div className="cj-suave text-sm">{guardado.activo ? "Cada cobro completo suma un sello." : "Actualmente pausado. Los sellos y recompensas se conservan."}</div>
        </div>
        <Toggle on={guardado.activo} onChange={(v) => void guardar({ ...guardado, activo: v }, v ? "Programa activado" : "Programa pausado")} />
      </div>
      {filas.map(({ id, icono: Icono, resumen }) => (
        <button key={id} type="button" onClick={() => abrir(id)} className="cj-linea flex w-full items-center gap-3 border-t py-3 text-left">
          <Icono className="cj-violeta size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="cj-texto block text-base font-semibold leading-tight">{TITULOS[id]}</span>
            <span className="cj-suave block break-words text-sm">{resumen}</span>
          </span>
          <ChevronRight className="cj-suave size-5 shrink-0" />
        </button>
      ))}

      {ventana ? (
        <Ventana
          titulo={TITULOS[ventana]}
          guardando={guardando}
          onCerrar={() => setVentana(null)}
          onGuardar={() => void guardar(borrador).then((ok) => ok && setVentana(null))}
        >
          {ventana === "recompensas" ? (
            <>
              <VistaPrevia programa={borrador} negocio={negocio} />
              <EditorRecompensas programa={borrador} cambiar={cambiar} servicios={servicios} conCalculadora />
            </>
          ) : null}

          {ventana === "servicios" ? (
            <>
              <p className="text-sm cj-suave">Cada cliente puede sumar un sello por día al abonar un servicio incluido en el programa. Las compras de productos no suman sellos.</p>
              <div className="flex items-center justify-between gap-3 py-1">
                <span className="text-base font-semibold">Todos los servicios</span>
                <Toggle on={todos} onChange={(v) => cambiar({ servicios: v ? [] : servicios.map((s) => s.id) })} />
              </div>
              {!todos
                ? servicios.map((s) => {
                    const marcado = borrador.servicios.includes(s.id);
                    return (
                      <label key={s.id} className="flex min-h-11 items-center gap-3 cj-linea border-t py-1.5">
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={() => {
                            const lista = marcado ? borrador.servicios.filter((x) => x !== s.id) : [...borrador.servicios, s.id];
                            if (lista.length === 0) return toast.error("Dejá al menos un servicio, o activá «Todos los servicios»");
                            cambiar({ servicios: lista });
                          }}
                          className="size-5 accent-violet-500"
                        />
                        <span className="text-sm">{s.name}</span>
                      </label>
                    );
                  })
                : null}
            </>
          ) : null}

          {ventana === "profesional" ? (
            <>
              {(
                [
                  ["cualquiera", "Cualquier profesional", "El cliente suma sellos sin importar quién lo atienda."],
                  ["mismo", "Siempre el mismo profesional", "Solo suma sellos con quien inició su tarjeta. Si ese profesional deja el negocio, sigue con el próximo que lo atienda."],
                ] as const
              ).map(([id, titulo, detalle]) => {
                const elegido = (borrador.profesional_tarjeta ?? "cualquiera") === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={elegido}
                    onClick={() => cambiar({ profesional_tarjeta: id })}
                    className={cn("w-full rounded-2xl border px-3.5 py-3 text-left transition", elegido ? "border-transparent opcion-clippr-activa bg-gradient-to-r from-sky-500/25 to-violet-500/25" : "border-transparent")}
                  >
                    <div className="text-base font-semibold">{titulo}</div>
                    <div className="text-sm leading-snug cj-suave">{detalle}</div>
                  </button>
                );
              })}
              <p className="text-xs cj-suave">Las tarjetas que ya tienen sellos no pierden nada: la regla se aplica desde las próximas visitas.</p>
            </>
          ) : null}

          {ventana === "participan" ? (
            <>
              <p className="text-sm cj-suave">Nunca se cuentan visitas anteriores a la activación de cada tarjeta.</p>
              {MODALIDADES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={borrador.modalidad === m.id}
                  onClick={() => cambiar({ modalidad: m.id })}
                  className={cn("w-full rounded-2xl border px-3.5 py-3 text-left transition", borrador.modalidad === m.id ? "border-transparent opcion-clippr-activa bg-gradient-to-r from-sky-500/25 to-violet-500/25" : "border-transparent")}
                >
                  <div className="text-base font-semibold">{m.label}</div>
                  <div className="text-sm leading-snug cj-suave">{m.detalle}</div>
                </button>
              ))}
            </>
          ) : null}

          {ventana === "correo" ? (
            <>
              <p className="text-sm cj-suave">Solo a clientes con correo que no se dieron de baja. Sin correo, igual suman sellos.</p>
              {MODOS_CORREO.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={borrador.correo === m.id}
                  onClick={() => cambiar({ correo: m.id })}
                  className={cn("w-full rounded-2xl border px-3.5 py-3 text-left text-base font-semibold transition", borrador.correo === m.id ? "border-transparent opcion-clippr-activa bg-gradient-to-r from-sky-500/25 to-violet-500/25" : "border-transparent")}
                >
                  {m.label}
                </button>
              ))}
            </>
          ) : null}

          {ventana === "diseno" ? (
            <>
              <SelectorDiseno programa={borrador} negocio={negocio} onDiseno={(d) => cambiar({ diseno: d })} />
              <div className="flex items-center justify-between gap-3 py-1">
                <span className="text-base font-semibold">Mostrar el logo</span>
                <Toggle on={borrador.diseno.logo !== false} onChange={(v) => cambiar({ diseno: { ...borrador.diseno, logo: v } })} />
              </div>
              <label className="block space-y-1">
                <span className="cj-suave text-sm">Nombre en la tarjeta</span>
                <input
                  value={borrador.diseno.nombre ?? negocio?.nombre ?? ""}
                  maxLength={40}
                  onChange={(e) => cambiar({ diseno: { ...borrador.diseno, nombre: e.target.value } })}
                  className={inputCls}
                />
              </label>
              <label className="block space-y-1">
                <span className="cj-suave text-sm">Frase (opcional)</span>
                <input
                  value={borrador.diseno.lema ?? ""}
                  maxLength={60}
                  onChange={(e) => cambiar({ diseno: { ...borrador.diseno, lema: e.target.value } })}
                  placeholder="Ej.: Tu fidelidad tiene premio"
                  className={inputCls}
                />
              </label>
            </>
          ) : null}
        </Ventana>
      ) : null}
    </div>
  );
}

// ───────────────────────── Compartir ─────────────────────────

function Compartir({ slug, negocio, programa }: { slug: string; negocio: Negocio | null; programa: Programa }) {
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
    x.fillStyle = color === "#18181b" ? "#ffffff" : color;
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
    <div className="space-y-3">
      {!programa.activo ? (
        <p className="cj-tarjeta cj-suave flex items-start gap-2 rounded-2xl! p-3 text-sm leading-snug">
          <Info className="cj-violeta mt-0.5 size-4 shrink-0" /> El programa está pausado: solo entran los clientes que ya tienen tarjeta.
        </p>
      ) : null}
      <section className="cj-tarjeta space-y-3 rounded-3xl! p-4 text-center">
        <div>
          <h3 className="cj-texto text-lg font-bold">Tu código QR de fidelización</h3>
          <p className="cj-suave mt-0.5 text-sm leading-snug">Escaneando este código, tus clientes pueden acceder a su tarjeta digital.</p>
        </div>
        <div className="mx-auto w-52 rounded-2xl p-3" style={{ background: "#ffffff" }}>{qr ? <img src={qr} alt="QR del programa de fidelización" className="w-full" /> : <div className="aspect-square" />}</div>
        <p className="cj-suave text-xs leading-snug">Entran con un código que les llega por correo. Si un cliente no tiene, compartile su tarjeta desde su ficha.</p>
      </section>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["Compartir enlace", Share2, compartir],
            ["Copiar enlace", Copy, copiar],
            ["Descargar cartel", Download, descargarCartel],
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
