import * as React from "react";
import { CloudRain, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { DateClippr } from "@/components/ui/date-clippr";
import { SectionCard, Toggle, inputCls } from "@/components/settings/shared";

// Configuración → Clima, por sucursal: alertas de lluvia o tormenta en la
// campanita y días excepcionales (no se comparan en «Por clima» del Asesor).

type Config = { alertas: boolean; excepcionales: Array<{ fecha: string; motivo: string | null }> };

const fechaLarga = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

export function ClimaSection() {
  const { activeBranchId, branches } = useAuth();
  // Con «todas las sucursales», la principal (misma regla que el clima de la Agenda).
  const branchId = activeBranchId ?? branches.find((b) => b.is_principal)?.id ?? branches.find((b) => b.is_active)?.id ?? null;
  const sucursal = branches.find((b) => b.id === branchId)?.name ?? null;
  const [cfg, setCfg] = React.useState<Config | null>(null);
  const [error, setError] = React.useState(false);
  const [fecha, setFecha] = React.useState("");
  const [motivo, setMotivo] = React.useState("");
  const [guardando, setGuardando] = React.useState(false);

  const cargar = React.useCallback(async () => {
    if (!branchId) return;
    const { data, error } = await (supabase.rpc as any)("clima_config_v1", { p_branch: branchId });
    if (error || !data) {
      setError(true);
      return;
    }
    setError(false);
    setCfg(data as Config);
  }, [branchId]);
  React.useEffect(() => {
    setCfg(null);
    void cargar();
  }, [cargar]);

  const cambiarAlertas = async (v: boolean) => {
    if (!branchId || !cfg) return;
    setCfg({ ...cfg, alertas: v });
    const { error } = await (supabase.rpc as any)("clima_config_guardar_v1", { p_branch: branchId, p_alertas: v });
    if (error) {
      setCfg({ ...cfg, alertas: !v });
      toast.error("No se pudo guardar");
    } else toast.success(v ? "Alertas activadas" : "Alertas desactivadas");
  };

  const dia = async (f: string, quitar: boolean) => {
    if (!branchId || !f) return;
    setGuardando(true);
    const { error } = await (supabase.rpc as any)("clima_dia_excepcional_v1", {
      p_branch: branchId,
      p_fecha: f,
      p_motivo: quitar ? null : motivo,
      p_quitar: quitar,
    });
    setGuardando(false);
    if (error) {
      toast.error("No se pudo guardar");
      return;
    }
    if (!quitar) {
      setFecha("");
      setMotivo("");
    }
    void cargar();
  };

  if (!branchId) return null;
  return (
    <div className="space-y-4">
      <SectionCard
        clippr
        label={
          <span className="flex items-center gap-2">
            <CloudRain className="size-4 text-violet-300" /> Alertas de clima
          </span>
        }
        headerRight={cfg ? <Toggle on={cfg.alertas} onChange={cambiarAlertas} /> : null}
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          Avisa en la campanita cuando se esperan lluvias o tormentas en el horario de atención y hay turnos agendados en esa franja. Un aviso por día;
          solo se actualiza si la franja cambia bastante.
          {sucursal ? ` Sucursal: ${sucursal}.` : ""}
        </p>
        {error && <p className="mt-2 text-sm text-red-400">No se pudo cargar la configuración.</p>}
      </SectionCard>

      <SectionCard clippr label="Días excepcionales">
        <p className="mb-3 text-sm leading-relaxed text-muted-foreground">
          Jornadas fuera de lo común (un evento, un corte de luz, una promoción especial) que no conviene comparar en el análisis «Por clima» del Asesor. Los
          feriados y días cerrados ya se excluyen solos.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <DateClippr value={fecha} onChange={setFecha} className="sm:w-56" />
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (opcional)" maxLength={80} className={inputCls} />
          <button
            type="button"
            disabled={!fecha || guardando}
            onClick={() => dia(fecha, false)}
            className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-violet-500 px-4 text-sm font-semibold text-white disabled:opacity-40"
          >
            {guardando ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Agregar
          </button>
        </div>
        {cfg && cfg.excepcionales.length > 0 && (
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {cfg.excepcionales.map((x) => (
              <li key={x.fecha} className="flex items-center gap-3 py-2 text-sm">
                <span className="font-semibold capitalize">{fechaLarga(x.fecha)}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.motivo ?? ""}</span>
                <button type="button" aria-label="Quitar" onClick={() => dia(x.fecha, true)} className="grid size-9 place-items-center rounded-full text-muted-foreground hover:text-red-400">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
