import { describe, expect, it } from "vitest";
import { conPuntosYSigno } from "./monto-input";
import { parseMoneyInput } from "./caja-cierre";

describe("conPuntosYSigno", () => {
  it.each([
    ["296000", "296.000", 296000],
    ["296.0005", "2.960.005", 2960005],
    ["-12000", "-12.000", -12000],
    ["1500,5", "1.500,5", 1500.5],
    ["", "", 0],
    ["-", "-", 0],
  ])("%s → %s", (escrito, visto, numero) => {
    expect(conPuntosYSigno(escrito)).toBe(visto);
    expect(parseMoneyInput(visto)).toBe(numero);
  });
});
