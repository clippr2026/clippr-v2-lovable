// ───────────────────────────────────────────────────────────────────────────
// Edge Function: send-booking-email
//
// Envía correos transaccionales de Clippr vía Resend, heredando el BRANDING
// del negocio (modo claro/oscuro + colores + logo + nombre) configurado en su
// página pública. Enrutada por `type` (confirmation | reminder_1d | reminder_2h |
// reschedule | cancellation) para soportar todos los correos con una sola función.
//
// Env requeridas (Supabase → Edge Functions → Secrets):
//   - RESEND_API_KEY
//   - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (inyectadas por Supabase)
// ───────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.2";
import { corsHeaders } from "../_shared/cors.ts";
import {
  buildBookingEmail,
  clipprSender,
  CLIPPR_FROM_EMAIL,
  type BookingEmailData,
  type BrandTheme,
} from "../_shared/email-templates.ts";

const APP_ORIGIN = "https://myclippr.com";
type Payload = {
  type?: string;
  businessId?: string;
  to?: string;
  token?: string;
  booking?: {
    services?: string;
    professional?: string;
    clientName?: string;
    clientPhone?: string | null;
    clientEmail?: string | null;
    appointmentId?: string | null;
    manageToken?: string | null;
    date?: string;
    time?: string;
    total?: number;
    startIso?: string | null;
    previousStartIso?: string | null;
    previousProfessional?: string | null;
    durationMin?: number | null;
    notes?: string | null;
  };
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const hex = (s: unknown, fb: string) =>
  typeof s === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s) ? s : fb;

/** Construye el link a la página de gestión del turno con el branding embebido. */

function icsStamp(dt: Date): string {
  return dt.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

/** Link directo a Google Calendar para que el botón del email NO abra /gestion. */
function buildDirectCalendarUrl(
  brand: BrandTheme,
  biz: { address?: string | null },
  booking: Payload["booking"],
): string | null {
  if (!booking?.startIso) return null;
  const start = new Date(booking.startIso);
  if (Number.isNaN(start.getTime())) return null;
  const duration = Number(booking.durationMin ?? 60);
  const end = new Date(start.getTime() + (Number.isFinite(duration) ? duration : 60) * 60_000);
  const title = `${booking.services || "Turno"} · ${brand.name}`;
  const details = [
    booking.professional ? `Profesional: ${booking.professional}` : null,
    `Negocio: ${brand.name}`,
    booking.notes ? `Notas: ${booking.notes}` : null,
    "Reservado con Clippr",
  ].filter(Boolean).join("\n");

  const q = new URLSearchParams();
  q.set("action", "TEMPLATE");
  q.set("text", title);
  q.set("dates", `${icsStamp(start)}/${icsStamp(end)}`);
  q.set("details", details);
  if (biz.address) q.set("location", biz.address);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

function buildManageUrl(
  brand: BrandTheme,
  businessId: string,
  token: string | null,
  employeeId: string | null,
  biz: { slug?: string | null; address?: string | null; phone?: string | null },
  booking: Payload["booking"],
  mode: "calendar" | "manage" = "manage",
): string {
  const q = new URLSearchParams();
  q.set("mode", mode);
  q.set("b", brand.name);
  q.set("bid", businessId);
  if (token) q.set("tk", token);
  if (employeeId) q.set("emp", employeeId);
  if (biz.slug) q.set("slug", biz.slug);
  q.set("svc", booking?.services ?? "");
  q.set("prof", booking?.professional ?? "");
  q.set("d", booking?.date ?? "");
  q.set("t", booking?.time ?? "");
  if (booking?.startIso) q.set("s", booking.startIso);
  if (booking?.durationMin) q.set("dur", String(booking.durationMin));
  if (typeof booking?.total === "number") q.set("tot", String(booking.total));
  if (biz.address) q.set("addr", biz.address);
  if (biz.phone) q.set("ph", biz.phone);
  if (booking?.notes) q.set("n", booking.notes);
  // branding
  q.set("pc", brand.primary);
  q.set("ac", brand.accent);
  q.set("bt", brand.buttonText);
  q.set("m", brand.mode);
  if (brand.logoUrl) q.set("logo", brand.logoUrl);
  return `${APP_ORIGIN}/gestion?${q.toString()}`;
}

const VAPID_PUBLIC_KEY =
  "BE3-3hG9suQnA55ywpRe1kbxxYlIq4oWkgA8zpRBuATHM__nvjnomDShRvYAnYNvoCK4-yCjrMosaJ8mWgxgG6E";

/** Texto del aviso en el celular, según el tipo de correo. Sin tipo conocido no se manda nada. */
function textoPush(type: string, d: { date: string; time: string; services: string; amount?: number }) {
  const cuando = `${d.date}, ${d.time}`;
  switch (type) {
    case "confirmation":
      return { title: "Turno agendado", body: `${d.services} · ${cuando}` };
    case "reminder_1d":
      return { title: "Mañana tenés turno", body: `${d.services} · ${d.time}` };
    case "reminder_2h":
      return { title: "Tu turno es en 2 horas", body: `${d.services} · ${d.time}` };
    case "reschedule":
      return { title: "Tu turno cambió", body: `Nuevo horario: ${cuando}` };
    case "cancellation":
      return { title: "Turno cancelado", body: `${d.services} · ${cuando}` };
    case "deposit_reminder":
      return { title: "Falta pagar la seña", body: `Para sostener tu turno del ${cuando}` };
    case "deposit_rejected":
      return { title: "Revisá tu comprobante", body: "No pudimos validar el pago de la seña." };
    case "deposit_confirmed":
      return { title: "Seña recibida, turno confirmado", body: cuando };
    case "deposit_expired":
      return { title: "Turno cancelado por falta de seña", body: cuando };
    default:
      return null;
  }
}

/** Aviso push a los celulares del cliente del turno. Nunca rompe el envío del correo. */
async function avisarPush(
  supabase: ReturnType<typeof createClient>,
  clientId: string | null,
  type: string,
  businessName: string,
  url: string,
  d: Parameters<typeof textoPush>[1],
): Promise<{ sent: number; removed: number; failed: number } | null> {
  try {
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const texto = textoPush(type, d);
    if (!privateKey || !clientId || !texto) return null;
    const { data: targets } = await supabase.rpc("get_client_push_targets_v1", { p_client_id: clientId });
    const lista = (targets ?? []) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;
    if (!lista.length) return null;
    // Carga tardía: si el módulo fallara, solo se pierde el aviso; el correo sale igual.
    const { default: webpush } = await import("npm:web-push@3.6.7");
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:aurostyloadmi@gmail.com", VAPID_PUBLIC_KEY, privateKey);
    const body = JSON.stringify({ title: `${businessName}: ${texto.title}`, body: texto.body, url, icon: "/pwa/auro-192.png" });
    const out = { sent: 0, removed: 0, failed: 0 };
    for (const t of lista) {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, body);
        out.sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await supabase.rpc("delete_push_subscription_v1", { p_id: t.id });
          out.removed++;
        } else {
          out.failed++;
          console.error("push: error enviando", code, (e as Error).message);
        }
      }
    }
    return out;
  } catch (e) {
    console.error("push: no se pudo avisar", (e as Error).message);
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = (await req.json()) as Payload;
    const type = payload.type ?? "confirmation";
    const businessId = payload.businessId;
    let to = payload.to?.trim();
    const booking: NonNullable<Payload["booking"]> = payload.booking ?? {};

    if (!businessId) return json({ error: "businessId requerido" }, 400);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return json({ error: "RESEND_API_KEY no configurada" }, 500);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // El turno real (por id o por token de gestión) es la fuente de verdad:
    // el correo solo sale hacia el cliente de ESE turno. Un `to` distinto al
    // guardado se acepta únicamente en los primeros minutos del turno (el
    // cliente puede haber escrito un correo nuevo al reservar); así la función
    // no sirve para mandar correos a direcciones arbitrarias.
    const lookupToken = payload.token ?? booking.manageToken ?? null;
    // Lectura acotada por función: el rol del servidor no tiene acceso directo a las tablas.
    const { data: ctx, error: ctxError } = await supabase.rpc("get_booking_email_context_v1", {
      p_appointment_id: booking.appointmentId ?? null,
      p_token: booking.appointmentId ? null : lookupToken,
    });
    if (ctxError) console.error("send-booking-email: no se pudo leer el turno", ctxError.message);
    const appt: Record<string, any> | null = (ctx?.appointment as Record<string, any> | undefined) ?? null;
    if (!appt || appt.business_id !== businessId) {
      return json({ ok: true, skipped: "turno no encontrado", detail: ctxError?.message ?? null });
    }
    const clientRow: Record<string, any> | null = (ctx?.client as Record<string, any> | undefined) ?? null;
    const employeeName = ((ctx?.employee_name as string | null) ?? "").trim();
    const storedEmail = ((clientRow?.email as string | null) ?? "").trim();
    const fresh = Date.now() - new Date(appt.created_at as string).getTime() < 15 * 60_000;
    if (!(to && fresh) && !(to && storedEmail && to.toLowerCase() === storedEmail.toLowerCase())) {
      to = storedEmail || undefined;
    }


    // Completa lo que no llegó en el pedido (recordatorios del programador).
    const tzRow = await supabase.from("businesses").select("timezone").eq("id", businessId).maybeSingle();
    const timeZone = ((tzRow.data?.timezone as string | null) ?? "") || "America/Argentina/Buenos_Aires";
    if (!booking.professional && employeeName) booking.professional = employeeName;
    const apptStart = new Date(appt.starts_at as string);
    // El horario guardado manda: así un reprogramado o un pedido viejo nunca muestran otra hora.
    booking.startIso = apptStart.toISOString();
    booking.date = apptStart.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone });
    booking.time = apptStart.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone });
    booking.services = booking.services || (appt.service_name as string);
    booking.clientName = booking.clientName || (appt.client_name as string);
    booking.durationMin = booking.durationMin ?? (appt.duration_min as number);
    if (booking.total === undefined) booking.total = Number(appt.service_price) || 0;
    booking.clientPhone = booking.clientPhone ?? (clientRow?.phone as string | null) ?? null;

    // Datos del negocio (nombre, dirección, logo, color de acento).
    const { data: biz } = await supabase
      .from("businesses")
      .select("name, slug, email, address, phone, logo_url, avatar_url, accent_color")
      .eq("id", businessId)
      .maybeSingle();

    // Branding configurado en la página pública.
    const branding = ((ctx?.branding ?? {}) as Record<string, any>);
    // Sucursal secundaria: lleva su propio nombre, logo y dirección (los de su página pública). La principal no trae nada acá.
    const identidad = ((ctx?.branch_identity ?? {}) as Record<string, string | null>);
    const colors = (branding.colors ?? {}) as Record<string, string>;
    // WhatsApp configurado en Configuración > Branding > WhatsApp.
    // Fallback: columna businesses.phone para instalaciones viejas.
    const businessWhatsApp =
      ((branding.phone as string | undefined)?.trim() || (biz?.phone as string | undefined)?.trim() || null);
    // Misma derivación que la página pública de reservas.
    const accentColor = (biz?.accent_color as string) ?? null;
    const primary = hex(colors.primary, hex(colors.secondary, hex(accentColor, "#7c3aed")));
    const brand: BrandTheme = {
      mode: branding.theme === "light" ? "light" : "dark",
      primary,
      secondary: hex(colors.secondary, primary),
      accent: hex(colors.accent, hex(accentColor, "#d6b66a")),
      buttonText: hex(colors.buttonText, "#ffffff"),
      name: identidad.name || (biz?.name as string) || "Clippr",
      logoUrl: identidad.logo_url || (biz?.avatar_url as string) || (biz?.logo_url as string) || null,
    };

    const manageToken: string | null = (appt.manage_token as string) ?? null;
    const employeeId: string | null = (appt.employee_id as string) ?? null;

    const baseUrlArgs = [
      brand,
      businessId,
      manageToken,
      employeeId,
      { slug: biz?.slug as string, address: (identidad.address || (biz?.address as string)) as string, phone: businessWhatsApp },
      booking,
    ] as const;

    const calendarUrl = buildManageUrl(...baseUrlArgs, "calendar");
    // Página de gestión por token (ver, confirmar, reprogramar, cancelar).
    const manageUrl = manageToken
      ? `${APP_ORIGIN}/gestion?k=${manageToken}`
      : buildManageUrl(...baseUrlArgs, "manage");
    // "Confirmar asistencia" solo mientras el turno está por confirmar y ya es momento de
    // hacerlo: los recordatorios siempre lo llevan; al agendar o reprogramar, solo si el turno
    // es dentro de las próximas 24 horas (si falta más, el aviso de 1 día antes pide confirmar).
    const hoursUntil = (new Date(appt.starts_at as string).getTime() - Date.now()) / 3_600_000;
    const askConfirmNow = type === "reminder_1d" || type === "reminder_2h" || type === "reminder" || hoursUntil <= 24;
    const confirmUrl =
      manageToken && appt.status === "pending" && type !== "cancellation" && !type.startsWith("deposit_") && askConfirmNow
        ? `${APP_ORIGIN}/gestion?k=${manageToken}&a=confirmar`
        : null;

    // Con seña por pagar no se manda el "turno agendado": el cliente recibe luego el aviso de pago
    // (a los 10 min si no envió el comprobante), el de turno confirmado o el de cancelación.
    let deposit: BookingEmailData["deposit"] = null;
    if (manageToken && (type === "confirmation" || type === "deposit_reminder" || type === "deposit_rejected")) {
      let dep = (ctx?.deposit ?? null) as { status: string; amount: number; expires_at: string | null; note?: string | null } | null;
      if (type === "confirmation") {
        // Solo se LEE la seña: la crea únicamente la página de reservas (ensure_public_deposit_v1), que es la que le
        // muestra el pago al cliente. Antes también se creaba acá y, si la página no la pedía, quedaba una seña que el
        // cliente nunca vio ("seña pendiente" en la agenda con el cliente ya confirmado).
        const { data: fresh } = await supabase.rpc("get_booking_email_context_v1", { p_appointment_id: appt.id, p_token: null });
        dep = (fresh?.deposit ?? null) as typeof dep;
      }
      if (dep && (dep.status === "pending" || dep.status === "rejected" || dep.status === "review")) {
        if (type === "confirmation") return json({ ok: true, skipped: "seña pendiente: el aviso sale más tarde" });
        if (dep.expires_at) {
          const exp = new Date(dep.expires_at as string);
          const sameDay = exp.toLocaleDateString("es-AR", { timeZone }) === new Date().toLocaleDateString("es-AR", { timeZone });
          const hm = exp.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
          deposit = {
            amount: Number(dep.amount) || 0,
            deadline: sameDay
              ? `las ${hm} de hoy`
              : `las ${hm} del ${exp.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone })}`,
            payUrl: `${APP_ORIGIN}/gestion?k=${manageToken}&a=pagar`,
            note: dep.note ?? null,
          };
        }
      }
    }

    const data: BookingEmailData = {
      deposit,
      pending: appt.status === "pending",
      previous: (() => {
        if (type !== "reschedule") return null;
        const prev = booking.previousStartIso ? new Date(booking.previousStartIso) : null;
        const timeChanged = Boolean(prev && !Number.isNaN(prev.getTime()) && prev.getTime() !== apptStart.getTime());
        const prevProf = (booking.previousProfessional ?? "").trim().slice(0, 80);
        const profChanged = Boolean(prevProf) && prevProf.toLowerCase() !== (booking.professional ?? "").trim().toLowerCase();
        if (!timeChanged && !profChanged) return null;
        return {
          date: timeChanged ? prev!.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone }) : null,
          time: timeChanged ? prev!.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone }) : null,
          professional: profChanged ? prevProf : null,
        };
      })(),
      bookUrl: (biz?.slug as string | undefined) ? `${APP_ORIGIN}/reservar/${biz.slug}${identidad.branch_id ? `?sucursal=${identidad.branch_id}` : ""}` : null,
      brand,
      services: booking.services || "-",
      professional: booking.professional || "Sin preferencia",
      clientName: booking.clientName || "-",
      clientPhone: booking.clientPhone ?? null,
      date: booking.date || "-",
      time: booking.time || "-",
      total: Number(booking.total ?? 0),
      manageUrl,
      // Preparado pero apagado: se enciende con la variable INSTALAR_APP_EN_MAILS=1 de la función.
      installUrl: manageToken && Deno.env.get("INSTALAR_APP_EN_MAILS") === "1" ? `${APP_ORIGIN}/gestion?k=${manageToken}&instalar=1` : null,
      confirmUrl,
      calendarUrl,
      mapsUrl: (identidad.address || (biz?.address as string))?.trim()
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((identidad.address || (biz?.address as string)).trim())}`
        : null,
      whatsappUrl: businessWhatsApp && businessWhatsApp.replace(/\D/g, "").length >= 8
        ? `https://wa.me/${businessWhatsApp.replace(/\D/g, "")}`
        : null,
    };

    const email = buildBookingEmail(type, data);
    if (!email) return json({ error: `Tipo de correo desconocido: ${type}` }, 400);

    // Mismo momento, también al celular del cliente (si instaló la app y activó los avisos).
    const push = await avisarPush(
      supabase,
      (appt.client_id as string | null) ?? null,
      type,
      brand.name,
      manageUrl,
      { date: data.date, time: data.time, services: data.services },
    );
    if (!to) return json({ ok: true, skipped: "sin email del cliente", push });

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: clipprSender(brand.name),
        to: [to],
        reply_to: (identidad.email || biz?.email) ? [(identidad.email || biz?.email) as string] : [CLIPPR_FROM_EMAIL],
        subject: email.subject,
        html: email.html,
      }),
    });

    if (!resendRes.ok) {
      const detail = await resendRes.text();
      console.error("Resend error", resendRes.status, detail);
      return json({ error: "No se pudo enviar el correo", detail }, 502);
    }

    const result = await resendRes.json();

    // Registro de lo enviado (los recordatorios lo reclaman el programador antes de mandar).
    if (type === "confirmation" || type === "reschedule" || type === "cancellation") {
      await supabase.rpc("claim_booking_notification", {
        p_appointment_id: appt.id,
        p_kind: type,
        p_starts_at: appt.starts_at,
      });
    }
    return json({ ok: true, id: result?.id ?? null, push });
  } catch (err) {
    console.error("send-booking-email error", err);
    return json({ error: (err as Error).message ?? "Error interno" }, 500);
  }
});
