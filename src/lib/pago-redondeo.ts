// Los montos se escriben en pesos enteros, pero un total puede tener centavos (por ejemplo, una comisión por
// porcentaje: $230.294,60) y la pantalla lo muestra redondeado ($230.295). Si lo escrito redondea al mismo peso
// que el total, se paga el total exacto: ni sobra ni queda un saldo de centavos.

/** Diferencia total − pagado en pesos enteros, como se ve en pantalla (0 = completo). */
export const diferenciaEnPesos = (total: number, pagado: number) => {
  const d = Math.round(total - pagado);
  return d === 0 ? 0 : d;
};

/** Ajusta los pagos al total exacto cuando solo difieren en centavos (resta o suma el ajuste al último pago). */
export function ajustarPagosAlTotal<T extends { amount: number }>(pagos: T[], total: number): T[] {
  const suma = pagos.reduce((s, p) => s + p.amount, 0);
  const delta = total - suma;
  if (pagos.length === 0 || delta === 0 || diferenciaEnPesos(total, suma) !== 0) return pagos;
  const i = pagos.length - 1;
  // Al centavo, como guarda la base los totales de liquidación.
  const ajustado = Math.round((total - (suma - pagos[i].amount)) * 100) / 100;
  if (ajustado <= 0) return pagos;
  return pagos.map((p, j) => (j === i ? { ...p, amount: ajustado } : p));
}
