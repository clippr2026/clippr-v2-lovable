import { describe, expect, it, vi } from "vitest";
import { computeMonthlyPerformance, type MonthlyRawData } from "@/lib/monthly-performance";
import { computeMonthlyDetail, gastosPorNombre, redondearPartes, type DetailPayment, type MonthlyDetailRaw } from "@/lib/monthly-detail";

const pay = (over: Partial<DetailPayment> = {}): DetailPayment => ({
  id: "p",
  total: 20000,
  amount: 20000,
  original_amount: null,
  discount: null,
  promotion_name: null,
  service_name: "Corte",
  items: null,
  tip_amount: 0,
  status: "cobrado",
  method: "cash",
  payment_method: "cash",
  employee_id: "emp-a",
  client_id: null,
  client_name: "Cliente",
  created_at: "2026-10-05T15:00:00Z", // lunes 05/10, 12:00 en Argentina
  appointment_id: null,
  ...over,
});

const perfOf = (payments: DetailPayment[]) => {
  const raw: MonthlyRawData = {
    payments: payments.map((p) => ({ ...p, tip_amount: p.tip_amount, splits: null })) as any,
    collections: [],
    expenses: [],
    commissions: [],
    attendance: [],
    consumos: [],
    employees: [{ id: "emp-a", full_name: "Alan" }],
  };
  return computeMonthlyPerformance("2026-10", raw);
};

const detailRaw = (payments: DetailPayment[], over: Partial<MonthlyDetailRaw> = {}): MonthlyDetailRaw => ({
  payments,
  expenses: [],
  commissions: [],
  advances: [],
  appts: [],
  ...over,
});

describe("Detalle del mes", () => {
  it("los servicios reparten el total cobrado: suman exactamente la facturación, con descuentos aplicados", () => {
    const payments = [
      pay({
        id: "a",
        total: 18000,
        original_amount: 20000,
        promotion_name: "Promo UADE",
        items: [
          { name: "Corte", qty: 1, amount: 12000 },
          { name: "Barba", qty: 1, amount: 8000 },
        ],
      }),
      pay({ id: "b", total: 10000, items: [{ name: "Corte", qty: 1, amount: 10000 }] }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    const suma = d.facturacion.porServicio.reduce((s, r) => s + r.value, 0);
    expect(Math.round(suma)).toBe(28000);
    expect(d.facturacion.descuentoTotal).toBe(2000);
    expect(d.facturacion.porPromo[0].label).toBe("Promo Uade");
    expect(d.facturacion.porPromo[0].extra).toBe(2000);
  });

  it("unidades de cada producto vendido, sin contar las cortesías", () => {
    const payments = [
      pay({ id: "a", total: 30000, items: [{ name: "Corte", qty: 1, amount: 24000 }, { name: "Cera", qty: 2, amount: 6000, is_catalog: true }, { name: "Cepita", qty: 9, amount: 0, is_catalog: true }] as any }),
      pay({ id: "b", total: 3000, items: [{ name: "Cera", qty: 1, amount: 3000, is_catalog: true }] as any }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    expect(d.ventas.porProducto).toMatchObject([{ label: "Cera", value: 3, extra: 9000 }]);
  });

  it("la seña suma en el servicio que se señó, sin contar otro servicio ni figurar como descuento", () => {
    const payments = [pay({ id: "a", total: 20000, original_amount: 22000, appointment_id: "t1", items: [{ name: "Corte", qty: 1, amount: 20000 }] })];
    const raw = {
      payments: payments.map((p) => ({ ...p, splits: [{ method: "sena", amount: 8000 }, { method: "cash", amount: 12000 }] })) as any,
      collections: [], expenses: [], commissions: [], attendance: [], consumos: [], employees: [],
      senas: [
        { id: "s1", type: "ingreso", amount: 8000, method: "cuenta", created_at: "2026-10-03T15:00:00Z", appointment_id: "t1", service_name: "Corte", estado: "applied" },
        { id: "s2", type: "ingreso", amount: 5000, method: "cuenta", created_at: "2026-10-03T15:00:00Z", appointment_id: "t2", service_name: "Color", estado: "retained" },
      ],
    } as MonthlyRawData;
    const f = computeMonthlyDetail("2026-10", detailRaw(payments), computeMonthlyPerformance("2026-10", raw), []).facturacion;
    expect(f.porServicio).toEqual([{ label: "Corte", value: 20000, count: 1, extra: undefined }]);
    expect(f.senasAparte.map((r) => [r.label, r.value])).toEqual([["Señas retenidas", 5000]]);
    expect(f.ventasServicios).toBe(25000);
    expect(f.descuentoTotal).toBe(2000);
  });

  it("un producto reservado que la Caja no encontró en el catálogo se cuenta como producto, no como servicio", () => {
    const payments = [
      pay({
        id: "a",
        total: 45000,
        items: [
          { id: "__pending__t1__0", name: "Corte", qty: 1, amount: 20000, is_catalog: false },
          { id: "__pending__t1__1", name: "Pomada", qty: 1, amount: 25000, is_catalog: false },
        ],
      }),
    ];
    const f = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []).facturacion;
    expect(f.porServicio.map((r) => r.label)).toEqual(["Corte"]);
    expect(f.porProducto.map((r) => [r.label, r.value, r.count])).toEqual([["Pomada", 25000, 1]]);
    expect(f.ventasProductos).toBe(25000);
  });

  it("una seña devuelta sin profesional no aparece en el reparto por profesional, sino aparte", () => {
    const payments = [pay({ id: "a", total: 20000 })];
    const raw: MonthlyRawData = {
      payments: payments.map((p) => ({ ...p, splits: null })) as any,
      collections: [], commissions: [], attendance: [], consumos: [],
      expenses: [{ amount: 5000, date: "2026-10-06", payment_method: "efectivo", deposit_id: "d1" } as any],
      employees: [{ id: "emp-a", full_name: "Alan" }],
    };
    const f = computeMonthlyDetail("2026-10", detailRaw(payments), computeMonthlyPerformance("2026-10", raw), []).facturacion;
    expect(f.porProfesional.map((r) => [r.label, r.value])).toEqual([["Alan", 20000]]);
    expect(f.devueltasSinProfesional).toBe(-5000);
  });

  it("retiros del equipo: por integrante, separando lo pendiente de lo ya descontado", () => {
    const payments = [pay({ id: "a" })];
    const retiro = (id: string, amount: number, settlement_run_id: string | null) => ({ id, professional_id: "emp-a", amount, note: "Retiro de stock: Monster x1", funds_source: null, settlement_run_id });
    const p = computeMonthlyDetail("2026-10", detailRaw(payments, { advances: [retiro("1", 3000, "run"), retiro("2", 2000, null)] }), perfOf(payments), []).profesionales;
    expect(p.consumosPorProfesional.map((r) => [r.label, r.value, r.extra])).toEqual([["Alan", 5000, 2000]]);
    expect(p.consumosPendientes).toBe(2000);
  });

  it("una compra de solo productos sin turno no cuenta como atención por orden de llegada", () => {
    const payments = [
      pay({ id: "a" }),
      pay({ id: "b", total: 5000, items: [{ name: "Monster", qty: 1, amount: 5000, is_catalog: true }] }),
    ];
    const v = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []).ventas;
    expect([v.total, v.conTurno, v.sinTurno, v.soloProductos]).toEqual([2, 0, 1, 1]);
  });

  it("ticket de solo servicios y de servicios con productos: la compra de solo productos no entra en ninguno", () => {
    const item = (name: string, amount: number, is_catalog = false) => ({ name, qty: 1, amount, is_catalog });
    const payments = [
      pay({ id: "a", total: 20000, items: [item("Corte", 20000)] }),
      pay({ id: "b", total: 30000, items: [item("Corte", 20000), item("Pomada", 10000, true)] }),
      pay({ id: "c", total: 5000, items: [item("Monster", 5000, true)] }),
    ];
    const t = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []).ticket;
    expect(t.soloServicios).toEqual({ ventas: 1, ticket: 20000 });
    expect(t.conProductos).toEqual({ ventas: 1, ticket: 30000 });
  });

  it("visitas durante el mes: solo clientes con ficha, sin la ficha genérica «Sin agendar»", () => {
    const ficha = (id: string, name: string) => ({ id, name, created_at: "2026-01-01T12:00:00Z", status: "active", vipTag: null, grupo: "semanal" });
    const payments = [
      pay({ id: "a", total: 100, client_id: "c1", client_name: "Juan" }),
      pay({ id: "b", total: 100, client_id: "c1", client_name: "Juan" }),
      pay({ id: "c", total: 100, client_id: "g", client_name: "Sin agendar" }),
      pay({ id: "d", total: 100, client_id: "g", client_name: "Sin agendar" }),
      pay({ id: "e", total: 100, client_id: null, client_name: "Pedro de la calle" }),
    ];
    const c = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), [ficha("c1", "Juan"), ficha("g", "Sin agendar")]).clientes;
    expect(c.frecuencia.map((r) => [r.label, r.value])).toEqual([["2 visitas", 1]]);
    expect(c.porEstado.reduce((s, r) => s + r.value, 0)).toBe(1);
  });

  it("promo con distinta capitalización cuenta como una sola", () => {
    const payments = [
      pay({ id: "a", promotion_name: "Promo AMIGOS" }),
      pay({ id: "b", promotion_name: "Promo Amigos" }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    expect(d.facturacion.porPromo).toHaveLength(1);
    expect(d.facturacion.porPromo[0].count).toBe(2);
  });

  it("detecta el mejor y el peor día de la semana por promedio de los días con ventas", () => {
    const payments = [
      pay({ id: "a", total: 50000, created_at: "2026-10-05T15:00:00Z" }), // lunes
      pay({ id: "b", total: 10000, created_at: "2026-10-06T15:00:00Z" }), // martes
      pay({ id: "c", total: 10000, created_at: "2026-10-13T15:00:00Z" }), // martes
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    expect(d.facturacion.mejorDia?.label).toBe("Lunes");
    expect(d.facturacion.peorDia?.label).toBe("Martes");
    expect(d.facturacion.porQuincena[0].total).toBe(70000);
    expect(d.facturacion.porQuincena[1].total).toBe(0);
    // un barbero por jornada: cada uno factura el promedio del día
    expect(d.facturacion.porDiaSemana.find((r) => r.label === "Lunes")?.facturaPorBarbero).toBe(50000);
    expect(d.facturacion.porDiaSemana.find((r) => r.label === "Lunes")?.barberosHabitual).toBe(1);
  });

  it("barberos por día: los programados en el panel de horarios, aunque alguno no haya vendido", () => {
    const week = Object.fromEntries(
      ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((k) => [k, { enabled: k !== "sun", start: "11:00", end: "20:00" }]),
    );
    // emp-c no trabaja los lunes en su horario propio
    const sched = { ...week, _employeeSchedules: { "emp-c": { ...week, mon: { enabled: false, start: "11:00", end: "20:00" } } } };
    const lunes = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"];
    const base = lunes.flatMap((d, i) => [
      pay({ id: `a${i}`, employee_id: "emp-a", total: 20000, created_at: `${d}T15:00:00Z` }),
      pay({ id: `b${i}`, employee_id: "emp-b", total: 20000, created_at: `${d}T16:00:00Z` }),
    ]);
    const employees = [{ id: "emp-a" }, { id: "emp-b" }, { id: "emp-c" }, { id: "emp-d" }];
    const d = computeMonthlyDetail("2026-10", detailRaw(base, { schedule: sched, employees }), perfOf(base), []);
    const lun = d.facturacion.porDiaSemana.find((r) => r.label === "Lunes")!;
    // programados el lunes: a, b y d (c no trabaja); d no vendió pero está en el panel → 3
    expect(lun.barberosHabitual).toBe(3);
    // el promedio por profesional usa las jornadas trabajadas: 160.000 ÷ (2 profesionales × 4 lunes)
    expect(Math.round(lun.facturaPorBarbero)).toBe(20000);
  });

  it("un día que el local no abre se marca como apertura puntual y no compite; la franja da ventas por hora abierta", () => {
    const week = Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((k) => [k, { enabled: k !== "sun", start: "11:00", end: "20:00" }]));
    const schedule = { ...week, _specialDates: { "2026-10-04": { enabled: true, start: "11:00", end: "20:00" } } };
    const payments = [
      pay({ id: "dom", created_at: "2026-10-04T15:00:00Z" }), // domingo 12 h
      pay({ id: "l1", created_at: "2026-10-05T15:00:00Z" }), // lunes 12 h
      pay({ id: "l2", created_at: "2026-10-05T15:30:00Z" }),
      pay({ id: "l3", created_at: "2026-10-05T12:00:00Z" }), // lunes 9 h, antes de abrir
      pay({ id: "m1", created_at: "2026-10-06T17:00:00Z" }),
      pay({ id: "m2", created_at: "2026-10-06T18:00:00Z" }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments, { schedule, employees: [{ id: "emp-a" }] }), perfOf(payments), []);
    expect(d.ventas.porDiaSemana.filter((r) => r.excepcional).map((r) => r.label)).toEqual(["Domingo"]);
    expect(d.facturacion.peorDia?.label).not.toBe("Domingo");
    // Mañana: 3 días de 11 a 13 = 6 horas, y 3 ventas dentro del horario.
    expect(d.ventas.porFranja.map((r) => [r.value, r.porHora])).toEqual([[4, 0.5], [2, 2 / 15]]);
  });

  it("el promedio diario cuenta también los días en que se fichó sin ventas, y la franja usa la hora del turno", () => {
    const payments = [pay({ id: "a", appointment_id: "t", created_at: "2026-10-05T23:30:00Z" })];
    const d = computeMonthlyDetail(
      "2026-10",
      detailRaw(payments, { jornadas: ["2026-10-05", "2026-10-06"], appts: [{ id: "t", status: "charged", starts_at: "2026-10-05T14:00:00Z", employee_id: "emp-a" }] }),
      perfOf(payments),
      [],
    );
    expect(d.ventas.diasTrabajados).toBe(2);
    expect(d.ventas.promedioPorDia).toBe(0.5);
    expect(d.ventas.porFranja[0].label).toContain("Mañana");
  });

  it("ventas con turno vs orden de llegada, anuladas y combos", () => {
    const payments = [
      pay({ id: "a", appointment_id: "t1", items: [{ name: "Corte", qty: 1, amount: 20000 }] }),
      pay({ id: "b", items: [{ name: "Corte", qty: 1, amount: 15000 }, { name: "Barba", qty: 1, amount: 5000 }] }),
      pay({ id: "c", status: "anulado", total: 9000 }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    expect(d.ventas.total).toBe(2);
    expect(d.ventas.conTurno).toBe(1);
    expect(d.ventas.sinTurno).toBe(1);
    expect([d.ventas.conCombo, d.ventas.variosServicios]).toEqual([0, 1]);
    // un servicio armado como combo ("Corte + Barba") se cuenta aparte
    const combo = [pay({ id: "d", items: [{ name: "Corte + Barba", qty: 1, amount: 24000 }] })];
    expect(computeMonthlyDetail("2026-10", detailRaw(combo), perfOf(combo), []).ventas.conCombo).toBe(1);
    expect(d.ventas.anuladas).toEqual({ count: 1, monto: 9000 });
  });

  it("ticket: promedio, mediana y comparación de un servicio vs combo", () => {
    const payments = [
      pay({ id: "a", total: 10000, items: [{ name: "Corte", qty: 1, amount: 10000 }] }),
      pay({ id: "b", total: 20000, items: [{ name: "Corte", qty: 1, amount: 20000 }] }),
      pay({ id: "c", total: 60000, items: [{ name: "Corte", qty: 1, amount: 30000 }, { name: "Barba", qty: 1, amount: 30000 }] }),
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), []);
    expect(d.ticket.promedio).toBe(30000);
    expect(d.ticket.mediana).toBe(20000);
    expect(d.ticket.combo).toEqual({ ventas: 1, ticket: 60000 });
    expect(d.ticket.unServicio.ventas).toBe(2);
  });

  it("clientes: nuevos del mes, VIP y turnos cancelados/no asistieron", () => {
    const payments = [
      pay({ id: "a", client_id: "c1", client_name: "Nuevo" }),
      pay({ id: "b", client_id: "c2", client_name: "Habitual" }),
      pay({ id: "c", client_id: "c2", client_name: "Habitual" }),
    ];
    const clients = [
      { id: "c1", name: "Nuevo", created_at: "2026-10-03T12:00:00Z", status: "nuevo", vipTag: null },
      { id: "c2", name: "Habitual", created_at: "2026-08-01T12:00:00Z", status: "vip", vipTag: "vip" },
    ];
    const appts = [
      { id: "1", status: "charged", starts_at: "2026-10-05T15:00:00Z", employee_id: "emp-a" },
      { id: "2", status: "cancelled", starts_at: "2026-10-05T16:00:00Z", employee_id: "emp-a" },
      { id: "3", status: "no_show", starts_at: "2026-10-05T17:00:00Z", employee_id: "emp-a" },
      { id: "4", status: "blocked", starts_at: "2026-10-05T18:00:00Z", employee_id: "emp-a" },
    ];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments, { appts }), perfOf(payments), clients);
    expect(d.clientes.atendidos).toBe(2);
    expect(d.clientes.nuevos).toBe(1);
    expect(d.clientes.recurrentes).toBe(1);
    expect(d.clientes.vip).toBe(1);
    expect(d.clientes.turnos.agendados).toBe(3); // el bloqueo no es un turno
    expect(d.clientes.turnos.cancelados).toBe(1);
    expect(d.clientes.turnos.noAsistieron).toBe(1);
  });

  it("clientes: nuevo es quien vino por primera vez este mes, aunque su ficha sea anterior; y al revés", () => {
    const payments = [pay({ id: "a", client_id: "c1", client_name: "Reservó antes" }), pay({ id: "b", client_id: "c2", client_name: "Ya venía" })];
    const ficha = (id: string, name: string, created_at: string, firstVisitAt: string) => ({ id, name, created_at, firstVisitAt, status: "activo", vipTag: null });
    const c = computeMonthlyDetail("2026-10", detailRaw(payments), perfOf(payments), [
      ficha("c1", "Reservó antes", "2026-09-28T12:00:00Z", "2026-10-05T15:00:00Z"),
      ficha("c2", "Ya venía", "2026-10-05T12:00:00Z", "2026-08-05T15:00:00Z"),
    ]).clientes;
    expect([c.nuevos, c.recurrentes, c.sinFicha]).toEqual([1, 1, 0]);
  });

  it("turnos: los cancelados y sus porcentajes salen de los que ya pasaron; los futuros van aparte", () => {
    vi.useFakeTimers({ now: new Date("2026-10-15T18:00:00Z") });
    const t = (id: string, status: string, starts_at: string) => ({ id, status, starts_at, employee_id: "emp-a" });
    const appts = [
      t("1", "charged", "2026-10-05T15:00:00Z"), t("2", "charged", "2026-10-05T16:00:00Z"),
      t("3", "cancelled", "2026-10-06T15:00:00Z"), t("4", "pending", "2026-10-07T15:00:00Z"),
      t("5", "pending", "2026-10-15T17:00:00Z"), // hoy, recién pasado: todavía se puede cobrar
      t("6", "confirmed", "2026-10-20T15:00:00Z"), t("7", "cancelled", "2026-10-21T15:00:00Z"),
    ];
    const tn = computeMonthlyDetail("2026-10", detailRaw([], { appts }), perfOf([]), []).clientes.turnos;
    vi.useRealTimers();
    expect(tn).toEqual({ agendados: 7, cobrados: 2, cancelados: 1, noAsistieron: 0, sinCerrar: 1, proximos: 3, tasaCancelacion: 25, tasaNoAsistencia: 0 });
  });

  it("gastos: por tipo, origen y los más grandes", () => {
    const expenses = [
      { id: "e1", name: "Alquiler", amount: 500000, type: "fijo", category: null, date: "2026-10-01", funds_source: "otros", payment_method: "transferencia" },
      { id: "e2", name: "Insumos", amount: 30000, type: "variable", category: "Insumos", date: "2026-10-10", funds_source: "caja", payment_method: "efectivo" },
    ];
    const payments = [pay({ id: "a", total: 100000 })];
    const d = computeMonthlyDetail("2026-10", detailRaw(payments, { expenses }), perfOf(payments), []);
    expect(d.gastos.total).toBe(530000);
    expect(d.gastos.porTipo[0].label).toBe("Fijo");
    expect(d.gastos.porOrigen.find((r) => r.label === "No descontado de caja")?.value).toBe(500000);
    expect(d.gastos.mayores[0].name).toBe("Alquiler");
    expect(d.gastos.porCategoria).toHaveLength(1);
  });

  it("las partes redondeadas suman el total, sin $1 de diferencia", () => {
    expect(redondearPartes([10.5, 20.5, 30.4], 61.4)).toEqual([11, 20, 30]);
    expect(redondearPartes([10.4, 20.4, 30.4], 61.2).reduce((a, b) => a + b)).toBe(61);
    expect(redondearPartes([100, -40.5], 59.5).reduce((a, b) => a + b)).toBe(60);
    // Si no son todas las partes del total, no se fuerzan.
    expect(redondearPartes([10.4, 20.6], 500)).toEqual([10, 21]);
  });

  it("gastos con el mismo nombre se suman; si son de distinto tipo, no se dice uno solo", () => {
    const e = (id: string, name: string, amount: number, type: string) => ({ id, name, amount, type, category: null, date: "2026-10-05", funds_source: "caja", payment_method: "efectivo" });
    const r = gastosPorNombre([e("1", "Alquiler", 400, "fijo"), e("2", "Edesur", 300, "fijo"), e("3", " edesur", 200, "variable"), e("4", "toallas", 90, "variable")]);
    expect(r.map((g) => [g.name, g.amount, g.cantidad, g.type])).toEqual([["Edesur", 500, 2, ""], ["Alquiler", 400, 1, "Fijo"], ["Toallas", 90, 1, "Variable"]]);
  });
});
