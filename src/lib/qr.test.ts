import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { matrizQr } from "./qr";

// Se dibuja la matriz como imagen y se lee con el mismo lector que usa la app.
function leer(texto: string) {
  const m = matrizQr(texto);
  const escala = 6;
  const lado = (m.length + 8) * escala;
  const px = new Uint8ClampedArray(lado * lado * 4).fill(255);
  m.forEach((fila, f) =>
    fila.forEach((oscuro, c) => {
      if (!oscuro) return;
      for (let y = 0; y < escala; y++)
        for (let x = 0; x < escala; x++) {
          const i = (((f + 4) * escala + y) * lado + (c + 4) * escala + x) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
    }),
  );
  return jsQR(px, lado, lado)?.data;
}

describe("matrizQr", () => {
  it("genera códigos que se pueden leer", () => {
    for (const texto of [
      "https://myclippr.com/unirme?c=ABCDE23456",
      "https://myclippr.com/unirme?c=ZZZZZ99999&x=1234567890123456789012345",
      "hola",
    ])
      expect(leer(texto)).toBe(texto);
  });
  it("avisa si el texto no entra", () => {
    expect(() => matrizQr("x".repeat(79))).toThrow();
  });
});
