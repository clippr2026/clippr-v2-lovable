// Estado del stock según los límites cargados en cada producto (mismo criterio que Caja → Inventario).
export type EstadoStock = "ok" | "bajo" | "critico" | "agotado";

export function estadoStock(stock: unknown, aviso: unknown, critico: unknown): EstadoStock {
  const actual = Number(stock ?? 0);
  const min = Number(aviso ?? 0);
  const crit = Number(critico ?? 0);
  if (actual <= 0) return "agotado";
  if (crit > 0 && actual <= crit) return "critico";
  if (min > 0 && actual <= min) return "bajo";
  return "ok";
}

export function textoStock(stock: unknown): string {
  const actual = Number(stock ?? 0);
  if (actual <= 0) return "Sin stock";
  return actual === 1 ? "1 unidad" : `${actual} unidades`;
}
