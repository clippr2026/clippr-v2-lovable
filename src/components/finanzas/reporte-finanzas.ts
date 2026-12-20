import type { FinanzasDatos, Socio } from "@/hooks/use-finanzas";
import type { ResumenPeriodo } from "@/lib/finanzas";
import { plata, fechaHoraCorta } from "./finanzas-ui";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Reporte de Finanzas listo para guardar como PDF (se abre la ventana de impresión: "Guardar como PDF"). */
export function abrirReporteFinanzas(opts: { negocio: string; datos: FinanzasDatos; mes: ResumenPeriodo; retiros: Map<string, number>; socios: Socio[] }) {
  const { datos, mes, retiros, socios } = opts;
  const c = datos.calculo;
  const fila = (a: string, b: string, fuerte = false) => `<tr${fuerte ? ' class="f"' : ""}><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`;
  const movs = datos.movimientos.slice(-40).reverse();
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Finanzas · ${esc(opts.negocio)}</title>
<style>
 body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#17172b;margin:28px;font-size:13px}
 h1{font-size:22px;margin:0 0 2px} h2{font-size:15px;margin:22px 0 6px;border-bottom:1px solid #e6e3f1;padding-bottom:4px}
 .s{color:#6b6980;font-size:12px} table{width:100%;border-collapse:collapse} td{padding:4px 0;border-bottom:1px solid #f0eff6}
 .n{text-align:right;font-variant-numeric:tabular-nums} .f td{font-weight:700} .rec{font-size:20px;font-weight:800}
 @media print{body{margin:14px}}
</style></head><body>
<h1>Finanzas · ${esc(opts.negocio)}</h1>
<div class="s">Generado el ${esc(fechaHoraCorta(new Date().toISOString()))}. Los saldos son los registrados en Clippr, no una consulta al banco. Documento confidencial.</div>
<h2>Fondos del negocio</h2><table>${fila("Efectivo", plata(c.efectivo))}${fila("Fondos bancarios", plata(c.banco))}${fila("Total disponible", plata(c.total), true)}</table>
<h2>Retiro recomendado</h2><div class="rec">${c.retiroRecomendado > 0 ? esc(plata(c.retiroRecomendado)) : "No se recomienda retirar"}</div>
<table>${fila("Obligaciones pendientes", plata(c.obligaciones))}${fila("Reserva a conservar", plata(c.reservaRetenida))}</table>
<h2>Reserva financiera</h2><table>${fila("Gastos fijos mensuales", plata(datos.gastosFijosMes ?? 0))}${fila(`Reserva elegida (${datos.reserveMeses} ${datos.reserveMeses === 1 ? "mes" : "meses"})`, plata(c.reservaObjetivo))}${fila("Reserva recomendada (3 a 5 meses)", `${plata(c.reservaRecomendadaDesde)} a ${plata(c.reservaRecomendadaHasta)}`)}${fila("Reserva acumulada", plata(c.reservaSeparada))}${fila("Meses cubiertos", c.mesesCubiertos == null ? "—" : c.mesesCubiertos.toFixed(1).replace(".", ","))}</table>
<h2>Obligaciones pendientes</h2><table>${fila("Comisiones de profesionales", plata(datos.comisionesPendientes))}${fila("Gastos fijos del período", plata(datos.fijosPendientes.reduce((s, d) => s + d.amount, 0)))}${fila("Otros gastos pendientes", plata(datos.otrosPendientes.reduce((s, o) => s + o.amount, 0)))}</table>
<h2>Este mes</h2><table>${fila("Ingresos netos de jornadas", plata(mes.ingresosNetos))}${fila("Gastos fijos pagados", plata(mes.gastosFijos))}${fila("Otros gastos con fondos del negocio", plata(mes.gastosOperativos))}${fila("Liquidaciones y adelantos con fondos del negocio", plata(mes.liquidaciones))}${fila("Aportes de capital", plata(mes.aportes))}${fila("Retiros personales (no son gasto)", plata(mes.retirosPersonales))}</table>
<h2>Retiros personales este mes</h2><table>${socios.map((s) => fila(s.full_name || "Sin nombre", plata(retiros.get(s.user_id) ?? 0))).join("") || fila("—", "—")}</table>
<h2>Últimos movimientos</h2><table>${movs.map((m) => `<tr><td>${esc(fechaHoraCorta(m.at))} · ${esc(m.concepto)}</td><td class="n">${m.informativo ? "" : esc(plata(m.dEfectivo + m.dBanco))}</td><td class="n">${m.informativo ? "" : esc(plata(m.saldoDespues))}</td></tr>`).join("")}</table>
<script>window.onload=function(){setTimeout(function(){window.print()},250)}</script>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
