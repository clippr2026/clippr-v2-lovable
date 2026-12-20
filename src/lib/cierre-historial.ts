import { conPuntosYSigno } from "@/lib/monto-input";
// Cómo se muestran los cierres de caja: meses, semanas, total de cada cierre y textos.
// Solo presentación: nunca recalcula ni modifica lo guardado al cerrar.
import { inicioDeSemana } from "@/lib/semanas-movimientos";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const dia = (clave: string) => new Date(`${clave}T12:00:00Z`);

/** «Noviembre 2026» a partir de "2026-11". */
export function nombreDeMes(mes: string): string {
  const [anio, m] = mes.split("-");
  const nombre = MESES[Number(m) - 1] ?? m;
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${anio}`;
}

/** Meses (YYYY-MM) presentes en las fechas, del más nuevo al más viejo. */
export function mesesDe(fechas: string[]): string[] {
  return Array.from(new Set(fechas.map((f) => f.slice(0, 7)))).sort((a, b) => b.localeCompare(a));
}

/** «Semana del 23 al 29 de noviembre» (lunes a domingo; si cruza de mes, nombra los dos). */
export function tituloDeSemana(clave: string): string {
  const lunes = dia(inicioDeSemana(clave));
  const domingo = new Date(lunes);
  domingo.setUTCDate(lunes.getUTCDate() + 6);
  const mesL = MESES[lunes.getUTCMonth()];
  const mesD = MESES[domingo.getUTCMonth()];
  return mesL === mesD
    ? `Semana del ${lunes.getUTCDate()} al ${domingo.getUTCDate()} de ${mesD}`
    : `Semana del ${lunes.getUTCDate()} de ${mesL} al ${domingo.getUTCDate()} de ${mesD}`;
}

/** Agrupa filas ya ordenadas por fecha en semanas, sin cambiar su orden. */
export function porSemana<T>(filas: T[], fechaDe: (f: T) => string): Array<{ lunes: string; titulo: string; filas: T[] }> {
  const grupos: Array<{ lunes: string; titulo: string; filas: T[] }> = [];
  for (const fila of filas) {
    const fecha = fechaDe(fila);
    const lunes = inicioDeSemana(fecha);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.lunes === lunes) ultimo.filas.push(fila);
    else grupos.push({ lunes, titulo: tituloDeSemana(fecha), filas: [fila] });
  }
  return grupos;
}

/**
 * Total del cierre: efectivo contado + saldo real en cuenta (si no se guardó el real, el esperado).
 * Un cierre viejo sin efectivo contado no muestra total, para no inventar uno.
 */
export function totalDelCierre(c: {
  efectivo_contado?: number | string | null;
  dinero_cuenta_real?: number | string | null;
  dinero_cuenta_esperado?: number | string | null;
}): number | null {
  const efectivo = c.efectivo_contado;
  const cuenta = c.dinero_cuenta_real ?? c.dinero_cuenta_esperado;
  if (efectivo == null || cuenta == null) return null;
  return Number(efectivo) + Number(cuenta);
}

/** Observaciones que escribe la app sola al cerrar: no se muestran. */
export function observacionDelUsuario(texto: string | null | undefined): string | null {
  const t = String(texto ?? "").trim();
  if (!t) return null;
  if (/^Cierre manual del \d{4}-\d{2}-\d{2}, acotado a ese día\.?$/.test(t)) return null;
  if (/^Histórico regularizado: cierre del \d{4}-\d{2}-\d{2} registrado retroactivamente/.test(t)) return null;
  return t;
}

/** El nombre de la persona si se conoce; nunca el correo completo. */
export function nombreVisible(valor: string | null | undefined, nombresPorCorreo: Record<string, string>): string | null {
  const t = String(valor ?? "").trim();
  if (!t) return null;
  if (!t.includes("@")) {
    if (/^[0-9a-f]{8}-[0-9a-f-]{13,}$/i.test(t)) return "Recepción";
    // A veces se guardó solo la primera parte del correo («alangmelgar»): si coincide con una única cuenta, va el nombre.
    const cuentas = Object.keys(nombresPorCorreo).filter((c) => c.split("@")[0] === t.toLowerCase());
    return cuentas.length === 1 ? nombresPorCorreo[cuentas[0]] : t;
  }
  return nombresPorCorreo[t.toLowerCase()] ?? t.split("@")[0];
}

/** Totales de los adelantos de una jornada: cuánto salió de la caja del día y cuánto fue dinero externo. */
export function totalesDeAdelantos(adelantos: Array<{ monto: number; origen?: string | null }>) {
  let caja = 0;
  let externo = 0;
  for (const a of adelantos) {
    if (a.origen === "externo") externo += Number(a.monto ?? 0);
    else caja += Number(a.monto ?? 0);
  }
  return { total: caja + externo, caja, externo };
}

const comoCampo = (n: unknown) => (n == null || n === "" || !Number.isFinite(Number(n)) ? "" : conPuntosYSigno(String(Number(n)).replace(".", ",")));

/** Lo contado antes, más (o menos) lo que cambió lo esperado desde ese cierre. Sin el esperado anterior queda lo contado. */
function actualizado(antes: unknown, esperadoAntes: unknown, esperadoAhora: number): string {
  if (antes == null || antes === "" || !Number.isFinite(Number(antes))) return "";
  const cambio = esperadoAntes == null || esperadoAntes === "" ? 0 : esperadoAhora - Number(esperadoAntes);
  return comoCampo(Math.round((Number(antes) + (Number.isFinite(cambio) ? cambio : 0)) * 100) / 100);
}

/**
 * Al volver a cerrar una caja reabierta, los campos arrancan con lo del cierre anterior más lo que se movió después: cerró
 * con $150.000 y se cobraron $20.000, viene $170.000. Así el sobrante o faltante ya anotado se mantiene. Un día que nunca
 * se cerró arranca vacío: hay que contar.
 */
export function datosDelCierreReabierto(
  cierre:
    | { efectivo_contado?: unknown; dinero_cuenta_real?: unknown; dinero_cuenta_esperado?: unknown; observacion?: string | null; eventos?: unknown }
    | null
    | undefined,
  esperado: { cashExpected: number; digitalExpected: number },
): { contado: string; saldoReal: string; observacion: string } | null {
  const eventos = Array.isArray(cierre?.eventos) ? (cierre.eventos as Array<{ tipo?: string; efectivo_esperado?: unknown } | null>) : [];
  const alReves = [...eventos].reverse();
  if (!cierre || alReves.find((e) => e?.tipo === "cierre" || e?.tipo === "reapertura")?.tipo !== "reapertura") return null;
  const ultimoCierre = alReves.find((e) => e?.tipo === "cierre");
  return {
    contado: actualizado(cierre.efectivo_contado, ultimoCierre?.efectivo_esperado, esperado.cashExpected),
    saldoReal: actualizado(cierre.dinero_cuenta_real, cierre.dinero_cuenta_esperado, esperado.digitalExpected),
    observacion: observacionDelUsuario(cierre.observacion ?? null) ?? "",
  };
}
