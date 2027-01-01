import { describe, expect, it } from "vitest";
import {
  avisoCancelar,
  costoTarjeta,
  descripcionRecompensa,
  descuentoEnCaja,
  etiquetaCorta,
  nombreRecompensa,
  problemaRecompensas,
  proximaRecompensa,
  textoMovimiento,
  textoProgreso,
  vistaTarjeta,
  type RecompensaConfig,
} from "./fidelizacion";
import { correoTarjeta, enviarCorreosTarjeta, type CorreoTarjeta } from "../../supabase/functions/_shared/fidelizacion";

const auro: RecompensaConfig[] = [
  { visita: 5, tipo: "porcentaje", valor: 50, descripcion: "" },
  { visita: 10, tipo: "servicio", valor: null, descripcion: "" },
];

const correo: CorreoTarjeta = {
  id: "c1",
  tipo: "sello",
  email: "ana@example.com",
  cliente: "Ana",
  token: "tok-1",
  negocio: { nombre: "Auro Stylo", slug: "auro-stylo", logo: null, branding: {} },
  business_email: null,
  programa: {
    visitas: 10,
    recompensa: "Servicio gratis",
    recompensas: [
      { visita: 5, tipo: "porcentaje", valor: 50, descripcion: "50% de descuento" },
      { visita: 10, tipo: "servicio", valor: null, descripcion: "Servicio gratis" },
    ],
    diseno: { lema: "Tu fidelidad tiene premio" },
  },
  estado: { sellos: 3, disponibles: [], usadas: [], total_sellos: 3 },
  valido: true,
};

describe("fidelización con recompensas intermedias", () => {
  it("costo de la tarjeta de Auro (5.ª al 50%, 10.ª gratis, corte de $23.000)", () => {
    expect(costoTarjeta(10, auro, 23000)).toMatchObject({ deLista: 230000, valor: 34500, facturado: 195500, descuento: 15 });
    expect(costoTarjeta(10, [{ visita: 10, tipo: "servicio", valor: null, descripcion: "" }], 23000).descuento).toBe(10);
    const c = costoTarjeta(10, [{ visita: 6, tipo: "porcentaje", valor: 50, descripcion: "" }, auro[1]], 22000);
    expect(c.lineas.map((l) => [l.visita, l.texto, l.monto])).toEqual([[6, "50% de descuento", 11000], [10, "Gratis", 22000]]);
    expect([c.facturado, c.valor, c.descuento]).toEqual([187000, 33000, 15]);
  });
  it("al cancelar la tarjeta avisa las recompensas sin usar", () => {
    expect(avisoCancelar({ disponibles: [] })).not.toContain("sin usar");
    expect(avisoCancelar({ disponibles: [{ id: "1", descripcion: "50% de descuento", ganada_at: "", tipo: "porcentaje", valor: 50, posicion: 6, final: false }] })).toContain("Tiene sin usar: 50% de descuento.");
  });
  it("el nombre sale solo de lo elegido; el beneficio personalizado se escribe", () => {
    const r = { valor: null, descripcion: "viejo" };
    expect(nombreRecompensa({ ...r, tipo: "porcentaje", valor: 40 })).toBe("40% de descuento");
    expect(nombreRecompensa({ ...r, tipo: "servicio" }, "Corte")).toBe("Corte gratis");
    expect(nombreRecompensa({ ...r, tipo: "servicio" })).toBe("Servicio gratis");
    expect(nombreRecompensa({ ...r, tipo: "otro" }, "Corte")).toBe("viejo");
  });

  it("la recompensa de la visita k se habilita con k-1 sellos", () => {
    expect(proximaRecompensa(2, 10, auro)).toMatchObject({ faltan: 2, final: false });
    expect(proximaRecompensa(4, 10, auro)).toMatchObject({ faltan: 5, final: true });
    expect(textoProgreso(2, 10, auro, [])).toBe("Faltan 2 visitas para: 50% de descuento.");
    expect(textoProgreso(8, 10, auro, [], "cliente")).toBe("Te falta 1 visita para: Servicio gratis.");
    expect(textoProgreso(4, 10, auro, [{ descripcion: "50% de descuento" }], "cliente")).toBe("¡Ya podés usar: 50% de descuento!");
  });

  it("con la final recién habilitada se ve la tarjeta completa", () => {
    expect(vistaTarjeta(0, 10, [{ posicion: 10, final: true }], [])).toEqual({ marcados: 9, listas: [10], usadas: [] });
    expect(vistaTarjeta(4, 10, [{ posicion: 5, final: false }], [])).toEqual({ marcados: 4, listas: [5], usadas: [] });
    expect(vistaTarjeta(6, 10, [], [5])).toEqual({ marcados: 6, listas: [], usadas: [5] });
  });

  it("validación de la configuración", () => {
    expect(problemaRecompensas(10, auro)).toBeNull();
    expect(problemaRecompensas(10, [auro[0]])).toBe("Falta la recompensa final.");
    expect(problemaRecompensas(10, [...auro, { visita: 5, tipo: "monto", valor: 1000, descripcion: "" }])).toBe("Hay dos recompensas en la visita 5.");
    expect(problemaRecompensas(10, [{ visita: 10, tipo: "otro", valor: null, descripcion: " " }])).toBe("Describí el beneficio personalizado.");
  });

  it("textos, etiquetas y descuento en Caja", () => {
    expect(descripcionRecompensa(auro[0])).toBe("50% de descuento");
    expect(etiquetaCorta(auro[0])).toBe("50%");
    expect(etiquetaCorta(auro[1])).toBe("GRATIS");
    expect(descuentoEnCaja({ tipo: "porcentaje", valor: 50 }, 23000)).toBe(11500);
    expect(descuentoEnCaja({ tipo: "monto", valor: 30000 }, 23000)).toBe(23000);
    expect(descuentoEnCaja({ tipo: "servicio", valor: null }, 23000)).toBe(23000);
    expect(descuentoEnCaja({ tipo: "producto", valor: null }, 23000)).toBeNull();
    expect(descuentoEnCaja({ tipo: "servicio", valor: null }, 0)).toBeNull();
    expect(textoMovimiento({ tipo: "activada", fecha: "", detalle: "qr" })).toBe("Se inscribió con el QR");
  });

  it("el correo marca cada recompensa en su visita y los dos botones", () => {
    const { subject, html } = correoTarjeta(correo);
    expect(subject).toBe("¡Sumaste un sello!");
    expect(html).toContain("3/10");
    expect(html).toContain("Tu fidelidad tiene premio");
    expect(html).toContain("5.ª visita: 50% de descuento");
    expect(html).toContain("Te falta 1 visita para: 50% de descuento.");
    expect(html).toContain("GRATIS");
    expect(html).toContain("https://myclippr.com/tarjeta/tok-1");
    expect(html).toContain("https://myclippr.com/reservar/auro-stylo");
    expect(html.match(/&#10003;/g)?.length).toBe(3);
  });

  it("recompensa final habilitada: tarjeta completa y aviso", () => {
    const { subject, html } = correoTarjeta({
      ...correo,
      tipo: "recompensa",
      estado: { sellos: 0, disponibles: [{ descripcion: "Servicio gratis", posicion: 10, final: true }], usadas: [], total_sellos: 9 },
    });
    expect(subject).toBe("¡Tenés una recompensa!");
    expect(html).toContain("9/10");
    expect(html).toContain("¡Ya podés usar: Servicio gratis!");
  });

  it("el envío marca enviados, descarta los que ya no corresponden y libera los que fallan", async () => {
    const llamadas: Array<[string, unknown]> = [];
    let envio = 0;
    const r = await enviarCorreosTarjeta({
      rpc: async (fn, args) => {
        llamadas.push([fn, args]);
        return { data: fn === "fidelizacion_correos_pendientes" ? [correo, { ...correo, id: "c2", valido: false }, { ...correo, id: "c3" }] : null, error: null };
      },
      resendKey: "clave",
      enviar: (async () => new Response("{}", { status: ++envio === 1 ? 200 : 503 })) as typeof fetch,
      pausa: async () => undefined,
    });
    expect(r).toEqual({ pendientes: 3, enviados: 1, fallidos: 1, salteados: 1 });
    expect(llamadas.filter(([f]) => f === "fidelizacion_correo_listo").map(([, a]) => a)).toEqual([
      { p_id: "c1", p_enviado: true },
      { p_id: "c2", p_enviado: true },
      { p_id: "c3", p_enviado: false },
    ]);
  });
});
