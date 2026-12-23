import * as React from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PresentismoRevisionPanel } from "@/components/professionals/presentismo-revision-panel";
import { SalidasPendientesPanel } from "@/components/professionals/salidas-pendientes-panel";

// El sistema de puntualidad rige desde el 29/10/2026 (ver
// attendance_system_start_date() en la base): un día anterior nunca exige
// confirmar nada.
const PRESENTISMO_START_DATE = "2026-10-29";

// Paso previo a la confirmación final del cierre: "Salidas sin fichar" y
// "Puntualidad del día". La puntualidad se revisa y confirma SIEMPRE al cerrar
// (aunque todos hayan fichado entrada y salida); solo en un día anterior al
// corte del sistema, sin salidas pendientes, el paso se saltea. "Continuar" se
// habilita cuando no queda nada pendiente. El candado real de la puntualidad
// sigue siendo el trigger SQL check_attendance_confirmed_before_close.
export function CierrePrerequisitosStep({
  businessId,
  branchId,
  date,
  userName,
  onVolver,
  onContinue,
  enPagina = false,
}: {
  /** En la página de Cierres (no en ventana): los botones quedan por encima de la barra de navegación. */
  enPagina?: boolean;
  businessId: string;
  branchId: string;
  date: string; // YYYY-MM-DD
  userName: string;
  onVolver: () => void;
  // Cierra la caja (sin otra pantalla de confirmación).
  onContinue: () => void | Promise<void>;
}) {
  const applies = date >= PRESENTISMO_START_DATE;
  const [profileId, setProfileId] = React.useState<string | null>(null);
  // Salidas pendientes: las de los profesionales programados (se cargan en su
  // propia fila, junto a la puntualidad) y las de otras personas (ej. recepción).
  const [salidasProg, setSalidasProg] = React.useState<string[] | null>(applies ? null : []);
  const [salidasOtros, setSalidasOtros] = React.useState<string[] | null>(null);
  const [scheduledIds, setScheduledIds] = React.useState<string[] | null>(applies ? null : []);
  const [presentismoPending, setPresentismoPending] = React.useState<string[] | null>(applies ? null : []);
  // "decidido": en la primera carga se decide una sola vez si se muestra el
  // paso. Desde el corte siempre se muestra (la puntualidad se confirma todos
  // los días); antes del corte solo si hay salidas pendientes. Una vez
  // mostrado, se queda aunque se resuelva todo (no desaparece al confirmar).
  const [decided, setDecided] = React.useState<"saltar" | "mostrar" | null>(null);

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setProfileId(data.user?.id ?? null));
  }, []);

  React.useEffect(() => {
    if (decided || salidasProg === null || salidasOtros === null || presentismoPending === null) return;
    // Ya no se saltea: el cierre siempre lo confirma el botón «Confirmar cierre».
    setDecided("mostrar");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salidasProg, salidasOtros, presentismoPending, decided]);

  // Solo bloquean las entradas y ausencias sin confirmar. Las salidas son opcionales: se pueden cargar o
  // confirmar, pero nunca impiden cerrar la caja.
  const pendientes = presentismoPending?.length ?? 0;
  const sinResolver = presentismoPending ?? [];
  const cargando = salidasProg === null || salidasOtros === null || presentismoPending === null;
  // «Continuar»: el panel confirma lo que falta y pregunta por las penalizaciones; recién después se sigue.
  const continuarPanel = React.useRef<(() => Promise<boolean>) | null>(null);
  const registrarContinuar = React.useCallback((fn: (() => Promise<boolean>) | null) => {
    continuarPanel.current = fn;
  }, []);
  const [continuando, setContinuando] = React.useState(false);
  const continuar = async () => {
    if (!continuarPanel.current) {
      setContinuando(true);
      try {
        await onContinue();
      } finally {
        setContinuando(false);
      }
      return;
    }
    setContinuando(true);
    try {
      if (await continuarPanel.current()) await onContinue();
    } finally {
      setContinuando(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Los paneles se montan siempre (cargan y reportan lo pendiente), pero
          se ocultan hasta saber si hay algo para mostrar. */}
      {/* Al confirmar: primero se guardan las asistencias (los paneles se recargan) y después se cierra la caja.
          Mientras tanto se muestra solo «Cerrando la caja…», así no parece que volvió a «Validar asistencia». */}
      {continuando && (
        <div className="flex items-center justify-center gap-2 py-12 text-sm font-semibold text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Cerrando la caja…
        </div>
      )}
      <div className={decided === "mostrar" && !continuando ? "space-y-4 pb-2" : "hidden"}>
        {/* Validar personal: título corto y el número de pendientes, sin más texto. */}
        <div className="flex items-baseline justify-between gap-2">
          <p className="cj-texto text-lg font-semibold">Validar asistencia</p>
          <span className={pendientes > 0 ? "asis-pill-tarde shrink-0 rounded-full px-3 py-1 text-sm font-semibold" : "cj-verde shrink-0 text-sm font-semibold"}>
            {cargando ? "" : pendientes > 0 ? `${sinResolver.length} por revisar` : "Todo confirmado"}
          </span>
        </div>
        <div className="space-y-2.5">
          {applies && profileId && (
            <PresentismoRevisionPanel
              businessId={businessId}
              branchId={branchId}
              date={date}
              confirmedBy={profileId}
              confirmedByName={userName}
              onPendingChange={setPresentismoPending}
              showSalida
              onSalidasPendingChange={setSalidasProg}
              onScheduledIdsChange={setScheduledIds}
              registrarContinuar={registrarContinuar}
            />
          )}
          {(!applies || scheduledIds !== null) && (
            <SalidasPendientesPanel
              embedded
              businessId={businessId}
              branchId={branchId}
              date={date}
              editedBy={userName}
              excludeIds={scheduledIds ?? []}
              onPendingChange={setSalidasOtros}
            />
          )}
        </div>
        <div className={enPagina ? "asis-pie sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-10 flex gap-2 rounded-2xl px-3 py-2.5 backdrop-blur md:bottom-0" : "asis-pie sticky bottom-0 -mx-5 -mb-5 flex gap-2 px-5 py-2.5 backdrop-blur"}>
          <button
            type="button"
            onClick={onVolver}
            className="asis-sec h-11 flex-1 rounded-full px-4 text-sm font-semibold transition"
          >
            Volver a revisar
          </button>
          <button
            type="button"
            onClick={() => void continuar()}
            disabled={cargando || continuando}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#8b5cf6,#6d28d9)] text-[#ffffff] px-4 text-sm font-bold text-white shadow-[0_10px_28px_-10px_rgba(139,92,246,0.9)] transition-all hover:brightness-110 disabled:opacity-50"
          >
            {continuando ? <Loader2 className="size-4 animate-spin" /> : null}
            Confirmar cierre
          </button>
        </div>
      </div>
      {decided !== "mostrar" && !continuando && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Verificando…
        </div>
      )}
    </div>
  );
}
