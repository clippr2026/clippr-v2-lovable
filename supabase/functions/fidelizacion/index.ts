// ───────────────────────────────────────────────────────────────────────────
// Edge Function: fidelizacion  (pública, --no-verify-jwt)
//
// · { accion: "codigo", slug, email }: manda el código para ver la tarjeta desde el QR.
//   Siempre responde lo mismo, exista o no una ficha con ese correo.
// · { accion: "enviar" }: manda los correos de tarjeta pendientes. Es idempotente (cada
//   correo se reclama en la base), así que Caja la llama al terminar un cobro para que
//   el correo salga enseguida; si no, sale en la próxima corrida de send-reminders.
// ───────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.2";
import { corsHeaders } from "../_shared/cors.ts";
import { enviarCodigo, enviarCorreosTarjeta } from "../_shared/fidelizacion.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) return json({ error: "Correo no configurado" }, 503);
  const rpc = (fn: string, args?: Record<string, unknown>) => supabase.rpc(fn, args);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Pedido inválido" }, 400);
  }

  try {
    if (body.accion === "codigo") {
      const slug = String(body.slug ?? "").slice(0, 80);
      const email = String(body.email ?? "").trim().toLowerCase().slice(0, 160);
      if (!slug || !email) return json({ error: "Faltan datos" }, 400);
      await enviarCodigo({ rpc, resendKey, slug, email });
      return json({ ok: true });
    }
    if (body.accion === "enviar") {
      const r = await enviarCorreosTarjeta({ rpc, resendKey });
      return json({ ok: true, ...r });
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    console.error("fidelizacion", body.accion, (e as Error).message);
    return json({ error: "No se pudo completar" }, 500);
  }
});
