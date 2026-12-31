import { diaAR } from "@/lib/fecha-ar";

export type EstadoRetorno = "volvio" | "no_volvio" | "en_evaluacion";
/** Un cliente nuevo de los últimos 90 días (clippr_clientes_regreso_detalle_v1). */
export type NuevoRetorno = {
  client_id: string;
  nombre: string | null;
  telefono: string | null;
  primera_visita: string;
  /** Primera vez que volvió, aunque haya sido después del plazo. */
  volvio_el: string | null;
  proximo_turno: string | null;
  estado: EstadoRetorno;
};

const corta = (dia: string) => `${Number(dia.slice(8, 10))}/${Number(dia.slice(5, 7))}`;

/** Lo que conviene saber antes de escribirle: cuándo vino, si ya volvió y si ya tiene un turno. */
export function situacion(c: NuevoRetorno): string[] {
  const lineas = [`Primera visita: ${corta(c.primera_visita)}`];
  if (c.volvio_el) lineas.push(`${c.estado === "no_volvio" ? "Volvió después del plazo" : "Volvió"}: ${corta(c.volvio_el)}`);
  if (c.proximo_turno) lineas.push(`Tiene turno: ${corta(diaAR(c.proximo_turno))}`);
  return lineas;
}

/** Los de una categoría: primero los que siguen sin volver y sin turno, y entre ellos los que vinieron hace más tiempo. */
export function deEstado(clientes: NuevoRetorno[], estado: EstadoRetorno): NuevoRetorno[] {
  const resuelto = (c: NuevoRetorno) => (c.volvio_el || c.proximo_turno ? 1 : 0);
  return clientes
    .filter((c) => c.estado === estado)
    .sort((a, b) => resuelto(a) - resuelto(b) || a.primera_visita.localeCompare(b.primera_visita) || (a.nombre ?? "").localeCompare(b.nombre ?? "", "es"));
}
