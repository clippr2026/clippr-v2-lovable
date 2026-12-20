import { expect, it } from "vitest";
import { avisoVencimientos } from "./finanzas";

const g = (name: string, next_due: string, active = true) => ({ name, next_due, active });
const hoy = "2026-12-20";

it("avisa primero lo vencido y después lo que está por vencer", () => {
  expect(avisoVencimientos([g("Luz", "2026-12-10"), g("Agua", "2026-12-19"), g("ABL", "2026-12-21")], hoy)).toEqual({ tono: "vencido", texto: "2 gastos vencidos" });
  expect(avisoVencimientos([g("Expensas", "2026-12-10")], hoy)?.texto).toBe("1 gasto vencido: Expensas");
  expect(avisoVencimientos([g("Luz", hoy)], hoy)).toEqual({ tono: "proximo", texto: "Luz vence hoy" });
  expect(avisoVencimientos([g("Luz", "2026-12-21")], hoy)?.texto).toBe("Luz vence mañana");
  expect(avisoVencimientos([g("Luz", "2026-12-27"), g("ABL", "2026-12-25")], hoy)?.texto).toBe("2 gastos vencen en los próximos 7 días");
});

it("no avisa por gastos pausados, lejanos o inexistentes", () => {
  expect(avisoVencimientos([g("Luz", "2026-12-10", false), g("ABL", "2026-12-28")], hoy)).toBeNull();
  expect(avisoVencimientos([], hoy)).toBeNull();
});
