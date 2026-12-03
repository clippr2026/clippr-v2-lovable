import { describe, it, expect } from "vitest";
import { armarDesgloseCobro } from "./desglose-cobro";

const base = {
  total: 23000,
  propina: 0,
  estado: "cobrado",
  metodo: "cash",
  splits: null,
  comprobante: null,
  cobradoEn: "2026-12-02T18:00:00Z",
  cobradoHastaAhora: 0,
  sena: null,
  cobros: null,
};
const sena = { monto: 5000, metodo: "transfer", fecha: "2026-11-30T12:00:00Z", depositId: "d1", conComprobante: true };

describe("Desglose del cobro", () => {
  it("seña + pago al finalizar: dos renglones y saldo cero", () => {
    const d = armarDesgloseCobro({ ...base, sena, splits: [{ method: "sena", amount: 5000 }, { method: "cash", amount: 18000 }] });
    expect(d.filas.map((f) => [f.titulo, f.metodo, f.monto])).toEqual([
      ["Seña abonada", "transfer", 5000],
      ["Pago al finalizar el servicio", "cash", 18000],
    ]);
    expect(d.totalAbonado).toBe(23000);
    expect(d.saldo).toBe(0);
  });

  it("la seña no se cuenta dos veces aunque el turno tenga la seña cargada", () => {
    const d = armarDesgloseCobro({ ...base, sena, splits: [{ method: "sena", amount: 5000 }, { method: "cash", amount: 18000 }] });
    expect(d.filas.filter((f) => f.tipo === "sena")).toHaveLength(1);
  });

  it("pago múltiple después de la seña: un renglón por medio, con su comprobante", () => {
    const d = armarDesgloseCobro({
      ...base,
      sena,
      splits: [{ method: "sena", amount: 5000 }, { method: "cash", amount: 8000 }, { method: "transfer", amount: 10000, receipt_path: "r.jpg" }],
    });
    expect(d.filas.map((f) => f.titulo)).toEqual(["Seña abonada", "Pago al finalizar el servicio (1 de 2)", "Pago al finalizar el servicio (2 de 2)"]);
    expect(d.filas[2].comprobante).toBe("r.jpg");
    expect(d.saldo).toBe(0);
  });

  it("venta simple sin seña: un solo pago por el total más la propina", () => {
    const d = armarDesgloseCobro({ ...base, propina: 2000, metodo: "transfer", comprobante: "c.jpg" });
    expect(d.filas).toHaveLength(1);
    expect(d.filas[0]).toMatchObject({ titulo: "Pago", metodo: "transfer", monto: 25000, comprobante: "c.jpg" });
    expect(d.saldo).toBe(0);
  });

  it("cobro parcial con seña: seña, cobros y saldo pendiente", () => {
    const d = armarDesgloseCobro({
      ...base,
      estado: "parcial",
      cobradoHastaAhora: 15000,
      sena,
      cobros: [{ id: "c1", monto: 10000, metodo: "cash", fecha: "2026-12-02T18:00:00Z", comprobante: null }],
    });
    expect(d.filas.map((f) => [f.titulo, f.monto])).toEqual([
      ["Seña abonada", 5000],
      ["Pago", 10000],
    ]);
    expect(d.totalAbonado).toBe(15000);
    expect(d.saldo).toBe(8000);
  });

  it("deuda vieja sin la seña acreditada: no inventa la seña", () => {
    const d = armarDesgloseCobro({
      ...base,
      estado: "pendiente",
      cobradoHastaAhora: 0,
      sena,
      cobros: [],
    });
    expect(d.filas).toHaveLength(0);
    expect(d.saldo).toBe(23000);
  });

  it("una reversión resta y queda marcada", () => {
    const d = armarDesgloseCobro({
      ...base,
      estado: "parcial",
      cobradoHastaAhora: 5000,
      cobros: [
        { id: "a", monto: 10000, metodo: "cash", fecha: "2026-12-01T10:00:00Z", comprobante: null },
        { id: "b", monto: -5000, metodo: "cash", fecha: "2026-12-01T11:00:00Z", comprobante: null },
      ],
    });
    expect(d.filas[1]).toMatchObject({ tipo: "reversa", monto: -5000 });
    expect(d.saldo).toBe(18000);
  });
});
