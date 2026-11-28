// Cómo se muestra una liquidación ya hecha. Nunca recalcula lo pagado: solo ordena lo que quedó
// guardado en el momento de prepararla.

export type RunDesglose = {
  previous_balance?: number | null;
  new_commissions?: number | null;
  recovered_commissions?: number | null;
  new_tips?: number | null;
  recovered_tips?: number | null;
  adjustments?: number | null;
  deductions?: number | null;
  advances?: number | null;
  presentismo_adjustment?: number | null;
  advance_balance_carried?: number | null;
  total_to_settle?: number | null;
};

export type LineaDesglose = { clave: string; etiqueta: string; importe: number };

/**
 * Todos los conceptos que forman el total de una liquidación, con su signo (la misma cuenta que
 * prepare_settlement_run). Si algo no alcanzara a explicar el total, aparece como diferencia: nunca
 * se esconde.
 */
export function desgloseLiquidacion(run: RunDesglose, saldoAdelantosAnterior = 0): LineaDesglose[] {
  const n = (v: number | null | undefined) => Number(v ?? 0);
  const presentismo = n(run.presentismo_adjustment);
  const lineas: LineaDesglose[] = [
    { clave: "saldo", etiqueta: "Saldo pendiente anterior", importe: n(run.previous_balance) },
    { clave: "comisiones", etiqueta: "Comisiones", importe: n(run.new_commissions) },
    { clave: "comisiones_cobradas", etiqueta: "Comisiones de cobros pendientes", importe: n(run.recovered_commissions) },
    { clave: "propinas", etiqueta: "Propinas", importe: n(run.new_tips) },
    { clave: "propinas_cobradas", etiqueta: "Propinas de cobros pendientes", importe: n(run.recovered_tips) },
    { clave: "adicionales", etiqueta: "Adicionales", importe: n(run.adjustments) },
    { clave: "deducciones", etiqueta: "Deducciones", importe: -n(run.deductions) },
    { clave: "adelantos", etiqueta: "Adelantos", importe: -n(run.advances) },
    { clave: "adelantos_anteriores", etiqueta: "Saldo de adelantos anterior", importe: -n(saldoAdelantosAnterior) },
    { clave: "puntualidad", etiqueta: "Puntualidad", importe: -presentismo },
    { clave: "adelantos_trasladados", etiqueta: "Adelantos que pasan a la próxima", importe: n(run.advance_balance_carried) },
  ];
  const visibles = lineas.filter((l) => l.clave === "comisiones" || Math.abs(l.importe) >= 0.005);
  const diferencia = n(run.total_to_settle) - visibles.reduce((s, l) => s + l.importe, 0);
  if (Math.abs(diferencia) >= 1) visibles.push({ clave: "diferencia", etiqueta: "Diferencia sin detallar", importe: diferencia });
  return visibles;
}

export type VentaDelPeriodo = {
  id: string;
  sale_id?: string | null;
  created_at?: string | null;
  amount?: number | null;
  sale?: Record<string, any> | null;
  [k: string]: unknown;
};

type Vinculo = { sale_id: string | null; amount: number | null; status?: string | null };
type Cobro = { id: string; sale_id: string | null; amount: number | null; collected_at: string };

/**
 * Separa las ventas del período en las que de verdad entraron en la liquidación (con comisión, propina
 * o un cobro de pendiente ligado a ella) y las demás, con el motivo.
 */
export function clasificarServiciosLiquidados({
  ventas,
  comisiones,
  propinas,
  cobros,
}: {
  ventas: VentaDelPeriodo[];
  comisiones: Vinculo[];
  propinas: Vinculo[];
  cobros: Cobro[];
}) {
  const conComision = new Map(
    comisiones.filter((c) => Number(c.amount ?? 0) > 0 && c.status !== "voided").map((c) => [String(c.sale_id), c]),
  );
  const conPropina = new Map(propinas.filter((t) => Number(t.amount ?? 0) > 0 && t.status !== "voided").map((t) => [String(t.sale_id), t]));
  const incluidas: any[] = [];
  const otras: Array<{ fila: any; motivo: string }> = [];
  const porVenta = new Map(ventas.map((v) => [String(v.sale_id), v]));
  for (const v of ventas) {
    const id = String(v.sale_id);
    const estado = String(v.sale?.status ?? "");
    const cobradaAca = cobros.some((c) => String(c.sale_id) === id);
    if (conComision.has(id)) {
      incluidas.push({ ...v, amount: Number(conComision.get(id)!.amount) });
    } else if (conPropina.has(id)) {
      incluidas.push({ ...v, amount: Number(conPropina.get(id)!.amount), __soloPropina: true });
    } else if (!cobradaAca) {
      const motivo =
        estado === "anulado"
          ? "Venta anulada"
          : estado === "pendiente" || estado === "parcial"
            ? "Sin cobrar al liquidar"
            : "Sin comisión";
      otras.push({ fila: { ...v, __anulada: estado === "anulado" }, motivo });
    }
  }
  for (const c of cobros) {
    const base = porVenta.get(String(c.sale_id));
    incluidas.push({
      ...(base ?? { sale_id: c.sale_id, sale: null }),
      id: `cobro-${c.id}`,
      amount: Number(c.amount ?? 0),
      created_at: c.collected_at,
      __recovered: true,
    });
  }
  incluidas.sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  return { incluidas, otras };
}
