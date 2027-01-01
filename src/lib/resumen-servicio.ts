// Resumen de cada profesional en Servicios → Equipo (precio y comisión en una línea).
export type ProfesionalDelServicio = {
  offers: boolean;
  generates: boolean;
  ownPrice: boolean;
  ownComm: boolean;
  commMode: "percent" | "fixed";
  commValue: string;
};

// Puntos de miles solo para mostrar: lo guardado siguen siendo dígitos.
export const conPuntos = (v: string) => (/^\d+$/.test(v) ? Number(v).toLocaleString("es-AR") : v);

/** Comisión de un profesional en un servicio: una sola elección (antes eran un interruptor y un desplegable). */
export type OpcionComision = "servicio" | "percent" | "fixed" | "ninguna";
export const OPCIONES_COMISION: Array<{ id: OpcionComision; label: string }> = [
  { id: "servicio", label: "Comisión del servicio" },
  { id: "percent", label: "Comisión personalizada (%)" },
  { id: "fixed", label: "Comisión fija ($)" },
  { id: "ninguna", label: "Sin comisión" },
];
type DatosComision = Pick<ProfesionalDelServicio, "generates" | "ownComm" | "commMode" | "commValue">;
export const opcionComision = (d: DatosComision): OpcionComision => (!d.generates ? "ninguna" : d.ownComm ? d.commMode : "servicio");
/** Al pasar de % a $ (o al revés) el valor se vacía: un 50% nunca queda como $50. */
export function elegirComision(d: DatosComision, o: OpcionComision): Partial<DatosComision> {
  if (o === "ninguna") return { generates: false };
  if (o === "servicio") return { generates: true, ownComm: false };
  return { generates: true, ownComm: true, commMode: o, commValue: d.commMode === o ? d.commValue : "" };
}

/** Lo que falta completar en lo personalizado (vacío no se guarda: quedaría valiendo lo del servicio sin avisar). */
export function faltaCompletar(d: ProfesionalDelServicio & { price: string; effPrice: string }): string | null {
  if (!d.offers) return null;
  if (d.ownPrice && !d.price.trim() && !d.effPrice.trim()) return "el precio personalizado";
  if (d.generates && d.ownComm) {
    const n = Number(d.commValue.trim().replace(",", "."));
    if (!d.commValue.trim() || !Number.isFinite(n)) return d.commMode === "fixed" ? "el importe de la comisión" : "el porcentaje de la comisión";
    if (d.commMode === "percent" && n > 100) return "una comisión de hasta 100%";
  }
  return null;
}

/** `comisionDelServicio` ya viene escrita («45%», «$5000») o vacía si el servicio no tiene. */
export function resumenProfesional(d: ProfesionalDelServicio, comisionDelServicio: string): string {
  if (!d.offers) return "No lo hace";
  const precio = d.ownPrice ? "Precio personalizado" : "Precio general";
  const propia = d.ownComm && d.commValue.trim() ? (d.commMode === "fixed" ? `$${conPuntos(d.commValue.trim())}` : `${d.commValue.trim()}%`) : "";
  const valor = propia || comisionDelServicio;
  const comision = !d.generates ? "Sin comisión" : valor ? `Comisión ${valor}` : "Comisión sin cargar";
  return `${precio} · ${comision}`;
}

const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
/** Días de la semana en una frase. Recibe posiciones (0 = lunes), en orden. */
export function diasEnFrase(dias: number[]): string {
  if (dias.length === 7) return "todos los días";
  const seguidos = dias.every((d, i) => i === 0 || d === dias[i - 1] + 1);
  if (seguidos && dias.length > 2) return `de ${DIAS[dias[0]]} a ${DIAS[dias[dias.length - 1]]}`;
  const nombres = dias.map((d) => DIAS[d]);
  const ultimo = nombres.pop();
  return nombres.length ? `${nombres.join(", ")} y ${ultimo}` : `solo los ${ultimo}${dias[0] > 4 ? "s" : ""}`;
}
export const resumenDias = (dias: number[]): string =>
  dias.length === 0 ? "Sin días elegidos: no se va a poder reservar" : `Disponible ${diasEnFrase(dias)}`;
