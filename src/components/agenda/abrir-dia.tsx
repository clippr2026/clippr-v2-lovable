import * as React from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { useAuth } from "@/hooks/use-auth";
import { cambiarConfig, sucursalSecundaria } from "@/lib/config-sucursal";
import { DAY_KEYS, toDateKey, type ScheduleMap } from "@/lib/availability";
import { cn } from "@/lib/utils";

/**
 * Abrir un día puntual que el horario semanal tiene cerrado (por ejemplo, un domingo antes de las fiestas), sin
 * habilitar todos los días de esa semana. Guarda el horario especial de la sucursal para esa fecha (`_specialDates`,
 * en la configuración de la sucursal elegida) y el de cada profesional elegido (`_employeeSpecialDates`, siempre en el
 * negocio, porque los datos de cada persona son del negocio). Vale para cualquier negocio y sucursal.
 */
export function AbrirDiaVentana({
  businessId,
  date,
  schedule,
  employees,
  onClose,
  onGuardado,
}: {
  businessId: string;
  date: Date;
  schedule: ScheduleMap | null;
  employees: { id: string; full_name?: string | null; is_active?: boolean | null }[];
  onClose: () => void;
  onGuardado: () => void;
}) {
  const { branches, activeBranchId } = useAuth();
  // Horario sugerido: el del día abierto más cercano de la semana (si no hay ninguno, 10 a 20).
  const sugerido = React.useMemo(() => {
    for (let i = 1; i <= 6; i++) {
      const d = schedule?.[DAY_KEYS[(date.getDay() + 7 - i) % 7]];
      if (d?.enabled && d.start && d.end) return { start: d.start.slice(0, 5), end: d.end.slice(0, 5) };
    }
    return { start: "10:00", end: "20:00" };
  }, [schedule, date]);
  const activos = employees.filter((e) => e.is_active !== false);
  const [desde, setDesde] = React.useState(sugerido.start);
  const [hasta, setHasta] = React.useState(sugerido.end);
  const [elegidos, setElegidos] = React.useState<Set<string>>(() => new Set(activos.map((e) => e.id)));
  const [guardando, setGuardando] = React.useState(false);

  const titulo = date.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  const alternar = (id: string) =>
    setElegidos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const guardar = async () => {
    if (!desde || !hasta || hasta <= desde) return toast.error("La hora de cierre tiene que ser después de la de apertura.");
    if (elegidos.size === 0) return toast.error("Elegí al menos un profesional.");
    setGuardando(true);
    const k = toDateKey(date);
    const dia = { enabled: true, start: desde, end: hasta };
    const sucursal = sucursalSecundaria(branches, activeBranchId);
    const conSucursal = (s: Record<string, any>) => ({ ...s, _specialDates: { ...(s._specialDates ?? {}), [k]: dia } });
    const conEquipo = (s: Record<string, any>) => {
      const esp = { ...(s._employeeSpecialDates ?? {}) } as Record<string, Record<string, unknown>>;
      for (const id of elegidos) esp[id] = { ...(esp[id] ?? {}), [k]: dia };
      return { ...s, _employeeSpecialDates: esp };
    };
    // La principal guarda todo junto; una secundaria guarda su horario en su configuración y el del equipo en el negocio.
    const r = sucursal
      ? await cambiarConfig(businessId, sucursal, conSucursal).then((a) => (a.error ? a : cambiarConfig(businessId, null, conEquipo)))
      : await cambiarConfig(businessId, null, (s) => conEquipo(conSucursal(s)));
    setGuardando(false);
    if (r.error) return toast.error(r.error.message || "No se pudo abrir el día. Probá de nuevo.");
    toast.success("Día abierto.");
    onGuardado();
    onClose();
  };

  return (
    <VentanaClippr
      titulo="Abrir este día"
      subtitulo={titulo}
      onClose={onClose}
      ancho="max-w-md"
      footer={
        <button
          type="button"
          disabled={guardando}
          onClick={() => void guardar()}
          className="w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 py-3 text-sm font-semibold text-background disabled:opacity-60"
        >
          {guardando ? "Guardando…" : "Abrir este día"}
        </button>
      }
    >
      <p className="text-[13px] leading-snug text-white/65">Se abre solo esta fecha. Los demás días de la semana no cambian.</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs text-white/55">Abre</span>
          <input type="time" value={desde} onChange={(e) => setDesde(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-sm text-white" />
        </label>
        <label className="block">
          <span className="text-xs text-white/55">Cierra</span>
          <input type="time" value={hasta} onChange={(e) => setHasta(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-sm text-white" />
        </label>
      </div>
      <div>
        <div className="mb-1.5 text-sm font-semibold text-white">¿Quiénes trabajan?</div>
        <div className="space-y-1.5">
          {activos.map((e) => {
            const si = elegidos.has(e.id);
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => alternar(e.id)}
                className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] px-3 py-2.5 text-left"
              >
                <span className={cn("grid size-5 shrink-0 place-items-center rounded-md border", si ? "border-violet-400 bg-violet-500" : "border-white/25")}>
                  {si && <Check className="size-3.5 text-white" />}
                </span>
                <span className="truncate text-sm text-white">{(e.full_name ?? "").trim() || "Profesional"}</span>
              </button>
            );
          })}
        </div>
      </div>
    </VentanaClippr>
  );
}
