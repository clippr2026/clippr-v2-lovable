import { describe, expect, it } from "vitest";
import { correoResena, enviarPedidosDeResena } from "../../supabase/functions/_shared/review-request";

const turno = { appointment_id: "a1", business_name: "Auro Stylo", business_email: null, logo_url: null, branding: {} };
const creado = { token: "t-1", email: "cliente@example.com", client_name: "Ana Perez", professional_name: "Dani", service_name: "Corte", starts_at: "2026-11-30T15:00:00Z" };

function base(estado: number) {
  const llamadas: string[] = [];
  const correos: any[] = [];
  return {
    llamadas,
    correos,
    correr: () =>
      enviarPedidosDeResena({
        rpc: async (fn) => {
          llamadas.push(fn);
          return { data: fn === "review_requests_due" ? [turno] : fn === "review_request_create" ? [creado] : null, error: null };
        },
        resendKey: "clave-de-prueba",
        enviar: (async (_u: string, o: RequestInit) => {
          correos.push(JSON.parse(String(o.body)));
          return new Response("{}", { status: estado });
        }) as typeof fetch,
        pausa: async () => {},
      }),
  };
}

describe("correo para dejar una reseña", () => {
  it("envía el enlace personal al cliente y lo marca como enviado", async () => {
    const b = base(200);
    expect(await b.correr()).toEqual({ pendientes: 1, enviados: 1, fallidos: 0 });
    expect(b.correos[0].to).toEqual(["cliente@example.com"]);
    expect(b.correos[0].html).toContain("https://myclippr.com/opinar?t=t-1");
    expect(b.llamadas).toContain("review_request_sent");
    expect(b.llamadas).not.toContain("review_request_release");
  });

  it("ante un corte lo libera para reintentar; ante un correo inválido, no", async () => {
    const corte = base(503);
    await corte.correr();
    expect(corte.llamadas).toContain("review_request_release");
    const invalido = base(422);
    await invalido.correr();
    expect(invalido.llamadas).not.toContain("review_request_release");
    expect(invalido.llamadas).not.toContain("review_request_sent");
  });

  it("no deja pasar código escrito en los nombres", () => {
    const { html } = correoResena({ businessName: "<b>x</b>", logoUrl: null, branding: {}, clientName: "<script>", professionalName: "Dani", serviceName: null, startsAt: creado.starts_at, token: "t" });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>x</b>");
  });
});
