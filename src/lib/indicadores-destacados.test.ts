import { describe, expect, it } from "vitest";
import { destacadosDelMes } from "./indicadores-destacados";
import type { MonthlyDetail } from "./monthly-detail";

const fila = (label: string, value: number) => ({ label, value });
const detalle = (over: { vendidos?: object[]; ingresos?: object[]; productos?: object[]; cliente?: object } = {}) =>
  ({
    ventas: { porServicio: over.vendidos ?? [fila("Corte", 40), fila("Color", 5)], porProducto: over.productos ?? [] },
    facturacion: {
      porServicio: over.ingresos ?? [fila("Corte", 900_000), fila("Color", 400_000)],
      porDiaSemana: [],
      porProfesional: [fila("Ana", 500), fila("Beto", 300)],
      total: 1000,
      ventasProductos: 21,
    },
    clientes: { topClientes: [over.cliente ?? { id: "c1", name: "Juan", visitas: 2, gasto: 100 }], nuevos: 3 },
  }) as unknown as MonthlyDetail;

describe("Indicadores destacados", () => {
  it("une los servicios cuando el más vendido es el que más ingresos deja, y los separa si no", () => {
    expect(destacadosDelMes(detalle()).servicios).toMatchObject([{ label: "Servicio más vendido y con mayores ingresos", valor: "Corte", detalle: "40 ventas · $900.000 cobrados" }]);
    expect(destacadosDelMes(detalle({ ingresos: [fila("Color", 2_000_000), fila("Corte", 900_000)] })).servicios.map((s) => s.valor)).toEqual(["Corte", "Color"]);
    expect(destacadosDelMes(detalle({ vendidos: [], ingresos: [] })).servicios.map((s) => s.valor)).toEqual(["—", "—"]);
  });

  it("producto más vendido por unidades y, si empatan, por ingresos; el cliente sin ficha no tiene acceso", () => {
    const r = destacadosDelMes(detalle({ productos: [fila("Cera", 2), fila("Agua", 7), fila("Café", 7)], cliente: { id: null, name: "Sin ficha", visitas: 1, gasto: 5 } }));
    expect(r.productos[0]).toMatchObject({ label: "Producto más vendido", valor: "Agua", detalle: "7 unidades" });
    expect(r.clientes[0].clientId).toBeUndefined();
    expect(destacadosDelMes(detalle()).clientes[0].clientId).toBe("c1");
    expect(destacadosDelMes(detalle()).productos[0].valor).toBe("—");
  });
});
