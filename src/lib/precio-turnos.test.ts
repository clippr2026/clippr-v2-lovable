import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { precioDelTurno } from "./precio-turnos";

describe("Precio de un turno al cobrarlo", () => {
  it("si el catálogo no cambió, cobra igual que hoy", () => {
    expect(precioDelTurno({ service_price: 23000 }, { price: 23000, cashPrice: 21000 })).toEqual({ price: 23000, cashPrice: 21000 });
  });
  it("«Solo a los nuevos turnos»: respeta el precio guardado y su precio en efectivo", () => {
    expect(precioDelTurno({ service_price: 23000, service_cash_price: 21000 }, { price: 25000, cashPrice: 23000 })).toEqual({ price: 23000, cashPrice: 21000 });
  });
  it("turno viejo sin efectivo guardado: misma proporción que el efectivo actual", () => {
    expect(precioDelTurno({ service_price: 20000 }, { price: 25000, cashPrice: 22500 })).toEqual({ price: 20000, cashPrice: 18000 });
  });
  it("sin precio guardado, no cambia nada", () => {
    expect(precioDelTurno({ service_price: 0 }, { price: 25000, cashPrice: null })).toBeNull();
    expect(precioDelTurno(null, { price: 25000, cashPrice: null })).toBeNull();
  });
});
