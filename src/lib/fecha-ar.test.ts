import { describe, expect, it } from "vitest";
import { diaAR, fechaHoraAR } from "./fecha-ar";

describe("fecha y hora de Argentina", () => {
  it("da lo mismo que la conversión del navegador, incluida la medianoche", () => {
    const tz = { timeZone: "America/Argentina/Buenos_Aires" };
    for (const iso of ["2026-12-27T02:59:59Z", "2026-12-27T03:00:00Z", "2026-01-01T00:00:00+00:00", "2026-06-15T15:30:45.123Z"]) {
      expect(fechaHoraAR(iso)).toBe(new Date(iso).toLocaleString("sv-SE", tz));
      expect(diaAR(iso)).toBe(new Date(iso).toLocaleDateString("sv-SE", tz));
    }
  });
});
