// Código QR propio (modo byte, corrección L, versiones 3 y 4: hasta 78 bytes). Alcanza para el enlace de
// invitación y evita mandar ese enlace, que es secreto, a un servicio externo.

const VERSIONES = [
  { lado: 29, datos: 55, control: 15, alineacion: 22 },
  { lado: 33, datos: 80, control: 20, alineacion: 26 },
];

// Tablas del cuerpo finito GF(256) para Reed-Solomon.
const EXP = new Array<number>(512).fill(0);
const LOG = new Array<number>(256).fill(0);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const por = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correccion(datos: number[], cantidad: number): number[] {
  let generador = [1];
  for (let i = 0; i < cantidad; i++) {
    const siguiente = new Array<number>(generador.length + 1).fill(0);
    generador.forEach((c, j) => {
      siguiente[j] ^= c;
      siguiente[j + 1] ^= por(c, EXP[i]);
    });
    generador = siguiente;
  }
  const resto = new Array<number>(cantidad).fill(0);
  for (const byte of datos) {
    const factor = byte ^ resto.shift()!;
    resto.push(0);
    for (let i = 0; i < cantidad; i++) resto[i] ^= por(generador[i + 1], factor);
  }
  return resto;
}

/** Devuelve la matriz del QR: true = módulo oscuro. */
export function matrizQr(texto: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(texto)];
  const v = VERSIONES.find((x) => bytes.length <= x.datos - 2);
  if (!v) throw new Error("El texto es demasiado largo para el código QR");

  const bits: number[] = [];
  const agregar = (valor: number, largo: number) => {
    for (let i = largo - 1; i >= 0; i--) bits.push((valor >> i) & 1);
  };
  agregar(0b0100, 4);
  agregar(bytes.length, 8);
  bytes.forEach((b) => agregar(b, 8));
  agregar(0, Math.min(4, v.datos * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const datos: number[] = [];
  for (let i = 0; i < bits.length; i += 8) datos.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let i = 0; datos.length < v.datos; i++) datos.push(i % 2 ? 0x11 : 0xec);
  const flujo = [...datos, ...correccion(datos, v.control)];

  const n = v.lado;
  const m: (boolean | null)[][] = Array.from({ length: n }, () => new Array<boolean | null>(n).fill(null));
  const poner = (f: number, c: number, oscuro: boolean) => {
    if (f >= 0 && f < n && c >= 0 && c < n) m[f][c] = oscuro;
  };
  // Patrones de posición (con su margen), de alineación y de sincronía.
  for (const [f0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let f = -1; f <= 7; f++)
      for (let c = -1; c <= 7; c++) {
        const d = Math.max(Math.abs(f - 3), Math.abs(c - 3));
        poner(f0 + f, c0 + c, d !== 2 && d !== 4);
      }
  }
  for (let f = -2; f <= 2; f++)
    for (let c = -2; c <= 2; c++) poner(v.alineacion + f, v.alineacion + c, Math.max(Math.abs(f), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) {
    m[6][i] = i % 2 === 0;
    m[i][6] = i % 2 === 0;
  }
  // Información de formato: corrección L, máscara 0.
  const formato = 0x77c4;
  const bit = (i: number) => ((formato >> i) & 1) === 1;
  for (let i = 0; i < 15; i++) {
    poner(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, bit(i));
    poner(8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, bit(i));
  }
  m[n - 8][8] = true;
  // Datos en zigzag, de derecha a izquierda, con la máscara 0.
  let k = 0;
  let sube = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < n; i++) {
      const f = sube ? n - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (m[f][c] !== null) continue;
        const dato = k < flujo.length * 8 ? (flujo[k >> 3] >> (7 - (k % 8))) & 1 : 0;
        k++;
        m[f][c] = (dato === 1) !== ((f + c) % 2 === 0);
      }
    }
    sube = !sube;
  }
  return m.map((fila) => fila.map((x) => x === true));
}
