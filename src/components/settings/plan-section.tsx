import * as React from "react";
import { CalendarDays, CreditCard, FileText, MessageCircle, Receipt, RefreshCw, Undo2, XCircle } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { MisSolicitudesReembolso, SolicitudReembolso } from "@/components/settings/solicitud-reembolso";

const DIAS_PRUEBA = 30;
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" });

function Fila({ icono: Icono, titulo, valor, onClick }: { icono: typeof CalendarDays; titulo: string; valor?: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className="flex w-full items-center gap-3 px-1 py-3 text-left">
      <Icono className="cj-violeta h-5 w-5 shrink-0" />
      <span className="cj-texto min-w-0 flex-1 text-base font-semibold">{titulo}</span>
      {valor ? <span className="cj-suave max-w-[55%] text-right text-sm">{valor}</span> : null}
    </Tag>
  );
}

/**
 * Mi plan: solo el propietario (permiso «plan»). Muestra únicamente lo que existe hoy: la prueba gratuita de 30 días
 * contada desde que se creó el negocio. Los pagos, el medio de pago y la cancelación se habilitan cuando haya un
 * proveedor de pagos y suscripciones reales; hasta entonces se dice con claridad que no hay nada que cancelar.
 */
export function PlanSection() {
  const { businessId } = useAuth();
  const navigate = useNavigate();
  const [creado, setCreado] = React.useState<Date | null>(null);
  const [pidiendo, setPidiendo] = React.useState(false);
  const [version, setVersion] = React.useState(0);

  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    void supabase
      .from("businesses")
      .select("created_at")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const c = (data as { created_at?: string } | null)?.created_at;
        if (vigente && c) setCreado(new Date(c));
      });
    return () => {
      vigente = false;
    };
  }, [businessId]);

  const vence = creado ? new Date(creado.getTime() + DIAS_PRUEBA * 86_400_000) : null;
  const restantes = vence ? Math.max(0, Math.ceil((vence.getTime() - Date.now()) / 86_400_000)) : null;
  const avance = restantes === null ? 0 : ((DIAS_PRUEBA - restantes) / DIAS_PRUEBA) * 100;

  return (
    <div className="space-y-4">
      <div className="hidden lg:block">
        <h2 className="text-xl font-display font-semibold">Mi plan</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tu suscripción a Clippr.</p>
      </div>

      <div className="cj-tarjeta space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="cj-suave text-xs font-semibold uppercase tracking-wider">Plan actual</div>
            <div className="cj-texto text-xl font-bold">Prueba gratuita</div>
          </div>
          <div className="text-right">
            <div className="cj-texto text-3xl font-bold tabular-nums">{restantes ?? "—"}</div>
            <div className="cj-suave text-xs">días restantes</div>
          </div>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-violet-400/15">
          <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500" style={{ width: `${avance}%` }} />
        </div>
        <p className="cj-suave text-sm">
          {DIAS_PRUEBA} días con todas las funciones, sin tarjeta y sin cobros automáticos sin tu autorización.
        </p>
      </div>

      <div className="cj-tarjeta divide-y divide-white/10 px-3 [html.modo-claro_&]:divide-[#eeedf5]">
        <Fila icono={RefreshCw} titulo="Estado de la suscripción" valor="Prueba gratuita activa" />
        <Fila icono={CalendarDays} titulo="Vencimiento" valor={vence ? FECHA.format(vence) : "—"} />
        <Fila icono={RefreshCw} titulo="Próxima renovación" valor="Sin renovación automática" />
        <Fila icono={CreditCard} titulo="Medio de pago" valor="Todavía no disponible" />
        <Fila icono={Receipt} titulo="Pagos y comprobantes" valor="Todavía no hay pagos" />
      </div>

      <div className="cj-tarjeta divide-y divide-white/10 px-3 [html.modo-claro_&]:divide-[#eeedf5]">
        <Fila icono={Undo2} titulo="Solicitar reembolso" onClick={() => setPidiendo(true)} />
        <Fila icono={FileText} titulo="Reembolsos y cancelaciones" onClick={() => void navigate({ to: "/reembolsos" })} />
      </div>

      {businessId ? <MisSolicitudesReembolso negocio={businessId} version={version} /> : null}

      <div className="cj-tarjeta space-y-2 p-4">
        <div className="flex items-center gap-2">
          <XCircle className="cj-violeta h-5 w-5" />
          <h3 className="cj-texto text-base font-bold">Cancelar suscripción</h3>
        </div>
        <p className="cj-suave text-sm">
          Todavía no tenés una suscripción paga, así que no hay nada para cancelar. Cuando contrates un plan vas a poder cancelar la renovación desde acá, en un toque y sin hablar con soporte.
        </p>
      </div>

      <p className="cj-suave flex items-center gap-2 px-1 text-xs">
        <MessageCircle className="h-4 w-4" /> Cada solicitud recibe una referencia para consultar su estado. Si necesitás ayuda, Clippi te pasa con una persona de soporte.
      </p>

      {pidiendo && businessId ? <SolicitudReembolso negocio={businessId} onCerrar={() => setPidiendo(false)} onEnviada={() => setVersion((n) => n + 1)} /> : null}
    </div>
  );
}
