import { expect, it } from "vitest";
import { deudaConProfesional, type DatosDeudaProfesional } from "./finanzas-profesionales";

const ahora = new Date("2026-12-20T15:00:00Z");
const vacio: DatosDeudaProfesional = { ultima: null, ganado: [], cobrosPosteriores: [], adelantos: [], presentismo: [], correcciones: [], senasRetenidas: [] };
const ultima = { total_to_settle: 1000, amount_paid: 1000, advance_balance_carried: 0, prepared_at: "2026-12-10T12:00:00+00:00" };
const venta = (importe: number, dia: number, extra = {}) => ({ importe, vendidoEl: `2026-12-${dia}T15:00:00Z`, estado: "cobrado", cobradaEnPartes: false, ...extra });
const deuda = (d: Partial<DatosDeudaProfesional>) => deudaConProfesional({ ...vacio, ...d }, ahora);

it("suma lo ganado desde la última liquidación y descuenta los adelantos", () => {
  expect(deuda({ ultima, ganado: [venta(500, 9 + 2), venta(300, 15)], adelantos: [{ importe: 200, fecha: "2026-12-12T10:00:00Z" }] })).toBe(600);
});

it("no cuenta ventas sin cobrar, cobradas en partes ni anteriores al período", () => {
  expect(deuda({ ultima, ganado: [venta(500, 11, { estado: "pendiente" }), venta(500, 11, { estado: "parcial" }), venta(500, 11, { cobradaEnPartes: true }), venta(500, 10, { vendidoEl: "2026-12-09T15:00:00Z" })], cobrosPosteriores: [{ importe: 70, cobradoEl: "2026-12-14T10:00:00Z" }] })).toBe(70);
});

it("arrastra lo que quedó sin pagar y el saldo de adelantos", () => {
  expect(deuda({ ultima: { ...ultima, amount_paid: 400 } })).toBe(600);
  expect(deuda({ ultima: { ...ultima, advance_balance_carried: 250 }, ganado: [venta(400, 15)] })).toBe(150);
});

it("si los adelantos superan lo ganado no se debe nada", () => {
  expect(deuda({ ganado: [venta(100, 15)], adelantos: [{ importe: 500, fecha: "2026-12-12T10:00:00Z" }] })).toBe(0);
});

it("aplica presentismo, señas retenidas y correcciones como Liquidaciones", () => {
  const d = { ultima, ganado: [venta(1000, 15)], presentismo: [{ importe: 100, fecha: "2026-12-12" }, { importe: 999, fecha: "2026-12-10" }], senasRetenidas: [50] };
  expect(deuda(d)).toBe(950);
  const c = (tipo: "credito" | "deduccion", importe: number) => ({ tipo, importe, creadaEl: "2026-12-13T10:00:00Z" });
  // La deducción que no entra frena a las siguientes y queda para la próxima.
  expect(deuda({ ...d, correcciones: [c("credito", 50), c("deduccion", 200), c("deduccion", 5000), c("deduccion", 10)] })).toBe(800);
});
