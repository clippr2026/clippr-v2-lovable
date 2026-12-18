import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { cajaCerrada, destinoSena, type CierreDelDia } from "@/lib/destino-sena";

const ZONA = "America/Argentina/Buenos_Aires";
const diaAr = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ZONA });

/**
 * Aviso con la fecha en que entra la seña. Aparece al instante con la fecha del comprobante; si la caja de ese
 * día ya está cerrada, el texto pasa a «movimiento posterior al cierre» (misma regla que la base).
 */
export function DestinoSena({ appointmentId, method, proofUploadedAt }: { appointmentId: string; method: string | null; proofUploadedAt: string | null }) {
  const hoy = diaAr(new Date());
  // Transferencia: la fecha del comprobante. Efectivo: el momento en que se aprueba.
  const fecha = method !== "cash" && proofUploadedAt ? diaAr(new Date(proofUploadedAt)) : hoy;
  const [cerrada, setCerrada] = React.useState(false);

  React.useEffect(() => {
    let vigente = true;
    setCerrada(false);
    void (async () => {
      const turno = await supabase.from("appointments").select("business_id,branch_id").eq("id", appointmentId).maybeSingle();
      const t = turno.data as { business_id: string; branch_id: string | null } | null;
      if (!t) return;
      let q = (supabase.from("caja_cierres" as never) as any).select("estado,eventos").eq("business_id", t.business_id).eq("fecha", fecha);
      q = t.branch_id ? q.eq("branch_id", t.branch_id) : q.is("branch_id", null);
      const cierre = await q.limit(1).maybeSingle();
      if (vigente && !cierre.error) setCerrada(cajaCerrada(cierre.data as CierreDelDia));
    })();
    return () => {
      vigente = false;
    };
  }, [appointmentId, fecha]);

  const { alerta, texto } = destinoSena({ fecha, hoy, cerrada });
  if (!texto) return null;
  return (
    <p role="status" className={`cj-tarjeta rounded-xl px-3 py-2 text-xs font-semibold leading-snug ${alerta ? "cj-amarillo" : "cj-suave"}`}>
      {texto}
    </p>
  );
}
