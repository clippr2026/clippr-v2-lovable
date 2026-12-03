// ============================================================================
// Clippr · Edge Function: invite-team-member
// ----------------------------------------------------------------------------
// Crea, actualiza, elimina y reenvía accesos del equipo usando service_role.
// Permite crear → eliminar → volver a crear desde Clippr sin tocar Supabase.
// ============================================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { motivoRechazo, nivelDe, permisosSegunRol, puedeCambiarClave, PUESTOS, type Nivel } from "../_shared/team-rules.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;

function resolveServiceKey(): string {
  const direct = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (direct && direct.trim()) return direct.trim();

  const secretJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretJson && secretJson.trim()) {
    try {
      const parsed = JSON.parse(secretJson) as Record<string, string>;
      return parsed.default ?? Object.values(parsed)[0] ?? "";
    } catch {
      return secretJson.trim();
    }
  }

  return "";
}

function keyKind(k: string): string {
  if (!k) return "MISSING";
  if (k.startsWith("sb_secret_")) return "new-secret";
  if (k.startsWith("sb_publishable_")) return "PUBLISHABLE";
  if (k.startsWith("eyJ")) return "legacy-jwt";
  return "unknown";
}

const SERVICE_ROLE = resolveServiceKey();
// Fallback a myclippr.com (NO localhost): si el secret SITE_URL del proyecto
// no está seteado o está mal configurado en Supabase, el link de invitación
// terminaba apuntando a http://localhost:3000/set-password — un botón que
// para la persona invitada no lleva a ningún lado real ("Crear mi
// contraseña" no completaba el flujo). Mismo dominio hardcodeado que ya usan
// forgot-password-modal.tsx, branding-section.tsx y send-booking-email para
// el mismo propósito.
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://myclippr.com";

console.log("[init] service key kind:", keyKind(SERVICE_ROLE));

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};


// Reenvío: mínimo tiempo entre dos invitaciones al mismo acceso, para que
// nadie (ni por error, ni a propósito) le spamee la casilla a la persona
// invitada. Ver también supabase/functions/request-invite-resend (mismo
// criterio, para el reenvío self-service desde /set-password).
const RESEND_COOLDOWN_MS = 5 * 60 * 1000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// `last_invited_at` es una columna nueva (migración aparte, aplicada a mano
// en Supabase — ver supabase/migrations/*_team_members_last_invited_at.sql).
// Si esta función se despliega antes de que esa migración corra, cualquier
// insert/update que la mencione fallaría con "column does not exist" y
// rompería el alta de accesos, que es justamente lo que no podemos romper.
// Estos helpers reintentan sin la columna en ese caso puntual, degradando
// sin cortar el flujo (sin cooldown hasta que la columna exista).
function isMissingJobTitleColumn(error: { message?: string } | null | undefined): boolean {
  const msg = (error?.message ?? "").toLowerCase();
  return msg.includes("job_title") && (msg.includes("column") || msg.includes("schema cache"));
}

function isMissingLastInvitedAtColumn(error: { message?: string } | null | undefined): boolean {
  const msg = (error?.message ?? "").toLowerCase();
  return msg.includes("last_invited_at") && (msg.includes("column") || msg.includes("schema cache"));
}

async function insertTeamMember(
  admin: SupabaseClient,
  payload: Record<string, unknown>,
) {
  let { error } = await admin.from("team_members").insert(payload);
  if (error && isMissingJobTitleColumn(error)) {
    const { job_title: _sin, ...resto } = payload;
    return insertTeamMember(admin, resto);
  }
  if (error && isMissingLastInvitedAtColumn(error)) {
    const { last_invited_at: _drop, ...rest } = payload;
    ({ error } = await admin.from("team_members").insert(rest));
  }
  return { error };
}

async function updateTeamMember(
  admin: SupabaseClient,
  id: string,
  businessId: string,
  payload: Record<string, unknown>,
) {
  let { error } = await admin.from("team_members").update(payload).eq("id", id).eq("business_id", businessId);
  if (error && isMissingJobTitleColumn(error)) {
    const { job_title: _sin, ...resto } = payload;
    ({ error } = await admin.from("team_members").update(resto).eq("id", id).eq("business_id", businessId));
  }
  if (error && isMissingLastInvitedAtColumn(error)) {
    const { last_invited_at: _drop, ...rest } = payload;
    ({ error } = await admin.from("team_members").update(rest).eq("id", id).eq("business_id", businessId));
  }
  return { error };
}

// Alta de la cuenta de Auth: con contraseña (la define quien administra, sin mail) o con
// invitación por mail (la persona crea la suya). Nunca se pisa la contraseña de una cuenta de
// Auth que ya existe: solo se usa cuando el usuario de Auth todavía no existía.
async function inviteOrCreate(
  admin: SupabaseClient,
  email: string,
  meta: Record<string, unknown>,
  password: string | null,
) {
  if (password) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: meta,
    });
    return { data, error, withPassword: true };
  }
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: meta,
    redirectTo: `${SITE_URL}/set-password`,
  });
  return { data, error, withPassword: false };
}

// Una persona con perfil profesional (bolsa de trabajo) tiene una cuenta propia que no depende de ningún
// negocio: al quitarle el acceso a una barbería NUNCA se borra su cuenta de Auth.
async function hasProfessionalProfile(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await admin.from("professional_profiles").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(data);
}

type Quien = { nivel: Nivel; permisos: Record<string, unknown>; duenoId: string | null; duenoCorreo: string | null };

async function quienEs(
  admin: SupabaseClient,
  callerId: string,
  callerEmail: string | null,
  businessId: string,
): Promise<Quien> {
  const { data: biz } = await admin.from("businesses").select("owner_id, owner_email").eq("id", businessId).maybeSingle();
  const duenoId = (biz?.owner_id as string | null) ?? null;
  let duenoCorreo = ((biz?.owner_email as string | null) ?? "").toLowerCase() || null;
  if (!duenoCorreo && duenoId) {
    const { data: cuenta } = await admin.auth.admin.getUserById(duenoId);
    duenoCorreo = cuenta?.user?.email?.toLowerCase() ?? null;
  }
  const esDueno = duenoId === callerId || (!!callerEmail && duenoCorreo === callerEmail.toLowerCase());

  const { data: tm, error } = await admin
    .from("team_members")
    .select("role, status, permissions")
    .eq("business_id", businessId)
    .eq("auth_user_id", callerId)
    .maybeSingle();
  console.log("[authz] dueño:", esDueno, "| team_member:", tm?.role, tm?.status, "| err:", error?.message ?? null);

  return {
    nivel: nivelDe(esDueno, tm),
    permisos: (tm?.permissions as Record<string, unknown> | null) ?? {},
    duenoId,
    duenoCorreo,
  };
}

// Datos de la persona sobre la que se actúa, para aplicar las reglas.
function comoObjetivo(
  fila: { role?: unknown; auth_user_id?: unknown; email?: unknown },
  quien: Quien,
  callerId: string,
) {
  const correo = String(fila.email ?? "").toLowerCase();
  return {
    role: (fila.role as string | null) ?? null,
    esDueno: (!!quien.duenoId && fila.auth_user_id === quien.duenoId) || (!!quien.duenoCorreo && correo === quien.duenoCorreo),
    esUnoMismo: fila.auth_user_id === callerId,
  };
}

// Un usuario de Auth queda creado apenas se manda la invitación —
// auth_user_id no nulo NO significa que la persona ya activó su cuenta.
// La señal real es la confirmación (email_confirmed_at/confirmed_at), que
// Supabase recién completa cuando la persona abre el link y se autentica.
function isUserConfirmed(u: { email_confirmed_at?: string | null; confirmed_at?: string | null }): boolean {
  return Boolean(u.email_confirmed_at || u.confirmed_at);
}

async function findAuthUserByEmail(
  admin: SupabaseClient,
  email: string,
): Promise<{ id: string; confirmed: boolean } | null> {
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) return null;

    const match = data.users.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase());
    if (match) return { id: match.id, confirmed: isUserConfirmed(match) };
    if (data.users.length < 200) return null;
  }

  return null;
}

async function getUserConfirmed(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) return false;
  return isUserConfirmed(data.user);
}

async function resolveActorName(
  admin: SupabaseClient,
  callerId: string,
  callerEmail: string | null,
): Promise<string> {
  const { data: tm } = await admin
    .from("team_members")
    .select("full_name")
    .eq("auth_user_id", callerId)
    .maybeSingle();
  if (tm?.full_name) return tm.full_name as string;

  const { data: prof } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", callerId)
    .maybeSingle();
  if (prof?.full_name) return prof.full_name as string;

  return callerEmail ?? "Usuario";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  try {
    if (!SERVICE_ROLE) {
      return json({ error: "Server mal configurado: falta la service/secret key" }, 500);
    }

    const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    if (!jwt) return json({ error: "No autorizado" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: caller, error: callerErr } = await admin.auth.getUser(jwt);
    if (callerErr || !caller?.user) return json({ error: "Sesión inválida" }, 401);

    const callerId = caller.user.id;
    const callerEmail = caller.user.email ?? null;
    const body = await req.json().catch(() => ({}));

    const action = String(body.action ?? "create");
    const businessId = String(body.business_id ?? "");

    console.log("[invite] action:", action, "| callerId:", callerId, "| email:", callerEmail, "| businessId:", businessId);
    if (!businessId) return json({ error: "business_id requerido" }, 400);

    const quien = await quienEs(admin, callerId, callerEmail, businessId);
    if (quien.nivel === "ninguno") return json({ error: "No tenés permisos sobre este negocio" }, 403);

    if (action === "delete") {
      const memberId = String(body.member_id ?? "");
      if (!memberId) return json({ error: "member_id requerido" }, 400);

      const { data: target, error: targetErr } = await admin
        .from("team_members")
        .select("id, auth_user_id, email, full_name, role")
        .eq("id", memberId)
        .eq("business_id", businessId)
        .maybeSingle();

      if (targetErr) return json({ error: targetErr.message }, 400);
      if (!target) return json({ error: "El acceso no existe" }, 404);
      const noPuede = motivoRechazo({ nivel: quien.nivel, objetivo: comoObjetivo(target, quien, callerId), permisosPropios: quien.permisos });
      if (noPuede) return json({ error: noPuede }, 403);

      const { data: principal } = await admin
        .from("team_members")
        .select("id")
        .eq("business_id", businessId)
        .eq("role", "admin_general")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (principal && principal.id === target.id) {
        return json({ error: "No se puede eliminar el administrador principal del negocio." }, 403);
      }

      const targetAuthId = target.auth_user_id as string | null;

      // El acceso queda como «removed»: la fila se conserva (historial, reseñas y reincorporación con la misma cuenta).
      // Quitar el acceso a un negocio nunca borra la cuenta de la persona ni su correo y contraseña.
      const { error: tmDelErr } = await admin
        .from("team_members")
        .update({ status: "removed" })
        .eq("id", memberId)
        .eq("business_id", businessId);

      if (tmDelErr) return json({ error: tmDelErr.message }, 400);

      const authDeleted = false;

      const actorName = await resolveActorName(admin, callerId, callerEmail);
      const { error: auditErr } = await admin.from("team_member_audit").insert({
        business_id: businessId,
        actor_id: callerId,
        actor_email: callerEmail,
        actor_name: actorName,
        target_auth_user_id: targetAuthId,
        target_email: target.email,
        target_name: target.full_name,
        target_role: target.role,
        action: "delete",
      });

      if (auditErr) console.log("[delete] audit insert error (no bloquea):", auditErr.message);
      return json({ ok: true, auth_deleted: authDeleted });
    }

    // Reenvío disparado por un admin desde Equipo (autenticado — no confundir
    // con supabase/functions/request-invite-resend, que es el equivalente
    // anónimo para cuando quien reenvía es la propia persona invitada desde
    // /set-password con el link vencido). No crea ni duplica nada: reusa el
    // mismo team_members y el mismo auth_user_id, solo dispara un nuevo
    // email de Supabase.
    if (action === "resend") {
      const memberId = String(body.member_id ?? "");
      if (!memberId) return json({ error: "member_id requerido" }, 400);

      const { data: target, error: targetErr } = await admin
        .from("team_members")
        .select("id, email, full_name, role, status, auth_user_id, last_invited_at")
        .eq("id", memberId)
        .eq("business_id", businessId)
        .maybeSingle();

      if (targetErr && !isMissingLastInvitedAtColumn(targetErr)) return json({ error: targetErr.message }, 400);
      let targetRow = target;
      if (targetErr) {
        // Reintento sin last_invited_at si la migración todavía no corrió.
        const retry = await admin
          .from("team_members")
          .select("id, email, full_name, role, status, auth_user_id")
          .eq("id", memberId)
          .eq("business_id", businessId)
          .maybeSingle();
        if (retry.error) return json({ error: retry.error.message }, 400);
        targetRow = retry.data as typeof target;
      }

      if (!targetRow) return json({ error: "El acceso no existe" }, 404);
      const noPuede = motivoRechazo({ nivel: quien.nivel, objetivo: comoObjetivo(targetRow, quien, callerId), permisosPropios: quien.permisos });
      if (noPuede) return json({ error: noPuede }, 403);
      if (targetRow.status !== "invited" || !targetRow.auth_user_id) {
        return json({ error: "Esta persona ya activó su cuenta." }, 400);
      }

      const lastInvitedAt = (targetRow as { last_invited_at?: string | null }).last_invited_at ?? null;
      if (lastInvitedAt && Date.now() - new Date(lastInvitedAt).getTime() < RESEND_COOLDOWN_MS) {
        return json({ error: "Esperá unos minutos antes de volver a reenviar la invitación." }, 429);
      }

      const targetEmail = String(targetRow.email ?? "");
      const { error: inviteErr } = await admin.auth.admin.inviteUserByEmail(targetEmail, {
        redirectTo: `${SITE_URL}/set-password`,
      });

      if (inviteErr) {
        // Si el usuario ya se confirmó justo antes de este reenvío, no lo
        // tratamos como error silencioso: se lo decimos tal cual al admin.
        const stillPending = !(await getUserConfirmed(admin, targetRow.auth_user_id as string));
        console.log("[resend] inviteUserByEmail error:", inviteErr.message, "| stillPending:", stillPending);
        if (!stillPending) {
          await updateTeamMember(admin, memberId, businessId, { status: "active" });
          return json({ error: "Esta persona ya activó su cuenta." }, 400);
        }
        return json({ error: "No se pudo reenviar: " + inviteErr.message }, 400);
      }

      const { error: touchErr } = await updateTeamMember(admin, memberId, businessId, {
        last_invited_at: new Date().toISOString(),
      });
      if (touchErr) console.log("[resend] no se pudo actualizar last_invited_at:", touchErr.message);

      return json({ ok: true });
    }

    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "profesional");
    const fullName = body.full_name ? String(body.full_name).trim() : null;
    const permissions = permisosSegunRol(role, (body.permissions ?? {}) as Record<string, unknown>);
    // El puesto es informativo; solo se toca si viene en el pedido.
    const puesto = PUESTOS.includes(String(body.job_title)) ? String(body.job_title) : null;
    const conPuesto = "job_title" in body ? { job_title: puesto } : {};
    const professionalId = body.professional_id ?? null;
    const branchId = body.branch_id ?? null;
    const reqStatus = body.status ?? null;
    const password = typeof body.password === "string" && body.password.length > 0 ? body.password : null;
    if (password && password.length < 8) {
      return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
    }
    let passwordApplied = false;

    // Nadie más que el propietario puede crear o mover un acceso hacia la cuenta del propietario.
    const correoDelDueno = !!email && email === quien.duenoCorreo;
    if (correoDelDueno && quien.nivel !== "propietario") {
      return json({ error: "Solo el propietario puede modificar su propio acceso." }, 403);
    }

    if (action === "update") {
      const memberId = String(body.member_id ?? "");
      if (!memberId) return json({ error: "member_id requerido" }, 400);

      // Necesario ANTES de armar el update: el email/auth_user_id actuales
      // de esta fila, para poder comparar si el email realmente cambia y,
      // si cambia, saber qué identidad de Auth hay que desvincular.
      const { data: currentRow, error: currentErr } = await admin
        .from("team_members")
        .select("email, auth_user_id, status, role, job_title, full_name")
        .eq("id", memberId)
        .eq("business_id", businessId)
        .maybeSingle();
      if (currentErr) return json({ error: currentErr.message }, 400);
      if (!currentRow) return json({ error: "El acceso no existe" }, 404);
      const noPuede = motivoRechazo({
        nivel: quien.nivel,
        objetivo: comoObjetivo(currentRow, quien, callerId),
        rolNuevo: role,
        permisosNuevos: permissions,
        permisosPropios: quien.permisos,
      });
      if (noPuede) return json({ error: noPuede }, 403);

      const currentEmail = String(currentRow.email ?? "").trim().toLowerCase();
      const emailChanged = Boolean(email) && email !== currentEmail;

      const update: Record<string, unknown> = {
        role,
        permissions,
        professional_id: professionalId,
        branch_id: branchId,
        ...conPuesto,
      };
      if (fullName !== null) update.full_name = fullName;

      if (emailChanged) {
        // 1) Validar que el email nuevo no esté usado por otro acceso
        //    activo/invitado de este mismo negocio — mismo criterio que ya
        //    usa "create" para decidir crear vs rechazar. Un acceso
        //    suspendido/eliminado con ese email no bloquea: ya no está
        //    vigente, el email queda libre para reasignarse.
        const { data: clash, error: clashErr } = await admin
          .from("team_members")
          .select("id,status")
          .eq("business_id", businessId)
          .ilike("email", email)
          .neq("id", memberId)
          .maybeSingle();
        if (clashErr) return json({ error: clashErr.message }, 400);
        const clashStatus = String((clash as { status?: string } | null)?.status ?? "").toLowerCase();
        if (clash && !["deleted", "removed", "suspended", "inactive"].includes(clashStatus)) {
          return json({ error: "Este correo ya está asociado a otro acceso." }, 409);
        }

        // 2) Desvincular la identidad anterior — el acceso nuevo NUNCA
        //    hereda auth_user_id ni estado de la cuenta vieja. Si esa
        //    cuenta de Auth no pertenece a NINGÚN otro acceso de este
        //    negocio, se elimina directamente (mismo chequeo
        //    "belongsElsewhere" y misma llamada que ya usa la acción
        //    "delete" más arriba) — así la persona vieja no puede seguir
        //    entrando con ese login, ni a este acceso ni a ningún otro
        //    estado fantasma.
        const oldAuthId = currentRow.auth_user_id as string | null;
        if (oldAuthId) {
          const { data: otherMemberships } = await admin
            .from("team_members")
            .select("id")
            .eq("auth_user_id", oldAuthId)
            .neq("id", memberId)
            .limit(1);
          const belongsElsewhere = (otherMemberships?.length ?? 0) > 0;
          if (!belongsElsewhere && !(await hasProfessionalProfile(admin, oldAuthId))) {
            await admin.from("profiles").delete().eq("id", oldAuthId).eq("business_id", businessId);
            const { error: delAuthErr } = await admin.auth.admin.deleteUser(oldAuthId);
            if (delAuthErr) console.log("[update email] no se pudo eliminar auth viejo:", delAuthErr.message);
          }
        }

        // 3) Invitar al email nuevo — EXACTAMENTE el mismo
        //    inviteUserByEmail/findAuthUserByEmail que ya usan "create" y
        //    la reactivación, nunca una invitación aparte.
        let newAuthUserId: string | null = null;
        let isConfirmed = false;
        let justSentInvite = false;
        const existingAuthUser = await findAuthUserByEmail(admin, email);
        if (existingAuthUser) {
          newAuthUserId = existingAuthUser.id;
          isConfirmed = existingAuthUser.confirmed;
        } else {
          const { data: invited, error: inviteErr, withPassword } = await inviteOrCreate(
            admin,
            email,
            { full_name: fullName, business_id: businessId, role },
            password,
          );
          if (inviteErr) {
            const fallbackUser = await findAuthUserByEmail(admin, email);
            if (!fallbackUser) return json({ error: "No se pudo crear el acceso: " + inviteErr.message }, 400);
            newAuthUserId = fallbackUser.id;
            isConfirmed = fallbackUser.confirmed;
          } else {
            newAuthUserId = invited?.user?.id ?? null;
            isConfirmed = withPassword;
            justSentInvite = !withPassword;
            passwordApplied = withPassword;
          }
        }

        // 4) Guardar el email nuevo, la identidad nueva, y Pendiente — NUNCA
        //    hereda "Activo" del acceso anterior. Recién pasa a Activo
        //    cuando esa persona realmente confirma la invitación (si ya
        //    existía una cuenta de Auth confirmada con ese email, pasa
        //    directo a Activo, mismo criterio que "create"/reactivación).
        update.email = email;
        update.auth_user_id = newAuthUserId;
        update.status = isConfirmed ? "active" : "invited";
        if (justSentInvite) update.last_invited_at = new Date().toISOString();
      } else {
        if (reqStatus === "active" || reqStatus === "suspended") {
          // Sin cambio de email: el selector de Estado sigue activando/
          // suspendiendo manualmente, sin tocar nada de lo de arriba.
          update.status = reqStatus;
        }
        // Contraseña nueva para una cuenta existente de este acceso. Solo si esa cuenta de Auth no
        // pertenece a otro acceso (si es de otra persona/negocio no se toca).
        const authId = currentRow.auth_user_id as string | null;
        if (password && authId) {
          const { data: otherMemberships } = await admin
            .from("team_members")
            .select("id")
            .eq("auth_user_id", authId)
            .neq("id", memberId)
            .limit(1);
          const { data: propios } = await admin.from("businesses").select("id").eq("owner_id", authId).limit(1);
          const { data: cuenta } = await admin.auth.admin.getUserById(authId);
          const permitido = puedeCambiarClave(
            {
              negocioDeAlta: cuenta?.user?.user_metadata?.business_id,
              otrosAccesos: otherMemberships?.length ?? 0,
              negociosPropios: propios?.length ?? 0,
            },
            businessId,
          );
          if (!permitido) {
            return json({ error: "Esa cuenta es personal o se usa en otro acceso: la contraseña la cambia su dueño desde «Olvidé mi contraseña»." }, 409);
          }
          const { error: pwErr } = await admin.auth.admin.updateUserById(authId, { password, email_confirm: true });
          if (pwErr) return json({ error: "No se pudo cambiar la contraseña: " + pwErr.message }, 400);
          passwordApplied = true;
          if (String(currentRow.status ?? "") === "invited") update.status = "active";
        }
      }

      const { error } = await admin
        .from("team_members")
        .update(update)
        .eq("id", memberId)
        .eq("business_id", businessId);

      // 23505 = unique_violation — el índice único parcial
      // (team_members_business_email_unique, ver migración
      // 20261008020000) es el backstop real contra una carrera (dos
      // ediciones casi simultáneas): si el chequeo de arriba no la vio a
      // tiempo, la base rechaza igual. Mismo mensaje para el usuario, no
      // el error crudo de Postgres.
      if (error) {
        if ((error as { code?: string }).code === "23505") {
          return json({ error: "Este correo ya está asociado a otro acceso." }, 409);
        }
        return json({ error: error.message }, 400);
      }
      // Cambio de rol: queda en el historial del equipo y le aparece como aviso a la persona.
      const puestoAntes = (currentRow as { job_title?: string | null }).job_title ?? null;
      const puestoDespues = "job_title" in conPuesto ? (conPuesto as { job_title: string | null }).job_title : puestoAntes;
      if (currentRow.role !== role || puestoAntes !== puestoDespues) {
        const actorName = await resolveActorName(admin, callerId, callerEmail);
        const { error: auditErr } = await admin.from("team_member_audit").insert({
          business_id: businessId,
          actor_id: callerId,
          actor_email: callerEmail,
          actor_name: actorName,
          target_auth_user_id: (update.auth_user_id as string | null | undefined) ?? (currentRow.auth_user_id as string | null),
          target_email: (update.email as string | undefined) ?? currentRow.email,
          target_name: fullName ?? (currentRow as { full_name?: string | null }).full_name ?? null,
          // Rol nuevo, con el puesto cuando lo tiene (p. ej. admin_local:recepcionista).
          target_role: puestoDespues && role === "admin_local" ? `${role}:${puestoDespues}` : role,
          action: "cambio_rol",
        });
        if (auditErr) console.log("[update] aviso de cambio de rol no guardado (no bloquea):", auditErr.message);
      }
      return json({ ok: true, password_applied: passwordApplied });
    }

    if (!email) return json({ error: "Email requerido" }, 400);
    const noPuedeCrear = motivoRechazo({
      nivel: quien.nivel,
      objetivo: null,
      rolNuevo: role,
      permisosNuevos: permissions,
      permisosPropios: quien.permisos,
    });
    if (noPuedeCrear) return json({ error: noPuedeCrear }, 403);

    const { data: existing, error: existingErr } = await admin
      .from("team_members")
      .select("id, status, auth_user_id, role, email")
      .eq("business_id", businessId)
      .ilike("email", email)
      .maybeSingle();

    if (existingErr) return json({ error: existingErr.message }, 400);

    if (existing) {
      const existingStatus = String(existing.status ?? "").toLowerCase();

      if (["deleted", "removed", "suspended", "inactive"].includes(existingStatus)) {
        const noPuede = motivoRechazo({
          nivel: quien.nivel,
          objetivo: comoObjetivo(existing, quien, callerId),
          rolNuevo: role,
          permisosNuevos: permissions,
          permisosPropios: quien.permisos,
        });
        if (noPuede) return json({ error: noPuede }, 403);
        let authUserId: string | null = existing.auth_user_id as string | null;
        let isConfirmed = false;
        let justSentInvite = false;

        if (authUserId) {
          isConfirmed = await getUserConfirmed(admin, authUserId);
        } else {
          const existingAuthUser = await findAuthUserByEmail(admin, email);
          if (existingAuthUser) {
            authUserId = existingAuthUser.id;
            isConfirmed = existingAuthUser.confirmed;
          } else {
            const { data: invited, error: inviteErr, withPassword } = await inviteOrCreate(
              admin,
              email,
              { full_name: fullName, business_id: businessId, role },
              password,
            );

            if (inviteErr) {
              const fallbackUser = await findAuthUserByEmail(admin, email);
              if (!fallbackUser) return json({ error: "No se pudo crear el acceso: " + inviteErr.message }, 400);
              authUserId = fallbackUser.id;
              isConfirmed = fallbackUser.confirmed;
            } else {
              authUserId = invited?.user?.id ?? null;
              isConfirmed = withPassword;
              justSentInvite = !withPassword;
              passwordApplied = withPassword;
            }
          }
        }

        const { error: reactivateErr } = await updateTeamMember(admin, existing.id as string, businessId, {
          auth_user_id: authUserId,
          email,
          full_name: fullName,
          role,
          permissions,
          professional_id: professionalId,
          branch_id: branchId,
          ...conPuesto,
          status: isConfirmed ? "active" : "invited",
          ...(justSentInvite ? { last_invited_at: new Date().toISOString() } : {}),
        });

        if (reactivateErr) return json({ error: reactivateErr.message }, 400);
        return json({ ok: true, reactivated: true, auth_user_id: authUserId, password_applied: passwordApplied });
      }

      return json({ error: "Ya existe un acceso activo o invitado con ese email en este negocio" }, 409);
    }

    let authUserId: string | null = null;
    let isConfirmed = false;
    let justSentInvite = false;

    const existingAuthUser = await findAuthUserByEmail(admin, email);
    if (existingAuthUser) {
      authUserId = existingAuthUser.id;
      isConfirmed = existingAuthUser.confirmed;
    } else {
      const { data: invited, error: inviteErr, withPassword } = await inviteOrCreate(
        admin,
        email,
        { full_name: fullName, business_id: businessId, role },
        password,
      );

      if (inviteErr) {
        const fallbackUser = await findAuthUserByEmail(admin, email);
        if (!fallbackUser) return json({ error: "No se pudo crear el acceso: " + inviteErr.message }, 400);
        authUserId = fallbackUser.id;
        isConfirmed = fallbackUser.confirmed;
      } else {
        authUserId = invited?.user?.id ?? null;
        isConfirmed = withPassword;
        justSentInvite = !withPassword;
        passwordApplied = withPassword;
      }
    }

    const { error: insErr } = await insertTeamMember(admin, {
      business_id: businessId,
      auth_user_id: authUserId,
      email,
      full_name: fullName,
      role,
      permissions,
      professional_id: professionalId,
      branch_id: branchId,
      ...conPuesto,
      status: isConfirmed ? "active" : "invited",
      ...(justSentInvite ? { last_invited_at: new Date().toISOString() } : {}),
    });

    if (insErr) return json({ error: insErr.message }, 400);
    return json({ ok: true, auth_user_id: authUserId, password_applied: passwordApplied });
  } catch (e) {
    console.error("[invite] fatal error:", e);
    return json({ error: (e as Error).message }, 500);
  }
});
