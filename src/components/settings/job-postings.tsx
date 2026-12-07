import * as React from "react";
import { createPortal } from "react-dom";
import { Armchair, Briefcase, Clock, ExternalLink, Pencil, Plus, Trash2, Users, Wallet } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIdentidadComercial } from "@/hooks/use-identidad";
import { Toggle } from "@/components/settings/shared";
import { cn } from "@/lib/utils";
import { BolsaTabs, type BolsaTab } from "@/components/settings/bolsa-tabs";

type Posting = {
  id: string;
  title: string;
  description: string | null;
  schedule: string | null;
  is_active: boolean;
  kind: "empleo" | "alquiler";
  price: string | null;
};


type Period = "mes" | "semana" | "dia";
const EMPTY = { kind: "empleo" as "empleo" | "alquiler", price: "", period: "mes" as Period, title: "", schedule: "", description: "" };

// El precio se guarda como texto ("$150.000 por mes"): se separa el monto del período para el formulario.
function splitPrice(text: string | null): { price: string; period: Period } {
  const t = (text ?? "").trim();
  const m = t.match(/^(.*?)\s*por\s+(mes|semana|d[ií]a)$/i);
  const amount = (m ? m[1] : t).replace(/^\$\s*/, "");
  return { price: amount.replace(/\D/g, ""), period: !m ? "mes" : /^d/i.test(m[2]) ? "dia" : m[2].toLowerCase() === "semana" ? "semana" : "mes" };
}

function joinPrice(price: string, period: Period): string | null {
  const digits = price.replace(/\D/g, "");
  if (!digits) return null;
  return `$${Number(digits).toLocaleString("es-AR")} por ${period === "dia" ? "día" : period}`;
}

// Avisos del negocio (personal o alquiler de puestos): crear, pausar, editar, borrar.
export function JobPostingsButton({ open = false, onClose = () => {}, onSelectTab, inline = false }: { open?: boolean; onClose?: () => void; onSelectTab: (t: BolsaTab) => void; inline?: boolean }) {
  const { businessId, activeBranchId } = useAuth();
  // Cada sucursal publica sus propios avisos, con su nombre comercial.
  const identidad = useIdentidadComercial();
  const setOpen = (v: boolean) => {
    if (!v) onClose();
  };
  const wrap = (n: React.ReactNode, _t?: unknown) => (inline ? n : createPortal(n, document.body));
  const [rows, setRows] = React.useState<Posting[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<string | "new" | null>(null);
  const [form, setForm] = React.useState(EMPTY);
  const [saving, setSaving] = React.useState(false);
  const [askKind, setAskKind] = React.useState(false);
  // Hueco del encabezado de Configuración (celular): ahí va «+ Nuevo», igual que «Invitar» en Equipo.
  const [huecoAccion, setHuecoAccion] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setHuecoAccion(inline ? document.getElementById("ajuste-accion") : null), [inline]);

  const load = React.useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    const { data } = await (supabase as any)
      .from("job_postings")
      .select("id,title,description,schedule,is_active,kind,price")
      .eq("business_id", businessId)
      .match(activeBranchId ? { branch_id: activeBranchId } : {})
      .order("created_at", { ascending: false });
    setRows((data as Posting[] | null) ?? []);
    setLoading(false);
  }, [businessId, activeBranchId]);

  React.useEffect(() => {
    if (open || inline) void load();
  }, [open, inline, load]);

  // Solicitudes recibidas sin resolver (postulaciones y alquileres): contador en la pestaña Postulaciones.
  const [pendientes, setPendientes] = React.useState(0);
  React.useEffect(() => {
    if (!businessId || !(open || inline)) return;
    void (async () => {
      const [a, b] = await Promise.all([
        (supabase as any).rpc("business_join_requests", { p_business: businessId, p_branch: activeBranchId ?? null }),
        (supabase as any).rpc("business_rental_requests", { p_business: businessId, p_branch: activeBranchId ?? null }),
      ]);
      const contar = (x: { data: unknown }) => ((x.data as { status: string }[] | null) ?? []).filter((r) => r.status === "pending").length;
      setPendientes(contar(a) + contar(b));
    })();
  }, [businessId, activeBranchId, open, inline]);

  function startEdit(p: Posting | null) {
    setEditing(p ? p.id : "new");
    setAskKind(!p);
    setForm(
      p
        ? { kind: p.kind, ...splitPrice(p.price), title: p.title, schedule: p.schedule ?? "", description: p.description ?? "" }
        : EMPTY,
    );
  }

  async function save() {
    if (!businessId) return;
    if (!form.title.trim()) return toast.error("Ingresá un título");
    setSaving(true);
    const payload = {
      kind: form.kind,
      price: form.kind === "alquiler" ? joinPrice(form.price, form.period) : null,
      title: form.title.trim(),
      schedule: form.schedule.trim() || null,
      description: form.description.trim() || null,
    };
    let error: unknown = null;
    if (editing === "new") {
      const { data: biz } = await supabase.from("businesses").select("name").eq("id", businessId).maybeSingle();
      ({ error } = await (supabase as any).from("job_postings").insert({
        ...payload,
        business_id: businessId,
        branch_id: activeBranchId ?? null,
        business_name: identidad?.nombre || (biz as { name?: string } | null)?.name || "Barbería",
      }));
    } else {
      ({ error } = await (supabase as any).from("job_postings").update(payload).eq("id", editing));
    }
    setSaving(false);
    if (error) return toast.error("No se pudo guardar el aviso");
    toast.success("Aviso guardado");
    setEditing(null);
    void load();
  }

  async function toggleActive(p: Posting, v: boolean) {
    setRows((cur) => cur.map((r) => (r.id === p.id ? { ...r, is_active: v } : r)));
    const { error } = await (supabase as any).from("job_postings").update({ is_active: v }).eq("id", p.id);
    if (error) {
      toast.error("No se pudo cambiar el aviso");
      void load();
    }
  }

  async function remove(p: Posting) {
    if (!window.confirm(`¿Borrar el aviso "${p.title}"?`)) return;
    const { error } = await (supabase as any).from("job_postings").delete().eq("id", p.id);
    if (error) return toast.error("No se pudo borrar el aviso");
    setRows((cur) => cur.filter((r) => r.id !== p.id));
  }

  useBodyScrollLock(editing !== null);
  const esAlquiler = form.kind === "alquiler";
  const campo =
    "h-11 w-full min-w-0 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-base font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none";
  const rotulo = "mb-1 flex items-center justify-between px-0.5 text-sm font-semibold text-white/80";
  const contador = "text-xs font-medium text-white/45";
  const precioVisible = form.price ? `$${Number(form.price).toLocaleString("es-AR")}` : "";
  const ventanaEdicion =
    editing !== null && typeof document !== "undefined"
      ? createPortal(
          // Ventana propia, por encima de todo (también de la barra inferior); se desplaza adentro, no el fondo.
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
            onClick={() => !saving && setEditing(null)}
          >
            <div
              className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-violet-400/45 bg-[#08070f] shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_30px_90px_-20px_rgba(0,0,0,0.9),0_0_60px_-18px_rgba(139,92,246,0.55)] [background-image:radial-gradient(120%_45%_at_85%_0%,rgba(79,125,255,0.20),transparent_60%),radial-gradient(110%_50%_at_0%_100%,rgba(139,92,246,0.22),transparent_62%)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
                <h3 className="font-display text-lg font-semibold text-white">{editing === "new" ? "Nuevo aviso" : "Editar aviso"}</h3>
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
                    {([["empleo", "Busco personal", "Para sumar a alguien a tu equipo", Users, "text-violet-300"], ["alquiler", "Alquilo un puesto", "Un lugar de trabajo en tu local", Armchair, "text-emerald-300"]] as const).map(([id, label, hint, Icono, color]) => (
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
                        <span className="min-w-0">
                          <span className="block text-base font-semibold text-white">{label}</span>
                          <span className="block text-sm text-white/55">{hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-base font-semibold text-white">
                      {esAlquiler ? <Armchair className="h-5 w-5 text-emerald-300" /> : <Users className="h-5 w-5 text-violet-300" />}
                      {esAlquiler ? "Alquilo un puesto" : "Busco personal"}
                    </div>
                    <label className="block">
                      <span className={rotulo}>
                        Título<span className={contador}>{form.title.length}/36</span>
                      </span>
                      <input
                        value={form.title}
                        maxLength={36}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        placeholder={esAlquiler ? "Ej: Puesto de trabajo disponible" : "Ej: Busco profesional turno tarde"}
                        className={campo}
                      />
                    </label>
                    <label className="block">
                      <span className={rotulo}>Horario</span>
                      <span className="relative block">
                        <Clock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-sky-300" />
                        <input
                          value={form.schedule}
                          maxLength={80}
                          onChange={(e) => setForm({ ...form, schedule: e.target.value })}
                          placeholder="Ej: Lunes a sábado de 10 a 19 h"
                          className={cn(campo, "pl-10")}
                        />
                      </span>
                    </label>
                    {esAlquiler && (
                      <div className="space-y-2">
                        <label className="block">
                          <span className={rotulo}>Precio del alquiler</span>
                          <span className="relative block">
                            <Wallet className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-300" />
                            <input
                              inputMode="numeric"
                              value={precioVisible}
                              onChange={(e) => setForm({ ...form, price: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                              placeholder="Ej: $150.000"
                              className={cn(campo, "pl-10")}
                            />
                          </span>
                        </label>
                        <div className="flex gap-1.5">
                          {([["dia", "Diario"], ["semana", "Semanal"], ["mes", "Mensual"]] as const).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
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
                    <label className="block">
                      <span className={rotulo}>
                        Descripción<span className={contador}>Opcional · {form.description.length}/300</span>
                      </span>
                      <textarea
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value.slice(0, 300) })}
                        rows={3}
                        placeholder={esAlquiler ? "Contá qué incluye el alquiler." : "Ej: comisión, beneficios y qué perfil buscás."}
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
                    className="h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white shadow-[0_6px_22px_-4px_rgba(124,92,255,0.9)] transition active:scale-95 disabled:opacity-50"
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

  const botonNuevo = (
    <button
      type="button"
      onClick={() => startEdit(null)}
      className="pr-guardar inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-base font-bold"
    >
      <Plus className="h-4 w-4" /> Nuevo
    </button>
  );

  return (
    <>
      {ventanaEdicion}
      {inline ? (
        <>
          {huecoAccion ? createPortal(<div className="lg:hidden">{botonNuevo}</div>, huecoAccion) : null}
          <div className="hidden items-center justify-between gap-3 pb-2 lg:flex">
            <h2 className="font-display text-xl font-semibold">Bolsa de trabajo</h2>
            {botonNuevo}
          </div>
        </>
      ) : null}

      {(open || inline) &&
        typeof document !== "undefined" &&
        wrap(
          <div
            className={inline ? "" : "fixed inset-0 z-[9999] flex items-start justify-center overflow-hidden bg-black/85 p-4 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] lg:pb-4"}
            onClick={() => !saving && setOpen(false)}
          >
            <div
              className={inline ? "flex w-full flex-col" : "relative flex max-h-[calc(100dvh-24px-env(safe-area-inset-top,0px)-0.25rem-env(safe-area-inset-bottom,0px))] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[oklch(0.12_0.02_275)] shadow-2xl ring-1 ring-white/10"}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={cn("shrink-0 items-center justify-between border-b border-white/5 px-5 py-4", inline ? "hidden" : "flex")}>
                <h3 className="font-display text-lg font-semibold">Bolsa de trabajo</h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar"
                  className="-mr-2 grid h-12 w-12 place-items-center rounded-full text-white/80"
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>

              <BolsaTabs active="avisos" onSelect={onSelectTab} pending={pendientes} />
              <div className={inline ? "pt-2" : "min-h-0 flex-1 overflow-y-auto px-3.5 py-3"}>
                {(
                  <div className="space-y-2">
                    <div className="flex items-center justify-end gap-3">
                      {inline ? null : botonNuevo}
                      <a href="/bolsa-de-trabajo" target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-violet-300">
                        Ver bolsa de trabajo <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                    {loading && <div className="cj-suave py-8 text-center">Cargando…</div>}
                    {!loading && rows.length === 0 && <div className="cj-suave py-8 text-center text-base">Todavía no publicaste avisos.</div>}
                    {rows.map((p) => {
                      const alquiler = p.kind === "alquiler";
                      const detalle = alquiler ? (p.price ?? "").replace(/\s+por\s+/i, " / ") : p.schedule ?? "";
                      return (
                        <div key={p.id} className="cj-tarjeta rounded-2xl px-3 py-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", alquiler ? "cj-verde" : "cj-violeta")}>
                              {alquiler ? <Armchair className="h-4 w-4" strokeWidth={1.75} /> : <Briefcase className="h-4 w-4" strokeWidth={1.75} />}
                              {alquiler ? "Alquiler" : "Empleo"}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={p.is_active}
                              aria-label="Publicado"
                              onClick={() => void toggleActive(p, !p.is_active)}
                              className="inline-flex shrink-0 items-center gap-1.5"
                            >
                              <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", p.is_active ? "bg-emerald-500/80" : "bg-white/20")}>
                                <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", p.is_active ? "left-[18px]" : "left-0.5")} />
                              </span>
                              <span className={cn("text-sm font-semibold", p.is_active ? "cj-verde" : "cj-suave")}>{p.is_active ? "Publicado" : "No publicado"}</span>
                            </button>
                          </div>
                          <div className="mt-1.5 flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                              <div className={cn("truncate text-base font-semibold leading-tight", p.is_active ? "cj-texto" : "cj-suave")}>{p.title}</div>
                              {detalle ? <div className="cj-suave truncate text-sm">{detalle}</div> : null}
                            </div>
                            <button type="button" onClick={() => startEdit(p)} aria-label={`Editar ${p.title}`} className="pr-opcion grid h-9 w-9 shrink-0 place-items-center rounded-full">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => void remove(p)} aria-label="Borrar aviso" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-red-400 ring-1 ring-red-400/30">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>
          </div>,
        )}
    </>
  );
}
