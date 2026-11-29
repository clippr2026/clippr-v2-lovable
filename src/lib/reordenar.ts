// Reordenar arrastrando (Página de reservas → Confían en nosotros).

/** Pasa el elemento de la posición `desde` a la posición `hasta`. */
export function moverElemento<T>(lista: T[], desde: number, hasta: number): T[] {
  if (desde === hasta || desde < 0 || hasta < 0 || desde >= lista.length || hasta >= lista.length) return lista;
  const copia = [...lista];
  const [elemento] = copia.splice(desde, 1);
  copia.splice(hasta, 0, elemento);
  return copia;
}

/** Posición donde quedaría una fila arrastrada `dy` píxeles, con filas del mismo alto. */
export function destinoArrastre(desde: number, dy: number, alto: number, total: number): number {
  if (alto <= 0) return desde;
  return Math.min(total - 1, Math.max(0, desde + Math.round(dy / alto)));
}
