import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { sendPush } from "@/lib/push-server";

// Aviso a los demás propietarios y socios cuando alguien registra un retiro personal.
// POST { movementId }  con  Authorization: Bearer <token de sesión>
// El importe y quién retiró salen de la base (con la sesión de quien llama): no se confía en lo que mande el navegador.
export const Route = createFileRoute("/api/finanzas-aviso")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        const supabaseUrl = process.env.VITE_SUPABASE_URL;
        const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (!token) return Response.json({ error: "Sin sesión" }, { status: 401 });
        if (!supabaseUrl || !anonKey || !process.env.VAPID_PRIVATE_KEY) {
          return Response.json({ sent: 0, error: "Los avisos todavía no están configurados" }, { status: 503 });
        }
        let movementId = "";
        try {
          movementId = String(((await request.json()) as { movementId?: string }).movementId ?? "");
        } catch {
          return Response.json({ error: "Pedido inválido" }, { status: 400 });
        }
        if (!/^[0-9a-f-]{36}$/i.test(movementId)) return Response.json({ error: "Falta el movimiento" }, { status: 400 });

        const yo = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
        const { data: u } = await yo.auth.getUser(token);
        const miId = u?.user?.id;
        // Solo ve el movimiento quien tiene acceso a Finanzas (RLS).
        const { data: mov } = await (yo as any)
          .from("finance_movements")
          .select("business_id,kind,delta,partner_id,created_at,reverses_id")
          .eq("id", movementId)
          .maybeSingle();
        if (!mov || mov.kind !== "retiro_personal" || mov.reverses_id || !miId) return Response.json({ sent: 0 });
        if (Date.now() - Date.parse(mov.created_at) > 5 * 60_000) return Response.json({ sent: 0, error: "Movimiento viejo" });

        const { data: socios } = await (yo as any).rpc("finanzas_socios_v1", { p_business: mov.business_id });
        const lista = (socios ?? []) as Array<{ user_id: string; full_name: string; notify_withdrawals: boolean }>;
        const quien = lista.find((s) => s.user_id === mov.partner_id)?.full_name || "Un socio";
        const importe = "$" + Math.round(Math.abs(Number(mov.delta))).toLocaleString("es-AR");

        let sent = 0;
        for (const s of lista) {
          if (s.user_id === mov.partner_id || s.user_id === miId || !s.notify_withdrawals) continue;
          for (const app of ["clippr", "auro"] as const) {
            try {
              const r = await sendPush({
                businessId: mov.business_id,
                app,
                userId: s.user_id,
                payload: { title: "Retiro personal", body: `${quien} registró un retiro de ${importe}.`, url: "/dashboard" },
              });
              sent += r.sent;
            } catch {
              /* sin suscripción o sin configurar: no frena nada */
            }
          }
        }
        return Response.json({ sent });
      },
    },
  },
});
