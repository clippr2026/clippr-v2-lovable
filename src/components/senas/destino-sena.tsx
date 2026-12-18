import { destinoSena } from "@/lib/destino-sena";

const ZONA = "America/Argentina/Buenos_Aires";
const diaAr = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ZONA });

/**
 * Aviso con la fecha en que entra la seña. Se arma al instante con la fecha del comprobante (sin consultas),
 * así aparece junto con la tarjeta y no la hace saltar.
 */
export function DestinoSena({ method, proofUploadedAt }: { appointmentId?: string; method: string | null; proofUploadedAt: string | null }) {
  const hoy = diaAr(new Date());
  // Transferencia: la fecha del comprobante. Efectivo: el momento en que se aprueba.
  const fecha = method !== "cash" && proofUploadedAt ? diaAr(new Date(proofUploadedAt)) : hoy;
  const { alerta, texto } = destinoSena({ fecha, hoy, cerrada: false });
  if (!texto) return null;
  return (
    <p role="status" className={`cj-tarjeta rounded-xl px-3 py-2 text-xs font-semibold leading-snug ${alerta ? "cj-amarillo" : "cj-suave"}`}>
      {texto}
    </p>
  );
}
