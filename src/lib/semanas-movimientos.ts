// Agrupación visual de los movimientos del profesional. Solo ordena y separa lo que se muestra:
// no interviene en ningún cálculo.

/** Más nuevo primero, por la fecha real (no por el texto). Sin fecha válida, al final. */
export function ordenarPorFecha<T extends { at?: unknown }>(items: T[]): T[] {
  const t = (i: T) => {
    const n = new Date(String(i.at ?? "")).getTime();
    return Number.isNaN(n) ? -Infinity : n;
  };
  return [...items].sort((a, b) => (t(a) === t(b) ? 0 : t(a) < t(b) ? 1 : -1));
}

const dia = (clave: string) => new Date(`${clave}T12:00:00Z`);
const ddmm = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** Lunes (YYYY-MM-DD) de la semana de lunes a domingo a la que pertenece el día. */
export function inicioDeSemana(clave: string): string {
  const d = dia(clave);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** «Semana del 16/11 al 22/11». */
export function rangoDeSemana(clave: string): string {
  const lunes = dia(inicioDeSemana(clave));
  const domingo = new Date(lunes);
  domingo.setUTCDate(lunes.getUTCDate() + 6);
  return `Semana del ${ddmm(lunes)} al ${ddmm(domingo)}`;
}
