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

  it("acciones solo con datos que las respalden", () => {
    expect(diaMasFlojo(ocupacion)).toEqual({ nombre: "martes", atendida: 43 });
    expect(accionesRecomendadas({ ocupacion, score, sinDisponibilidad: 3, porPrecio: 0 })).toHaveLength(3);
    expect(accionesRecomendadas({ ocupacion: null, score: null, sinDisponibilidad: 0, porPrecio: 0 })).toEqual([]);
  });
});
