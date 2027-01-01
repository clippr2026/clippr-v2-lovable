import { conPuntos, diasEnFrase } from "./resumen-servicio";

// Una línea por apartado en «Editar promoción»: se entiende la promo sin abrir nada.
export type PromoResumible = {
  kind: "percent" | "fixed" | "final";
  value: string;
  groupSize: string;
  hasVigencia: boolean;
  startDate: string;
  endDate: string;
  daysSpecial: boolean;
  requiresCode: boolean;
  code: string;
  useMaxTotal: boolean;
  maxTotal: string;
  useMaxPerClient: boolean;
  maxPerClient: string;
};

const fecha = (iso: string) => iso.split("-").reverse().join("/");

export function resumenDescuento(d: Pick<PromoResumible, "kind" | "value" | "groupSize">): string {
  const tipo = d.groupSize ? `Grupos de ${d.groupSize}` : "Individual";
  if (!(Number(d.value) > 0)) return `${tipo} · Falta el importe`;
  if (d.kind === "final") return `${tipo} · Precio final $${conPuntos(d.value)}`;
  return `${tipo} · ${d.kind === "percent" ? `${d.value}%` : `$${conPuntos(d.value)}`} de descuento`;
}

/** `dias`: posiciones de la semana habilitadas (0 = lunes), sin contar los días que el local no abre. */
export function resumenVigencia(d: Pick<PromoResumible, "hasVigencia" | "startDate" | "endDate" | "daysSpecial">, dias: number[]): string {
  const { startDate: desde, endDate: hasta } = d;
  const fechas = !d.hasVigencia || (!desde && !hasta)
    ? "Sin vencimiento"
    : desde && hasta
      ? `Del ${fecha(desde)} al ${fecha(hasta)}`
      : desde
        ? `Desde el ${fecha(desde)}`
        : `Hasta el ${fecha(hasta)}`;
  if (!d.daysSpecial) return `${fechas} · Todos los días disponibles`;
  if (dias.length === 0) return `${fechas} · Sin días elegidos`;
  const frase = diasEnFrase(dias);
  return `${fechas} · ${frase[0].toUpperCase()}${frase.slice(1)}`;
}

export function resumenProfesionales(elegidos: number, total: number): string {
  if (elegidos === 0) return "Sin profesionales: nadie puede usarla";
  if (elegidos === total) return total === 1 ? "1 profesional seleccionado" : `${total} profesionales seleccionados`;
  return elegidos === 1 ? "1 profesional seleccionado" : `${elegidos} de ${total} profesionales`;
}

export function resumenCondiciones(d: Pick<PromoResumible, "requiresCode" | "code" | "useMaxTotal" | "maxTotal" | "useMaxPerClient" | "maxPerClient">): string {
  const veces = (v: string) => `${v || "0"} ${v === "1" ? "uso" : "usos"}`;
  const limites = [d.useMaxTotal ? `Hasta ${veces(d.maxTotal)}` : "", d.useMaxPerClient ? `${veces(d.maxPerClient)} por cliente` : ""].filter(Boolean);
  return [d.requiresCode ? `Código ${d.code || "sin cargar"}` : "Sin código", ...(limites.length ? limites : ["Sin límites"])].join(" · ");
}
