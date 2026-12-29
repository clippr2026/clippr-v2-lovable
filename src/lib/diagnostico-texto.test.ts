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
  ventas: ventas(600, { turno: 500 }),
  resultado: plata(40),
  margenRepresentativo: true,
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

  it("en el mes de apertura no juzga la rentabilidad con gastos de un mes entero", () => {
    const apertura = { ...sana, ocupacion: ocupacion(45), resultado: plata(14.1) };
    const claves = (margenRepresentativo: boolean) => accionesRecomendadas({ ...apertura, margenRepresentativo }).map((a) => a.clave);
    expect(claves(false)).toEqual(["capacidad"]);
    expect(claves(true)).toEqual(["rentabilidad", "capacidad"]);
  });

  it("si faltan cobros no habla de plata ni de lugar libre", () => {
    const sinCobrar = { ...ocupacion(20), agendada: 75 } as any;
    const claves = accionesRecomendadas({ ...sana, ocupacion: sinCobrar, resultado: plata(-30) }).map((a) => a.clave);
    expect(claves).toEqual([]);
  });

  it("no culpa a los gastos si el mes anterior no se cargaron", () => {
    const anterior = { facturacion: 10_000_000, ganancia: 5_900_000, gastos: 100_000, comisiones: 4_000_000 };
    const actual = { facturacion: 10_000_000, ganancia: 3_500_000, gastos: 2_500_000, comisiones: 4_000_000 };
    expect(accionesRecomendadas({ ...sana, comparacion: { actual, anterior } })).toEqual([]);
  });

  it("con pocos clientes evaluados no pasa de prioridad media", () => {
    const prioridad = (elegibles: number, volvieron: number) => accionesRecomendadas({ ...sana, nuevos: { elegibles, volvieron } })[0]?.prioridad;
    expect([prioridad(19, 7), prioridad(20, 7), prioridad(60, 20)]).toEqual([undefined, "media", "alta"]);
  });

  it("sugiere reservar solo si el local usa turnos y muchos llegan sin reservar, sin importar el ticket", () => {
    const hay = (turno: number, difTicket = 1) => accionesRecomendadas({ ...sana, ventas: ventas(600, { turno, difTicket }) }).some((a) => a.clave === "reserva");
    expect([hay(410), hay(560, 2), hay(60), hay(0)]).toEqual([true, false, false, false]);
  });

  it("20.000 barberías inventadas: nada roto, nada sin respaldo y nada contradictorio", () => {
    // Azar repetible: si algo falla, falla siempre igual.
    let s = 7;
    const azar = (max: number) => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max + 1));
    };
    const uno = <T,>(...o: T[]) => o[azar(o.length - 1)];
    const vistas = new Set<string>();
    for (let i = 0; i < 20_000; i += 1) {
      const res = (): any => {
        const facturacion = uno(0, 1, azar(500_000), azar(40_000_000));
        const gastos = uno(0, azar(20_000_000)), comisiones = uno(0, azar(facturacion));
        return { facturacion, gastos, comisiones, ganancia: facturacion - gastos - comisiones };
      };
      const total = uno(0, azar(40), azar(2_000)), turno = azar(total);
      const elegibles = uno(0, azar(30), azar(800));
      const pctOcupado = azar(100);
      const d: DatosRecomendacion = {
        ocupacion: uno(null, { ...ocupacion(pctOcupado, { dias: azar(27), disponible: uno(0, 480, azar(200_000)), porDia: [0, 1, 2, 3, 4, 5, 6].filter(() => azar(1)).map((x) => [x, azar(100)]) }), agendada: azar(100) } as any),
        diasHabituales: uno([], [1, 2, 3, 4, 5, 6], [3]),
        nuevos: uno(null, { elegibles, volvieron: azar(elegibles) }),
        ventas: uno(null, { total, conProducto: azar(total), conTurno: { ventas: turno, ticket: azar(50_000) }, sinTurno: { ventas: total - turno, ticket: azar(50_000) } }),
        resultado: uno(null, res()),
        margenRepresentativo: uno(true, false),
        comparacion: uno(null, { actual: res(), anterior: res() }),
        hayStock: uno(true, false),
        sinDisponibilidad: azar(20),
        porPrecio: azar(20),
        rechazosPorHora: uno(undefined, [], [{ nombre: "18 a 19 h", n: azar(20) }]),
      };
      const r = accionesRecomendadas(d);
      const claves = r.map((a) => a.clave);
      const exigir = (ok: boolean) => {
        if (!ok) throw new Error(JSON.stringify({ d, r }));
      };
      claves.forEach((c) => vistas.add(c));
      exigir(r.length <= UMBRALES.maximo && new Set(claves).size === claves.length);
      for (const a of r) {
        const t = `${a.titulo} ${a.texto} ${a.corto}`;
        exigir(!/NaN|Infinity|undefined|null|--|\$-/.test(t));
        if (["capacidad", "productos", "reserva", "clientes"].includes(a.clave)) for (const m of t.matchAll(/([\d.]+)(,\d)?%/g)) exigir(Number(m[1]) <= 100);
      }
      exigir(!(claves.includes("lugar") && claves.includes("capacidad")));
      exigir(!(claves.includes("rentabilidad") && claves.includes("margen")));
      exigir((d.ocupacion?.diasTrabajados ?? 0) >= UMBRALES.diasMinimos || claves.every((c) => c === "clientes"));
    }
    expect([...vistas].sort()).toEqual(["capacidad", "clientes", "lugar", "margen", "precios", "productos", "rentabilidad", "reserva"]);
  });

  it("un día abierto de forma puntual no se compara", () => {
    expect(diaMasFlojo(todo.ocupacion, todo.diasHabituales)).toEqual({ nombre: "martes", atendida: 43 });
  });
});
