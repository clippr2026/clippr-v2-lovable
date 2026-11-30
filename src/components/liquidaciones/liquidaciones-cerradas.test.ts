import { describe, expect, it } from "vitest";
import { liquidacionesCerradas } from "./movimiento-format";

const run = (id: string, status: string, total: number, pagado: number, previo: string | null = null) => ({
  id, status, total_to_settle: total, amount_paid: pagado, previous_settlement_run_id: previo,
});

describe("liquidacionesCerradas", () => {
  it("cierra las pagadas y las parciales cuyo saldo siguió en otra", () => {
    // Caso real: parcial → su saldo se paga en la siguiente.
    const runs = [
      run("127", "parcial", 174300, 168300),
      run("128", "pagada", 6000, 6000, "127"),
      run("131", "parcial", 196550, 150000, "128"),
      run("142", "pagada", 186956, 186956, "131"),
    ];
    expect([...liquidacionesCerradas(runs)].sort()).toEqual(["127", "128", "131", "142"]);
  });
  it("deja abierta la última con saldo pendiente", () => {
    const runs = [run("1", "pagada", 100, 100), run("2", "parcial", 200, 50, "1")];
    expect([...liquidacionesCerradas(runs)]).toEqual(["1"]);
  });
  it("no cierra una sin ningún pago aunque tenga sucesora, igual que el Historial", () => {
    const runs = [run("1", "pendiente", 100, 0), run("2", "pendiente", 150, 0, "1")];
    expect(liquidacionesCerradas(runs).size).toBe(0);
  });
});
