// Indicadores destacados del Diagnóstico: se arman con el detalle del mes de la pestaña Análisis, sin recalcular nada.
import type { MonthlyDetail } from "@/lib/monthly-detail";

export type FilaDestacada = { label: string; valor: string; detalle?: string; tono?: "texto" | "verde" | "amarillo" };

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-AR")}`;
const veces = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-AR")} ${n === 1 ? uno : varios}`;
// Filas del detalle que no son un servicio ni un profesional.
const NO_ES_SERVICIO = new Set(["Señas", "Señas devueltas"]);
const sinDato = (label: string): FilaDestacada => ({ label, valor: "—" });

const NOMBRE_DIA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export function destacadosDelMes(d: MonthlyDetail, vipEnTotal: number, diasHabituales: number[] = []) {
  const vendido = [...d.ventas.porServicio].sort((a, b) => b.value - a.value)[0];
  const ingresos = d.facturacion.porServicio.filter((s) => !NO_ES_SERVICIO.has(s.label) && s.value > 0)[0];
  // Solo días del horario habitual: una apertura puntual o lo cobrado un día cerrado no hace competir a ese día.
  const dias = d.facturacion.porDiaSemana
    .filter((x) => x.dias > 0 && !x.cerrado && (diasHabituales.length === 0 || diasHabituales.includes(NOMBRE_DIA.indexOf(x.label))))
    .sort((a, b) => b.promedio - a.promedio);
  const mejor = dias[0];
  const peor = dias.length > 1 ? dias[dias.length - 1] : undefined;
  const equipo = d.facturacion.porProfesional.filter((p) => p.label !== "Sin profesional" && p.value > 0);
  const cliente = d.clientes.topClientes[0];
  const total = d.facturacion.total;
  const productos = d.facturacion.ventasProductos;

  return {
    servicios: [
      vendido ? { label: "Servicio más vendido", valor: vendido.label, detalle: veces(vendido.value, "venta", "ventas") } : sinDato("Servicio más vendido"),
      ingresos ? { label: "Servicio con mayores ingresos", valor: ingresos.label, detalle: `${money(ingresos.value)} cobrados`, tono: "verde" } : sinDato("Servicio con mayores ingresos"),
    ] as FilaDestacada[],
    dias: [
      mejor ? { label: "Día con mayores ingresos", valor: mejor.label, detalle: `${money(mejor.promedio)} por día`, tono: "verde" } : sinDato("Día con mayores ingresos"),
      peor ? { label: "Día con menores ingresos", valor: peor.label, detalle: `${money(peor.promedio)} por día`, tono: "amarillo" } : sinDato("Día con menores ingresos"),
    ] as FilaDestacada[],
    profesionales: (equipo.length > 0
      ? equipo.map((p, i) => ({ label: i === 0 ? "Profesional con mayores ingresos" : `${i + 1}.º puesto`, valor: p.label, detalle: `${money(p.value)} cobrados`, tono: i === 0 ? "verde" : "texto" }))
      : [sinDato("Profesional con mayores ingresos")]) as FilaDestacada[],
    clientes: [
      cliente ? { label: "Cliente que más consumió", valor: cliente.name, detalle: `${money(cliente.gasto)} · ${veces(cliente.visitas, "visita", "visitas")}` } : sinDato("Cliente que más consumió"),
      { label: "Clientes nuevos atendidos en el mes", valor: d.clientes.nuevos.toLocaleString("es-AR") },
      { label: "Clientes VIP atendidos en el mes", valor: d.clientes.vip.toLocaleString("es-AR"), detalle: `${vipEnTotal.toLocaleString("es-AR")} VIP en total` },
    ] as FilaDestacada[],
    productos: [
      { label: "Venta de productos", valor: money(productos), detalle: total > 0 ? `${((productos / total) * 100).toFixed(1).replace(".", ",")}% de los ingresos` : undefined },
    ] as FilaDestacada[],
  };
}
