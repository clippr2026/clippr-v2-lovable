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

  it("acciones solo con datos que las respalden", () => {
    expect(accionesRecomendadas({ ocupacion, score, sinDisponibilidad: 3, porPrecio: 0 }).map((a) => a.clave)).toEqual(["ocupacion", "clientes", "lugar"]);
    expect(accionesRecomendadas({ ocupacion: null, score: null, sinDisponibilidad: 0, porPrecio: 0 })).toEqual([]);
  });
});
