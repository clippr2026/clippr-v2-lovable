import { describe, expect, it } from "vitest";
import { accionesRecomendadas, diaMasFlojo, UMBRALES, type Accion, type DatosRecomendacion } from "./diagnostico";

type Clave = Accion["clave"];

/** Ocupación de un mes: `pct` atendida, con los días trabajados y lo que rinde cada día de la semana. */
const ocupacion = (pct: number, { dias = 26, disponible = 60_000, porDia = [[2, pct], [4, pct]] as Array<[number, number]> } = {}) =>
  ({
    atendida: pct,
    disponible,
    minutosAtendidos: (disponible * pct) / 100,
    diasTrabajados: dias,
    diasPorSemana: Array.from({ length: 7 }, () => Math.floor(dias / 6)),
    porDia: porDia.map(([dow, atendida]) => ({ dow, atendida, agendada: atendida })),
  }) as any;

const ventas = (total: number, { conProducto = Math.round(total * 0.3), turno = total / 2, difTicket = 1 } = {}) => ({
  total,
  conProducto,
  conTurno: { ventas: turno, ticket: 24_000 * difTicket },
  sinTurno: { ventas: total - turno, ticket: 24_000 },
});

const plata = (margen: number) => ({ facturacion: 10_000_000, ganancia: 100_000 * margen, gastos: 3_000_000, comisiones: 4_000_000 });

/** Una barbería sana: cada escenario cambia solo lo que la distingue. */
const sana: DatosRecomendacion = {
  ocupacion: ocupacion(78),
  nuevos: { elegibles: 100, volvieron: 75 },
  ventas: ventas(600),
  resultado: plata(40),
  hayStock: true,
  sinDisponibilidad: 0,
  porPrecio: 0,
};

const ESCENARIOS: Array<{ nombre: string; datos: Partial<DatosRecomendacion>; esperadas: Clave[]; prohibidas: Clave[] }> = [
  {
    nombre: "barbería nueva (cinco días)",
    datos: { ocupacion: ocupacion(20, { dias: 5 }), nuevos: { elegibles: 0, volvieron: 0 }, ventas: ventas(40, { conProducto: 1 }), resultado: plata(-80), porPrecio: 6, sinDisponibilidad: 6 },
    esperadas: [],
    prohibidas: ["capacidad", "rentabilidad", "clientes", "productos", "precios", "lugar", "reserva"],
  },
  {
    nombre: "un solo profesional con agenda a medias",
    datos: { ocupacion: ocupacion(55, { disponible: 9_600 }), nuevos: { elegibles: 12, volvieron: 4 }, ventas: ventas(90) },
    esperadas: ["capacidad"],
    prohibidas: ["lugar", "clientes"],
  },
  {
    nombre: "diez profesionales con poca gente",
    datos: { ocupacion: ocupacion(35, { disponible: 120_000 }), ventas: ventas(900) },
    esperadas: ["capacidad"],
    prohibidas: ["lugar", "productos", "rentabilidad"],
  },
  { nombre: "con pérdidas", datos: { ocupacion: ocupacion(50), resultado: plata(-12) }, esperadas: ["rentabilidad", "capacidad"], prohibidas: ["lugar"] },
  { nombre: "rentable con baja ocupación", datos: { ocupacion: ocupacion(45) }, esperadas: ["capacidad"], prohibidas: ["rentabilidad", "lugar", "precios"] },
  { nombre: "agenda llena", datos: { ocupacion: ocupacion(86), sinDisponibilidad: 14 }, esperadas: ["lugar"], prohibidas: ["capacidad"] },
  { nombre: "no vende productos", datos: { ventas: ventas(600, { conProducto: 0 }), hayStock: false }, esperadas: [], prohibidas: ["productos"] },
  {
    nombre: "solo por orden de llegada",
    datos: { ocupacion: ocupacion(55), ventas: ventas(400, { turno: 0, difTicket: 2 }) },
    esperadas: ["capacidad"],
    prohibidas: ["reserva"],
  },
  { nombre: "no retiene clientes", datos: { nuevos: { elegibles: 200, volvieron: 60 } }, esperadas: ["clientes"], prohibidas: ["capacidad", "lugar", "rentabilidad"] },
  { nombre: "todo saludable", datos: {}, esperadas: [], prohibidas: ["clientes", "capacidad", "lugar", "rentabilidad", "productos", "precios", "reserva"] },
];

describe("recomendaciones: distintos tipos de barbería", () => {
  it.each(ESCENARIOS)("$nombre", ({ datos, esperadas, prohibidas }) => {
    const claves = accionesRecomendadas({ ...sana, ...datos }).map((a) => a.clave);
    for (const c of esperadas) expect(claves).toContain(c);
    for (const c of prohibidas) expect(claves).not.toContain(c);
    expect(claves.length).toBeLessThanOrEqual(UMBRALES.maximo);
    expect(claves.includes("lugar") && claves.includes("capacidad")).toBe(false);
  });
});

describe("recomendaciones: reglas", () => {
  const todo: DatosRecomendacion = {
    ...sana,
    ocupacion: ocupacion(52, { porDia: [[0, 5], [2, 43], [4, 58]] }),
    diasHabituales: [1, 2, 3, 4, 5, 6],
    nuevos: { elegibles: 512, volvieron: 257 },
    ventas: ventas(600, { conProducto: 32, difTicket: 1.145 }),
    sinDisponibilidad: 3,
    porPrecio: 3,
  };

  it("ordena por prioridad y muestra los números que la justifican", () => {
    const r = accionesRecomendadas(todo);
    expect(r.map((a) => [a.clave, a.prioridad])).toEqual([["clientes", "alta"], ["capacidad", "media"], ["productos", "oportunidad"], ["reserva", "oportunidad"]]);
    expect(r[0].texto).toContain("De 512 clientes nuevos con 45 días cumplidos, 255 no volvieron");
    expect(r[1].texto).toContain("480 horas sin usar (48% de la capacidad)");
    expect(r[1].texto).toContain("Los martes tenés 43% de ocupación, contra 58% los jueves");
  });

  it("tres rechazos no son un problema", () => {
    const r = accionesRecomendadas(todo);
    expect(r.map((a) => a.clave)).not.toContain("precios");
    expect(r[1].texto).not.toContain("no había lugar");
  });

  it("con margen bajo no propone promociones que lo achiquen; con agenda llena manda a precios", () => {
    const flojo = accionesRecomendadas({ ...todo, resultado: plata(8) });
    expect(flojo.find((a) => a.clave === "capacidad")!.texto).toContain("sin descuentos");
    const lleno = accionesRecomendadas({ ...sana, ocupacion: ocupacion(85), resultado: plata(8) });
    expect(lleno.find((a) => a.clave === "rentabilidad")).toMatchObject({ titulo: "Revisá precios y costos", destino: "precios" });
  });

  it("falta de lugar repetida en un horario aunque sobre capacidad", () => {
    const r = accionesRecomendadas({ ...todo, sinDisponibilidad: 9, rechazosPorHora: [{ nombre: "18 a 19 h", n: 7 }] });
    expect(r.find((a) => a.clave === "capacidad")!.texto).toContain("7 clientes se fueron de 18 a 19 h por falta de lugar");
  });

  it("avisa si cae el margen contra los mismos días y dice qué pesó más", () => {
    const anterior = { facturacion: 12_000_000, ganancia: 5_460_000, gastos: 2_412_000, comisiones: 4_128_000 };
    const con = (actual: typeof anterior) => accionesRecomendadas({ ...sana, comparacion: { actual, anterior } }).find((a) => a.clave === "margen");
    const r = con({ facturacion: 15_000_000, ganancia: 6_180_000, gastos: 3_060_000, comisiones: 5_760_000 });
    expect(r).toMatchObject({ prioridad: "media", corto: "Bajó 4,3 puntos, sobre todo por las comisiones." });
    expect(r!.texto).toContain("del 45,5% al 41,2%");
    expect(r!.texto).toContain("del 34,4% al 38,4% de lo cobrado");
    // Una variación chica no genera aviso.
    expect(con({ facturacion: 15_000_000, ganancia: 6_600_000, gastos: 3_000_000, comisiones: 5_400_000 })).toBeUndefined();
  });

  it("un día abierto de forma puntual no se compara", () => {
    expect(diaMasFlojo(todo.ocupacion, todo.diasHabituales)).toEqual({ nombre: "martes", atendida: 43 });
  });
});
