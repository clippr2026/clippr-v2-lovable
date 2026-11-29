// Resumen de «Clientes que se fueron»: todos los registros del mes, sin recortar, para que cada desglose sume el total.
export type FilaNoAtendido = { occurred_at: string; preferencia: "cualquiera" | "especifico" | "precio" | null; requested_employee_id: string | null };

const BA = "America/Argentina/Buenos_Aires";
const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];
export const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function contar<T>(valores: T[]) {
  const m = new Map<T, number>();
  for (const v of valores) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

export function resumirNoAtendidos(filas: FilaNoAtendido[], ticket: number | null) {
  const fechas = filas.map((f) => new Date(f.occurred_at).toLocaleString("sv-SE", { timeZone: BA }));
  const dias = contar(fechas.map((s) => new Date(`${s.slice(0, 10)}T12:00:00`).getDay()));
  const horas = contar(fechas.map((s) => Number(s.slice(11, 13))));
  const porPrecio = filas.filter((f) => f.preferencia === "precio").length;
  const especificos = filas.filter((f) => f.preferencia === "especifico");
  return {
    total: filas.length,
    /** Estimado: ticket promedio del mes × clientes sin atender. */
    noConcretado: ticket && filas.length > 0 ? Math.round(ticket * filas.length) : 0,
    // Los registros sin motivo (anteriores a esa pregunta) son falta de lugar: así se cargaban.
    sinDisponibilidad: filas.length - porPrecio - especificos.length,
    profesionalNoDisponible: especificos.length,
    porPrecio,
    pedidos: [...contar(especificos.map((f) => f.requested_employee_id))].sort((a, b) => b[1] - a[1]),
    porDia: ORDEN_SEMANA.filter((d) => dias.has(d)).map((d) => ({ nombre: DIAS_SEMANA[d], n: dias.get(d)! })),
    porHora: [...horas.keys()].sort((a, b) => a - b).map((h) => ({ nombre: `${h} a ${h + 1} h`, n: horas.get(h)! })),
  };
}
