import * as React from "react";
import { Eye } from "lucide-react";
import { ocultarTarjetaFichaje, useTarjetaFichajeOculta } from "@/lib/fichaje-tarjeta";
import { puntualidadMessage } from "@/lib/puntualidad-text";
import { Calculator, ChevronDown, Clock3, Pencil, Plus, Trash2, Loader2, History, X } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { DateClippr } from "@/components/ui/date-clippr";
import { SelectClippr } from "@/components/ui/select-clippr";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { reportSaveStatus } from "@/components/settings/shared";
import { confirmarClippr } from "@/components/ui/dialogos-clippr";
import type { LatenessRule } from "@/lib/fichaje";
import { descuentoRegla as descuento, inicioRegla as inicio, rangoRegla as rango } from "@/lib/lateness-penalty";
import { getAttendanceAdjustments, type AttendanceAdjustment, type AttendanceAction, type AttendanceStatus } from "@/lib/presentismo";
import { toast } from "sonner";

type RuleForm = {
  minMinutes: string;
  discountType: "percent" | "fixed";
  discountValue: string;
};

const EMPTY_FORM: RuleForm = { minMinutes: "", discountType: "percent", discountValue: "" };
const COMISION_EJEMPLO = 45;

// Reglas de descuento por tardanza — por sucursal. Cada regla es un umbral ("desde N minutos"): ante una tardanza
// se aplica SOLO la de minuto de inicio más alto ya alcanzado (findMatchingRule / _compute_attendance), nunca se
// acumulan. Llegar a horario (0 minutos) nunca es tardanza: el cálculo empieza en 1 minuto.
function VentanaClippr({ titulo, onClose, children, pie }: { titulo: string; onClose: () => void; children: React.ReactNode; pie?: React.ReactNode }) {
  useBodyScrollLock(true);
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-white/10 bg-[#141418] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
          <h3 className="font-display text-lg font-semibold">{titulo}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/80">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
        {pie ? <div className="shrink-0 border-t border-white/10 px-4 py-3">{pie}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ReglasTardanzaSection() {
  const { businessId, activeBranchId } = useAuth();
  const tarjetaOculta = useTarjetaFichajeOculta(businessId);
  const [rules, setRules] = React.useState<LatenessRule[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [form, setForm] = React.useState<RuleForm>(EMPTY_FORM);
  const [saving, setSaving] = React.useState(false);
  // Simulador: solo informativo, no cambia comisiones ni reglas guardadas.
  const [comisionSim, setComisionSim] = React.useState(COMISION_EJEMPLO);
  // Ventana de regla: "new" o el id de la que se edita.
  const [editando, setEditando] = React.useState<string | "new" | null>(null);
  const [verComo, setVerComo] = React.useState(false);
  const [huecoAccion, setHuecoAccion] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setHuecoAccion(document.getElementById("ajuste-accion")), []);

  const load = React.useCallback(async () => {
    if (!businessId || !activeBranchId) {
      setRules([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("lateness_rules" as any)
      .select("*")
      .eq("business_id", businessId)
      .eq("branch_id", activeBranchId)
      .order("min_minutes", { ascending: true });
    if (error) toast.error("Error cargando reglas: " + error.message);
    setRules((data ?? []) as unknown as LatenessRule[]);
    setLoading(false);
  }, [businessId, activeBranchId]);

  React.useEffect(() => {
    load();
  }, [load]);

  const ordenadas = React.useMemo(() => [...rules].sort((a, b) => inicio(a) - inicio(b)), [rules]);

  function abrir(r: LatenessRule | null) {
    setForm(r ? { minMinutes: String(inicio(r)), discountType: r.discount_type, discountValue: String(r.discount_value) } : EMPTY_FORM);
    setEditando(r ? r.id : "new");
  }

  async function guardar() {
    if (!businessId || !activeBranchId || !editando) return;
    const min = Number(form.minMinutes);
    const value = Number(form.discountValue);
    if (!Number.isInteger(min) || min < 1) return toast.error("Escribí los minutos de tardanza: un número entero, desde 1.");
    if (!Number.isFinite(value) || value <= 0) return toast.error("Ingresá un valor de descuento válido");
    if (form.discountType === "percent" && value > 100) return toast.error("El descuento no puede dejar la comisión en negativo (máximo 100 puntos).");
    // Un solo tramo por minuto de inicio: así las reglas no se superponen ni se acumulan.
    const choca = rules.some((r) => r.id !== editando && inicio(r) === min);
    if (choca) return toast.error(`Ya hay una regla que empieza en ${min} ${min === 1 ? "minuto" : "minutos"}. Editala en lugar de crear otra.`);

    setSaving(true);
    const datos = { min_minutes: min, max_minutes: null, discount_type: form.discountType, discount_value: value };
    const { error } =
      editando === "new"
        ? await supabase.from("lateness_rules" as any).insert({ business_id: businessId, branch_id: activeBranchId, ...datos })
        : await supabase.from("lateness_rules" as any).update(datos).eq("id", editando);
    setSaving(false);
    if (error) return toast.error(error.code === "23505" ? `Ya hay una regla que empieza en ${min} ${min === 1 ? "minuto" : "minutos"}.` : "No se pudo guardar la regla. Probá de nuevo.");
    setEditando(null);
    reportSaveStatus("saved");
    await load();
  }

  async function handleDelete(r: LatenessRule) {
    const ok = await confirmarClippr({
      titulo: "¿Eliminar esta regla?",
      texto: `«${rango(r, ordenadas)}». Las tardanzas ya confirmadas y las liquidaciones no cambian.`,
      confirmar: "Eliminar",
      destructivo: true,
    });
    if (!ok) return;
    const { data, error } = await supabase.from("lateness_rules" as any).delete().eq("id", r.id).select("id");
    if (error || !data?.length) return toast.error("No se pudo eliminar la regla. Probá de nuevo.");
    await load();
  }

  const botonNueva = activeBranchId ? (
    <button type="button" onClick={() => abrir(null)} className="pr-guardar inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-base font-bold">
      <Plus className="h-4 w-4" /> Nueva regla
    </button>
  ) : null;
  const valorEjemplo = (r: LatenessRule) =>
    r.discount_type === "percent"
      ? `${Math.max(0, comisionSim - Number(r.discount_value))}%`
      : `${comisionSim}% − $${Number(r.discount_value).toLocaleString("es-AR")}`;
  const previa: LatenessRule | null =
    editando && Number(form.minMinutes) >= 1 && Number(form.discountValue) > 0
      ? ({ id: "previa", min_minutes: Number(form.minMinutes), discount_type: form.discountType, discount_value: Number(form.discountValue) } as LatenessRule)
      : null;

  return (
    <div className="space-y-4">
      {huecoAccion && botonNueva ? createPortal(<div className="lg:hidden">{botonNueva}</div>, huecoAccion) : null}
      <div className="hidden items-center justify-between gap-3 lg:flex">
        <h2 className="font-display text-xl font-semibold">Tardanzas</h2>
        {botonNueva}
      </div>

      {tarjetaOculta && businessId && (
        // La tarjeta de fichaje de Inicio se ocultó: se puede volver a mostrar desde acá.
        <div className="cj-tarjeta flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3">
          <p className="text-sm text-white/75">Ocultaste la tarjeta de fichaje de Inicio.</p>
          <button
            type="button"
            onClick={() => ocultarTarjetaFichaje(businessId, false)}
            className="pr-opcion inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
          >
            <Eye className="h-4 w-4" /> Mostrar en Inicio
          </button>
        </div>
      )}


      <section>
        <div className="mb-1.5 px-1 text-sm font-semibold text-white/60">Reglas de descuento</div>
        <div className="cj-tarjeta rounded-2xl px-3.5">
          {!activeBranchId ? (
            <div className="py-3 text-sm text-white/55">Elegí una sucursal para configurar sus reglas.</div>
          ) : loading ? (
            <div className="flex items-center gap-2 py-3 text-sm text-white/55">
              <Loader2 className="size-4 animate-spin" /> Cargando…
            </div>
          ) : ordenadas.length === 0 ? (
            <div className="py-3 text-sm text-white/55">Sin reglas: una tardanza no descuenta nada hasta que agregues al menos una.</div>
          ) : (
            ordenadas.map((r) => (
              <div key={r.id} className="flex items-center gap-3 border-t border-white/10 py-3 first:border-t-0">
                <Clock3 className="h-5 w-5 shrink-0 text-amber-300" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold leading-tight">{rango(r, ordenadas)}</div>
                  <div className="text-sm font-semibold text-rose-300">{descuento(r)}</div>
                </div>
                <button type="button" onClick={() => abrir(r)} aria-label="Editar regla" className="pr-opcion grid h-9 w-9 shrink-0 place-items-center rounded-full">
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => void handleDelete(r)} aria-label="Eliminar regla" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-red-400 ring-1 ring-red-400/30">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
        {ordenadas.length > 0 ? (
          <div className="mt-2 px-1 text-sm text-white/60">
            <p>Se aplica una sola regla según los minutos de tardanza.</p>
            <button type="button" onClick={() => setVerComo((v) => !v)} aria-expanded={verComo} className="inline-flex min-h-10 items-center gap-1 font-semibold text-violet-300">
              Cómo se aplica <ChevronDown className={cn("h-4 w-4 transition-transform", verComo && "rotate-180")} />
            </button>
            {verComo ? (
              <ul className="list-disc space-y-1.5 pb-1 pl-4">
                <li>Descuenta de la comisión por servicios de todo ese día. No toca productos ni propinas.</li>
                <li>El monto fijo se descuenta una sola vez por día, no por cada servicio.</li>
                <li>Los puntos no bajan la comisión de los servicios que pagan un importe fijo en pesos.</li>
                <li>Nunca se descuenta más que la comisión por servicios del día.</li>
                <li>Cambiar o eliminar una regla no modifica tardanzas ya confirmadas ni liquidaciones.</li>
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      {ordenadas.length > 0 ? (
        <section className="cj-tarjeta space-y-2.5 rounded-2xl px-3.5 py-3">
          <div className="flex items-center gap-2 text-base font-semibold">
            <Calculator className="h-5 w-5 text-violet-300" /> Simular comisión
          </div>
          <label className="block">
            <span className="flex items-center justify-between text-base">
              <span>Comisión habitual</span>
              <span className="font-display text-xl font-bold tabular-nums">{comisionSim}%</span>
            </span>
            <input
              type="range"
              min={5}
              max={90}
              step={1}
              value={comisionSim}
              onChange={(e) => setComisionSim(Number(e.target.value))}
              aria-label="Comisión habitual para simular"
              className="mt-2 w-full accent-violet-500"
            />
          </label>
          <div className="space-y-1.5 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between gap-3 text-base">
              <span>Sin tardanza</span>
              <span className="font-bold tabular-nums text-emerald-300">{comisionSim}%</span>
            </div>
            {ordenadas.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 text-base">
                <span>{rango(r, ordenadas)}</span>
                <span className="font-bold tabular-nums text-rose-300">{valorEjemplo(r)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-white/50">La simulación no modifica las comisiones reales.</p>
        </section>
      ) : null}


      {editando ? (
        <VentanaClippr
          titulo={editando === "new" ? "Nueva regla" : "Editar regla"}
          onClose={() => !saving && setEditando(null)}
          pie={
            <button
              type="button"
              onClick={() => void guardar()}
              disabled={saving}
              className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50"
            >
              {saving ? "Guardando…" : editando === "new" ? "Agregar regla" : "Guardar cambios"}
            </button>
          }
        >
          <div>
            <div className="mb-1.5 text-sm font-semibold text-white/85">Aplicar descuento desde</div>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={form.minMinutes}
                onChange={(e) => setForm((f) => ({ ...f, minMinutes: e.target.value }))}
                placeholder="Ej. 15"
                aria-label="Aplicar descuento desde, en minutos de tardanza"
                className="h-11 w-28 shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-4 text-base font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none"
              />
              <span className="text-base text-white/75">{form.minMinutes === "1" ? "minuto" : "minutos"} de tardanza</span>
            </div>
          </div>
          <div>
            <div className="mb-1 text-sm font-semibold text-white/85">Tipo de descuento</div>
            {([["percent", "Reducir la comisión"], ["fixed", "Descontar un monto fijo ($)"]] as const).map(([id, l]) => (
              <label key={id} className="flex cursor-pointer items-center gap-3 py-1.5 text-base">
                <input
                  type="radio"
                  name="tipo-descuento"
                  checked={form.discountType === id}
                  onChange={() => setForm((f) => ({ ...f, discountType: id }))}
                  className="h-5 w-5 shrink-0 accent-violet-500"
                />
                {l}
              </label>
            ))}
          </div>
          <div>
            <div className="mb-1.5 text-sm font-semibold text-white/85">{form.discountType === "percent" ? "Puntos a descontar" : "Monto a descontar ($)"}</div>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={form.discountValue}
              onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
              placeholder={form.discountType === "percent" ? "Ej. 10" : "Ej. 3000"}
              aria-label={form.discountType === "percent" ? "Puntos a descontar" : "Monto a descontar"}
              className="h-11 w-full rounded-full border border-white/10 bg-white/[0.04] px-4 text-base font-semibold text-white placeholder:text-white/35 focus:border-violet-400/50 focus:outline-none"
            />
          </div>
          {previa ? (
            // Ejemplo que cambia con los valores.
            <div className="rounded-2xl bg-white/[0.05] px-4 py-3 text-center">
              <div className="text-sm text-white/60">{previa.discount_type === "percent" ? `Ejemplo con una comisión del ${comisionSim}%` : "De la comisión del día, una sola vez"}</div>
              {previa.discount_type === "percent" ? (
                <div className="my-1 flex items-center justify-center gap-3 font-display text-3xl font-bold">
                  <span className="text-emerald-300">{comisionSim}%</span>
                  <span className="text-lg text-white/50">→</span>
                  <span className="text-rose-300">{Math.max(0, comisionSim - Number(previa.discount_value))}%</span>
                </div>
              ) : (
                <div className="my-1 font-display text-2xl font-bold text-rose-300">−${Number(previa.discount_value).toLocaleString("es-AR")}</div>
              )}
              <div className="text-sm text-white/70">
                Desde {inicio(previa)} min de tardanza{rules.some((r) => r.id !== editando && inicio(r) > inicio(previa)) ? ", salvo que corresponda otra regla superior" : ""}.
              </div>
            </div>
          ) : null}
        </VentanaClippr>
      ) : null}

    </div>
  );
}

const ACTION_LABEL: Record<AttendanceAction, string> = {
  confirm_on_time: "Confirmar a tiempo",
  confirm_late: "Confirmar tarde",
  mark_absent: "Marcar ausente",
  correct_time: "Corregir hora de llegada",
  override_penalty: "Ajustar/anular penalización",
  revert_absent: "Revertir ausente",
};

const STATUS_LABEL: Record<AttendanceStatus, string> = { a_tiempo: "A tiempo", tarde: "Tarde", ausente: "Ausente" };

function horaCorta(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
}

function fechaCorta(iso: string) {
  return new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function money(v: number | null) {
  if (v == null) return "—";
  return `${v < 0 ? "-" : ""}$${Math.round(Math.abs(v)).toLocaleString("es-AR")}`;
}

// Historial de ajustes manuales de presentismo — de SOLO lectura, sin
// ningún botón de editar/borrar: esta tabla es append-only a nivel base
// (ver getAttendanceAdjustments en src/lib/presentismo.ts), cada
// corrección posterior de un admin genera una fila nueva, nunca
// sobrescribe la anterior. "Regla automática original" muestra la regla
// que calculó el motor en el momento de la acción (rule_id), aunque la
// acción haya sido un override/corrección manual que termine en otro
// importe.
function PresentismoAjustesHistorial({ rules, onClose }: { rules: LatenessRule[]; onClose: () => void }) {
  const { businessId, activeBranchId } = useAuth();
  const [rows, setRows] = React.useState<AttendanceAdjustment[] | null>(null);
  const [names, setNames] = React.useState<Map<string, string>>(new Map());
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!businessId || !activeBranchId) {
        setRows([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [adjustments, employeesRes] = await Promise.all([
          getAttendanceAdjustments(businessId, activeBranchId),
          supabase.from("employees").select("id,full_name").eq("business_id", businessId).eq("branch_id", activeBranchId),
        ]);
        if (cancelled) return;
        setRows(adjustments);
        setNames(
          new Map(
            ((employeesRes.data ?? []) as { id: string; full_name: string | null }[]).map((e) => [e.id, e.full_name ?? "Profesional"]),
          ),
        );
      } catch (e) {
        if (!cancelled) {
          toast.error("Error cargando historial de puntualidad: " + puntualidadMessage((e as Error).message));
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [businessId, activeBranchId]);

  function ruleLabel(ruleId: string | null) {
    if (!ruleId) return "—";
    const r = rules.find((x) => x.id === ruleId);
    if (!r) return "—";
    return `${rango(r, rules)} · ${descuento(r)}`;
  }
  const [desde, setDesde] = React.useState("");
  const [hasta, setHasta] = React.useState("");
  const [miembro, setMiembro] = React.useState("");
  const filtradas = (rows ?? []).filter(
    (r) => (!desde || r.date >= desde) && (!hasta || r.date <= hasta) && (!miembro || r.employeeId === miembro),
  );
  const miembros = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <VentanaClippr titulo="Historial de tardanzas" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <DateClippr value={desde} onChange={setDesde} placeholder="Desde" className="h-11 text-sm" />
        <DateClippr value={hasta} onChange={setHasta} placeholder="Hasta" className="h-11 text-sm" />
      </div>
      <SelectClippr
        opciones={[{ id: "", label: "Todo el equipo" }, ...miembros.map(([id, n]) => ({ id, label: n }))]}
        valor={miembro}
        onChange={setMiembro}
      />
      {desde || hasta || miembro ? (
        <button type="button" onClick={() => { setDesde(""); setHasta(""); setMiembro(""); }} className="text-sm font-semibold text-violet-300">
          Quitar filtros
        </button>
      ) : null}
      {!activeBranchId ? (
        <div className="text-sm text-white/55">Elegí una sucursal para ver su historial.</div>
      ) : loading || rows === null ? (
        <div className="flex items-center gap-2 text-sm text-white/55">
          <Loader2 className="size-4 animate-spin" /> Cargando…
        </div>
      ) : filtradas.length === 0 ? (
        <div className="text-sm text-white/55">{rows.length === 0 ? "Todavía no se registró ninguna confirmación o corrección de puntualidad." : "No hay registros con esos filtros."}</div>
      ) : (
        <div className="space-y-2">
          {filtradas.map((r) => (
            <div key={r.id} className="rounded-xl bg-white/[0.03] px-3.5 py-3 ring-1 ring-white/5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <History className="size-4 shrink-0 text-white/55/70" />
                  <div className="text-sm font-semibold text-white">{names.get(r.employeeId) ?? "Profesional"}</div>
                  <span className="text-xs text-white/55">— jornada {r.date}</span>
                </div>
                <span className="text-xs text-white/55">{fechaCorta(r.createdAt)}</span>
              </div>
              <div className="mt-1.5 text-xs text-white/55">
                <span className="font-medium text-white/80">{ACTION_LABEL[r.action]}</span> por {r.performedByName}
                {" · "}Motivo: {r.reason}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-white/55">Horario</div>
                  <div className="text-white/90">
                    {horaCorta(r.previousClockInAt)} → {horaCorta(r.newClockInAt)}
                  </div>
                </div>
                <div>
                  <div className="text-white/55">Estado</div>
                  <div className="text-white/90">
                    {r.previousStatus ? STATUS_LABEL[r.previousStatus] : "—"} → {r.newStatus ? STATUS_LABEL[r.newStatus] : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-white/55">Importe</div>
                  <div className="text-white/90">
                    {money(r.previousDiscountAmount)} → {money(r.newDiscountAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-white/55">Regla automática original</div>
                  <div className="text-white/90">{ruleLabel(r.ruleId)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </VentanaClippr>
  );
}
