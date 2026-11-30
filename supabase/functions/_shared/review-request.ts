// Pedido de reseña por correo: un enlace personal por turno cobrado. La base decide a quién
// corresponde (review_requests_due / review_request_create); acá solo se arma y se envía.
import { clipprSender, CLIPPR_FROM_EMAIL } from "./email-templates.ts";

const APP_ORIGIN = "https://myclippr.com";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

export type PedidoResena = {
  businessName: string;
  logoUrl: string | null;
  branding: Record<string, any>;
  clientName: string;
  professionalName: string;
  serviceName: string | null;
  startsAt: string;
  token: string;
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const color = (v: unknown, fb: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fb);
const claro = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

export const enlaceResena = (token: string) => `${APP_ORIGIN}/opinar?t=${encodeURIComponent(token)}`;

export function correoResena(p: PedidoResena): { subject: string; html: string } {
  const oscuro = p.branding?.theme !== "light";
  const principal = color(p.branding?.colors?.primary, "#7c3aed");
  const letraBoton = claro(principal) ? "#0b0818" : "#ffffff";
  const fondo = oscuro ? "#0b0914" : "#f1f3f7";
  const tarjeta = oscuro ? "#16141f" : "#ffffff";
  const texto = oscuro ? "#f4f4f6" : "#0f172a";
  const suave = oscuro ? "#a8a8b3" : "#64748b";
  const nombre = (p.clientName ?? "").trim().split(/\s+/)[0] || "";
  const fecha = new Date(p.startsAt).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
  const enlace = enlaceResena(p.token);
  const subject = `¿Cómo te fue con ${p.professionalName}?`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:${fondo};font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fondo};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:${tarjeta};border-radius:20px;padding:28px 22px;text-align:center">
<tr><td>
${p.logoUrl ? `<img src="${esc(p.logoUrl)}" width="72" height="72" alt="" style="border-radius:18px;object-fit:cover">` : ""}
<div style="margin-top:10px;color:${suave};font-size:14px;font-weight:600">${esc(p.businessName)}</div>
<h1 style="margin:16px 0 6px;color:${texto};font-size:22px;line-height:1.25">¿Cómo te fue con ${esc(p.professionalName)}?</h1>
<p style="margin:0;color:${suave};font-size:15px;line-height:1.5">${nombre ? `${esc(nombre)}, contanos` : "Contanos"} cómo estuvo tu turno${p.serviceName ? ` de ${esc(p.serviceName)}` : ""} del ${esc(fecha)}.</p>
<div style="margin:18px 0;font-size:30px;letter-spacing:4px;color:#F5B301">★★★★★</div>
<a href="${esc(enlace)}" style="display:block;background:${principal};color:${letraBoton};text-decoration:none;font-weight:700;font-size:16px;border-radius:999px;padding:15px 20px">Dejar mi opinión</a>
<p style="margin:16px 0 0;color:${suave};font-size:12px;line-height:1.5">Es un enlace personal, sirve para una sola opinión y vence en 30 días.</p>
</td></tr></table>
</td></tr></table></body></html>`;
  return { subject, html };
}

export async function enviarPedidosDeResena(opciones: {
  rpc: Rpc;
  resendKey: string;
  enviar?: typeof fetch;
  pausa?: (ms: number) => Promise<void>;
}) {
  const { rpc, resendKey } = opciones;
  const enviar = opciones.enviar ?? fetch;
  const pausa = opciones.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const resultado = { pendientes: 0, enviados: 0, fallidos: 0 };

  const { data: due, error } = await rpc("review_requests_due", { p_limit: 20 });
  if (error) throw new Error(error.message);
  const lista = (due ?? []) as Array<Record<string, any>>;
  resultado.pendientes = lista.length;

  for (const t of lista) {
    // Crea el enlace: si ya existía o el cliente ya opinó, no devuelve nada.
    const { data: creado, error: errorCrear } = await rpc("review_request_create", { p_appointment_id: t.appointment_id });
    const p = (Array.isArray(creado) ? creado[0] : null) as Record<string, any> | null;
    if (errorCrear || !p) {
      if (errorCrear) resultado.fallidos++;
      continue;
    }
    const correo = correoResena({
      businessName: t.business_name,
      logoUrl: t.logo_url,
      branding: t.branding ?? {},
      clientName: p.client_name,
      professionalName: p.professional_name,
      serviceName: p.service_name,
      startsAt: p.starts_at,
      token: p.token,
    });
    let reintentar = true;
    try {
      const res = await enviar("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: clipprSender(t.business_name),
          to: [p.email],
          reply_to: [t.business_email || CLIPPR_FROM_EMAIL],
          subject: correo.subject,
          html: correo.html,
        }),
      });
      if (res.ok) {
        await rpc("review_request_sent", { p_token: p.token });
        resultado.enviados++;
      } else {
        // Un correo mal escrito (4xx) no se reintenta; los cortes y límites, sí.
        reintentar = res.status === 429 || res.status >= 500 || res.status === 401 || res.status === 403;
        throw new Error(`Resend ${res.status}`);
      }
    } catch (e) {
      resultado.fallidos++;
      console.error("pedido de reseña", t.appointment_id, (e as Error).message);
      if (reintentar) await rpc("review_request_release", { p_token: p.token });
    }
    // Límite de envíos por segundo.
    await pausa(600);
  }
  return resultado;
}
