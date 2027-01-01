import { describe, expect, it } from "vitest";
import { comisionCorregida, datosDelCobro, guardarComision } from "./comision-guardada";
import { comisionDeVenta, computeCommissionAmount, type CommissionableItem } from "./service-pricing";
import type { CommissionRule } from "./commission-rule";

const regla = (base: CommissionRule["base"], descuentos = true): CommissionRule => ({ base, descuentos });
const mapa = {
  ana: { corte: { mode: "percent" as const, value: "50" }, cera: { enabled: true, mode: "fixed" as const, value: "2000" } },
  "*": { corte: { mode: "percent" as const, value: "", noComisionable: 2000 } },
};
const comision = (items: CommissionableItem[], total: number, r = regla("efectivo")) => comisionDeVenta(computeCommissionAmount(items, "ana", mapa, {}, r), total);
const cera = (discountAmount = 0) => ({ amount: 10000, serviceId: "cera", discountAmount });
const corte = { amount: 24000, serviceId: "corte", effectivePrice: 22000, listPrice: 24000, cashPrice: 22000 };

describe("Comisión fija", () => {
  it("se paga entera aunque haya descuento, con el ajuste activado o no", () => {
    expect(comision([cera()], 10000)).toBe(2000);
    expect(comision([cera(1000)], 9000)).toBe(2000);
    expect(comision([cera(1000)], 9000, regla("efectivo", false))).toBe(2000);
  });
  it("nunca supera lo cobrado: la base rechaza una comisión mayor al total", () => {
    expect(comision([cera(8500)], 1500)).toBe(1500);
    expect(comision([cera(10000)], 0)).toBe(0);
  });
});

describe("Base «Precio de lista» con precio propio", () => {
  it("usa el precio del profesional; las otras bases no cambian", () => {
    const propio = { ...corte, amount: 30000, commissionListPrice: 30000, effectivePrice: 28000 };
    expect(comision([propio], 30000, regla("lista"))).toBe(14000);
    expect(comision([propio], 30000)).toBe(13000);
    expect(comision([{ ...propio, commissionListPrice: null }], 30000, regla("lista"))).toBe(11000);
  });
});

describe("Corregir cobro con lo guardado en la venta", () => {
  const guardado = (it: CommissionableItem & { cashPrice?: number }, r = regla("efectivo")) => ({ id: it.serviceId, amount: it.amount, qty: 1, is_catalog: false, comision: guardarComision(it, "ana", mapa, r) });
  const recalcular = (filas: unknown[], descuento = 0) => {
    const d = datosDelCobro(filas, "ana")!;
    const monto = d.items.reduce((s, i) => s + i.savedUnit * i.qty, 0);
    return comisionCorregida(d, "ana", { monto, descuento, enEfectivo: false, mismoMedio: true });
  };
  it("da lo mismo que al cobrar, sin mirar la configuración de hoy", () => {
    for (const base of ["efectivo", "lista", "abonado"] as const)
      for (const desc of [true, false]) {
        const r = regla(base, desc);
        expect(recalcular([guardado(corte, r), guardado(cera(), r)])).toBe(comision([corte, cera()], 34000, r));
      }
    expect(recalcular([guardado(corte)], 5000)).toBe(comision([{ ...corte, discountAmount: 5000 }], 19000));
  });
  it("guarda los dos precios para poder cambiar el medio de pago", () => {
    const d = datosDelCobro([guardado(corte)], "ana")!;
    expect([d.items[0].listUnit, d.items[0].cashUnit, d.items[0].cap]).toEqual([24000, 22000, 22000]);
  });
  it("conserva la comisión que regía con el precio anterior", () => {
    const m = { ana: { corte: { mode: "percent" as const, value: "50", previous: { value: "45", listPrice: 24000 } } } };
    expect(guardarComision(corte, "ana", m, regla("efectivo")).valor).toBe(45);
  });
  it("un ítem sin comisión sigue sin comisión", () => {
    expect(recalcular([guardado({ amount: 5000, serviceId: "otro" })])).toBe(0);
  });
  it("los cobros viejos, incompletos o pasados a otro profesional usan el camino de siempre", () => {
    expect(datosDelCobro([{ id: "corte", amount: 24000 }], "ana")).toBeNull();
    expect(datosDelCobro([guardado(corte), { id: "cera", amount: 1 }], "ana")).toBeNull();
    expect(datosDelCobro([guardado(corte)], "beto")).toBeNull();
    expect(datosDelCobro(null, "ana")).toBeNull();
  });
  it("segunda corrección: parte del precio ya corregido", () => {
    const solo = datosDelCobro([guardado(corte)], "ana")!;
    const pasar = (monto: number, descuento: number, mismoMedio: boolean, d = solo, enEfectivo = true) => comisionCorregida(d, "ana", { monto, descuento, enEfectivo, mismoMedio });
    // Transferencia $24.000 → efectivo $22.000 → $2.000 de descuento. 50% después de restar $2.000 no comisionables.
    expect(pasar(22000, 0, false)).toBe(10000);
    expect(pasar(22000, 2000, true)).toBe(9000);
    // Hacer las dos cosas juntas o en dos veces da lo mismo.
    expect(pasar(22000, 2000, false)).toBe(pasar(22000, 2000, true));
    // Con un producto en la misma venta, cada ítem conserva su precio.
    const mixta = datosDelCobro([guardado(corte), guardado({ ...cera(), cashPrice: 10000 })], "ana")!;
    expect(pasar(32000, 3200, true, mixta)).toBe((19800 - 2000) / 2 + 2000);
    // Sin un precio que coincida, se ajusta en proporción a lo que muestra la pantalla.
    expect(pasar(20000, 0, true)).toBe(9000);
    // Volver a transferencia usa el precio de lista.
    expect(pasar(24000, 4000, true, solo, false)).toBe(9000);
  });
});
