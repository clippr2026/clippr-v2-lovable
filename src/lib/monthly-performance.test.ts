import { describe, expect, it } from "vitest";
import {
  comparableUptoDay,
  computeMonthlyPerformance,
  isStartMonth,
  monthBounds,
  monthLabel,
  shiftMonth,
  truncateRawToDay,
  variationPct,
  type MonthlyRawData,
} from "@/lib/monthly-performance";

const pay = (over: Partial<MonthlyRawData["payments"][number]> & { id: string }): MonthlyRawData["payments"][number] => ({
  total: 20000,
  amount: null,
  tip_amount: 0,
  status: "cobrado",
  method: "efectivo",
  payment_method: null,
  splits: null,
  employee_id: "emp-a",
  client_id: null,
  client_name: "Cliente",
  created_at: "2026-10-10T15:00:00Z",
  ...over,
});

const base = (over: Partial<MonthlyRawData> = {}): MonthlyRawData => ({
  payments: [],
  collections: [],
  expenses: [],
  commissions: [],
  attendance: [],
  consumos: [],
  employees: [
    { id: "emp-a", full_name: "Alan" },
    { id: "emp-b", full_name: "Pipo" },
  ],
  ...over,
});

describe("Rendimiento mensual", () => {
  it("la facturación es lo cobrado: una venta pendiente no suma, tampoco en el mes del servicio", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [
          pay({ id: "p1", total: 20000 }),
          pay({ id: "p2", total: 25000, method: "transferencia" }),
          pay({ id: "p3", total: 20000, status: "pendiente", employee_id: "emp-b" }),
          pay({ id: "p4", total: 21900, status: "anulado" }),
        ],
        // se cobraron 8.000 de la venta pendiente en noviembre: suman allá, no acá
        collections: [{ id: "c1", payment_id: "p3", amount: 8000, method: "transferencia" }],
      }),
    );
    expect(perf.facturacion).toBe(20000 + 25000);
    expect(perf.ventas).toBe(3);
    expect(perf.cobrado).toBe(45000);
    expect(perf.pendienteDeCobro).toBe(12000);
    expect(perf.profesionales.find((p) => p.id === "emp-b")?.facturacion).toBe(0);
    expect(perf.metodos.reduce((s, m) => s + m.monto, 0)).toBeCloseTo(45000, 5);
    expect(perf.metodos.find((m) => m.key === "sin_cobrar")).toBeUndefined();
  });

  it("la ganancia resta TODOS los gastos (caja y fondos externos) y separa cuánto fue externo", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1", total: 100000 })],
        expenses: [
          { id: "e1", amount: 30000, type: "variable", funds_source: "otros" },
          { id: "e2", amount: 10000, type: "fijo", funds_source: "caja" },
          { id: "e3", amount: 5000, type: "variable", funds_source: null },
        ],
      }),
    );
    expect(perf.gastosTotal).toBe(45000);
    expect(perf.gastosExternos).toBe(30000);
    expect(perf.gastosCaja).toBe(15000);
    expect(perf.ganancia).toBe(55000);
    expect(perf.margen).toBeCloseTo(55, 5);
    expect(perf.gastosPorTipo[0]).toEqual({ tipo: "Variable", total: 35000 });
  });

  it("lo que se le paga a los profesionales (comisiones de lo cobrado) se descuenta de la ganancia", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1", total: 20000 }), pay({ id: "p2", total: 20000, status: "pendiente" })],
        commissions: [
          { sale_id: "p1", professional_id: "emp-a", amount: 9000 },
          { sale_id: "p2", professional_id: "emp-a", amount: 9000 },
        ],
        expenses: [{ id: "e1", amount: 2000, type: "variable", funds_source: "otros" }],
      }),
    );
    // la comisión de la venta pendiente no cuenta hasta que se cobre
    expect(perf.comisiones).toBe(9000);
    expect(perf.pagoProfesionales).toBe(9000);
    // 20.000 cobrados − 2.000 de gastos − 9.000 de comisiones
    expect(perf.ganancia).toBe(9000);
  });

  it("los medios de pago reparten una venta con pago múltiple entre sus medios", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [
          pay({
            id: "p1",
            total: 30000,
            splits: [
              { method: "efectivo", amount: 10000 },
              { method: "transferencia", amount: 20000 },
            ],
          }),
        ],
      }),
    );
    const cash = perf.metodos.find((m) => m.key === "cash")?.monto ?? 0;
    const transfer = perf.metodos.find((m) => m.key === "transfer")?.monto ?? 0;
    expect(Math.round(cash)).toBe(10000);
    expect(Math.round(transfer)).toBe(20000);
  });

  it("puntualidad: cuenta tardes, ausencias y el descuento aplicado por profesional", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1" })],
        attendance: [
          { employee_id: "emp-a", status: "tarde", discount_amount_applied: 1000 },
          { employee_id: "emp-a", status: "ausente", discount_amount_applied: 5000 },
          { employee_id: "emp-a", status: "a_tiempo", discount_amount_applied: 0 },
        ],
      }),
    );
    const alan = perf.profesionales.find((p) => p.id === "emp-a")!;
    expect(alan.tardes).toBe(1);
    expect(alan.ausencias).toBe(1);
    expect(alan.descuentoPuntualidad).toBe(6000);
  });

  it("la puntualidad solo figura como activada si ese mes hay asistencia registrada", () => {
    const sin = computeMonthlyPerformance("2026-09", base({ payments: [pay({ id: "p1" })] }));
    expect(sin.puntualidadActiva).toBe(false);
    const conAsistencia = computeMonthlyPerformance(
      "2026-11",
      base({ payments: [pay({ id: "p1" })], attendance: [{ employee_id: "emp-a", status: "a_tiempo", discount_amount_applied: 0 }] }),
    );
    expect(conAsistencia.puntualidadActiva).toBe(true);
  });

  it("los productos que un profesional retira a cuenta (adelanto de inventario) suman como ingreso del mes", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1", total: 100000 })],
        consumos: [
          { id: "a1", amount: 3500, professional_id: "emp-a" },
          { id: "a2", amount: 1500, professional_id: "emp-b" },
        ],
        expenses: [{ id: "e1", amount: 20000, type: "variable", funds_source: "otros" }],
      }),
    );
    expect(perf.consumosProfesionales).toBe(5000);
    expect(perf.consumosCount).toBe(2);
    // la facturación = cobrado + consumos de profesionales; el cobrado queda aparte
    expect(perf.cobrado).toBe(100000);
    expect(perf.facturacion).toBe(105000);
    expect(perf.ganancia).toBe(105000 - 20000);
  });

  it("un producto a cuenta que todavía no se le descontó al profesional no está cobrado: no suma en la facturación", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1", total: 100000 })],
        consumos: [
          { id: "a1", amount: 3500, professional_id: "emp-a", settlement_run_id: "liq" },
          { id: "a2", amount: 1500, professional_id: "emp-b", settlement_run_id: null },
        ],
      }),
    );
    expect(perf.facturacion).toBe(103500);
    expect(perf.consumosProfesionales).toBe(3500);
    expect(perf.consumosSinDescontar).toBe(1500);
  });

  it("los retiros de stock se identifican por la nota 'Retiro de stock:' del adelanto", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
    expect(read("src/routes/cash-register.tsx")).toContain("`Retiro de stock: ${item.name");
    expect(read("src/lib/monthly-performance.ts")).toContain('.ilike("note", "Retiro de stock:%")');
  });

  it("el descuento de puntualidad baja lo que se le paga al profesional y un ajuste a favor lo sube", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [pay({ id: "p1", total: 100000 })],
        commissions: [{ sale_id: "p1", professional_id: "emp-a", amount: 40000 }],
        attendance: [
          { employee_id: "emp-a", status: "tarde", discount_amount_applied: 1000 },
          { employee_id: "emp-a", status: "ausente", discount_amount_applied: 5000 },
          { employee_id: "emp-a", status: "tarde", discount_amount_applied: -500 },
        ],
      }),
    );
    expect(perf.descuentoPuntualidad).toBe(5500);
    expect(perf.pagoProfesionales).toBe(34500);
    expect(perf.ganancia).toBe(100000 - 34500);
  });

  it("un mes sin ventas ni gastos queda marcado sin datos", () => {
    expect(computeMonthlyPerformance("2026-10", base()).hasData).toBe(false);
  });

  it("helpers de mes: límites en hora de Argentina, etiqueta y desplazamiento", () => {
    const { start, end, firstDay, lastDay } = monthBounds("2026-10");
    expect(firstDay).toBe("2026-10-01");
    expect(lastDay).toBe("2026-10-31");
    expect(start.toISOString()).toBe("2026-10-01T03:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-01T02:59:59.999Z");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthLabel("2026-10")).toBe("Octubre 2026");
    expect(variationPct(150, 100)).toBe(50);
    expect(variationPct(10, 0)).toBeNull();
  });

  it("clientes atendidos: cada venta 'sin turno' es una visita anónima y no se junta con otras; un cliente repetido cuenta una vez", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [
          pay({ id: "p1", client_name: "sin turno" }),
          pay({ id: "p2", client_name: "Sin turno" }),
          pay({ id: "p3", client_name: "" }),
          pay({ id: "p4", client_name: "Matias Besares" }),
          pay({ id: "p5", client_name: "matias besares" }),
          pay({ id: "p6", client_id: "cli-1", client_name: "Otro" }),
          pay({ id: "p7", client_id: "cli-1", client_name: "Otro (editado)" }),
        ],
      }),
    );
    // 3 anónimos + Matias (una vez) + cli-1 (una vez)
    expect(perf.clientes).toBe(5);
  });

  it("el potencial de ocupación se calcula hasta el 75% real (turnos que faltan × ticket) y el ranking sale de las ventas de cada profesional", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
    const hook = read("src/hooks/use-advisor-analytics.ts");
    expect(hook).toContain("Math.ceil(current.totalSlots * 0.75) - current.usedSlots");
    expect(hook).toContain("employeeLoad");
    expect(hook).not.toContain("0.21");
    const advisor = read("src/routes/advisor.tsx");
    expect(advisor).not.toContain("0.21");
    // La tarjeta Ocupación ya no se muestra en Análisis (el cálculo del potencial sigue en el hook).
    expect(advisor).not.toContain("analytics.potentialAt75");
  });

  it("el mes de arranque se detecta por la fecha de la primera venta: si empezó pasado el día 5, ese mes no sirve de base", () => {
    expect(isStartMonth("2026-09", "2026-09-12")).toBe(true);
    expect(isStartMonth("2026-09", "2026-09-02")).toBe(false); // arrancó casi a principio de mes
    // el corte es el día 5: hasta el 5 el mes cuenta completo, desde el 6 es mes de arranque
    expect(isStartMonth("2026-09", "2026-09-05")).toBe(false);
    expect(isStartMonth("2026-09", "2026-09-06")).toBe(true);
    expect(isStartMonth("2026-10", "2026-09-12")).toBe(false); // otro mes
    expect(isStartMonth("2026-09", null)).toBe(false);
    const dias = (mes: string, n: number) =>
      Array.from({ length: n }, (_, i) =>
        pay({ id: `${mes}-${i}`, created_at: `${mes}-${String(i + 12).padStart(2, "0")}T15:00:00Z` }),
      );
    // Septiembre: arrancó el 12 con ventas casi todos los días hábiles, pero igual es el mes de arranque
    const sept = computeMonthlyPerformance("2026-09", base({ payments: dias("2026-09", 15), startDate: "2026-09-12" }));
    expect(sept.partialStart).toBe(true);
    expect(sept.representative).toBe(false);
    expect(sept.hasData).toBe(true); // se muestra normal
    // Octubre no es de arranque y sí sirve de base para noviembre
    const oct = computeMonthlyPerformance("2026-10", base({ payments: dias("2026-10", 18), startDate: "2026-09-12" }));
    expect(oct.partialStart).toBe(false);
    expect(oct.representative).toBe(true);
  });

  it("un mes con pocas ventas NO deja de servir de base cuando el negocio ya estaba en marcha: solo cuenta el mes de arranque", () => {
    const dias = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        pay({ id: `p${i}`, created_at: `2026-11-${String(i + 1).padStart(2, "0")}T15:00:00Z` }),
      );
    // el negocio arrancó en septiembre; noviembre tuvo ventas solo 4 días y igual sirve de base
    const poco = computeMonthlyPerformance("2026-11", base({ payments: dias(4), startDate: "2026-09-12" }));
    expect(poco.partialStart).toBe(false);
    expect(poco.representative).toBe(true);
    // en cambio el mes de arranque (primera venta pasado el día 5) no sirve de base
    const arranque = computeMonthlyPerformance("2026-09", base({ payments: dias(20), startDate: "2026-09-12" }));
    expect(arranque.partialStart).toBe(true);
    expect(arranque.representative).toBe(false);
  });

  it("el mes de arranque no se usa como base de comparación del mes siguiente", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
    const hook = read("src/hooks/use-advisor-analytics.ts");
    expect(hook).toContain("comparisonSparse");
    expect(hook).toContain("porque fue el mes de arranque");
    expect(hook).toContain("Primer mes de uso");
    const comp = read("src/components/advisor/rendimiento-mensual.tsx");
    expect(comp).toContain("prev.representative");
    expect(hook).not.toContain("días hábiles");
    // Sin mes anterior comparable no se muestra ningún texto de comparación.
    expect(comp).not.toContain("Mes anterior de arranque: no se compara");
  });

  it("truncateRawToDay recorta el mes a los días 1..N en hora de Argentina para comparar el mes en curso contra el mismo período", () => {
    const raw = base({
      payments: [
        pay({ id: "p1", total: 10000, created_at: "2026-10-01T15:00:00Z" }),
        pay({ id: "p2", total: 20000, created_at: "2026-10-03T15:00:00Z" }),
        // 02:30 UTC del 04/10 = 23:30 del 03/10 en Argentina: todavía es día 3
        pay({ id: "p3", total: 30000, created_at: "2026-10-04T02:30:00Z" }),
        pay({ id: "p4", total: 40000, created_at: "2026-10-04T15:00:00Z" }),
        pay({ id: "p5", total: 50000, created_at: "2026-10-20T15:00:00Z", status: "pendiente" }),
      ],
      collections: [
        { id: "c1", payment_id: "p5", amount: 1000, method: "efectivo" },
        { id: "c2", payment_id: "p1", amount: 500, method: "efectivo" },
      ],
      expenses: [
        { id: "e1", amount: 100, type: "fijo", funds_source: "otros", date: "2026-10-03" },
        { id: "e2", amount: 200, type: "fijo", funds_source: "otros", date: "2026-10-04" },
      ],
      commissions: [
        { sale_id: "p2", professional_id: "emp-a", amount: 9000 },
        { sale_id: "p4", professional_id: "emp-a", amount: 9000 },
      ],
      attendance: [
        { employee_id: "emp-a", status: "tarde", discount_amount_applied: 1000, date: "2026-10-02" },
        { employee_id: "emp-a", status: "tarde", discount_amount_applied: 1000, date: "2026-10-09" },
      ],
      consumos: [
        { id: "k1", amount: 3000, professional_id: "emp-a", advanced_at: "2026-10-03T12:00:00Z" },
        { id: "k2", amount: 4000, professional_id: "emp-a", advanced_at: "2026-10-15T12:00:00Z" },
      ],
    });
    const t = truncateRawToDay(raw, 3);
    expect(t.payments.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(t.collections.map((c) => c.id)).toEqual(["c2"]);
    expect(t.expenses.map((e) => e.id)).toEqual(["e1"]);
    expect(t.commissions.map((c) => c.sale_id)).toEqual(["p2"]);
    expect(t.attendance).toHaveLength(1);
    expect(t.consumos.map((c) => c.id)).toEqual(["k1"]);
    const perf = computeMonthlyPerformance("2026-10", t);
    expect(perf.facturacion).toBe(10000 + 20000 + 30000 + 3000);
  });

  it("Análisis conserva Evolución del negocio (sin historial de informes); Salud, Radar, clientes para recuperar y radiografía viven en el Gerente IA", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
    const advisor = read("src/routes/advisor.tsx");
    const analisis = advisor.slice(advisor.indexOf('{advisorTab === "analisis" && ('), advisor.indexOf("{/* /Historial */}"));
    expect(analisis).toContain("EVOLUCIÓN DEL NEGOCIO");
    expect(analisis).not.toContain("HISTORIAL DE ANÁLISIS");
    for (const movido of ["<SaludSection", "<ClientesPerdidosCard", "<RadiografiaSection"]) {
      expect(analisis).not.toContain(movido);
    }
    const gerente = advisor.slice(advisor.indexOf("function GrowthManagerTab("));
    for (const movido of ["<SaludSection", "<ClientesPerdidosCard", "<RadiografiaSection"]) {
      expect(gerente).toContain(movido);
    }
    const hook = read("src/hooks/use-advisor-analytics.ts");
    expect(hook).toContain("MIN_DAYS_TO_JUDGE = 7");
    expect(hook).toContain("vs el mismo período del mes anterior");
    expect(hook).toContain("comparableUptoDay");
    // el mes elegido en Evolución del negocio manda sobre ocupación, salud y radiografía
    expect(advisor).toContain("useAdvisorAnalytics(businessId, selectedMonthKey)");
    expect(advisor).toContain("onMonthKeyChange={setSelectedMonthKey}");
    expect(hook).toContain("selectedMonthKey");
  });

  it("está montado en Asesor IA → Análisis → Evolución del negocio (sin pestaña propia) y exporta con el diálogo de impresión", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");
    const advisor = read("src/routes/advisor.tsx");
    expect(advisor).not.toContain('key: "rendimiento"');
    expect(advisor).toContain("<RendimientoMensual");
    expect(advisor.indexOf("<RendimientoMensual")).toBeGreaterThan(advisor.indexOf("EVOLUCIÓN DEL NEGOCIO"));
        expect(read("src/lib/monthly-performance-pdf.ts")).toContain("win.print()");
  });

  it("la devolución de una seña no es gasto: se informa aparte y no baja la ganancia", () => {
    const raw = base({
      payments: [pay({ id: "p1", total: 100000 })],
      // la seña entró como ingreso al aprobarse; la devolución la resta
      senas: [{ id: "s1", type: "ingreso", amount: 8000, method: "cuenta", created_at: "2026-10-09T15:00:00Z" }],
      expenses: [
        { id: "e1", amount: 10000, type: "variable", funds_source: "caja", date: "2026-10-10" },
        { id: "e2", amount: 8000, type: "ocasional", funds_source: "caja", date: "2026-10-11", deposit_id: "dep-1" },
      ],
    });
    const p = computeMonthlyPerformance("2026-10", raw);
    expect(p.gastosTotal).toBe(10000);
    expect(p.devolucionesSena).toBe(8000);
    expect(p.ganancia).toBe(90000);
  });

  it("gastos sin cargar no se estiman: la ganancia usa solo lo registrado", () => {
    const sinGastos = computeMonthlyPerformance("2026-11", base({ payments: [pay({ id: "p1", total: 50000, created_at: "2026-11-05T15:00:00Z" })] }));
    expect(sinGastos.gastosTotal).toBe(0);
    expect(sinGastos.ganancia).toBe(50000);
    const conGastos = computeMonthlyPerformance(
      "2026-11",
      base({
        payments: [pay({ id: "p1", total: 50000, created_at: "2026-11-05T15:00:00Z" })],
        expenses: [{ id: "e1", amount: 20000, type: "fijo", funds_source: "caja", date: "2026-11-02" }],
      }),
    );
    expect(conGastos.ganancia).toBe(30000); // al registrar el gasto se recalcula sola
  });

  it("comparaciones del mes en curso con días completos: hasta ayer, y nada el día 1", () => {
    expect(comparableUptoDay(18)).toBe(17);
    expect(comparableUptoDay(2)).toBe(1);
    expect(comparableUptoDay(1)).toBeNull();
  });

  it("recortar al mismo día en ambos meses compara períodos equivalentes", () => {
    const oct = base({
      payments: [
        pay({ id: "o1", total: 100, created_at: "2026-10-05T15:00:00Z" }),
        pay({ id: "o2", total: 100, created_at: "2026-10-17T15:00:00Z" }),
      ],
    });
    const nov = base({ payments: [pay({ id: "n1", total: 100, created_at: "2026-11-05T15:00:00Z" })] });
    const a = computeMonthlyPerformance("2026-10", truncateRawToDay(oct, 16));
    const b = computeMonthlyPerformance("2026-11", truncateRawToDay(nov, 16));
    expect(a.facturacion).toBe(100); // el día 17 entero de octubre no se compara con un día 17 incompleto de noviembre
    expect(b.facturacion).toBe(100);
  });
});

describe("Rendimiento mensual: costos financieros de los medios de pago", () => {
  it("separa ventas brutas, costos financieros e ingresos netos, y la ganancia los resta una sola vez", () => {
    const perf = computeMonthlyPerformance(
      "2026-10",
      base({
        payments: [
          pay({ id: "p1", total: 21900, method: "credit", fee_amount: 1314 }),
          pay({ id: "p2", total: 20000 }),
          pay({ id: "p3", total: 10000, method: "credit", fee_amount: 600, status: "anulado" }),
        ],
      }),
    );
    expect(perf.facturacion).toBe(41900);
    expect(perf.comisionesMedios).toBe(1314);
    expect(perf.ingresosNetos).toBe(41900 - 1314);
    expect(perf.ganancia).toBe(41900 - 1314);
  });
});
