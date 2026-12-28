import { describe, expect, it } from "vitest";
import { accionesRecomendadas, diaMasFlojo, interpretarSalud } from "./diagnostico";

const ind = (key: string, pts: number | null, evaluable: number) => ({ key, pts, evaluable });
const score = { indicators: [ind("rentabilidad", 45, 45), ind("retencion", 20, 30), ind("ocupacion", 16, 25)] } as any;
const ocupacion = { atendida: 52, porDia: [{ dow: 2, atendida: 43 }, { dow: 6, atendida: 70 }] } as any;

describe("diagnóstico en palabras", () => {
  it("nombra lo fuerte y ordena las oportunidades por lo más flojo", () => {
    expect(interpretarSalud(score)).toBe("Tu negocio está bien en la rentabilidad. La principal oportunidad está en aumentar la ocupación y lograr que más clientes vuelvan.");
    expect(interpretarSalud(null)).toBeNull();
    expect(interpretarSalud({ indicators: [ind("ocupacion", null, 0)] } as any)).toBeNull();
  });

  it("un día abierto de forma puntual no se recomienda", () => {
    const conDomingo = { atendida: 52, porDia: [{ dow: 0, atendida: 10 }, ...ocupacion.porDia] } as any;
    expect(diaMasFlojo(conDomingo, [1, 2, 3, 4, 5, 6])).toEqual({ nombre: "martes", atendida: 43 });
  });

  const completa = { ...ocupacion, disponible: 60_000, minutosAtendidos: 31_200 };
  const ventas = { total: 600, conProducto: 32, conTurno: { ventas: 300, ticket: 27_480 }, sinTurno: { ventas: 300, ticket: 24_000 } };
  const base = { ocupacion: completa, nuevos: { elegibles: 514, volvieron: 258 }, ventas, sinDisponibilidad: 3, porPrecio: 3 };

  it("cruza los datos, ordena por prioridad y no pasa de cinco", () => {
    const r = accionesRecomendadas(base);
    expect(r.map((a) => a.clave)).toEqual(["clientes", "capacidad", "productos", "reserva", "precios"]);
    expect(r[0].texto).toContain("De 514 clientes nuevos con 45 días cumplidos, 256 no volvieron");
    expect(r[1].texto).toContain("480 horas sin usar (48% de la capacidad)");
    expect(r[2].texto).toContain("Solo 32 de 600 ventas incluyeron productos (5,3%)");
    expect(r[3].texto).toContain("14,5% mayor");
    // Todo lo que es lugar libre va junto en una sola recomendación.
    expect(r[1].texto).toContain("Los martes tenés 43% de ocupación, contra 70% los sábados");
    expect(r[1].texto).toContain("3 clientes se fueron porque no había lugar en ese momento");
    expect(r[1].corto).toBe("Tenés un 48% de capacidad sin aprovechar.");
  });

  it("sumar lugar solo con la agenda llena: no se contradice con la capacidad libre", () => {
    const libre = accionesRecomendadas({ ...base, nuevos: null, ventas: null });
    expect(libre.map((a) => a.titulo)).not.toContain("Te está faltando lugar");
    expect(libre.map((a) => a.clave)).toContain("capacidad");
    const llena = accionesRecomendadas({ ...base, ocupacion: { ...completa, atendida: 82 } as any });
    expect(llena.map((a) => a.titulo)).toContain("Te está faltando lugar");
    expect(llena.map((a) => a.clave)).not.toContain("capacidad");
  });

  it("sin evidencia suficiente no recomienda nada", () => {
    expect(accionesRecomendadas({ ocupacion: null, nuevos: { elegibles: 7, volvieron: 1 }, ventas: { ...ventas, total: 10 , conTurno: { ventas: 5, ticket: 9 }, sinTurno: { ventas: 5, ticket: 1 } }, sinDisponibilidad: 1, porPrecio: 1 })).toEqual([]);
  });
});
