import * as React from "react";
import { createPortal } from "react-dom";
import { Archive, ArchiveRestore, Building2, Crown, Loader2, Pencil, Plus, ScanLine, Trash2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, type Branch } from "@/hooks/use-auth";
import { reportSaveStatus } from "@/components/settings/shared";
import { SucursalUbicacion, type EstadoUbicacion } from "@/components/settings/sucursal-ubicacion-card";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { SelectorPlanes } from "@/components/suscripcion/selector-planes";
import { cambiarConfig, leerConfig } from "@/lib/config-sucursal";
import { costoSucursalNueva, nombreAGuardar, nombreCortoSucursal, nombreSucursalRepetido } from "@/lib/sucursales";
import { miSuscripcion, type Suscripcion } from "@/lib/suscripcion-admin";
import { cn } from "@/lib/utils";

// Tablas con datos operativos reales de una sucursal — si cualquiera tiene filas con este branch_id, no se ofrece
// eliminar definitivamente. Es solo para dar un mensaje claro ANTES de intentar: la base igual lo protege de fondo
// (branch_id referencia branches(id) sin borrado en cascada).
const HISTORIAL_TABLES = [
  { table: "appointments", label: "turnos" },
  { table: "payments", label: "pagos" },
  { table: "expenses", label: "gastos" },
  { table: "clients", label: "clientes" },
  { table: "work_sessions", label: "fichajes" },
  { table: "cash_sessions", label: "sesiones de caja" },
  { table: "employees", label: "profesionales" },
  { table: "price_catalog", label: "servicios o productos" },
] as const;

async function findBranchHistorial(branchId: string): Promise<string | null> {
  for (const { table, label } of HISTORIAL_TABLES) {
    const { count, error } = await supabase.from(table as any).select("id", { count: "exact", head: true }).eq("branch_id", branchId);
    if (!error && (count ?? 0) > 0) return label;
  }
  return null;
}

const CAMPO =
  "h-12 w-full rounded-full border border-white/10 bg-white/[0.04] px-4 text-base text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none";
const SIN_ESTADO: EstadoUbicacion = { buscando: false, hayPunto: false, confirmada: false };
/** Las reglas de la base (y el bloqueo por suscripción vencida) ya vienen escritas para leer. */
const mensaje = (e: { code?: string; message?: string } | null, otro: string) => (e?.code === "P0001" && e.message ? e.message : otro);

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-white/75">{rotulo}</span>
      {children}
    </label>
  );
}

export function SucursalesSection() {
  const { businessId, branches, branchesLoading, reloadBranches, profile, activeBranchId, setActiveBranchId } = useAuth();
  const esPropietario = !profile?.role || profile.role === "owner" || profile.role === "admin_general";
  const [ventana, setVentana] = React.useState<"nueva" | Branch | null>(null);
  // Al crear una sucursal, el dueño elige su plan (el servidor ya le dio uno: un lugar reservado libre o el que corresponde).
  const [planNueva, setPlanNueva] = React.useState<{ id: string; sus: Suscripcion } | null>(null);
  const [huecoAccion, setHuecoAccion] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setHuecoAccion(document.getElementById("ajuste-accion")), []);

  const activas = branches.filter((b) => b.is_active);
  const archivadas = branches.filter((b) => !b.is_active);

  async function recuperar(b: Branch) {
    const ok = await confirmarClippr({
      titulo: `¿Recuperar ${nombreCortoSucursal(b.name)}?`,
      texto: "Vuelve con su historial, su equipo y su configuración. También vuelve a contar en tu suscripción.",
      confirmar: "Recuperar",
    });
    if (!ok) return;
    const { error } = await supabase.from("branches" as any).update({ is_active: true } as any).eq("id", b.id);
    if (error) {
      toast.error(mensaje(error, "No se pudo recuperar la sucursal"));
      return;
    }
    toast.success("Sucursal recuperada");
    await reloadBranches();
  }

  const tarjeta = (b: Branch) => (
    <div key={b.id} className="cj-tarjeta flex min-h-[76px] items-center gap-3 rounded-2xl px-3.5 py-3">
      <span className="su-icono grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-violet-300">
        <Building2 className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn("truncate text-base font-semibold leading-tight", !b.is_active && "text-white/60")}>{nombreCortoSucursal(b.name)}</span>
          {b.is_principal ? <span className="shrink-0 rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs font-semibold text-amber-300">Principal</span> : null}
        </div>
        <div className="truncate text-sm text-white/60">{b.address?.trim() || "Sin dirección"}</div>
      </div>
      {!b.is_active ? (
        <button type="button" onClick={() => void recuperar(b)} className="pr-opcion inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold">
          <ArchiveRestore className="h-4 w-4" /> Recuperar
        </button>
      ) : null}
      <button type="button" onClick={() => setVentana(b)} aria-label={`Editar ${nombreCortoSucursal(b.name)}`} className="pr-opcion grid h-9 w-9 shrink-0 place-items-center rounded-full">
        <Pencil className="h-4 w-4" />
      </button>
    </div>
  );

  const botonAgregar = (
    <button type="button" onClick={() => setVentana("nueva")} className="pr-guardar inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-base font-semibold">
      <Plus className="h-4 w-4" /> Agregar
    </button>
  );

  return (
    <div className="space-y-5">
      {huecoAccion ? createPortal(<div className="lg:hidden">{botonAgregar}</div>, huecoAccion) : null}
      <div className="hidden items-center justify-between gap-3 lg:flex">
        <h2 className="font-display text-xl font-semibold">Sucursales</h2>
        {botonAgregar}
      </div>

      {branchesLoading && branches.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-white/55">
          <Loader2 className="size-4 animate-spin" /> Cargando…
        </div>
      ) : activas.length === 0 ? (
        <div className="text-sm text-white/55">Todavía no hay sucursales.</div>
      ) : (
        <div className="space-y-2.5">{activas.map(tarjeta)}</div>
      )}

      {archivadas.length > 0 ? (
        <section>
          <div className="mb-1.5 px-1 text-sm font-semibold text-white/60">Archivadas</div>
          <div className="space-y-2.5">{archivadas.map(tarjeta)}</div>
        </section>
      ) : null}

      {ventana === "nueva" && businessId ? (
        <NuevaSucursal
          businessId={businessId}
          branches={branches}
          esPropietario={esPropietario}
          onCerrar={() => setVentana(null)}
          onCreada={async (id) => {
            setVentana(null);
            reportSaveStatus("saved");
            await reloadBranches();
            if (!esPropietario) return;
            const s = await miSuscripcion(businessId).catch(() => null);
            if (s) setPlanNueva({ id, sus: s });
          }}
        />
      ) : null}
      {ventana && ventana !== "nueva" && businessId ? (
        <EditarSucursal
          key={ventana.id}
          b={ventana}
          businessId={businessId}
          branches={branches}
          onCerrar={() => setVentana(null)}
          onCambio={async (archivada) => {
            setVentana(null);
            await reloadBranches();
            // Si se archivó la sucursal en la que se estaba trabajando, se sigue en la principal.
            if (archivada && activeBranchId === ventana.id) {
              const sigue = activas.find((x) => x.is_principal) ?? activas.find((x) => x.id !== ventana.id);
              if (sigue) setActiveBranchId(sigue.id);
            }
          }}
        />
      ) : null}
      {planNueva && businessId ? (
        <SelectorPlanes negocio={businessId} sus={planNueva.sus} nuevaSucursal={planNueva.id} onCerrar={() => setPlanNueva(null)} onGuardado={() => setPlanNueva(null)} />
      ) : null}
    </div>
  );
}

function NuevaSucursal({
  businessId,
  branches,
  esPropietario,
  onCerrar,
  onCreada,
}: {
  businessId: string;
  branches: Branch[];
  esPropietario: boolean;
  onCerrar: () => void;
  onCreada: (id: string) => Promise<void>;
}) {
  const [nombre, setNombre] = React.useState("");
  const [direccion, setDireccion] = React.useState("");
  const [punto, setPunto] = React.useState<{ lat: number; lng: number } | null>(null);
  const [ubicacion, setUbicacion] = React.useState<EstadoUbicacion>(SIN_ESTADO);
  const [creando, setCreando] = React.useState(false);
  const [sus, setSus] = React.useState<Suscripcion | "error" | null>(null);
  const [principal, setPrincipal] = React.useState<{ name: string; logo: string | null } | null>(null);

  React.useEffect(() => {
    let vigente = true;
    if (esPropietario) {
      miSuscripcion(businessId)
        .then((s) => vigente && setSus(s ?? "error"))
        .catch(() => vigente && setSus("error"));
    }
    void supabase
      .from("businesses")
      .select("name,avatar_url,logo_url")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const d = data as { name?: string | null; avatar_url?: string | null; logo_url?: string | null } | null;
        if (vigente && d) setPrincipal({ name: d.name?.trim() || "Mi negocio", logo: d.avatar_url || d.logo_url || null });
      });
    return () => {
      vigente = false;
    };
  }, [businessId, esPropietario]);

  const costo = sus && sus !== "error" ? costoSucursalNueva(sus) : null;
  const faltaConfirmar = ubicacion.hayPunto && !ubicacion.confirmada;
  const listo = nombre.trim() !== "" && direccion.trim() !== "" && !ubicacion.buscando && !faltaConfirmar && (!esPropietario || sus !== null);

  async function crear() {
    if (!listo || creando) return;
    if (nombreSucursalRepetido(nombre, branches)) {
      toast.error("Ya tenés una sucursal con ese nombre (puede estar archivada).");
      return;
    }
    setCreando(true);
    // El identificador se arma acá y no se relee la fila recién creada: quien no es propietario (socio o
    // administración con Configuración) recibe el acceso a la sucursal nueva recién al terminar el alta, y pedirla
    // de vuelta en el mismo paso hacía fallar la creación.
    const id = crypto.randomUUID();
    const { error } = await supabase.from("branches" as any).insert({
      id,
      business_id: businessId,
      name: nombre.trim(),
      address: direccion.trim(),
      ...(punto ? { latitude: punto.lat, longitude: punto.lng } : {}),
    } as any);
    if (error) {
      setCreando(false);
      toast.error(mensaje(error, "No se pudo crear la sucursal"));
      return;
    }
    // Arranca en mantenimiento (se abre al público cuando se la pasa a «Online», botón del globo) y con una copia del
    // nombre comercial y el logo del negocio principal (después se editan aparte).
    await cambiarConfig(businessId, id, (sch) => ({
      ...sch,
      _publicSiteStatus: { ...((sch._publicSiteStatus ?? {}) as Record<string, unknown>), maintenance: true },
      ...(principal ? { _branding: { ...((sch._branding ?? {}) as Record<string, unknown>), name: principal.name, avatar_url: principal.logo ?? "" } } : {}),
    })).catch(() => {});
    await onCreada(id);
  }

  return (
    <VentanaClippr
      titulo="Agregar sucursal"
      conCruz
      onClose={() => !creando && onCerrar()}
      footer={
        <button type="button" onClick={() => void crear()} disabled={!listo || creando} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
          {creando ? "Agregando…" : "Agregar sucursal"}
        </button>
      }
    >
      <Campo rotulo="Nombre de la sucursal">
        <input className={CAMPO} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Palermo" maxLength={60} />
      </Campo>
      <Campo rotulo="Dirección">
        <input className={CAMPO} value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Ej.: Av. Santa Fe 1234, CABA" maxLength={160} />
      </Campo>
      <SucursalUbicacion branchId={null} branchName={nombre || "la sucursal"} address={direccion} onPendingChange={setPunto} confirmar onEstado={setUbicacion} />
      {esPropietario ? (
        <div className="border-t border-white/10 pt-3.5">
          {sus === null ? (
            <div className="flex items-center gap-2 text-sm text-white/60">
              <Loader2 className="size-4 animate-spin" /> Consultando el costo…
            </div>
          ) : costo ? (
            <>
              <div className={cn("text-base font-semibold", costo.importe === 0 && "text-emerald-300")}>{costo.titulo}</div>
              <div className="text-sm text-white/60">{costo.detalle}</div>
            </>
          ) : (
            <div className="text-sm text-amber-300">No pude consultar el costo. Cada sucursal suma un plan a tu suscripción: lo ves en Mi suscripción.</div>
          )}
        </div>
      ) : null}
    </VentanaClippr>
  );
}

function EditarSucursal({
  b,
  businessId,
  branches,
  onCerrar,
  onCambio,
}: {
  b: Branch;
  businessId: string;
  branches: Branch[];
  onCerrar: () => void;
  onCambio: (archivada: boolean) => Promise<void>;
}) {
  const [nombre, setNombre] = React.useState(nombreCortoSucursal(b.name));
  // Misma dirección que Página pública → Información (una sola por sucursal): se edita de los dos lados.
  const [direccion, setDireccion] = React.useState(b.address ?? "");
  const [punto, setPunto] = React.useState<{ lat: number; lng: number } | null>(null);
  const [ubicacion, setUbicacion] = React.useState<EstadoUbicacion>(SIN_ESTADO);
  const [ocupado, setOcupado] = React.useState<"guardar" | "archivar" | "eliminar" | null>(null);
  const corto = nombreCortoSucursal(b.name);
  const actual = branches.find((x) => x.is_principal) ?? null;
  const [cambiarPrincipal, setCambiarPrincipal] = React.useState(false);

  async function guardar() {
    const final = nombreAGuardar(nombre, b.name);
    if (!final) {
      toast.error("El nombre no puede quedar vacío");
      return;
    }
    if (final !== b.name && nombreSucursalRepetido(final, branches, b.id)) {
      toast.error("Ya tenés otra sucursal con ese nombre (puede estar archivada).");
      return;
    }
    setOcupado("guardar");
    const { error } = await supabase
      .from("branches" as any)
      .update({ name: final, address: direccion.trim() || null, ...(punto ? { latitude: punto.lat, longitude: punto.lng } : {}) } as any)
      .eq("id", b.id);
    if (error) {
      setOcupado(null);
      toast.error(mensaje(error, "No se pudieron guardar los cambios"));
      return;
    }
    // En la principal, la dirección del negocio (la que usan correos y avisos) queda igual a la de la sucursal.
    if (b.is_principal) {
      await supabase.from("businesses").update({ address: direccion.trim() || null } as never).eq("id", businessId);
    }
    reportSaveStatus("saved");
    await onCambio(false);
  }

  async function archivar() {
    setOcupado("archivar");
    // Si no se puede saber cuántos turnos tiene, no se archiva: el aviso es justamente para eso.
    const { count, error: errorTurnos } = await supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("branch_id" as never, b.id as never)
      .in("status", ["pending", "confirmed"])
      .gte("starts_at", new Date().toISOString());
    if (errorTurnos) {
      setOcupado(null);
      toast.error("No pude revisar los turnos futuros. Probá de nuevo.");
      return;
    }
    const n = count ?? 0;
    const ok = await confirmarClippr({
      titulo: n > 0 ? `${corto} tiene ${n} ${n === 1 ? "turno futuro" : "turnos futuros"}` : `¿Archivar ${corto}?`,
      texto: `${n > 0 ? "Archivarla no los cancela ni los mueve: conviene avisarles a esos clientes o reubicarlos antes. " : ""}Deja de aparecer en la app y en la página de reservas. Se conservan su historial, ingresos y estadísticas, y la podés recuperar cuando quieras.`,
      confirmar: n > 0 ? "Archivar igual" : "Archivar",
      destructivo: true,
    });
    if (!ok) {
      setOcupado(null);
      return;
    }
    const { error } = await supabase.from("branches" as any).update({ is_active: false } as any).eq("id", b.id);
    if (error) {
      setOcupado(null);
      toast.error(mensaje(error, "No se pudo archivar la sucursal"));
      return;
    }
    toast.success("Sucursal archivada");
    await onCambio(true);
  }

  async function eliminar() {
    setOcupado("eliminar");
    const tiene = await findBranchHistorial(b.id);
    if (tiene) {
      setOcupado(null);
      toast.error(`No se puede eliminar: tiene ${tiene}. Queda archivada con su historial.`);
      return;
    }
    const ok = await confirmarClippr({
      titulo: `¿Eliminar ${corto} para siempre?`,
      texto: "No se puede deshacer. No tiene turnos, pagos, clientes ni otros datos.",
      confirmar: "Eliminar",
      destructivo: true,
    });
    if (!ok) {
      setOcupado(null);
      return;
    }
    // Sin historial (ya revisado), lo único que queda es su configuración y sus códigos QR de fichaje:
    // se borran con la sucursal (si no, la base no deja eliminarla).
    await (supabase.from("branch_checkin_codes" as any) as any).delete().eq("branch_id", b.id);
    await (supabase.from("branch_settings" as any) as any).delete().eq("branch_id", b.id);
    const { error } = await supabase.from("branches" as any).delete().eq("id", b.id);
    if (error) {
      setOcupado(null);
      toast.error("Todavía tiene datos asociados: no se puede eliminar. Queda archivada.");
      return;
    }
    toast.success("Sucursal eliminada");
    await onCambio(false);
  }

  const fila = "flex min-h-12 w-full items-center gap-3 text-left text-base font-semibold disabled:opacity-50";
  const girar = (x: typeof ocupado, Icono: typeof Archive, clase?: string) =>
    ocupado === x ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <Icono className={cn("h-5 w-5 shrink-0", clase)} />;

  if (cambiarPrincipal) return <VentanaPrincipal b={b} actual={actual} businessId={businessId} onCerrar={() => setCambiarPrincipal(false)} />;

  return (
    <VentanaClippr
      titulo="Editar sucursal"
      conCruz
      onClose={() => !ocupado && onCerrar()}
      footer={
        <button type="button" onClick={() => void guardar()} disabled={!!ocupado || ubicacion.buscando} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
          {ocupado === "guardar" ? "Guardando…" : "Guardar cambios"}
        </button>
      }
    >
      <Campo rotulo="Nombre">
        <input className={CAMPO} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Palermo" maxLength={60} />
      </Campo>
      <Campo rotulo="Dirección">
        <input className={CAMPO} value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Ej.: Av. Santa Fe 1234, CABA" maxLength={160} />
      </Campo>
      {b.is_active ? (
        <SucursalUbicacion branchId={b.id} branchName={corto} address={direccion} savedAddress={b.address} onPendingChange={setPunto} onEstado={setUbicacion} />
      ) : null}

      {!b.is_principal || import.meta.env.DEV ? (
        <div className="divide-y divide-white/10 border-t border-white/10">
          {!b.is_principal && b.is_active ? (
            <button type="button" className={fila} disabled={!!ocupado} onClick={() => setCambiarPrincipal(true)}>
              <Crown className="h-5 w-5 shrink-0 text-amber-300" /> Establecer como principal
            </button>
          ) : null}
          {!b.is_principal && b.is_active ? (
            <button type="button" className={cn(fila, "text-rose-300")} disabled={!!ocupado} onClick={() => void archivar()}>
              {girar("archivar", Archive)} Archivar sucursal
            </button>
          ) : null}
          {!b.is_principal && !b.is_active ? (
            <button type="button" className={cn(fila, "text-rose-300")} disabled={!!ocupado} onClick={() => void eliminar()}>
              {girar("eliminar", Trash2)} Eliminar definitivamente
            </button>
          ) : null}
          {/* El kiosco de fichaje todavía no se ofrece en producción: solo en desarrollo. */}
          {import.meta.env.DEV ? (
            <Link to="/fichaje-kiosco/$branchId" params={{ branchId: b.id }} target="_blank" className={fila}>
              <ScanLine className="h-5 w-5 shrink-0" /> Kiosco
            </Link>
          ) : null}
        </div>
      ) : null}
    </VentanaClippr>
  );
}

/** Cambiar la sucursal principal: el servidor intercambia las dos configuraciones en una sola operación. */
function VentanaPrincipal({ b, actual, businessId, onCerrar }: { b: Branch; actual: Branch | null; businessId: string; onCerrar: () => void }) {
  const [info, setInfo] = React.useState<{ negocio: string; slugActual: string | null; mantenimiento: boolean } | null>(null);
  const [fallo, setFallo] = React.useState(false);
  const [intento, setIntento] = React.useState(0);
  const [cambiando, setCambiando] = React.useState(false);
  const nueva = nombreCortoSucursal(b.name);
  const anterior = actual ? nombreCortoSucursal(actual.name) : null;

  React.useEffect(() => {
    let vigente = true;
    setFallo(false);
    void (async () => {
      const [neg, ramas, cfg] = await Promise.all([
        supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle(),
        (supabase.from("branches" as any) as any).select("id,slug").eq("business_id", businessId),
        leerConfig(businessId, b.id),
      ]);
      if (!vigente) return;
      const negocio = (neg.data as { slug?: string | null } | null)?.slug;
      if (neg.error || ramas.error || cfg.error || !negocio) return setFallo(true);
      const slug = (id?: string) => ((ramas.data ?? []) as Array<{ id: string; slug: string | null }>).find((x) => x.id === id)?.slug ?? null;
      setInfo({ negocio, slugActual: slug(actual?.id), mantenimiento: (cfg.schedule._publicSiteStatus as { maintenance?: boolean } | undefined)?.maintenance === true });
    })();
    return () => {
      vigente = false;
    };
  }, [businessId, b.id, actual?.id, intento]);

  async function cambiar() {
    setCambiando(true);
    const { error } = actual
      ? await supabase.rpc("cambiar_sucursal_principal_v1" as any, { p_business: businessId, p_branch: b.id })
      : await supabase.from("branches" as any).update({ is_principal: true } as any).eq("id", b.id);
    if (error) {
      setCambiando(false);
      toast.error(mensaje(error, "No se pudo cambiar la sucursal principal. No se modificó nada."));
      return;
    }
    toast.success(`${nueva} es la sucursal principal`);
    // Todas las pantallas vuelven a leer su configuración desde el lugar nuevo.
    window.setTimeout(() => window.location.reload(), 900);
  }

  const enlace = (x: string | null) => `myclippr.com/${info?.negocio}${x ? `/${x}` : ""}`;
  return (
    <VentanaClippr
      titulo="Cambiar sucursal principal"
      conCruz
      onClose={() => !cambiando && onCerrar()}
      footer={
        <button
          type="button"
          onClick={() => (fallo ? setIntento((n) => n + 1) : void cambiar())}
          disabled={cambiando || (!info && !fallo)}
          className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50"
        >
          {fallo ? "Reintentar" : cambiando ? "Cambiando…" : "Cambiar principal"}
        </button>
      }
    >
      <div className="flex items-center gap-3">
        <Crown className="h-6 w-6 shrink-0 text-amber-300" />
        <div className="text-base text-white/80">
          {anterior ? (
            <>
              <b className="text-white">{nueva}</b> pasa a ser la principal en lugar de <b className="text-white">{anterior}</b>.
            </>
          ) : (
            <>
              <b className="text-white">{nueva}</b> pasa a ser la principal.
            </>
          )}
        </div>
      </div>
      <div>
        <div className="text-base font-semibold text-white">Lo que no cambia</div>
        <p className="mt-1 text-sm text-white/65">Cada sucursal conserva sus horarios, precios, comisiones, señas, promociones, catálogo, caja, equipo y página.</p>
      </div>
      {actual ? (
        <div>
          <div className="text-base font-semibold text-white">Lo que cambia: los enlaces</div>
          {info ? (
            <div className="mt-1 divide-y divide-white/10">
              {[
                { link: enlace(null), texto: `Ahora abre ${nueva}` },
                { link: enlace(info.slugActual), texto: `Abre ${anterior}` },
              ].map((x) => (
                <div key={x.texto} className="py-2.5">
                  <div className="break-all text-base font-semibold text-violet-300">{x.link}</div>
                  <div className="text-sm text-white/65">{x.texto}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-white/65">{fallo ? "No se pudieron leer los enlaces." : "Consultando los enlaces…"}</p>
          )}
          <p className="mt-1 text-sm text-white/65">Si compartiste el enlace corto o imprimiste un QR de {anterior}, conviene reemplazarlo.</p>
        </div>
      ) : null}
      {info?.mantenimiento ? (
        <p className="rounded-2xl bg-amber-400/10 px-3.5 py-2.5 text-sm font-semibold text-amber-300">
          La página de {nueva} está en mantenimiento: el enlace principal del negocio va a mostrar ese aviso.
        </p>
      ) : null}
    </VentanaClippr>
  );
}
