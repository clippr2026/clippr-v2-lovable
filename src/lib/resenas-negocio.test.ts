import { describe, expect, it } from "vitest";
import { SIN_FILTROS, claveProfesional, filtrarResenas, resumenResenas, visibilidadResenas, type ResenaNegocio } from "./resenas-negocio";

const r = (id: string, extra: Partial<ResenaNegocio> = {}): ResenaNegocio => ({
  id, professional_id: "p1", professional_name: "Dani", client_name: "Ana", rating: 5, comment: null, review_date: "2026-11-20",
  created_at: "2026-11-20T10:00:00Z", status: "published", source: "page", verified: false, service_name: null, branch_id: "b1", ...extra,
});

describe("reseñas del negocio", () => {
  const lista = [
    r("a"),
    r("b", { rating: 2, branch_id: "b2", review_date: "2026-05-01" }),
    r("c", { professional_id: null, professional_name: "Fran", rating: 4 }),
    r("d", { rating: 1, status: "removed" }),
    r("e", { rating: 3, status: "pending" }),
  ];

  it("el puntaje cuenta solo las publicadas, con todas sus estrellas", () => {
    const s = resumenResenas(lista);
    expect(s.cantidad).toBe(3);
    expect(s.promedio).toBeCloseTo(11 / 3);
    expect(s.porEstrella.map((x) => x.cantidad)).toEqual([1, 1, 0, 1, 0]);
    expect(resumenResenas([]).promedio).toBeNull();
  });

  it("filtra por profesional (también quien ya no está), sucursal, período y estrellas", () => {
    const hoy = "2026-11-29";
    expect(filtrarResenas(lista, { ...SIN_FILTROS, profesional: claveProfesional(lista[2]) }, hoy).map((x) => x.id)).toEqual(["c"]);
    expect(filtrarResenas(lista, { ...SIN_FILTROS, sucursal: "b2" }, hoy).map((x) => x.id)).toEqual(["b"]);
    expect(filtrarResenas(lista, { ...SIN_FILTROS, periodo: "30" }, hoy).map((x) => x.id)).not.toContain("b");
    expect(filtrarResenas(lista, { ...SIN_FILTROS, estrellas: 4 }, hoy).map((x) => x.id)).toEqual(["c"]);
  });

  it("separa las respondidas (por el negocio o el profesional) de las que faltan", () => {
    const l = [r("n", { business_reply: "ok" }), r("p", { professional_reply: "ok" }), r("s")];
    const ids = (respuesta: "respondidas" | "sin") => filtrarResenas(l, { ...SIN_FILTROS, respuesta }, "2026-11-29").map((x) => x.id);
    expect(ids("respondidas")).toEqual(["n", "p"]);
    expect(ids("sin")).toEqual(["s"]);
  });

  it("la visibilidad está activa salvo que se haya apagado", () => {
    expect(visibilidadResenas(null)).toEqual({ negocio: true, profesionales: true });
    expect(visibilidadResenas({ _reviews: { show_business: false } })).toEqual({ negocio: false, profesionales: true });
    expect(visibilidadResenas({ _reviews: { show_pros: "false" } })).toEqual({ negocio: true, profesionales: false });
  });
});
