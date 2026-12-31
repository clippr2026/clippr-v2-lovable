import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/caja/movimientos-efectivo.tsx", "utf8");
const registrar = src.slice(src.indexOf("async function registrar()"), src.indexOf("return (\n    <VentanaClippr"));

describe("Movimientos de efectivo: dos toques seguidos registran uno solo", () => {
  it("bloquea antes de enviar y solo libera si hubo error", () => {
    expect(registrar.indexOf("if (enCurso.current) return")).toBeLessThan(registrar.indexOf("enCurso.current = true"));
    expect(registrar.indexOf("enCurso.current = true")).toBeLessThan(registrar.indexOf(".rpc("));
    expect(registrar.match(/enCurso\.current = false/g)).toHaveLength(1);
    expect(registrar).toMatch(/if \(error\) \{\s*enCurso\.current = false/);
  });
  it("cierra la ventana antes de actualizar la caja", () => {
    expect(registrar.indexOf("onClose()")).toBeLessThan(registrar.indexOf("await onListo()"));
  });
});
