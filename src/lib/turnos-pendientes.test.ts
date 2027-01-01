import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { turnosFueraDelCambio, type TurnoFuturo } from "./turnos-pendientes";

const dia = { enabled: true, start: "10:00", end: "20:00" };
const semana = { mon: dia, tue: dia, wed: dia, thu: dia, fri: dia, sat: dia, sun: { ...dia, enabled: false } } as any;
// 04/01/2027 es lunes.
const turno = (id: string, d: number, h: number, min = 30): TurnoFuturo => {
  const a = new Date(2027, 0, d, h);
  return { id, starts_at: a.toISOString(), ends_at: new Date(a.getTime() + min * 60_000).toISOString(), duration_min: min, client_name: null, service_name: null };
};
const ids = (despues: any, turnos: TurnoFuturo[], esp = {}) => turnosFueraDelCambio(semana, despues, turnos, esp).map((t) => t.id);

describe("turnos fuera del cambio de horario", () => {
  it("avisa los del día que deja de trabajar y los que quedan fuera de hora", () => {
    expect(ids({ ...semana, mon: { ...dia, enabled: false } }, [turno("a", 4, 12), turno("b", 5, 12)])).toEqual(["a"]);
    expect(ids({ ...semana, mon: { ...dia, end: "18:00" } }, [turno("a", 4, 17, 30), turno("b", 4, 17, 90), turno("c", 4, 19)])).toEqual(["b", "c"]);
  });
  it("avisa los que caen en un descanso nuevo", () => {
    expect(ids({ ...semana, mon: { ...dia, breakStart: "13:00", breakEnd: "14:00" } }, [turno("a", 4, 13), turno("b", 4, 14)])).toEqual(["a"]);
  });
  it("no avisa si el horario se amplía, si ya estaba fuera o si ese día tiene horario especial", () => {
    expect(ids({ ...semana, mon: { ...dia, end: "22:00" } }, [turno("a", 4, 12)])).toEqual([]);
    expect(ids({ ...semana, mon: { ...dia, end: "18:00" } }, [turno("a", 4, 21), turno("b", 10, 12)])).toEqual([]);
    expect(ids({ ...semana, mon: { ...dia, enabled: false } }, [turno("a", 4, 12)], { "2027-01-04": {} })).toEqual([]);
  });
});
