import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { sendPush } from "@/lib/push-server";

// Aviso de lluvia al celular. Lo llama la base (clima_alertas_generar_v1) con un
// código de un solo uso; a quién y qué decir sale de la base, no del pedido.
export const Route = createFileRoute("/api/clima-aviso")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let token = "";
        try {
          token = String(((await request.json()) as { token?: string }).token ?? "");
        } catch {
          /* sin cuerpo */
        }
        if (!/^[0-9a-f]{64}$/i.test(token)) return Response.json({ error: "código inválido" }, { status: 400 });
        const supabaseUrl = process.env.VITE_SUPABASE_URL;
        const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (!supabaseUrl || !anonKey || !process.env.VAPID_PRIVATE_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
          return Response.json({ sent: 0, error: "Los avisos todavía no están configurados" }, { status: 503 });
        }
        const db = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } }) as any;
        const { data: a, error } = await db.rpc("clima_aviso_canjear_v1", { p_token: token });
        if (error || !a) return Response.json({ sent: 0, error: "código inválido" }, { status: 400 });

        let sent = 0;
        for (const userId of (a.usuarios ?? []) as string[]) {
          try {
            const r = await sendPush({
              businessId: a.business_id,
              app: "clippr",
              userId,
              payload: {
                title: "🌧️ Se esperan lluvias mañana",
                body: a.sucursal ? `${a.sucursal}\n${a.texto}` : a.texto,
                url: `/agenda?date=${a.fecha}`,
              },
            });
            sent += r.sent;
          } catch (e) {
            console.error("[clima-aviso]", (e as Error).message);
          }
        }
        return Response.json({ sent });
      },
    },
  },
});
