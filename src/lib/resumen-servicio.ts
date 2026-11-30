// Resumen de cada profesional en Servicios → Equipo (precio y comisión en una línea).
export type ProfesionalDelServicio = {
  offers: boolean;
  generates: boolean;
  ownPrice: boolean;
  ownComm: boolean;
  commMode: "percent" | "fixed";
  commValue: string;
};

/** `comisionDelServicio` ya viene escrita («45%», «$5000») o vacía si el servicio no tiene. */
export function resumenProfesional(d: ProfesionalDelServicio, comisionDelServicio: string): string {
  if (!d.offers) return "No lo hace";
  const precio = d.ownPrice ? "Precio propio" : "Precio general";
  const propia = d.ownComm && d.commValue.trim() ? (d.commMode === "fixed" ? `$${d.commValue.trim()}` : `${d.commValue.trim()}%`) : "";
  const valor = propia || comisionDelServicio;
  const comision = !d.generates ? "Sin comisión" : valor ? `Comisión ${valor}` : "Comisión sin cargar";
  return `${precio} · ${comision}`;
}
