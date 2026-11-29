import { describe, expect, it } from "vitest";
import { deudasPorCliente, medioInicial, mediosHabilitados, repartirPago } from "./cobro-deudas";

const d = (id: string, dia: string, total: number, extra: Record<string, unknown> = {}) => ({
  id, client_id: "g", client_name: "Gonzalo", created_at: `${dia}T15:00:00Z`, total, collected_amount: 0, ...extra,
});

describe("cobro de deudas", () => {
  const deudas = [d("c", "2026-11-14", 21900), d("a", "2026-10-31", 20000), d("b", "2026-11-07", 20000, { collected_amount: 5000 })];
  it("agrupa por cliente y ordena de la más antigua a la más reciente", () => {
    const g = deudasPorCliente([...deudas, d("x", "2026-11-01", 100, { client_id: null, client_name: null })]);
    expect(g).toHaveLength(2);
    expect(g[0].saldo).toBe(56900);
    expect(g[0].deudas.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("un pago parcial completa primero las más antiguas y suma exactamente lo cargado", () => {
    const r = repartirPago(deudas, 30000);
    expect(r.map((x) => [x.deuda.id, x.paga, x.queda])).toEqual([["a", 20000, 0], ["b", 10000, 5000], ["c", 0, 21900]]);
    expect(r.reduce((s, x) => s + x.paga, 0)).toBe(30000);
  });
  it("nunca reparte más que el saldo", () => {
    expect(repartirPago(deudas, 999999).reduce((s, x) => s + x.paga, 0)).toBe(56900);
  });
  it("transferencia por defecto, respetando lo configurado", () => {
    const medios = [{ id: "cash" }, { id: "transfer" }, { id: "debit" }];
    expect(medioInicial(mediosHabilitados(medios, null))).toBe("transfer");
    const sin = mediosHabilitados(medios, { transferencia: false });
    expect(sin.map((m) => m.id)).toEqual(["cash", "debit"]);
    expect(medioInicial(sin)).toBe("cash");
  });
});
