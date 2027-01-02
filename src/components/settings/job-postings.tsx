import * as React from "react";
import { createPortal } from "react-dom";
import { Armchair, Briefcase, ChevronRight, Clock, ExternalLink, MapPin, Pencil, Percent, Plus, Trash2, Users, Wallet } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import { SelectClippr } from "@/components/ui/select-clippr";
import { identidadSucursal, leerConfig, sucursalSecundaria } from "@/lib/config-sucursal";
import { escribirAlquiler, escribirPago, leerAlquiler, leerPago, MODOS_PAGO, PERIODOS, pesos, solicitudesPorAviso, type ModoPago, type Periodo, type Solicitud } from "@/lib/bolsa";
import { cn } from "@/lib/utils";

type Posting = {
  id: string;
  title: string;
  description: string | null;
  schedule: string | null;
  is_active: boolean;
  kind: "empleo" | "alquiler";
  /** Alquiler: «$150.000 por mes». Empleo: cómo se paga («Comisión del 50%»). */
  price: string | null;
  branch_id: string | null;
};

const EMPTY = {
  kind: "empleo" as "empleo" | "alquiler",
  price: "",
  period: "mes" as Periodo,
  modo: "" as ModoPago,
  comision: "",
  sueldo: "",
  title: "",
  schedule: "",
  description: "",
  branchId: "",
};

// Nombre comercial con el que se publica: el de la sucursal elegida.
async function nombreDeSucursal(businessId: string, secundaria: string | null): Promise<string> {
  const [neg, cfg] = await Promise.all([
    supabase.from("businesses").select("name").eq("id", businessId).maybeSingle(),
    secundaria ? leerConfig(businessId, secundaria) : Promise.resolve(null),
  ]);
  return identidadSucursal(neg.data as never, (cfg?.schedule?._branding ?? null) as Record<string, unknown> | null, !!secundaria).nombre;
}

// Avisos del negocio (personal o alquiler de puestos): publicar, pausar, editar y borrar.
export function AvisosBolsa({ solicitudes, onVerSolicitudes, onCambio, publicar, alAbrirAviso }: { publicar?: "empleo" | "alquiler"; alAbrirAviso?: () => void; solicitudes: Solicitud[] | null; onVerSolicitudes: () => void; onCambio: () => void }) {
  const { businessId, activeBranchId, branches } = useAuth();
  const [rows, setRows] = React.useState<Posting[]>([]);
  const [estado, setEstado] = React.useState<"cargando" | "listo" | "error">("cargando");
  const [editing, setEditing] = React.useState<Posting | "new" | null>(null);
  const [form, setForm] = React.useState(EMPTY);
  const [saving, setSaving] = React.useState(false);
  const [askKind, setAskKind] = React.useState(false);
  const cuentas = React.useMemo(() => solicitudesPorAviso(solicitudes ?? []), [solicitudes]);
  const principal = branches.find((b) => b.is_principal)?.id ?? branches[0]?.id ?? "";
  const nombreSucursal = (id: string | null) => branches.find((b) => b.id === (id ?? principal))?.name ?? "";
  // Hueco del encabezado de Configuración (celular): ahí va «+ Publicar», igual que «Invitar» en Equipo.
  const [huecoAccion, setHuecoAccion] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setHuecoAccion(document.getElementById("ajuste-accion")), []);

  const load = React.useCallback(async () => {
    if (!businessId) return;
    const { data, error } = await (supabase as any)
      .from("job_postings")
      .select("id,title,description,schedule,is_active,kind,price,branch_id")
      .eq("business_id", businessId)
      .match(activeBranchId ? { branch_id: activeBranchId } : {})
      .order("created_at", { ascending: false });
    if (!error) setRows((data as Posting[] | null) ?? []);
    setEstado(error ? "error" : "listo");
  }, [businessId, activeBranchId]);
  React.useEffect(() => {
    void load();
  }, [load]);

  function startEdit(p: Posting | null) {
    setEditing(p ?? "new");
    setAskKind(!p);
    setForm(
      p
        ? {
            kind: p.kind,
            ...(p.kind === "alquiler" ? { ...leerAlquiler(p.price), modo: "" as ModoPago, comision: "", sueldo: "" } : { price: "", period: "mes" as Periodo, ...leerPago(p.price) }),
            title: p.title,
            schedule: p.schedule ?? "",
            description: p.description ?? "",
            branchId: p.branch_id ?? principal,
          }
        : { ...EMPTY, branchId: activeBranchId ?? principal },
    );
  }

  React.useEffect(() => {
    if (!publicar || !businessId || !principal) return;
    startEdit(null);
    setAskKind(false);
    setForm((f) => ({ ...f, kind: publicar }));
    alAbrirAviso?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicar, businessId, principal]);

  async function save() {
    if (!businessId || !editing || saving) return;
    if (!form.title.trim()) return toast.error("Escribí el título del aviso.");
    if (Number(form.comision) > 100) return toast.error("La comisión no puede ser mayor al 100%.");
    setSaving(true);
    const sucursal = form.branchId || null;
    const anterior = editing === "new" ? null : editing;
    const cambiaSucursal = !anterior || (anterior.branch_id ?? principal) !== (sucursal ?? "");
    const payload = {
      kind: form.kind,
      price: form.kind === "alquiler" ? escribirAlquiler(form.price, form.period) : escribirPago(form),
      title: form.title.trim(),
      schedule: form.schedule.trim() || null,
      description: form.description.trim() || null,
      ...(cambiaSucursal ? { branch_id: sucursal, business_name: await nombreDeSucursal(businessId, sucursalSecundaria(branches, sucursal)) } : {}),
    };
    const tabla = (supabase as any).from("job_postings");
    const { data, error } = anterior
      ? await tabla.update(payload).eq("id", anterior.id).select("id")
      : await tabla.insert({ ...payload, business_id: businessId }).select("id");
    setSaving(false);
    if (error || !data?.length) return toast.error("No se pudo guardar el aviso. Probá de nuevo.");
    const enOtra = activeBranchId && sucursal && sucursal !== activeBranchId;
    toast.success(`${anterior ? "Aviso guardado" : "Aviso publicado"}${enOtra ? ` en ${nombreSucursal(sucursal)}` : ""}.`);
    setEditing(null);
    void load();
    if (anterior && cambiaSucursal) onCambio();
  }

  async function toggleActive(p: Posting) {
    const v = !p.is_active;
    setRows((cur) => cur.map((r) => (r.id === p.id ? { ...r, is_active: v } : r)));
    const { data, error } = await (supabase as any).from("job_postings").update({ is_active: v }).eq("id", p.id).select("id");
    if (error || !data?.length) {
      toast.error("No se pudo cambiar el aviso. Probá de nuevo.");
      void load();
    }
  }

  async function remove(p: Posting) {
    const n = cuentas[p.id]?.total ?? 0;
    // Las solicitudes de alquiler pertenecen al aviso y se borran con él; las de empleo quedan.
    const texto =
      p.kind === "alquiler" && n > 0
        ? `También se ${n === 1 ? "borra la solicitud que recibió" : `borran las ${n} solicitudes que recibió`}. No se puede deshacer. Si solo querés ocultarlo, pausalo.`
        : "No se puede deshacer. Si solo querés ocultarlo, pausalo.";
    if (!(await confirmarClippr({ titulo: "¿Eliminar este aviso?", texto: `«${p.title}». ${texto}`, confirmar: "Eliminar", destructivo: true }))) return;
    const { data, error } = await (supabase as any).from("job_postings").delete().eq("id", p.id).select("id");
    if (error || !data?.length) return toast.error("No se pudo eliminar el aviso. Probá de nuevo.");
    setRows((cur) => cur.filter((r) => r.id !== p.id));
    onCambio();
  }

  useBodyScrollLock(editing !== null);
  const esAlquiler = form.kind === "alquiler";
  const campo =
    "h-11 w-full min-w-0 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-base font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none";
  const rotulo = "mb-1 flex items-center justify-between px-0.5 text-sm font-semibold text-white/80";
  const contador = "text-xs font-medium text-white/45";
  const botonCampo = "flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-left text-base font-semibold text-white";
  const monto = (valor: string, poner: (v: string) => void, placeholder: string, label?: string) => (
    <span className="relative block">
      <Wallet className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-300" />
      <input inputMode="numeric" aria-label={label} value={pesos(valor)} onChange={(e) => poner(e.target.value.replace(/\D/g, "").slice(0, 9))} placeholder={placeholder} className={cn(campo, "pl-10")} />
    </span>
  );
  const ventanaEdicion =
    editing !== null && typeof document !== "undefined"
      ? createPortal(
          // Ventana propia, por encima de todo (también de la barra inferior); se desplaza adentro, no el fondo.
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
            onClick={() => !saving && setEditing(null)}
          >
            <div
              className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-violet-400/25 bg-[#0c0a14] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
                <h3 className="font-display text-lg font-semibold text-white">{askKind ? "Nuevo aviso" : editing !== "new" ? "Editar aviso" : esAlquiler ? "Alquilo un puesto" : "Busco personal"}</h3>
                <button type="button" onClick={() => setEditing(null)} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/80">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
                {askKind ? (
                  <div className="space-y-2">
                    <div className="pb-1 text-base font-semibold text-white">¿Qué querés publicar?</div>
                    {([["empleo", "Busco personal", "Sumá profesionales a tu equipo.", Users, "text-violet-300"], ["alquiler", "Alquilo un puesto", "Ofrecé un espacio de trabajo en tu negocio.", Armchair, "text-emerald-300"]] as const).map(([id, label, hint, Icono, color]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setForm({ ...form, kind: id });
                          setAskKind(false);
                        }}
                        className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-left transition active:scale-[0.99]"
                      >
                        <Icono className={cn("h-5 w-5 shrink-0", color)} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-semibold text-white">{label}</span>
                          <span className="block text-sm text-white/55">{hint}</span>
                        </span>
                        <ChevronRight className="h-5 w-5 shrink-0 text-white/40" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="block">
                      <span className={rotulo}>
                        Título del aviso<span className={contador}>{form.title.length}/36</span>
                      </span>
                      <input
                        value={form.title}
                        maxLength={36}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        placeholder={esAlquiler ? "Ej: Alquilo puesto de trabajo" : "Ej: Busco barbero"}
                        className={campo}
                      />
                    </label>
                    <label className="block">
                      <span className={rotulo}>{esAlquiler ? "Días y horarios disponibles" : "Días y horarios"}</span>
                      <span className="relative block">
                        <Clock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-sky-300" />
                        <input
                          value={form.schedule}
                          maxLength={80}
                          onChange={(e) => setForm({ ...form, schedule: e.target.value })}
                          placeholder={esAlquiler ? "Ej: De lunes a viernes" : "Ej: Lunes a sábado de 11 a 20 hs"}
                          className={cn(campo, "pl-10")}
                        />
                      </span>
                    </label>
                    {esAlquiler && (
                      <div className="space-y-2">
                        <label className="block">
                          <span className={rotulo}>Precio del alquiler</span>
                          {monto(form.price, (v) => setForm({ ...form, price: v }), "Ej: $150.000")}
                        </label>
                        <div className="flex gap-1.5">
                          {PERIODOS.map(({ id, label }) => (
                            <button
                              key={id}
                              type="button"
                              aria-pressed={form.period === id}
                              onClick={() => setForm({ ...form, period: id })}
                              className={cn(
                                "h-10 flex-1 rounded-xl text-sm font-semibold ring-1 transition",
                                form.period === id ? "bg-violet-500/30 text-white ring-violet-400/50" : "bg-white/[0.04] text-white/70 ring-white/10",
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {esAlquiler ? null : (
                      <div className="space-y-2">
                        <span className={rotulo}>
                          Modalidad de pago<span className={contador}>Opcional</span>
                        </span>
                        <SelectClippr
                          ariaLabel="Modalidad de pago"
                          botonClassName={botonCampo}
                          opciones={[...MODOS_PAGO]}
                          valor={form.modo || "ninguno"}
                          onChange={(v) => setForm({ ...form, modo: v === "ninguno" ? "" : (v as ModoPago) })}
                        />
                        {form.modo === "sueldo" || form.modo === "mixto" ? monto(form.sueldo, (v) => setForm({ ...form, sueldo: v }), "Sueldo por mes (opcional)", "Sueldo") : null}
                        {form.modo === "comision" || form.modo === "mixto" ? (
                          <span className="relative block">
                            <Percent className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-violet-300" />
                            <input
                              inputMode="numeric"
                              aria-label="Porcentaje de comisión"
                              value={form.comision}
                              onChange={(e) => setForm({ ...form, comision: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                              placeholder="Porcentaje, ej: 50 (opcional)"
                              className={cn(campo, "pl-10")}
                            />
                          </span>
                        ) : null}
                      </div>
                    )}
                    {branches.length > 1 ? (
                      <div>
                        <span className={rotulo}>Sucursal</span>
                        <SelectClippr ariaLabel="Sucursal" botonClassName={botonCampo} opciones={branches.map((b) => ({ id: b.id, label: b.name }))} valor={form.branchId} onChange={(v) => setForm({ ...form, branchId: v })} />
                      </div>
                    ) : null}
                    <label className="block">
                      <span className={rotulo}>
                        Descripción<span className={contador}>Opcional · {form.description.length}/300</span>
                      </span>
                      <textarea
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value.slice(0, 300) })}
                        rows={3}
                        placeholder={esAlquiler ? "Contá qué incluye el alquiler." : "Contá qué perfil estás buscando."}
                        className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-base text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none"
                      />
                    </label>
                  </div>
                )}
              </div>
              {askKind ? null : (
                <div className="shrink-0 border-t border-white/10 px-4 pb-3 pt-3">
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={saving}
                    className="pr-guardar h-12 w-full rounded-full text-base font-bold transition active:scale-95 disabled:opacity-50"
                  >
                    {saving ? "Guardando…" : editing === "new" ? "Publicar aviso" : "Guardar cambios"}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  const botonPublicar = (
    <button type="button" onClick={() => startEdit(null)} className="pr-guardar inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-base font-bold">
      <Plus className="h-4 w-4" /> Publicar
    </button>
  );

  return (
    <>
      {ventanaEdicion}
      {huecoAccion ? createPortal(<div className="lg:hidden">{botonPublicar}</div>, huecoAccion) : null}
      <div className="hidden justify-end lg:flex">{botonPublicar}</div>
      <div className="flex justify-end">
        <a href="/bolsa-de-trabajo?tab=empleos" target="_blank" rel="noreferrer" className="cj-violeta inline-flex items-center gap-1 py-1 text-sm font-semibold">
          Explorar bolsa de trabajo <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      {estado === "cargando" ? <div className="cj-suave py-8 text-center">Cargando…</div> : null}
      {estado === "error" ? (
        <div className="cj-suave py-8 text-center text-base">
          No se pudieron cargar los avisos.
          <button type="button" onClick={() => void load()} className="cj-violeta mx-auto mt-2 block font-semibold">
            Reintentar
          </button>
        </div>
      ) : null}
      {estado === "listo" && rows.length === 0 ? <div className="cj-suave py-8 text-center text-base">Todavía no publicaste avisos.</div> : null}
      {estado !== "error" &&
        rows.map((p) => {
          const alquiler = p.kind === "alquiler";
          const n = cuentas[p.id] ?? { total: 0, pendientes: 0 };
          return (
            <div key={p.id} className="cj-tarjeta rounded-2xl px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", alquiler ? "cj-verde" : "cj-violeta")}>
                  {alquiler ? <Armchair className="h-4 w-4" strokeWidth={1.75} /> : <Briefcase className="h-4 w-4" strokeWidth={1.75} />}
                  {alquiler ? "Alquiler de puesto" : "Empleo"}
                </span>
                <button type="button" role="switch" aria-checked={p.is_active} aria-label={`Publicar «${p.title}»`} onClick={() => void toggleActive(p)} className="inline-flex h-9 shrink-0 items-center gap-2">
                  <span className={cn("text-sm font-semibold", p.is_active ? "cj-verde" : "cj-suave")}>{p.is_active ? "Publicado" : "Pausado"}</span>
                  <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", p.is_active ? "bg-emerald-500/80" : "bg-slate-400/50")}>
                    <span className={cn("absolute top-0.5 h-4 w-4 rounded-full transition-all", p.is_active ? "left-[18px]" : "left-0.5")} style={{ background: "#ffffff" }} />
                  </span>
                </button>
              </div>
              <div className={cn("mt-1 text-lg font-bold leading-tight", p.is_active ? "cj-texto" : "cj-suave")}>{p.title}</div>
              {p.price ? <div className="cj-texto mt-1 text-base font-semibold">{p.price}</div> : null}
              {p.schedule ? <div className="cj-suave mt-0.5 text-sm">{p.schedule}</div> : null}
              {!activeBranchId && branches.length > 1 ? (
                <div className="cj-suave mt-0.5 flex items-center gap-1 text-sm">
                  <MapPin className="h-3.5 w-3.5" /> {nombreSucursal(p.branch_id)}
                </div>
              ) : null}
              <div className="mt-2.5 flex items-center gap-2 border-t border-slate-400/20 pt-2">
                <button type="button" onClick={onVerSolicitudes} disabled={n.total === 0} className="cj-suave min-h-9 min-w-0 flex-1 text-left text-sm font-semibold">
                  {solicitudes ? `${n.total} ${n.total === 1 ? "solicitud" : "solicitudes"}` : ""}
                  {n.pendientes > 0 ? <span className="cj-violeta"> · {n.pendientes} sin responder</span> : null}
                </button>
                <button type="button" onClick={() => startEdit(p)} aria-label={`Editar ${p.title}`} className="cj-violeta grid h-10 w-10 shrink-0 place-items-center rounded-full">
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => void remove(p)} aria-label={`Eliminar ${p.title}`} className="cj-rojo grid h-10 w-10 shrink-0 place-items-center rounded-full">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
    </>
  );
}
