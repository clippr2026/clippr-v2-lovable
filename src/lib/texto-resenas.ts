/** «5,0»: promedio con coma y un decimal. */
export function textoPromedio(promedio: number): string {
  return promedio.toFixed(1).replace(".", ",");
}

/** «1 reseña», «25 reseñas». */
export function textoCantidad(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? "reseña" : "reseñas"}`;
}
