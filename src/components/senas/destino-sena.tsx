import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cajaCerrada, destinoSena, type CierreDelDia, type EstadoDia } from "@/lib/destino-sena";

const ZONA = "America/Argentina/Buenos_Aires";
const diaAr = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ZONA });

/** Aviso con lo que va a pasar al aprobar: mira la caja real del día en que entró el dinero. */
export function DestinoSena({ appointmentId, method, proofUploadedAt }: { appointmentId: string; method: string | null; proofUploadedAt: string | null }) {
  const { profile } = useAuth();
  const [estado, setEstado] = React.useState<EstadoDia | null>(null);
  const veCaja = profile?.role !== "profesional";

  React.useEffect(() => {
    let vigente = true;
    setEstado(null);
    void (async () => {
      const hoy = diaAr(new Date());
      // Transferencia: la fecha del comprobante. Efectivo: el momento en que se aprueba.
      const fecha = method !== "cash" && proofUploadedAt ? diaAr(new Date(proofUploadedAt)) : hoy;
      const turno = await supabase.from("appointments").select("business_id,branch_id").eq("id", appointmentId).maybeSingle();
      const t = turno.data as { business_id: string; branch_id: string | null } | null;
      if (!t) return;
      let q = (supabase.from("caja_cierres" as never) as any).select("estado,eventos").eq("business_id", t.business_id).eq("fecha", fecha);
      q = t.branch_id ? q.eq("branch_id", t.branch_id) : q.is("branch_id", null);
      const cierre = await q.limit(1).maybeSingle();
      if (cierre.error) return;
      const cerrada = cajaCerrada(cierre.data as CierreDelDia);
      let conActividad: boolean | null = null;
      if (!cerrada && fecha < hoy && veCaja) {
        const desde = `${fecha}T00:00:00-03:00`;
        const hasta = `${fecha}T23:59:59.999-03:00`;
        const sucursal = (c: any) => (t.branch_id ? c.or(`branch_id.eq.${t.branch_id},branch_id.is.null`) : c);
        const [cobros, gastos, senas] = await Promise.all([
          sucursal(supabase.from("payments").select("id").eq("business_id", t.business_id).gte("created_at", desde).lte("created_at", hasta).not("status", "in", "(anulado,reembolsado)")).limit(1),
          sucursal(supabase.from("expenses").select("id").eq("business_id", t.business_id).eq("date", fecha)).limit(1),
          sucursal((supabase.from("cash_movements" as never) as any).select("id").eq("business_id", t.business_id).not("deposit_id", "is", null).eq("deposit_event", "received").gte("created_at", desde).lte("created_at", hasta)).limit(1),
        ]);
        if (!cobros.error && !gastos.error && !senas.error) conActividad = [cobros, gastos, senas].some((r: any) => (r.data?.length ?? 0) > 0);
      }
      if (vigente) setEstado({ fecha, hoy, cerrada, conActividad });
    })();
    return () => {
      vigente = false;
    };
  }, [appointmentId, method, proofUploadedAt, veCaja]);

  if (!estado) return null;
  const dia = new Date(`${estado.fecha}T12:00:00-03:00`).toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: ZONA }).replace(",", "");
  const { alerta, texto } = destinoSena(estado, dia);
  return (
    <p role="status" className={`cj-tarjeta rounded-xl px-3 py-2 text-xs font-semibold leading-snug ${alerta ? "cj-amarillo" : "cj-suave"}`}>
      {texto}
    </p>
  );
}
